import { Prisma } from "@prisma/client";

import prisma from "../../db.server";
import { logError } from "../error-log/errorLog.server";
import type { FxDayQuotes } from "./providers";
import { fetchEcbHistory, fetchEcbToday, fetchOpenErApiToday } from "./providers";

type Fetch = typeof fetch;

export type FxRefreshResult = {
  // Rows written by this call (0 when everything was already stored).
  written: number;
  errors: string[];
};

// Days are immutable: a day that already has a currency keeps its rate.
async function storeDays(days: FxDayQuotes[]): Promise<number> {
  const data = days.flatMap((day) =>
    Object.entries(day.quotes).map(([currency, rate]) => ({
      day: new Date(`${day.day}T00:00:00.000Z`),
      currency,
      rate: new Prisma.Decimal(rate),
      provider: day.provider,
    })),
  );
  if (data.length === 0) return 0;
  const result = await prisma.fxRate.createMany({ data, skipDuplicates: true });
  return result.count;
}

function utcDay(date: Date): Date {
  return new Date(`${date.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Keeps the rates table current. Cheap when there is nothing to do, so the
// scheduler calls it several times a day:
//  - past days: loaded once from the ECB (90 working days) while the table
//    does not reach back that far;
//  - today: open.er-api.com, else the ECB daily file. A failed fetch writes
//    nothing — the latest stored day keeps serving conversions.
export async function refreshFxRates(
  fetchFn: Fetch = fetch,
  now: Date = new Date(),
): Promise<FxRefreshResult> {
  const result: FxRefreshResult = { written: 0, errors: [] };
  const today = utcDay(now);

  const oldest = await prisma.fxRate.findFirst({
    orderBy: { day: "asc" },
    select: { day: true },
  });
  const historyReach = new Date(today.getTime() - 80 * 24 * 60 * 60 * 1000);
  if (!oldest || oldest.day > historyReach) {
    try {
      result.written += await storeDays(await fetchEcbHistory(fetchFn));
    } catch (error) {
      result.errors.push(describe(error));
    }
  }

  const hasToday = await prisma.fxRate.findFirst({
    where: { day: today, provider: "open-er-api" },
    select: { day: true },
  });
  if (!hasToday) {
    try {
      result.written += await storeDays([await fetchOpenErApiToday(fetchFn)]);
    } catch (error) {
      result.errors.push(describe(error));
      try {
        result.written += await storeDays([await fetchEcbToday(fetchFn)]);
      } catch (fallbackError) {
        result.errors.push(describe(fallbackError));
      }
    }
  }

  if (result.errors.length > 0) {
    console.warn(`[fx-rates] refresh problems: ${result.errors.join(" | ")}`);
    await logError("fx-rates", new Error(result.errors.join(" | ")), {
      context: { written: result.written },
    });
  }
  if (result.written > 0) {
    console.log(`[fx-rates] stored ${result.written} rates`);
  }
  return result;
}

// The latest stored day: what the admin shows as "rates as of".
export async function latestFxDay(): Promise<string | null> {
  const latest = await prisma.fxRate.findFirst({
    orderBy: { day: "desc" },
    select: { day: true },
  });
  return latest ? latest.day.toISOString().slice(0, 10) : null;
}

// SQL expression: the rate (units per EUR) of `currency` on the latest stored
// day on or before `day`; NULL when the currency has no rate that early.
// Both arguments are SQL fragments, e.g. Prisma.sql`o."currency"`.
export function rateOnDaySql(currency: Prisma.Sql, day: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(
    SELECT r."rate" FROM "FxRate" r
    WHERE r."currency" = ${currency} AND r."day" <= ${day}
    ORDER BY r."day" DESC LIMIT 1
  )`;
}
