import type { Prisma } from "@prisma/client";

import prisma from "../../db.server";

// TEMPORARY (see model ErrorLog): writes every error the app notices to the
// database, with everything known about it. Logging must never make things
// worse: logError does not throw and does not reject, whatever happens.

const MAX_MESSAGE = 4_000;
const MAX_STACK = 16_000;
const MAX_CONTEXT = 16_000;
const RETENTION_DAYS = 30;

export type ErrorLogDetails = {
  shop?: string | null;
  // Anything JSON can hold. Never put tokens, cookies or request bodies here.
  context?: Record<string, unknown>;
};

function describe(error: unknown): { message: string; stack: string | null; extra: Record<string, unknown> } {
  if (error instanceof Error) {
    const extra: Record<string, unknown> = { name: error.name };
    // Library errors carry useful fields (Prisma `code`/`meta`, Shopify `response.code`).
    const candidate = error as unknown as Record<string, unknown>;
    for (const key of ["code", "meta", "clientVersion", "status"]) {
      if (candidate[key] !== undefined) extra[key] = candidate[key];
    }
    const response = candidate.response as Record<string, unknown> | undefined;
    if (response && typeof response === "object") {
      extra.response = { code: response.code, statusText: response.statusText };
    }
    if (error.cause !== undefined) extra.cause = String(error.cause);
    return { message: error.message || error.name, stack: error.stack ?? null, extra };
  }
  if (error instanceof Response) {
    return { message: `Response ${error.status} ${error.statusText}`, stack: null, extra: {} };
  }
  return { message: typeof error === "string" ? error : safeJson(error), stack: null, extra: {} };
}

// Postgres refuses the NUL character in text and in jsonb.
// eslint-disable-next-line no-control-regex
const clean = (text: string): string => text.replace(/\u0000/g, "");

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function toContext(value: Record<string, unknown>): Prisma.InputJsonValue | undefined {
  if (Object.keys(value).length === 0) return undefined;
  const text = safeJson(value).replace(/\\u0000/g, "");
  if (text.length > MAX_CONTEXT) return { truncated: text.slice(0, MAX_CONTEXT) };
  try {
    return JSON.parse(text) as Prisma.InputJsonValue;
  } catch {
    return { unserializable: text.slice(0, MAX_CONTEXT) };
  }
}

export async function logError(
  source: string,
  error: unknown,
  details: ErrorLogDetails = {},
): Promise<void> {
  try {
    const { message, stack, extra } = describe(error);
    await prisma.errorLog.create({
      data: {
        source: clean(source).slice(0, 100),
        shop: details.shop ? clean(details.shop).slice(0, 255) : null,
        message: clean(message).slice(0, MAX_MESSAGE),
        stack: stack ? clean(stack).slice(0, MAX_STACK) : null,
        context: toContext({ ...extra, ...details.context }),
      },
    });
  } catch (loggingError) {
    // The database may be the thing that is broken: the console is all that is left.
    console.error(`[error-log] could not store an error from ${source}`, loggingError, error);
  }
}

export type ErrorLogRow = {
  id: string;
  occurredAt: string;
  source: string;
  shop: string | null;
  message: string;
  stack: string | null;
  context: string | null;
};

// Latest first. `onlyShop` narrows to one store's errors (a store that may
// not see the others); null also returns errors that name no store.
export async function loadErrorLog(onlyShop: string | null, limit = 200): Promise<ErrorLogRow[]> {
  const rows = await prisma.errorLog.findMany({
    where: onlyShop === null ? {} : { shop: onlyShop },
    orderBy: { occurredAt: "desc" },
    take: limit,
  });
  return rows.map((row) => ({
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    source: row.source,
    shop: row.shop,
    message: row.message,
    stack: row.stack,
    context: row.context === null ? null : JSON.stringify(row.context, null, 2),
  }));
}

export async function pruneErrorLog(now: Date = new Date()): Promise<number> {
  const result = await prisma.errorLog.deleteMany({
    where: { occurredAt: { lt: new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000) } },
  });
  return result.count;
}

declare global {
  // eslint-disable-next-line no-var
  var __errorLogProcessHook: boolean | undefined;
}

// Errors nothing caught. The "monitor" event only observes: what Node does
// next (it ends the process) is unchanged. The write is a best effort.
export function installProcessErrorLogging(): void {
  if (globalThis.__errorLogProcessHook || process.env.NODE_ENV === "test") return;
  globalThis.__errorLogProcessHook = true;
  process.on("uncaughtExceptionMonitor", (error, origin) => {
    void logError("process", error, { context: { origin } });
  });
}
