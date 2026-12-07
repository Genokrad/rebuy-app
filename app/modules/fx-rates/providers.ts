// Exchange rate sources. Both quote against EUR. Same pair of sources as the
// video app: open.er-api.com first (about 160 currencies, today only), the
// European Central Bank as a fallback and as the only source of past days
// (about 30 currencies, working days of the last 90 days).

export const FX_BASE = "EUR";

export type FxDayQuotes = {
  // YYYY-MM-DD (UTC) the quotes are for.
  day: string;
  provider: "open-er-api" | "ecb";
  // Units of each currency for one EUR; EUR itself included with rate 1.
  quotes: Record<string, number>;
};

type Fetch = typeof fetch;

const OPEN_ER_API_URL = "https://open.er-api.com/v6/latest/EUR";
const ECB_DAILY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
const ECB_HISTORY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml";
const REQUEST_TIMEOUT_MS = 15_000;

const CURRENCY_CODE = /^[A-Z]{3}$/;

function cleanQuotes(raw: Record<string, unknown>): Record<string, number> {
  const quotes: Record<string, number> = { [FX_BASE]: 1 };
  for (const [currency, value] of Object.entries(raw)) {
    const rate = Number(value);
    if (CURRENCY_CODE.test(currency) && Number.isFinite(rate) && rate > 0) {
      quotes[currency] = rate;
    }
  }
  quotes[FX_BASE] = 1;
  return quotes;
}

async function get(fetchFn: Fetch, url: string): Promise<Response> {
  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

export async function fetchOpenErApiToday(fetchFn: Fetch = fetch): Promise<FxDayQuotes> {
  const body = (await (await get(fetchFn, OPEN_ER_API_URL)).json()) as {
    result?: string;
    base_code?: string;
    time_last_update_unix?: number;
    rates?: Record<string, unknown>;
  };
  if (body.result !== "success" || body.base_code !== FX_BASE || !body.rates) {
    throw new Error("open.er-api.com: unexpected response");
  }
  if (!body.time_last_update_unix) {
    throw new Error("open.er-api.com: no update time");
  }
  return {
    day: new Date(body.time_last_update_unix * 1000).toISOString().slice(0, 10),
    provider: "open-er-api",
    quotes: cleanQuotes(body.rates),
  };
}

// <Cube time="2026-12-04"><Cube currency="USD" rate="1.0823"/>…</Cube>
export function parseEcbXml(xml: string): FxDayQuotes[] {
  const days: FxDayQuotes[] = [];
  const dayPattern = /<Cube\s+time=["'](\d{4}-\d{2}-\d{2})["']\s*>([\s\S]*?)<\/Cube>/g;
  for (const dayMatch of xml.matchAll(dayPattern)) {
    const raw: Record<string, unknown> = {};
    const ratePattern = /<Cube\s+currency=["']([A-Z]{3})["']\s+rate=["']([0-9.]+)["']\s*\/>/g;
    for (const rateMatch of dayMatch[2].matchAll(ratePattern)) {
      raw[rateMatch[1]] = rateMatch[2];
    }
    if (Object.keys(raw).length > 0) {
      days.push({ day: dayMatch[1], provider: "ecb", quotes: cleanQuotes(raw) });
    }
  }
  return days;
}

export async function fetchEcbToday(fetchFn: Fetch = fetch): Promise<FxDayQuotes> {
  const days = parseEcbXml(await (await get(fetchFn, ECB_DAILY_URL)).text());
  if (days.length === 0) throw new Error("ECB daily file: no rates found");
  return days[0];
}

export async function fetchEcbHistory(fetchFn: Fetch = fetch): Promise<FxDayQuotes[]> {
  const days = parseEcbXml(await (await get(fetchFn, ECB_HISTORY_URL)).text());
  if (days.length === 0) throw new Error("ECB history file: no rates found");
  return days;
}
