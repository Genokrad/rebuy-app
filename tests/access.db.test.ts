import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loader as legacyOrdersLoader } from "../app/routes/api.upsell-orders";
import { loader as ordersLoader } from "../app/routes/api.upsell-stats.orders";
import {
  action as settingsAction,
  loader as settingsLoader,
} from "../app/routes/api.upsell-stats.settings";
import { loader as summaryLoader } from "../app/routes/api.upsell-stats.summary";
import { action as syncAction } from "../app/routes/api.upsell-stats.sync";
import { loader as analyticsPageLoader } from "../app/routes/app.upsell-analytics";
import { loadBundleDiscountNames } from "../app/modules/upsell-stats/upsellStore.server";
import { hasTestDatabase, prisma, resetStatistics } from "./database";

// The store the admin is open in, as authenticate.admin would report it.
const current = vi.hoisted(() => ({ shop: "" }));
vi.mock("../app/shopify.server", () => ({
  authenticate: { admin: async () => ({ session: { shop: current.shop } }) },
}));

const OWNER = "owner.myshopify.com";
const OTHER = "other.myshopify.com";
const STRANGER = "stranger.myshopify.com";

/* eslint-disable @typescript-eslint/no-explicit-any */
const legacyJson = async (path: string): Promise<any> =>
  (await legacyOrdersLoader(get(path))).json();

const get = (path: string) => ({
  request: new Request(`https://app.test${path}`),
  params: {},
  context: {},
});
const send = (path: string, method: string, body: unknown) => ({
  request: new Request(`https://app.test${path}`, { method, body: JSON.stringify(body) }),
  params: {},
  context: {},
});

async function addOrder(shop: string, id: number) {
  await prisma.upsellOrder.create({
    data: {
      shop,
      orderId: BigInt(id),
      name: `#${id}`,
      orderedAt: new Date(),
      currency: "EUR",
      shopifyUpdatedAt: new Date(),
      itemsNetTotal: "10",
      refundDiscrepancy: "0",
      lines: {
        create: [{
          lineItemId: BigInt(id * 10),
          title: "Item",
          quantity: 1,
          currentQuantity: 1,
          originalTotal: "10",
          isCartUpsell: true,
        }],
      },
    },
  });
}

describe.skipIf(!hasTestDatabase)("access between stores", () => {
  beforeEach(async () => {
    await resetStatistics();
    await prisma.shop.createMany({ data: [{ shop: OWNER }, { shop: OTHER }, { shop: STRANGER }] });
    await addOrder(OWNER, 1);
    await addOrder(OTHER, 2);
    process.env.UPSELL_STATS_ADMIN_SHOPS = ` ${OWNER.toUpperCase()} `;
  });
  afterEach(() => {
    delete process.env.UPSELL_STATS_ADMIN_SHOPS;
  });

  it("shows a store outside the list only itself", async () => {
    current.shop = STRANGER;

    const summary = await (await summaryLoader(get("/api/upsell-stats/summary"))).json();
    expect(summary.shops.map((row: { shop: string }) => row.shop)).toEqual([STRANGER]);

    const others = await ordersLoader(get(`/api/upsell-stats/orders?shop=${OTHER}`));
    expect(others.status).toBe(403);
    const own = await ordersLoader(get("/api/upsell-stats/orders"));
    expect(own.status).toBe(200);

    const page = await analyticsPageLoader(get(`/app/upsell-analytics?shop=${OTHER}`));
    expect(page.shops.map((row) => row.shop)).toEqual([STRANGER]);
    expect(page.request.shop).toBe(STRANGER);
    expect(page.initial?.orders.total).toBe(0);
  });

  it("lets a store outside the list neither change the shared list nor update another store", async () => {
    current.shop = STRANGER;

    const settings = await (await settingsLoader(get("/api/upsell-stats/settings"))).json();
    expect(settings.canEdit).toBe(false);
    const saved = await settingsAction(
      send("/api/upsell-stats/settings", "PUT", { bundleDiscountNames: ["HACKED"] }),
    );
    expect(saved.status).toBe(403);
    expect(await loadBundleDiscountNames()).not.toContain("HACKED");

    const sync = await syncAction(send("/api/upsell-stats/sync", "POST", { shop: OTHER }));
    expect(sync.status).toBe(403);
    expect(await prisma.upsellSyncRun.count()).toBe(0);
  });

  it("lets a listed store see every store and change the list", async () => {
    current.shop = OWNER;

    const summary = await (await summaryLoader(get("/api/upsell-stats/summary"))).json();
    expect(summary.shops.map((row: { shop: string }) => row.shop)).toEqual([OTHER, OWNER, STRANGER]);

    const others = await ordersLoader(get(`/api/upsell-stats/orders?shop=${OTHER}`));
    expect((await others.json()).orders.total).toBe(1);

    const saved = await settingsAction(
      send("/api/upsell-stats/settings", "PUT", { bundleDiscountNames: ["newduo"] }),
    );
    expect(await saved.json()).toEqual({ bundleDiscountNames: ["NEWDUO"], canEdit: true });
  });

  it("lets every store see every store when the variable is not set", async () => {
    delete process.env.UPSELL_STATS_ADMIN_SHOPS;
    current.shop = STRANGER;

    const others = await ordersLoader(get(`/api/upsell-stats/orders?shop=${OTHER}`));
    expect((await others.json()).orders.total).toBe(1);
    const summary = await (await summaryLoader(get("/api/upsell-stats/summary"))).json();
    expect(summary.shops).toHaveLength(3);
    const settings = await (await settingsLoader(get("/api/upsell-stats/settings"))).json();
    expect(settings.canEdit).toBe(true);
  });

  it("keeps the old orders endpoint to the store it is asked from", async () => {
    current.shop = STRANGER;
    const empty = await legacyJson(`/api/upsell-orders?shop=${OTHER}`);
    expect(empty.orders).toEqual([]);

    current.shop = OTHER;
    const own = await legacyJson("/api/upsell-orders");
    expect(own.orders.map((row: { order_id: string }) => row.order_id)).toEqual([
      "gid://shopify/Order/2",
    ]);
    expect(own.currency_breakdown).toEqual([
      { currency: "EUR", total_upsell_revenue: 10, orders_count: 1 },
    ]);
  });
});
