import type { LoaderFunctionArgs } from "@remix-run/node";
import { Link as RemixLink, useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Card,
  DataTable,
  InlineStack,
  Layout,
  Page,
  Spinner,
  Text,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { useState } from "react";

import { seesAllStores } from "../modules/upsell-stats/access.server";
import { ReportFilters } from "../modules/upsell-stats/components/ReportFilters";
import {
  formatDateTime,
  formatMoney,
  shopLabel,
} from "../modules/upsell-stats/components/format";
import { filterParams } from "../modules/upsell-stats/queries/keys";
import { useSummaryQuery } from "../modules/upsell-stats/queries/useSummaryQuery";
import type { ReportFilter } from "../modules/upsell-stats/reports.server";
import type { SummaryView } from "../modules/upsell-stats/reportViews.server";
import { buildSummary, parseFilter } from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const filter = parseFilter(new URLSearchParams());
  // A store that may not see the others gets the table with itself alone.
  const onlyShop = seesAllStores(session.shop) ? null : session.shop;
  return { filter, initial: await buildSummary(filter, onlyShop) };
};

type ShopRow = SummaryView["shops"][number];

type RowFigures = {
  shop: ShopRow;
  ordersCount: number;
  ordersWithoutRate: number;
  revenueUsd: number;
  sliderUsd: number;
  bundleUsd: number;
  // In the store's own currency; several amounts if it changed currency.
  revenueOwn: string;
};

function toFigures(shop: ShopRow): RowFigures {
  const sum = (pick: (row: ShopRow["totals"][number]) => number) =>
    shop.totals.reduce((total, row) => total + pick(row), 0);
  return {
    shop,
    ordersCount: sum((row) => row.ordersCount),
    ordersWithoutRate: sum((row) => row.ordersWithoutRate),
    revenueUsd: sum((row) => row.revenueUsd),
    sliderUsd: sum((row) => row.sliderRevenueUsd),
    bundleUsd: sum((row) => row.bundleRevenueUsd),
    revenueOwn:
      shop.totals.length === 0
        ? "—"
        : shop.totals.map((row) => formatMoney(row.revenue, row.currency)).join(" + "),
  };
}

function updatedCell(shop: ShopRow) {
  if (shop.disconnectedAt) return <Badge tone="critical">Disconnected</Badge>;
  if (shop.collecting) {
    return (
      <InlineStack gap="150" blockAlign="center" wrap={false}>
        <Spinner size="small" accessibilityLabel="Updating" />
        <Text as="span">Updating…</Text>
      </InlineStack>
    );
  }
  if (!shop.syncedUntil) return <Badge tone="attention">First load pending</Badge>;
  return (
    <InlineStack gap="150" blockAlign="center" wrap={false}>
      <Text as="span">{formatDateTime(shop.syncedUntil)}</Text>
      {shop.lastRun?.error && <Badge tone="warning">Last update failed</Badge>}
    </InlineStack>
  );
}

// Column index → the number it sorts by (null: not sortable).
const SORT_VALUES: Array<((row: RowFigures) => number) | null> = [
  null,
  (row) => row.ordersCount,
  null,
  (row) => row.revenueUsd,
  (row) => row.sliderUsd,
  (row) => row.bundleUsd,
  null,
];

export default function UpsellSummary() {
  const loaderData = useLoaderData<typeof loader>();
  const [filter, setFilter] = useState<ReportFilter>(loaderData.filter);
  const [sort, setSort] = useState<{ column: number; descending: boolean }>({
    column: 3,
    descending: true,
  });

  const summary = useSummaryQuery(
    filter,
    filter === loaderData.filter ? loaderData.initial : undefined,
  );
  const data = summary.data;

  if (!data) {
    return (
      <Page>
        <TitleBar title="Upsell Analytics: all stores" />
        <Banner tone={summary.error ? "critical" : "info"}>
          <p>{summary.error ? summary.error.message : "Loading…"}</p>
        </Banner>
      </Page>
    );
  }

  const rows = data.shops.map(toFigures);
  const sortValue = SORT_VALUES[sort.column];
  if (sortValue) {
    rows.sort((a, b) => (sortValue(a) - sortValue(b)) * (sort.descending ? -1 : 1));
  }

  const total = (pick: (row: RowFigures) => number) =>
    rows.reduce((sum, row) => sum + pick(row), 0);
  const withoutRate = total((row) => row.ordersWithoutRate);
  const usd = (amount: number) => formatMoney(amount, "USD");

  return (
    <Page fullWidth>
      <TitleBar title="Upsell Analytics: all stores" />
      <Layout>
        <Layout.Section>
          <Card>
            <BlockStack gap="300">
              <ReportFilters filter={filter} onChange={setFilter} />
              <Text as="p" tone="subdued" variant="bodySm">
                Line items added by the cart slider and line items with a bundle discount,
                net of discounts and refunded quantity. Days are in each store's own
                timezone. USD at the exchange rate of each order's day
                {data.fxDay ? ` (rates up to ${data.fxDay})` : " (no rates loaded yet)"}. A
                line that is both a slider add and a bundle is in both columns and once in
                the revenue.
              </Text>
            </BlockStack>
          </Card>
        </Layout.Section>

        {summary.error && (
          <Layout.Section>
            <Banner tone="critical" title="Could not refresh the figures">
              <p>{summary.error.message}</p>
            </Banner>
          </Layout.Section>
        )}

        {withoutRate > 0 && (
          <Layout.Section>
            <Banner tone="warning">
              <p>
                {withoutRate} {withoutRate === 1 ? "order has" : "orders have"} no exchange
                rate for their currency and day and are left out of the USD columns.
              </p>
            </Banner>
          </Layout.Section>
        )}

        <Layout.Section>
          <Card padding="0">
            <DataTable
              columnContentTypes={[
                "text",
                "numeric",
                "numeric",
                "numeric",
                "numeric",
                "numeric",
                "text",
              ]}
              headings={[
                "Store",
                "Orders",
                "Total, store currency",
                "Total (slider + bundles), USD",
                "Cart slider, USD",
                "Bundles, USD",
                "Data up to",
              ]}
              rows={rows.map((row) => [
                <RemixLink
                  key={row.shop.shop}
                  to={`/app/upsell-analytics?${new URLSearchParams({
                    shop: row.shop.shop,
                    ...Object.fromEntries(filterParams(filter)),
                  })}`}
                >
                  {shopLabel(row.shop)}
                </RemixLink>,
                row.ordersCount,
                row.revenueOwn,
                usd(row.revenueUsd),
                usd(row.sliderUsd),
                usd(row.bundleUsd),
                updatedCell(row.shop),
              ])}
              totals={[
                "",
                total((row) => row.ordersCount),
                "",
                usd(total((row) => row.revenueUsd)),
                usd(total((row) => row.sliderUsd)),
                usd(total((row) => row.bundleUsd)),
                "",
              ]}
              totalsName={{ singular: "All stores", plural: "All stores" }}
              showTotalsInFooter
              sortable={SORT_VALUES.map((value) => value !== null)}
              defaultSortDirection="descending"
              initialSortColumnIndex={3}
              onSort={(column, direction) =>
                setSort({ column, descending: direction === "descending" })
              }
            />
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
