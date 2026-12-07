import { logError, pruneErrorLog } from "./modules/error-log/errorLog.server";
import { refreshFxRates } from "./modules/fx-rates/fxRates.server";
import {
  closeInterruptedRuns,
  runUpsellSweep,
} from "./modules/upsell-stats/collector.server";

// Background jobs run inside the web process (one Fly machine that never
// stops: fly.toml). A stopped machine runs none of them.
//
//   BACKGROUND_JOBS=off                  no jobs in this process
//   UPSELL_SYNC_INTERVAL_MINUTES=60      how often cart sales are collected
// Exchange rates are refreshed every six hours.

const MS_PER_MINUTE = 60 * 1000;
const FIRST_RUN_DELAY_MS = 30 * 1000;

declare global {
  // eslint-disable-next-line no-var
  var __backgroundJobs: { timers: NodeJS.Timeout[] } | undefined;
}

function minutesFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 1 ? value : fallback;
}

function runSafely(name: string, job: () => Promise<unknown>): void {
  job().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[background] ${name} crashed: ${message}`);
    void logError("background", error, { context: { job: name } });
  });
}

function every(name: string, minutes: number, job: () => Promise<unknown>): NodeJS.Timeout[] {
  const first = setTimeout(() => runSafely(name, job), FIRST_RUN_DELAY_MS);
  const repeat = setInterval(() => runSafely(name, job), minutes * MS_PER_MINUTE);
  // Timers must not keep a process alive that is otherwise done (tests, scripts).
  first.unref();
  repeat.unref();
  return [first, repeat];
}

// Started once per server process from entry.server.tsx. The globalThis guard
// survives Vite HMR re-imports in development.
export function startBackgroundJobs(): void {
  if (globalThis.__backgroundJobs) return;
  if (process.env.BACKGROUND_JOBS === "off" || process.env.NODE_ENV === "test") {
    globalThis.__backgroundJobs = { timers: [] };
    return;
  }
  globalThis.__backgroundJobs = { timers: [] };
  runSafely("close interrupted runs", closeInterruptedRuns);
  globalThis.__backgroundJobs.timers.push(
    ...every(
      "upsell sweep",
      minutesFromEnv("UPSELL_SYNC_INTERVAL_MINUTES", 60),
      runUpsellSweep,
    ),
    // Several times a day: a call with nothing to fetch is two small queries,
    // and a failed fetch is retried by the next call.
    ...every("fx rates", 6 * 60, () => refreshFxRates()),
    ...every("prune error log", 24 * 60, () => pruneErrorLog()),
  );
}
