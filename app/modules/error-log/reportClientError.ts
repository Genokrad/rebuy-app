// TEMPORARY (see model ErrorLog): sends an error noticed in the browser to
// /api/error-log. Never throws; gives up after a few reports per page load so
// a loop of errors cannot flood the server.

const MAX_REPORTS_PER_PAGE = 20;
let reported = 0;

export function reportClientError(what: string, error: unknown, extra?: Record<string, unknown>): void {
  try {
    if (typeof window === "undefined" || reported >= MAX_REPORTS_PER_PAGE) return;
    reported += 1;
    const isError = error instanceof Error;
    void fetch("/api/error-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        what,
        message: isError ? error.message : String(error),
        stack: isError ? error.stack : undefined,
        page: window.location.pathname,
        extra,
      }),
    }).catch(() => undefined);
  } catch {
    // Reporting is a best effort.
  }
}
