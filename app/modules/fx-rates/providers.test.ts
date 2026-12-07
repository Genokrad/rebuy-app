import { describe, expect, it } from "vitest";

import { fetchOpenErApiToday, parseEcbXml } from "./providers";

const ECB_XML = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01">
<Cube>
<Cube time="2026-12-04">
<Cube currency="USD" rate="1.0823"/>
<Cube currency="PLN" rate="4.2710"/>
</Cube>
<Cube time='2026-12-03'>
<Cube currency='USD' rate='1.0790'/>
</Cube>
</Cube>
</gesmes:Envelope>`;

describe("parseEcbXml", () => {
  it("reads every day with its rates and adds the base", () => {
    expect(parseEcbXml(ECB_XML)).toEqual([
      { day: "2026-12-04", provider: "ecb", quotes: { EUR: 1, USD: 1.0823, PLN: 4.271 } },
      { day: "2026-12-03", provider: "ecb", quotes: { EUR: 1, USD: 1.079 } },
    ]);
  });

  it("returns nothing for a document without rates", () => {
    expect(parseEcbXml("<html>maintenance</html>")).toEqual([]);
  });
});

function respond(body: unknown, status = 200): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe("fetchOpenErApiToday", () => {
  it("reads the day from the update time and drops unusable rates", async () => {
    const quotes = await fetchOpenErApiToday(
      respond({
        result: "success",
        base_code: "EUR",
        time_last_update_unix: Date.UTC(2026, 11, 7, 0, 2) / 1000,
        rates: { EUR: 1, USD: 1.08, UAH: 44.6, XXX: 0, bad: 3, JPY: "n/a" },
      }),
    );
    expect(quotes).toEqual({
      day: "2026-12-07",
      provider: "open-er-api",
      quotes: { EUR: 1, USD: 1.08, UAH: 44.6 },
    });
  });

  it("fails on an error answer, another base, or an HTTP error", async () => {
    await expect(fetchOpenErApiToday(respond({ result: "error" }))).rejects.toThrow();
    await expect(
      fetchOpenErApiToday(
        respond({ result: "success", base_code: "USD", time_last_update_unix: 1, rates: {} }),
      ),
    ).rejects.toThrow();
    await expect(fetchOpenErApiToday(respond({}, 503))).rejects.toThrow(/HTTP 503/);
  });
});
