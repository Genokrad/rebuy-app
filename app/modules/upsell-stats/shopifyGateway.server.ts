import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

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

// Shopify refused the store's offline token (or there is none): only a new
// install / admin visit can fix it.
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

/* eslint-disable @typescript-eslint/no-explicit-any */
function isUnauthorized(error: unknown): boolean {
  const candidate = error as any;
  return (
    candidate?.response?.code === 401 ||
    candidate?.response?.status === 401 ||
    candidate?.status === 401
  );
}

type AdminClient = Awaited<ReturnType<typeof Unauthenticated.admin>>["admin"];

async function query(
  admin: AdminClient,
  document: string,
  variables?: Record<string, unknown>,
): Promise<any> {
  let body: any;
  try {
    const response = await admin.graphql(document, { variables });
    body = await response.json();
  } catch (error) {
    if (isUnauthorized(error)) {
      throw new ShopDisconnectedError("Shopify refused the access token");
    }
    throw error;
  }
  if (body.errors?.length) {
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
      throw new Error(
        `Bulk operation ${operation.status.toLowerCase()}: ${operation.errorCode ?? "unknown"}`,
      );
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error("Bulk operation did not finish in time");
}

async function* readLines(url: string): AsyncGenerator<string> {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`Failed to download bulk result: HTTP ${response.status}`);
  }
  const lines = createInterface({
    input: Readable.fromWeb(response.body as unknown as NodeReadableStream),
    crlfDelay: Infinity,
  });
  for await (const line of lines) yield line;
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
    // The library throws when the store has no offline session.
    const message = error instanceof Error ? error.message : "unknown error";
    throw new ShopDisconnectedError(`No offline session: ${message}`);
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
