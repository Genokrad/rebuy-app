import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import {
  latestFxDay,
  rateOnDaySql,
  refreshFxRates,
} from "../app/modules/fx-rates/fxRates.server";
import { hasTestDatabase, prisma, resetStatistics } from "./database";

const NOW = new Date("2026-12-07T10:00:00.000Z");

const ecbDay = (day: string, usd: string) =>
  `<Cube time="${day}"><Cube currency="USD" rate="${usd}"/><Cube currency="PLN" rate="4.25"/></Cube>`;
const ECB_HISTORY = `<Cube>${ecbDay("2026-12-04", "1.0800")}${ecbDay("2026-09-10", "1.0500")}</Cube>`;
const ECB_DAILY = `<Cube>${ecbDay("2026-12-07", "1.0900")}</Cube>`;

type Answers = { openEr?: unknown | "fail"; history?: string | "fail"; daily?: string | "fail" };

function fakeFetch(answers: Answers) {
  const calls: string[] = [];
  const fetchFn = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const pick = url.includes("open.er-api")
      ? answers.openEr
      : url.includes("hist-90d")
        ? answers.history
        : answers.daily;
    if (pick === undefined || pick === "fail") return new Response("", { status: 500 });
    return new Response(typeof pick === "string" ? pick : JSON.stringify(pick));
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

const openEr = (usd: number) => ({
  result: "success",
  base_code: "EUR",
  time_last_update_unix: NOW.getTime() / 1000,
  rates: { EUR: 1, USD: usd, UAH: 44.6 },
});

async function rate(currency: string, day: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<Array<{ rate: Prisma.Decimal | null }>>(
    Prisma.sql`SELECT ${rateOnDaySql(Prisma.sql`${currency}`, Prisma.sql`${day}::date`)} AS rate`,
  );
  return rows[0].rate ? rows[0].rate.toFixed(4) : null;
}

describe.skipIf(!hasTestDatabase)("refreshFxRates", () => {
  beforeEach(resetStatistics);

  it("loads past days once and today's rates", async () => {
    const { fetchFn, calls } = fakeFetch({ openEr: openEr(1.09), history: ECB_HISTORY });
    const first = await refreshFxRates(fetchFn, NOW);
    expect(first.errors).toEqual([]);
    // Two ECB days × (USD, PLN, EUR) + today × (EUR, USD, UAH).
    expect(first.written).toBe(9);
    expect(await latestFxDay()).toBe("2026-12-07");

    const second = await refreshFxRates(fetchFn, NOW);
    expect(second).toEqual({ written: 0, errors: [] });
    expect(calls).toHaveLength(2);
  });

  it("falls back to the ECB daily file when the first source fails", async () => {
    const { fetchFn } = fakeFetch({ openEr: "fail", history: ECB_HISTORY, daily: ECB_DAILY });
    const result = await refreshFxRates(fetchFn, NOW);
    expect(result.errors).toHaveLength(1);
    expect(await rate("USD", "2026-12-07")).toBe("1.0900");
  });

  it("writes nothing and keeps the old rates when every source fails", async () => {
    await refreshFxRates(fakeFetch({ openEr: openEr(1.09), history: ECB_HISTORY }).fetchFn, NOW);
    const tomorrow = new Date("2026-12-08T10:00:00.000Z");
    const result = await refreshFxRates(fakeFetch({}).fetchFn, tomorrow);
    expect(result.written).toBe(0);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(await rate("USD", "2026-12-08")).toBe("1.0900");
  });

  it("never changes a rate that is already stored", async () => {
    // Today first comes from the ECB; the other source answers later.
    await refreshFxRates(
      fakeFetch({ openEr: "fail", history: ECB_HISTORY, daily: ECB_DAILY }).fetchFn,
      NOW,
    );
    await refreshFxRates(fakeFetch({ openEr: openEr(1.5), history: ECB_HISTORY }).fetchFn, NOW);
    expect(await rate("USD", "2026-12-07")).toBe("1.0900");
    expect(await rate("UAH", "2026-12-07")).toBe("44.6000");
  });
});

describe.skipIf(!hasTestDatabase)("rateOnDaySql", () => {
  beforeEach(async () => {
    await resetStatistics();
    await refreshFxRates(fakeFetch({ openEr: openEr(1.09), history: ECB_HISTORY }).fetchFn, NOW);
  });

  it("uses the latest day on or before the asked day", async () => {
    expect(await rate("USD", "2026-12-04")).toBe("1.0800");
    // A weekend: Friday's rate.
    expect(await rate("USD", "2026-12-06")).toBe("1.0800");
    expect(await rate("USD", "2026-12-07")).toBe("1.0900");
    expect(await rate("EUR", "2026-12-06")).toBe("1.0000");
  });

  it("is null before the first stored day and for an unknown currency", async () => {
    expect(await rate("USD", "2026-09-01")).toBeNull();
    expect(await rate("XYZ", "2026-12-07")).toBeNull();
    // UAH only exists from the day open.er-api was first read.
    expect(await rate("UAH", "2026-12-04")).toBeNull();
  });
});
