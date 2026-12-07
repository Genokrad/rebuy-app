import { SessionNotFoundError } from "@shopify/shopify-app-remix/server";

import type { unauthenticated as Unauthenticated } from "../../shopify.server";
import { buildOrdersBulkQuery } from "./parseBulkOrders";

export type ShopDetails = {
  name: string;
  currency: string;
  ianaTimezone: string;
};

// Everything the collector needs from Shopify for one store. Injected into
// the collector so its flow is testable without a network.
export type ShopifyGateway = {
  fetchShopDetails(): Promise<ShopDetails>;
  // Runs a bulk query over orders matching `searchQuery` and returns the
  // result as JSONL lines.
  fetchOrderLines(searchQuery: string): Promise<AsyncIterable<string>>;
};

// Shopify gives this store the same refusal until a person acts (reinstalls
// the app, opens it, grants access): there is no offline session, the token
// is refused, the store is gone, or the app may not read orders. The
// collector stops asking; opening the app in the store connects it again.
// Everything else (network, 5xx, throttling, a frozen store, our own
// database) is temporary and is retried by the next sweep.
export class ShopDisconnectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShopDisconnectedError";
  }
}

const SHOP_DETAILS_QUERY = `#graphql
  query UpsellCollectorShop {
    shop { name currencyCode ianaTimezone }
  }`;

const BULK_RUN_MUTATION = `#graphql
  mutation UpsellCollectorBulkRun($query: String!) {
    bulkOperationRunQuery(query: $query) {
      bulkOperation { id status }
      userErrors { field message }
    }
  }`;

const BULK_STATUS_QUERY = `#graphql
  query UpsellCollectorBulkStatus($id: ID!) {
    node(id: $id) {
      ... on BulkOperation { id status errorCode url partialDataUrl }
    }
  }`;

const POLL_INTERVAL_MS = 3_000;
// A first load of a large store takes minutes; an hourly delta, seconds.
const BULK_TIMEOUT_MS = 30 * 60 * 1000;
// No call may wait forever: a run that hangs keeps its store's run open and
// holds up the sweep of every store behind it.
const REQUEST_TIMEOUT_MS = 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 20 * 60 * 1000;

/* eslint-disable @typescript-eslint/no-explicit-any */
// Why Shopify will keep refusing this store, or null when the error is
// temporary. The shapes are those of @shopify/shopify-api: HttpResponseError
// carries `response.code`, GraphqlQueryError carries the GraphQL errors in
// `body.errors.graphQLErrors`.
export function permanentRefusal(error: unknown): string | null {
  const candidate = error as any;
  const httpStatus = candidate?.response?.code;
  if (httpStatus === 401) return "Shopify refused the access token";
  if (httpStatus === 404) return "Shopify does not know this store";
  const graphqlErrors = candidate?.body?.errors?.graphQLErrors;
  if (
    Array.isArray(graphqlErrors) &&
    graphqlErrors.some((item: any) => item?.extensions?.code === "ACCESS_DENIED")
  ) {
    return `Shopify denied access: ${graphqlErrors[0]?.message ?? "no details"}`;
  }
  return null;
}

type AdminClient = Awaited<ReturnType<typeof Unauthenticated.admin>>["admin"];

async function query(
  admin: AdminClient,
  document: string,
  variables?: Record<string, unknown>,
): Promise<any> {
  let body: any;
  try {
    const response = await admin.graphql(document, {
      variables,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    body = await response.json();
  } catch (error) {
    const refusal = permanentRefusal(error);
    if (refusal) throw new ShopDisconnectedError(refusal);
    throw error;
  }
  // The client throws on GraphQL errors; this covers a body that still has them.
  if (body.errors?.length) {
    if (body.errors.some((item: any) => item?.extensions?.code === "ACCESS_DENIED")) {
      throw new ShopDisconnectedError(`Shopify denied access: ${body.errors[0].message}`);
    }
    throw new Error(
      `Shopify GraphQL error: ${body.errors.map((e: any) => e.message).join("; ")}`,
    );
  }
  return body.data;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForBulkResult(
  admin: AdminClient,
  operationId: string,
): Promise<string | null> {
  const deadline = Date.now() + BULK_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const data = await query(admin, BULK_STATUS_QUERY, { id: operationId });
    const operation = data?.node;
    if (!operation) throw new Error("Bulk operation not found while polling");
    if (operation.status === "COMPLETED") {
      // No url on a completed operation: nothing matched.
      return operation.url ?? null;
    }
    if (["FAILED", "CANCELED", "CANCELING", "EXPIRED"].includes(operation.status)) {
      // partialDataUrl is deliberately not used: a partial result would move
      // the watermark past orders that were never read.
      if (operation.errorCode === "ACCESS_DENIED") {
        throw new ShopDisconnectedError("Shopify denied the bulk query access to orders");
      }
      throw new Error(
        `Bulk operation ${operation.status.toLowerCase()}: ${operation.errorCode ?? "unknown"}`,
      );
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error("Bulk operation did not finish in time");
}

// Lines of a text stream, read with the stream's own reader. Not
// Readable.fromWeb: Remix replaces the global fetch, and the body of its
// Response is not the ReadableStream class Node's helper insists on.
export async function* linesOf(
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<unknown> } },
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end = buffer.indexOf("\n");
      while (end >= 0) {
        yield buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        end = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer) yield buffer;
    finished = true;
  } finally {
    // The consumer stopped early (an error while storing): drop the rest.
    if (!finished) await reader.cancel().catch(() => undefined);
  }
}

async function* readLines(url: string): AsyncGenerator<string> {
  // The signal also ends a download that stalls halfway.
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok || !response.body) {
    throw new Error(`Failed to download bulk result: HTTP ${response.status}`);
  }
  yield* linesOf(response.body);
}

async function* noLines(): AsyncGenerator<string> {}

// Uses the store's offline session from session storage; no request and no
// logged-in user are needed.
export async function createShopifyGateway(shop: string): Promise<ShopifyGateway> {
  // Imported here, not at the top: shopify.server needs the app's environment
  // and must not load for code that only uses the types of this file.
  const { unauthenticated } = await import("../../shopify.server");
  let admin: AdminClient;
  try {
    ({ admin } = await unauthenticated.admin(shop));
  } catch (error) {
    // Only a missing session disconnects the store. Anything else here is
    // session storage failing (the database is down or busy) and says nothing
    // about the store.
    if (error instanceof SessionNotFoundError) {
      throw new ShopDisconnectedError("No offline session for this store");
    }
    throw error;
  }

  return {
    async fetchShopDetails() {
      const data = await query(admin, SHOP_DETAILS_QUERY);
      return {
        name: data.shop.name,
        currency: data.shop.currencyCode,
        ianaTimezone: data.shop.ianaTimezone,
      };
    },

    async fetchOrderLines(searchQuery) {
      const data = await query(admin, BULK_RUN_MUTATION, {
        query: buildOrdersBulkQuery(searchQuery),
      });
      const result = data?.bulkOperationRunQuery;
      if (result?.userErrors?.length) {
        // Typically "a bulk query operation is already in progress": another
        // bulk query of this app is running for the store. The next run retries.
        throw new Error(
          `Bulk operation refused: ${result.userErrors
            .map((e: { message: string }) => e.message)
            .join("; ")}`,
        );
      }
      const operationId = result?.bulkOperation?.id;
      if (!operationId) throw new Error("Shopify returned no bulk operation id");
      const url = await waitForBulkResult(admin, operationId);
      return url ? readLines(url) : noLines();
    },
  };
}
