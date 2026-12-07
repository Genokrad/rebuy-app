import { Prisma } from "@prisma/client";

import prisma from "../../db.server";
import {
  listConnectedShops,
  markShopDisconnected,
  registerShopsFromSessions,
  saveShopDetails,
} from "../shops/shops.server";
import { parseBulkOrders } from "./parseBulkOrders";
import type { ShopifyGateway } from "./shopifyGateway.server";
import { ShopDisconnectedError, createShopifyGateway } from "./shopifyGateway.server";
import type { ParsedOrder } from "./types";
import { loadBundleDiscountNames, storeOrders } from "./upsellStore.server";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

// The read_orders scope only reaches orders of the last 60 days.
export const FIRST_LOAD_DAYS = 60;
// Each run re-reads this much before the watermark: Shopify's search index
// can lag behind an order's updatedAt, and storing an order twice is a no-op.
const WATERMARK_OVERLAP_MS = 10 * MS_PER_MINUTE;
const STORE_BATCH_SIZE = 200;
const RUN_RETENTION_DAYS = 30;

export type CollectOutcome =
  | { status: "ok"; ordersFetched: number; ordersStored: number }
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

function searchQueryFor(syncedUntil: Date | null, now: Date): string {
  if (!syncedUntil) {
    const since = new Date(now.getTime() - FIRST_LOAD_DAYS * MS_PER_DAY);
    return `created_at:>='${since.toISOString()}'`;
  }
  const since = new Date(syncedUntil.getTime() - WATERMARK_OVERLAP_MS);
  return `updated_at:>='${since.toISOString()}'`;
}

function describeError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000);
}

async function collect(
  shop: string,
  runId: string,
  gateway: ShopifyGateway,
  now: Date,
): Promise<{ ordersFetched: number; ordersStored: number }> {
  await saveShopDetails(shop, await gateway.fetchShopDetails());

  // Read together, before asking Shopify: a change of the list during the
  // run clears the watermark, and the compare-and-set below then leaves it
  // cleared so the next run loads everything with the new list.
  const [{ upsellSyncedUntil }, names] = await Promise.all([
    prisma.shop.findUniqueOrThrow({
      where: { shop },
      select: { upsellSyncedUntil: true },
    }),
    loadBundleDiscountNames(),
  ]);
  const bundleDiscountNames = new Set(names);
  await prisma.upsellSyncRun.update({
    where: { id: runId },
    data: { changedSince: upsellSyncedUntil },
  });

  const lines = await gateway.fetchOrderLines(searchQueryFor(upsellSyncedUntil, now));

  let ordersFetched = 0;
  let ordersStored = 0;
  let batch: ParsedOrder[] = [];
  const flush = async () => {
    if (batch.length === 0) return;
    const { stored } = await storeOrders(shop, batch, bundleDiscountNames);
    ordersFetched += batch.length;
    ordersStored += stored;
    batch = [];
  };
  for await (const order of parseBulkOrders(lines)) {
    batch.push(order);
    if (batch.length >= STORE_BATCH_SIZE) await flush();
  }
  await flush();

  // Move the watermark to when this run started, only if nobody changed it
  // meanwhile. Everything Shopify changed before `now` has been stored.
  await prisma.shop.updateMany({
    where: { shop, upsellSyncedUntil },
    data: { upsellSyncedUntil: now },
  });

  return { ordersFetched, ordersStored };
}

// Collects one store: its orders changed since the last successful run (or
// the last FIRST_LOAD_DAYS on a first load). Never throws; the outcome is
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
  const finish = (data: { error?: string; ordersFetched?: number; ordersStored?: number }) =>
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
