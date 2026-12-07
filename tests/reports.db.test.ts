import { beforeEach, describe, expect, it } from "vitest";

import type { ReportFilter } from "../app/modules/upsell-stats/reports.server";
import {
  loadOrdersPage,
  loadShopStatuses,
  loadTotals,
} from "../app/modules/upsell-stats/reports.server";
import { replaceBundleDiscountNames } from "../app/modules/upsell-stats/upsellStore.server";
import { hasTestDatabase, prisma, resetStatistics } from "./database";

const BERLIN = "berlin.myshopify.com";
const WARSAW = "warsaw.myshopify.com";

const FILTER: ReportFilter = {
  from: "2026-03-01",
  to: "2026-03-31",
  kind: "all",
  includeCancelled: false,
};

type LineInput = {
  id: number;
  original: string;
  discount?: string;
  quantity?: number;
  currentQuantity?: number;
  slider?: boolean;
  bundles?: string[];
};

async function addOrder(
  shop: string,
  id: number,
  orderedAt: string,
  lines: LineInput[],
  extra: {
    cancelledAt?: string;
    currency?: string;
    itemsNetTotal?: string;
    refundDiscrepancy?: string;
  } = {},
) {
  const orderId = `gid://shopify/Order/${id}`;
  await prisma.upsellOrder.create({
    data: {
      shop,
      orderId,
      name: `#${id}`,
      orderedAt: new Date(orderedAt),
      cancelledAt: extra.cancelledAt ? new Date(extra.cancelledAt) : null,
      currency: extra.currency ?? (shop === BERLIN ? "EUR" : "PLN"),
      shopifyUpdatedAt: new Date(orderedAt),
      itemsNetTotal: extra.itemsNetTotal ?? "0",
      refundDiscrepancy: extra.refundDiscrepancy ?? "0",
      lines: {
        create: lines.map((line) => ({
          lineItemId: `gid://shopify/LineItem/${line.id}`,
          title: `Item ${line.id}`,
          quantity: line.quantity ?? 1,
          currentQuantity: line.currentQuantity ?? line.quantity ?? 1,
          originalTotal: line.original,
          isCartUpsell: line.slider ?? !(line.bundles && line.bundles.length > 0),
          // The whole discount on the first name; a line without names gets
          // its discount as a store-wide sale code.
          discounts: {
            create: (line.bundles ?? (line.discount ? ["SALE"] : [])).map((name, index) => ({
              name,
              amount: index === 0 ? (line.discount ?? "0") : "0",
            })),
          },
        })),
      },
    },
  });
}

async function addRate(day: string, currency: string, rate: string) {
  await prisma.fxRate.create({
    data: { day: new Date(`${day}T00:00:00Z`), currency, rate, provider: "test" },
  });
}

describe.skipIf(!hasTestDatabase)("reports", () => {
  beforeEach(async () => {
    await resetStatistics();
    await prisma.shop.createMany({
      data: [
        { shop: BERLIN, name: "Berlin", currency: "EUR", ianaTimezone: "Europe/Berlin" },
        { shop: WARSAW, name: "Warsaw", currency: "PLN", ianaTimezone: "Europe/Warsaw" },
      ],
    });
    for (const [currency, rate] of [["EUR", "1"], ["USD", "1.10"], ["PLN", "4.40"]]) {
      await addRate("2026-03-01", currency, rate);
    }
    await addRate("2026-03-20", "USD", "1.20");
  });

  it("nets discounts and refunded quantity, and splits slider and bundle", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [
      // 2 × 20 − 4 discount = 36; one of two refunded → 18.
      { id: 11, original: "40.00", discount: "4.00", quantity: 2, currentQuantity: 1 },
      // Bundle line, nothing refunded: 30 − 5 = 25.
      { id: 12, original: "30.00", discount: "5.00", bundles: ["ARTDUO"] },
    ]);
    const [totals] = await loadTotals(FILTER);
    expect(totals).toMatchObject({
      shop: BERLIN,
      currency: "EUR",
      ordersCount: 1,
      revenue: 43,
      sliderRevenue: 18,
      bundleRevenue: 25,
      // EUR → USD at 1.10.
      revenueUsd: 47.3,
      ordersWithoutRate: 0,
    });
  });

  it("counts a line that is both slider and bundle once in the total", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [
      { id: 11, original: "10.00", slider: true, bundles: ["ARTDUO"] },
    ]);
    const [all] = await loadTotals(FILTER);
    expect(all).toMatchObject({ revenue: 10, sliderRevenue: 10, bundleRevenue: 10 });
    const [slider] = await loadTotals({ ...FILTER, kind: "slider" });
    expect(slider.revenue).toBe(10);
  });

  it("filters lines by kind, dropping orders with no line of that kind", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [
      { id: 11, original: "10.00" },
      { id: 12, original: "30.00", bundles: ["ARTDUO"] },
    ]);
    await addOrder(BERLIN, 2, "2026-03-11T12:00:00Z", [{ id: 21, original: "7.00" }]);

    const [bundle] = await loadTotals({ ...FILTER, kind: "bundle" });
    expect(bundle).toMatchObject({ ordersCount: 1, revenue: 30 });
    const page = await loadOrdersPage(BERLIN, { ...FILTER, kind: "bundle" }, {
      page: 1, sort: "orderedAt", descending: true,
    });
    expect(page.total).toBe(1);
    expect(page.orders[0].lines.map((line) => line.title)).toEqual(["Item 12"]);
    expect(page.orders[0].revenue).toBe(30);
  });

  it("takes day boundaries in the store's timezone", async () => {
    // 23:30 UTC on Feb 28 is already March 1 in Berlin (UTC+1).
    await addOrder(BERLIN, 1, "2026-02-28T23:30:00Z", [{ id: 11, original: "10.00" }]);
    // 23:30 UTC on Mar 31 is April 1 in Berlin (UTC+2 in summer time).
    await addOrder(BERLIN, 2, "2026-03-31T23:30:00Z", [{ id: 21, original: "99.00" }]);
    const [totals] = await loadTotals(FILTER);
    expect(totals).toMatchObject({ ordersCount: 1, revenue: 10 });
  });

  it("leaves cancelled orders out unless asked", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [{ id: 11, original: "10.00" }]);
    await addOrder(BERLIN, 2, "2026-03-11T12:00:00Z", [{ id: 21, original: "5.00" }], {
      cancelledAt: "2026-03-12T00:00:00Z",
    });
    expect((await loadTotals(FILTER))[0].revenue).toBe(10);
    expect((await loadTotals({ ...FILTER, includeCancelled: true }))[0].revenue).toBe(15);
  });

  it("converts each order at the rate of its own day", async () => {
    await addOrder(WARSAW, 1, "2026-03-10T12:00:00Z", [{ id: 11, original: "44.00" }]);
    await addOrder(WARSAW, 2, "2026-03-25T12:00:00Z", [{ id: 21, original: "44.00" }]);
    const page = await loadOrdersPage(WARSAW, FILTER, {
      page: 1, sort: "orderedAt", descending: false,
    });
    // 44 PLN = 10 EUR; USD at 1.10 before Mar 20 and 1.20 from it.
    expect(page.orders.map((order) => order.revenueUsd)).toEqual([11, 12]);
    const [totals] = await loadTotals(FILTER, WARSAW);
    expect(totals).toMatchObject({ revenue: 88, revenueUsd: 23, currency: "PLN" });
  });

  it("reports orders without a rate instead of inventing a USD figure", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [{ id: 11, original: "10.00" }], {
      currency: "ISK",
    });
    await addOrder(BERLIN, 2, "2026-03-10T12:00:00Z", [{ id: 21, original: "10.00" }]);
    const totals = await loadTotals(FILTER);
    expect(totals).toMatchObject([
      { currency: "EUR", revenueUsd: 11, ordersWithoutRate: 0 },
      { currency: "ISK", revenue: 10, revenueUsd: 0, ordersWithoutRate: 1 },
    ]);
    const page = await loadOrdersPage(BERLIN, FILTER, { page: 1, sort: "orderedAt", descending: true });
    expect(page.orders.find((order) => order.currency === "ISK")?.revenueUsd).toBeNull();
  });

  it("keeps stores apart and the per-store totals equal to the orders", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [{ id: 11, original: "10.00" }]);
    await addOrder(BERLIN, 2, "2026-03-11T12:00:00Z", [{ id: 21, original: "20.50" }]);
    await addOrder(WARSAW, 1, "2026-03-10T12:00:00Z", [{ id: 11, original: "44.00" }]);

    const all = await loadTotals(FILTER);
    expect(all.map((row) => [row.shop, row.revenue])).toEqual([
      [BERLIN, 30.5],
      [WARSAW, 44],
    ]);
    const page = await loadOrdersPage(BERLIN, FILTER, { page: 1, sort: "revenue", descending: true });
    expect(page.orders.map((order) => order.name)).toEqual(["#2", "#1"]);
    const sum = page.orders.reduce((total, order) => total + order.revenue, 0);
    expect(sum).toBe((await loadTotals(FILTER, BERLIN))[0].revenue);
  });

  it("narrows bundle lines to the asked discounts, in orders and totals alike", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [
      { id: 11, original: "10.00" },
      { id: 12, original: "30.00", bundles: ["ARTDUO"] },
      { id: 13, original: "50.00", bundles: ["GYMDUO"] },
    ]);
    await addOrder(BERLIN, 2, "2026-03-11T12:00:00Z", [
      { id: 21, original: "70.00", bundles: ["GYMDUO"] },
    ]);
    const filter = { ...FILTER, onlyBundleDiscounts: ["ARTDUO"] };

    const page = await loadOrdersPage(BERLIN, filter, { page: 1, sort: "orderedAt", descending: false });
    expect(page.total).toBe(1);
    expect(page.orders[0].revenue).toBe(40);
    expect(page.orders[0].lines.map((line) => line.lineItemId)).toEqual([
      "gid://shopify/LineItem/11",
      "gid://shopify/LineItem/12",
    ]);
    const [totals] = await loadTotals(filter, BERLIN);
    expect(totals).toMatchObject({ ordersCount: 1, revenue: 40, sliderRevenue: 10, bundleRevenue: 30 });
  });

  it("applies the bundle list of the moment the report is read", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [
      // Stored because it has a discount; not on the list yet.
      { id: 11, original: "30.00", discount: "5.00", slider: false, bundles: ["SPRINGDUO"] },
      { id: 12, original: "10.00" },
    ]);
    await addOrder(BERLIN, 2, "2026-03-11T12:00:00Z", [
      { id: 21, original: "50.00", discount: "10.00", slider: false },
    ]);
    expect(await loadTotals(FILTER, BERLIN)).toMatchObject([
      { ordersCount: 1, revenue: 10, sliderRevenue: 10, bundleRevenue: 0 },
    ]);

    await replaceBundleDiscountNames(["ARTDUO", "SPRINGDUO"]);
    expect(await loadTotals(FILTER, BERLIN)).toMatchObject([
      { ordersCount: 1, revenue: 35, sliderRevenue: 10, bundleRevenue: 25 },
    ]);
    const page = await loadOrdersPage(BERLIN, FILTER, { page: 1, sort: "orderedAt", descending: false });
    expect(page.total).toBe(1);
    expect(page.orders[0].lines[0]).toMatchObject({
      bundleDiscounts: ["SPRINGDUO"],
      discountNames: ["SPRINGDUO"],
      discountTotal: 5,
      netRevenue: 25,
    });

    await replaceBundleDiscountNames(["ARTDUO"]);
    expect((await loadTotals(FILTER, BERLIN))[0]).toMatchObject({ revenue: 10, bundleRevenue: 0 });
  });

  it("subtracts money refunded without items in proportion to the line's share", async () => {
    // Items worth 100, the slider line 20 of them; 10 refunded as money alone.
    await addOrder(
      BERLIN, 1, "2026-03-10T12:00:00Z",
      [{ id: 11, original: "20.00" }],
      { itemsNetTotal: "100.00", refundDiscrepancy: "-10.00" },
    );
    // A discrepancy in the merchant's favour adds nothing.
    await addOrder(
      BERLIN, 2, "2026-03-11T12:00:00Z",
      [{ id: 21, original: "30.00" }],
      { itemsNetTotal: "60.00", refundDiscrepancy: "6.00" },
    );
    // More refunded than the items are worth: never below zero.
    await addOrder(
      BERLIN, 3, "2026-03-12T12:00:00Z",
      [{ id: 31, original: "5.00" }],
      { itemsNetTotal: "5.00", refundDiscrepancy: "-9.00" },
    );
    // Everything returned: nothing left to take a share from.
    await addOrder(
      BERLIN, 4, "2026-03-13T12:00:00Z",
      [{ id: 41, original: "15.00", quantity: 1, currentQuantity: 0 }],
      { itemsNetTotal: "0.00", refundDiscrepancy: "-3.00" },
    );

    const page = await loadOrdersPage(BERLIN, FILTER, { page: 1, sort: "orderedAt", descending: false });
    expect(page.orders.map((order) => order.revenue)).toEqual([18, 30, 0, 0]);
    expect(page.orders[0].lines[0].netRevenue).toBe(18);
    expect((await loadTotals(FILTER, BERLIN))[0]).toMatchObject({ revenue: 48, sliderRevenue: 48 });
  });

  it("shows the money refunded on an order without subtracting it", async () => {
    await addOrder(BERLIN, 1, "2026-03-10T12:00:00Z", [{ id: 11, original: "40.00" }]);
    await prisma.upsellRefund.createMany({
      data: [5, 2.5].map((total, index) => ({
        shop: BERLIN,
        orderId: "gid://shopify/Order/1",
        refundId: `gid://shopify/Refund/${index}`,
        refundedAt: new Date("2026-03-12T12:00:00Z"),
        totalRefunded: total,
      })),
    });
    const page = await loadOrdersPage(BERLIN, FILTER, { page: 1, sort: "orderedAt", descending: false });
    expect(page.orders[0]).toMatchObject({ revenue: 40, refundedTotal: 7.5 });
  });

  it("pages and reports the total, also past the last page", async () => {
    for (let id = 1; id <= 5; id += 1) {
      await addOrder(BERLIN, id, `2026-03-0${id}T12:00:00Z`, [{ id: id * 10, original: `${id}.00` }]);
    }
    const options = { sort: "orderedAt", descending: false, pageSize: 2 } as const;
    const second = await loadOrdersPage(BERLIN, FILTER, { ...options, page: 2 });
    expect(second.total).toBe(5);
    expect(second.orders.map((order) => order.name)).toEqual(["#3", "#4"]);
    const beyond = await loadOrdersPage(BERLIN, FILTER, { ...options, page: 9 });
    expect(beyond).toMatchObject({ total: 5, orders: [] });
  });

  it("shows each store with its latest collector run", async () => {
    await prisma.shop.update({
      where: { shop: BERLIN },
      data: { upsellSyncedUntil: new Date("2026-03-10T12:00:00Z") },
    });
    await prisma.upsellSyncRun.createMany({
      data: [
        { shop: BERLIN, startedAt: new Date("2026-03-10T11:00:00Z"), finishedAt: new Date("2026-03-10T11:01:00Z") },
        { shop: BERLIN, startedAt: new Date("2026-03-10T12:00:00Z"), finishedAt: new Date("2026-03-10T12:01:00Z"), error: "boom" },
      ],
    });
    const statuses = await loadShopStatuses();
    expect(statuses.map((status) => status.shop)).toEqual([BERLIN, WARSAW]);
    expect(statuses[0]).toMatchObject({
      name: "Berlin",
      syncedUntil: "2026-03-10T12:00:00.000Z",
      lastRun: { startedAt: "2026-03-10T12:00:00.000Z", error: "boom" },
    });
    expect(statuses[1].lastRun).toBeNull();
  });
});
