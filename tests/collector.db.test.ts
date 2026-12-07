import { beforeEach, describe, expect, it } from "vitest";

import {
  closeInterruptedRuns,
  collectShop,
  runUpsellSweep,
} from "../app/modules/upsell-stats/collector.server";
import type { ShopifyGateway } from "../app/modules/upsell-stats/shopifyGateway.server";
import { ShopDisconnectedError } from "../app/modules/upsell-stats/shopifyGateway.server";
import { hasTestDatabase, prisma, resetStatistics } from "./database";

const SHOP = "one.myshopify.com";
const NOW = new Date("2026-03-10T12:00:00.000Z");

const orderRow = (id: number, updatedAt = "2026-03-09T08:00:00Z", createdAt = "2026-03-01T10:00:00Z") =>
  JSON.stringify({
    id: `gid://shopify/Order/${id}`,
    name: `#${id}`,
    createdAt,
    updatedAt,
    cancelledAt: null,
    currencyCode: "EUR",
    refundDiscrepancySet: { shopMoney: { amount: "0.00" } },
    refunds: [],
  });

const lineRow = (orderId: number, id: number, slider = true) =>
  JSON.stringify({
    id: `gid://shopify/LineItem/${id}`,
    title: "Item",
    quantity: 1,
    currentQuantity: 1,
    originalTotalSet: { shopMoney: { amount: "10.00" } },
    discountAllocations: [],
    customAttributes: slider ? [{ key: "_source", value: "cart_upsell" }] : [],
    __parentId: `gid://shopify/Order/${orderId}`,
  });

type FakeOptions = {
  lines?: string[];
  onFetch?: () => Promise<void>;
  failWith?: Error;
};

function fakeGateway(options: FakeOptions = {}) {
  const queries: string[] = [];
  const factory = async (): Promise<ShopifyGateway> => ({
    fetchShopDetails: async () => ({
      name: "Shop One",
      currency: "EUR",
      ianaTimezone: "Europe/Berlin",
    }),
    fetchOrderLines: async (searchQuery) => {
      queries.push(searchQuery);
      if (options.failWith) throw options.failWith;
      if (options.onFetch) await options.onFetch();
      const lines = options.lines ?? [];
      return (async function* () {
        for (const line of lines) yield line;
      })();
    },
  });
  return { factory, queries };
}

const shopRow = () => prisma.shop.findUniqueOrThrow({ where: { shop: SHOP } });
const lastRun = () =>
  prisma.upsellSyncRun.findFirstOrThrow({ orderBy: { startedAt: "desc" } });

describe.skipIf(!hasTestDatabase)("collectShop", () => {
  beforeEach(async () => {
    await resetStatistics();
    await prisma.shop.create({ data: { shop: SHOP } });
  });

  it("loads the last 60 days on a first run and moves the watermark", async () => {
    const { factory, queries } = fakeGateway({
      lines: [orderRow(1), lineRow(1, 11), orderRow(2), lineRow(2, 21, false)],
    });
    const outcome = await collectShop(SHOP, factory, NOW);

    expect(outcome).toEqual({ status: "ok", ordersFetched: 2, ordersStored: 1, ordersRemoved: 0 });
    expect(queries).toEqual(["created_at:>='2026-01-09T12:00:00.000Z'"]);
    const shop = await shopRow();
    expect(shop).toMatchObject({
      name: "Shop One",
      currency: "EUR",
      ianaTimezone: "Europe/Berlin",
    });
    expect(shop.upsellSyncedUntil).toEqual(NOW);
    expect(shop.upsellVerifiedAt).toEqual(NOW);
    const run = await lastRun();
    expect(run).toMatchObject({ error: null, ordersFetched: 2, ordersStored: 1, changedSince: null });
    expect(run.finishedAt).not.toBeNull();
  });

  it("asks only for orders changed since the watermark, with an overlap", async () => {
    await prisma.shop.update({
      where: { shop: SHOP },
      data: {
        upsellSyncedUntil: new Date("2026-03-10T11:00:00.000Z"),
        upsellVerifiedAt: new Date("2026-03-10T03:00:00.000Z"),
      },
    });
    const { factory, queries } = fakeGateway();
    const outcome = await collectShop(SHOP, factory, NOW);

    expect(outcome).toMatchObject({ status: "ok", ordersRemoved: null });
    expect(queries).toEqual(["updated_at:>='2026-03-10T10:50:00.000Z'"]);
    const shop = await shopRow();
    expect(shop.upsellSyncedUntil).toEqual(NOW);
    // An incremental run proves nothing about the whole reach.
    expect(shop.upsellVerifiedAt).toEqual(new Date("2026-03-10T03:00:00.000Z"));
    expect((await lastRun()).changedSince).toEqual(new Date("2026-03-10T11:00:00.000Z"));
  });

  it("leaves the watermark alone when the run fails", async () => {
    const before = new Date("2026-03-10T11:00:00.000Z");
    await prisma.shop.update({ where: { shop: SHOP }, data: { upsellSyncedUntil: before } });
    const { factory } = fakeGateway({ failWith: new Error("Bulk operation refused: busy") });
    const outcome = await collectShop(SHOP, factory, NOW);

    expect(outcome).toEqual({ status: "failed", error: "Bulk operation refused: busy" });
    const shop = await shopRow();
    expect(shop.upsellSyncedUntil).toEqual(before);
    expect(shop.disconnectedAt).toBeNull();
    expect((await lastRun()).error).toBe("Bulk operation refused: busy");
  });

  it("fails without moving the watermark when the download is truncated", async () => {
    const { factory } = fakeGateway({ lines: [orderRow(1), '{"id": "gid://sho'] });
    const outcome = await collectShop(SHOP, factory, NOW);

    expect(outcome.status).toBe("failed");
    expect((await shopRow()).upsellSyncedUntil).toBeNull();
  });

  it("marks the store disconnected when Shopify refuses the token", async () => {
    const { factory } = fakeGateway({
      failWith: new ShopDisconnectedError("Shopify refused the access token"),
    });
    const outcome = await collectShop(SHOP, factory, NOW);

    expect(outcome.status).toBe("disconnected");
    const shop = await shopRow();
    expect(shop.disconnectedAt).not.toBeNull();
    expect(shop.disconnectReason).toBe("Shopify refused the access token");
  });

  it("reads everything again a day after the last full read and drops what Shopify no longer has", async () => {
    // Order 1 is deleted in Shopify later; order 2 stays; order 3 is older
    // than the reach of the full read and cannot be checked.
    await collectShop(
      SHOP,
      fakeGateway({
        lines: [
          orderRow(1), lineRow(1, 11),
          orderRow(2), lineRow(2, 21),
          orderRow(3, "2026-03-09T08:00:00Z", "2026-01-09T13:00:00Z"), lineRow(3, 31),
        ],
      }).factory,
      NOW,
    );
    const nextDay = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    const { factory, queries } = fakeGateway({ lines: [orderRow(2), lineRow(2, 21)] });
    const outcome = await collectShop(SHOP, factory, nextDay);

    expect(outcome).toEqual({ status: "ok", ordersFetched: 1, ordersStored: 1, ordersRemoved: 1 });
    expect(queries).toEqual(["created_at:>='2026-01-10T12:00:00.000Z'"]);
    const left = await prisma.upsellOrder.findMany({ orderBy: { orderId: "asc" } });
    expect(left.map((row) => row.name)).toEqual(["#2", "#3"]);
    expect((await shopRow()).upsellVerifiedAt).toEqual(nextDay);
    expect(await lastRun()).toMatchObject({ changedSince: null, ordersRemoved: 1 });
  });

  it("removes nothing when a full read fails halfway", async () => {
    await collectShop(SHOP, fakeGateway({ lines: [orderRow(1), lineRow(1, 11)] }).factory, NOW);
    const nextDay = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    const { factory } = fakeGateway({ lines: [orderRow(2), '{"id": "gid://sho'] });
    const outcome = await collectShop(SHOP, factory, nextDay);

    expect(outcome.status).toBe("failed");
    expect(await prisma.upsellOrder.count()).toBe(1);
    expect((await shopRow()).upsellVerifiedAt).toEqual(NOW);
  });

  it("refuses a second run of the same store while one is going", async () => {
    let second: Awaited<ReturnType<typeof collectShop>> | undefined;
    const inner = fakeGateway();
    const { factory } = fakeGateway({
      onFetch: async () => {
        second = await collectShop(SHOP, inner.factory, NOW);
      },
    });
    await collectShop(SHOP, factory, NOW);

    expect(second).toEqual({ status: "busy" });
    expect(await prisma.upsellSyncRun.count()).toBe(1);
  });

  it("refuses a run while another process has one open for the store", async () => {
    await prisma.upsellSyncRun.create({ data: { shop: SHOP } });
    const { factory, queries } = fakeGateway();
    const outcome = await collectShop(SHOP, factory, NOW);

    expect(outcome).toEqual({ status: "busy" });
    expect(queries).toEqual([]);
    expect(await prisma.upsellSyncRun.count()).toBe(1);
    // Nothing of this process is left behind: the next call reaches the database again.
    expect(await collectShop(SHOP, factory, NOW)).toEqual({ status: "busy" });
  });

  it("allows open runs of different stores and a new run after one finished", async () => {
    await prisma.shop.create({ data: { shop: "two.myshopify.com" } });
    await prisma.upsellSyncRun.create({ data: { shop: "two.myshopify.com" } });
    const { factory } = fakeGateway();

    expect((await collectShop(SHOP, factory, NOW)).status).toBe("ok");
    expect((await collectShop(SHOP, factory, NOW)).status).toBe("ok");
  });

  it("ends clean when a restarting process closed the run while it was going", async () => {
    const { factory } = fakeGateway({ onFetch: closeInterruptedRuns });
    const outcome = await collectShop(SHOP, factory, NOW);

    expect(outcome.status).toBe("ok");
    const run = await lastRun();
    expect(run.error).toBeNull();
    expect(run.finishedAt).not.toBeNull();
  });

  it("keeps the store connected when its session cannot be loaded for a while", async () => {
    const outcome = await collectShop(
      SHOP,
      async () => {
        throw new Error("Can't reach database server");
      },
      NOW,
    );

    expect(outcome).toEqual({ status: "failed", error: "Can't reach database server" });
    expect((await shopRow()).disconnectedAt).toBeNull();
  });
});

describe.skipIf(!hasTestDatabase)("runUpsellSweep", () => {
  beforeEach(resetStatistics);

  it("collects connected stores only and reports the lag", async () => {
    await prisma.shop.createMany({
      data: [
        { shop: SHOP },
        { shop: "gone.myshopify.com", disconnectedAt: new Date(), disconnectReason: "App uninstalled" },
      ],
    });
    const { factory, queries } = fakeGateway();
    const summary = await runUpsellSweep(factory);

    expect(summary).toMatchObject({ shops: 1, ok: 1, failed: 0, disconnected: 0 });
    expect(summary?.oldestWatermarkAgeMinutes).toBe(0);
    expect(queries).toHaveLength(1);
  });

  it("prunes old journal rows", async () => {
    await prisma.shop.create({ data: { shop: SHOP } });
    await prisma.upsellSyncRun.create({
      data: {
        shop: SHOP,
        startedAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
        finishedAt: new Date(),
      },
    });
    await runUpsellSweep(fakeGateway().factory);

    expect(await prisma.upsellSyncRun.count()).toBe(1);
  });
});

describe.skipIf(!hasTestDatabase)("closeInterruptedRuns", () => {
  beforeEach(resetStatistics);

  it("closes runs a dead process left open", async () => {
    await prisma.shop.create({ data: { shop: SHOP } });
    await prisma.upsellSyncRun.create({ data: { shop: SHOP } });
    await closeInterruptedRuns();

    const run = await lastRun();
    expect(run.finishedAt).not.toBeNull();
    expect(run.error).toBe("Interrupted by a restart");
  });
});
