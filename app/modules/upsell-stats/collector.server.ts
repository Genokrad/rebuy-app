import { Prisma } from "@prisma/client";

import prisma from "../../db.server";
import { logError } from "../error-log/errorLog.server";
import {
  listConnectedShops,
  markShopDisconnected,
  registerShopsFromSessions,
  saveShopDetails,
} from "../shops/shops.server";
import { parseBulkOrders } from "./parseBulkOrders";
import { gidToId } from "./shopifyIds";
import type { ShopifyGateway } from "./shopifyGateway.server";
import { ShopDisconnectedError, createShopifyGateway } from "./shopifyGateway.server";
import type { ParsedOrder } from "./types";
import { removeOrdersMissingFromShopify, storeOrders } from "./upsellStore.server";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

// The read_orders scope only reaches orders of the last 60 days.
export const FULL_READ_DAYS = 60;
// Between full reads a run asks only for orders changed since the watermark.
// That alone would miss an order deleted in Shopify, and a change the search
// index showed later than the overlap below; the daily full read reads the
// whole reach again and compares it with what is stored.
const FULL_READ_INTERVAL_MS = 24 * 60 * MS_PER_MINUTE;
// Each run re-reads this much before the watermark: Shopify's search index
// can lag behind an order's updatedAt, and storing an order twice is a no-op.
const WATERMARK_OVERLAP_MS = 10 * MS_PER_MINUTE;
const STORE_BATCH_SIZE = 200;
const RUN_RETENTION_DAYS = 30;

type RunCounts = {
  ordersFetched: number;
  ordersStored: number;
  // Null unless the run was a full read.
  ordersRemoved: number | null;
};

export type CollectOutcome =
  | ({ status: "ok" } & RunCounts)
  | { status: "disconnected"; reason: string }
  | { status: "failed"; error: string }
  | { status: "busy" };

type GatewayFactory = (shop: string) => Promise<ShopifyGateway>;

// One open run per store: the database refuses a second one (partial unique
// index UpsellSyncRun_one_open_per_shop), whichever process asks. The set
// only saves this process the round trip.
const collectingShops = new Set<string>();

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function describeError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000);
}

async function collect(
  shop: string,
  runId: string,
  gateway: ShopifyGateway,
  now: Date,
): Promise<RunCounts> {
  await saveShopDetails(shop, await gateway.fetchShopDetails());

  const { upsellSyncedUntil, upsellVerifiedAt } = await prisma.shop.findUniqueOrThrow({
    where: { shop },
    select: { upsellSyncedUntil: true, upsellVerifiedAt: true },
  });
  const isFullRead =
    !upsellSyncedUntil ||
    !upsellVerifiedAt ||
    now.getTime() - upsellVerifiedAt.getTime() >= FULL_READ_INTERVAL_MS;
  const since = isFullRead
    ? new Date(now.getTime() - FULL_READ_DAYS * MS_PER_DAY)
    : new Date(upsellSyncedUntil.getTime() - WATERMARK_OVERLAP_MS);
  await prisma.upsellSyncRun.update({
    where: { id: runId },
    data: { changedSince: isFullRead ? null : upsellSyncedUntil },
  });

  const lines = await gateway.fetchOrderLines(
    isFullRead
      ? `created_at:>='${since.toISOString()}'`
      : `updated_at:>='${since.toISOString()}'`,
  );

  let ordersFetched = 0;
  let ordersStored = 0;
  const seenOrderIds: bigint[] = [];
  let batch: ParsedOrder[] = [];
  const flush = async () => {
    if (batch.length === 0) return;
    const { stored } = await storeOrders(shop, batch);
    ordersFetched += batch.length;
    ordersStored += stored;
    batch = [];
  };
  for await (const order of parseBulkOrders(lines)) {
    batch.push(order);
    if (isFullRead) seenOrderIds.push(gidToId(order.id, "Order"));
    if (batch.length >= STORE_BATCH_SIZE) await flush();
  }
  await flush();

  // Only after the whole result was read: a failed or cut download throws
  // above and removes nothing.
  const ordersRemoved = isFullRead
    ? await removeOrdersMissingFromShopify(shop, since, now, seenOrderIds)
    : null;

  // Everything Shopify changed before this run started has been stored.
  await prisma.shop.update({
    where: { shop },
    data: {
      upsellSyncedUntil: now,
      ...(isFullRead ? { upsellVerifiedAt: now } : {}),
    },
  });

  return { ordersFetched, ordersStored, ordersRemoved };
}

// Collects one store: its orders changed since the last successful run, or,
// on the first run and then once a day, everything of the last FULL_READ_DAYS. Never throws; the outcome is
// also written to the run journal.
export async function collectShop(
  shop: string,
  createGateway: GatewayFactory = createShopifyGateway,
  now: Date = new Date(),
): Promise<CollectOutcome> {
  if (collectingShops.has(shop)) return { status: "busy" };
  collectingShops.add(shop);
  let run: { id: string };
  try {
    run = await prisma.upsellSyncRun.create({ data: { shop }, select: { id: true } });
  } catch (error) {
    collectingShops.delete(shop);
    // Another process has an open run for this store.
    if (isUniqueViolation(error)) return { status: "busy" };
    throw error;
  }

  // Writes the whole outcome, error included: a run that a restarting process
  // closed as interrupted while it was still going ends with what really happened.
  const finish = (data: { error?: string } & Partial<RunCounts>) =>
    prisma.upsellSyncRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), ...data, error: data.error ?? null },
    });

  try {
    const gateway = await createGateway(shop);
    const counts = await collect(shop, run.id, gateway, now);
    await finish(counts);
    return { status: "ok", ...counts };
  } catch (error) {
    const message = describeError(error);
    await logError("collector", error, {
      shop,
      context: {
        runId: run.id,
        runStartedAt: now.toISOString(),
        outcome: error instanceof ShopDisconnectedError ? "disconnected" : "failed",
      },
    });
    if (error instanceof ShopDisconnectedError) {
      await markShopDisconnected(shop, message);
      await finish({ error: message });
      return { status: "disconnected", reason: message };
    }
    await finish({ error: message });
    return { status: "failed", error: message };
  } finally {
    collectingShops.delete(shop);
  }
}

export type SweepSummary = {
  shops: number;
  ok: number;
  failed: number;
  disconnected: number;
  oldestWatermarkAgeMinutes: number | null;
};

let isSweepRunning = false;

// One pass over every connected store, one store at a time.
export async function runUpsellSweep(
  createGateway: GatewayFactory = createShopifyGateway,
): Promise<SweepSummary | null> {
  if (isSweepRunning) return null;
  isSweepRunning = true;
  try {
    await registerShopsFromSessions();
    const shops = await listConnectedShops();
    const summary: SweepSummary = {
      shops: shops.length,
      ok: 0,
      failed: 0,
      disconnected: 0,
      oldestWatermarkAgeMinutes: null,
    };
    for (const { shop } of shops) {
      const outcome = await collectShop(shop, createGateway);
      if (outcome.status === "ok") summary.ok += 1;
      if (outcome.status === "failed") {
        summary.failed += 1;
        console.warn(`[upsell-stats] ${shop}: run failed: ${outcome.error}`);
      }
      if (outcome.status === "disconnected") {
        summary.disconnected += 1;
        console.warn(`[upsell-stats] ${shop}: disconnected: ${outcome.reason}`);
      }
    }

    await prisma.upsellSyncRun.deleteMany({
      where: {
        startedAt: { lt: new Date(Date.now() - RUN_RETENTION_DAYS * MS_PER_DAY) },
      },
    });

    summary.oldestWatermarkAgeMinutes = await oldestWatermarkAgeMinutes();
    console.log(`[upsell-stats] sweep: ${JSON.stringify(summary)}`);
    return summary;
  } finally {
    isSweepRunning = false;
  }
}

// Lag of the collector: how far behind the most stale connected store is.
// A store that never finished its first load counts from its install.
async function oldestWatermarkAgeMinutes(): Promise<number | null> {
  const rows = await prisma.$queryRaw<Array<{ minutes: number | null }>>`
    SELECT (EXTRACT(EPOCH FROM now() - min(COALESCE("upsellSyncedUntil", "installedAt"))) / 60)::float8 AS minutes
    FROM "Shop" WHERE "disconnectedAt" IS NULL
  `;
  const minutes = rows[0]?.minutes;
  return minutes === null || minutes === undefined ? null : Math.round(minutes);
}

// Runs left open by a process that died mid-run would read as "running"
// forever and block the store's next run. Called once at process start,
// before any run of this process. If another process is alive and mid-run,
// its run is closed here too; it rewrites the outcome when it finishes.
export async function closeInterruptedRuns(): Promise<void> {
  await prisma.upsellSyncRun.updateMany({
    where: { finishedAt: null },
    data: { finishedAt: new Date(), error: "Interrupted by a restart" },
  });
}
