import { GraphqlQueryError, HttpResponseError } from "@shopify/shopify-api";
import { SessionNotFoundError } from "@shopify/shopify-app-remix/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ShopDisconnectedError,
  createShopifyGateway,
  linesOf,
  permanentRefusal,
} from "../app/modules/upsell-stats/shopifyGateway.server";

const admin = vi.hoisted(() => vi.fn());
vi.mock("../app/shopify.server", () => ({ unauthenticated: { admin } }));

const httpError = (code: number) =>
  new HttpResponseError({
    message: `Received an error response (${code})`,
    code,
    statusText: "",
    body: {},
    headers: {},
  });

const graphqlError = (code: string) =>
  new GraphqlQueryError({
    message: "Access denied for orders field.",
    response: {},
    headers: {},
    body: {
      errors: {
        graphQLErrors: [{ message: "Access denied for orders field.", extensions: { code } }],
      },
    },
  });

describe("permanentRefusal", () => {
  it("names the refusals only a person can lift", () => {
    expect(permanentRefusal(httpError(401))).toBe("Shopify refused the access token");
    expect(permanentRefusal(httpError(404))).toBe("Shopify does not know this store");
    expect(permanentRefusal(graphqlError("ACCESS_DENIED"))).toBe(
      "Shopify denied access: Access denied for orders field.",
    );
  });

  it("treats everything else as temporary", () => {
    for (const error of [
      httpError(402),
      httpError(403),
      httpError(423),
      httpError(429),
      httpError(500),
      httpError(503),
      graphqlError("THROTTLED"),
      graphqlError("INTERNAL_SERVER_ERROR"),
      new Error("fetch failed"),
      new Error("Can't reach database server"),
      null,
    ]) {
      expect(permanentRefusal(error)).toBeNull();
    }
  });
});

describe("createShopifyGateway", () => {
  beforeEach(() => {
    admin.mockReset();
  });

  it("reports a store without an offline session as disconnected", async () => {
    admin.mockRejectedValue(new SessionNotFoundError("Could not find a session"));
    await expect(createShopifyGateway("one.myshopify.com")).rejects.toBeInstanceOf(
      ShopDisconnectedError,
    );
  });

  it("does not blame the store when session storage fails", async () => {
    const outage = new Error("Can't reach database server");
    admin.mockRejectedValue(outage);
    await expect(createShopifyGateway("one.myshopify.com")).rejects.toBe(outage);
  });

  it("disconnects on a refused token and not on a server error", async () => {
    const graphql = vi.fn();
    admin.mockResolvedValue({ admin: { graphql } });
    const gateway = await createShopifyGateway("one.myshopify.com");

    graphql.mockRejectedValueOnce(httpError(401));
    await expect(gateway.fetchShopDetails()).rejects.toBeInstanceOf(ShopDisconnectedError);

    const unavailable = httpError(503);
    graphql.mockRejectedValueOnce(unavailable);
    await expect(gateway.fetchShopDetails()).rejects.toBe(unavailable);
  });
});

describe("linesOf", () => {
  // A body that is not Node's ReadableStream: only the reader protocol, as
  // the Response of a replaced fetch gives it.
  function body(chunks: string[]) {
    const encoder = new TextEncoder();
    const queue = chunks.map((chunk) => encoder.encode(chunk));
    let cancelled = false;
    return {
      wasCancelled: () => cancelled,
      getReader: () => ({
        read: async () =>
          queue.length > 0 ? { done: false, value: queue.shift() } : { done: true },
        cancel: async () => {
          cancelled = true;
        },
      }),
    };
  }

  async function collect(chunks: string[]): Promise<string[]> {
    const lines: string[] = [];
    for await (const line of linesOf(body(chunks))) lines.push(line);
    return lines;
  }

  it("joins lines split across chunks, also inside a multi-byte character", async () => {
    const [first, second] = ["{\"a\":\"é", "\"}\n{\"b\":2}\n"];
    const bytes = new TextEncoder().encode(first + second);
    // Cut in the middle of "é" (two bytes).
    const cut = new TextEncoder().encode(first).length - 1;
    const queue = [bytes.slice(0, cut), bytes.slice(cut)];
    const lines: string[] = [];
    const stream = {
      getReader: () => ({
        read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true }),
        cancel: async () => undefined,
      }),
    };
    for await (const line of linesOf(stream)) lines.push(line);
    expect(lines).toEqual(['{"a":"é"}', '{"b":2}']);
  });

  it("yields a last line without a newline and nothing for an empty body", async () => {
    expect(await collect(["one\ntw", "o"])).toEqual(["one", "two"]);
    expect(await collect([])).toEqual([]);
  });

  it("cancels the download when the consumer stops early", async () => {
    const source = body(["one\ntwo\nthree\n"]);
    for await (const line of linesOf(source)) {
      if (line === "one") break;
    }
    expect(source.wasCancelled()).toBe(true);
  });
});
