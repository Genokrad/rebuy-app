import { AppProvider } from "@shopify/polaris";
import en from "@shopify/polaris/locales/en.json";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { ShopReportView, SummaryView } from "../app/modules/upsell-stats/reportViews.server";
import UpsellAnalytics from "../app/routes/app.upsell-analytics";
import UpsellSummary from "../app/routes/app.upsell-summary";

// Renders the two statistics pages on the server with fixed loader data: the
// markup must come out without a network, a database or Shopify.

const filter = { from: "2026-03-01", to: "2026-03-31", kind: "all", includeCancelled: false } as const;

const shop = {
  shop: "berlin.myshopify.com",
  name: "Berlin",
  currency: "EUR",
  ianaTimezone: "Europe/Berlin",
  disconnectedAt: null,
  syncedUntil: "2026-03-31T10:00:00.000Z",
  lastRun: { startedAt: "2026-03-31T10:00:00.000Z", finishedAt: "2026-03-31T10:00:20.000Z", error: null },
  collecting: false,
};

const totals = [
  {
    shop: shop.shop,
    currency: "EUR",
    ordersCount: 2,
    revenue: 43,
    sliderRevenue: 18,
    bundleRevenue: 25,
    revenueUsd: 47.3,
    sliderRevenueUsd: 19.8,
    bundleRevenueUsd: 27.5,
    ordersWithoutRate: 0,
  },
];

const report: ShopReportView = {
  filter,
  shop,
  totals,
  sort: "orderedAt",
  descending: true,
  fxDay: "2026-03-31",
  orders: {
    page: 1,
    pageSize: 25,
    total: 1,
    orders: [
      {
        orderId: "gid://shopify/Order/1",
        name: "#1001",
        orderedAt: "2026-03-10T12:00:00.000Z",
        cancelledAt: null,
        currency: "EUR",
        revenue: 43,
        revenueUsd: 47.3,
        refundedTotal: 0,
      hasSlider: true,
        bundleDiscounts: ["ARTDUO"],
        lines: [
          {
            lineItemId: "gid://shopify/LineItem/11",
            title: "Slider cushion",
            sku: null,
            variantId: null,
            quantity: 2,
            currentQuantity: 1,
            originalTotal: 40,
            discountTotal: 4,
            netRevenue: 18,
            isCartUpsell: true,
            bundleDiscounts: [],
            discountNames: [],
          },
          {
            lineItemId: "gid://shopify/LineItem/12",
            title: "Art set",
            sku: null,
            variantId: null,
            quantity: 1,
            currentQuantity: 1,
            originalTotal: 30,
            discountTotal: 5,
            netRevenue: 25,
            isCartUpsell: false,
            bundleDiscounts: ["ARTDUO"],
            discountNames: ["ARTDUO"],
          },
        ],
      },
    ],
  },
};

const summary: SummaryView = {
  filter,
  fxDay: "2026-03-31",
  shops: [
    { ...shop, totals },
    {
      ...shop,
      shop: "warsaw.myshopify.com",
      name: null,
      syncedUntil: null,
      lastRun: null,
      totals: [],
    },
  ],
};

function render(Page: ComponentType, loaderData: unknown): string {
  const router = createMemoryRouter([{ id: "page", path: "/", element: <Page /> }], {
    hydrationData: { loaderData: { page: loaderData } },
  });
  const html = renderToString(
    <AppProvider i18n={en}>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </AppProvider>,
  );
  // React separates adjacent text nodes with empty comments.
  return html.replace(/<!-- -->/g, "");
}

describe("statistics pages", () => {
  it("renders one store's report", () => {
    const html = render(UpsellAnalytics, {
      request: { shop: shop.shop, filter, page: 1, sort: "orderedAt", descending: true },
      initial: report,
      shops: [{ shop: shop.shop, name: shop.name }],
    });
    expect(html).toContain("#1001");
    expect(html).toContain("Slider cushion");
    expect(html).toContain("€43.00");
    expect(html).toContain("1 of 2 refunded");
    expect(html).toContain("ARTDUO");
    expect(html).toContain("Page 1 of 1");
  });

  it("renders the all-stores table with USD totals", () => {
    const html = render(UpsellSummary, { filter, initial: summary });
    expect(html).toContain("Berlin");
    // A store without a name shows its domain without the suffix.
    expect(html).toContain(">warsaw<");
    expect(html).toContain("$47.30");
    expect(html).toContain("First load pending");
    expect(html).toContain("All stores");
  });
});
