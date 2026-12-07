import type { LoaderFunctionArgs } from "@remix-run/node";
import { Link as RemixLink, useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  ButtonGroup,
  Button,
  Card,
  EmptyState,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Page,
  Select,
  Text,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { useMemo, useState } from "react";

import { seesAllStores } from "../modules/upsell-stats/access.server";
import { BundleDiscountSettings } from "../modules/upsell-stats/components/BundleDiscountSettings";
import { ReportFilters } from "../modules/upsell-stats/components/ReportFilters";
import { SyncStatus } from "../modules/upsell-stats/components/SyncStatus";
import {
  formatDateTime,
  formatMoney,
  shopLabel,
} from "../modules/upsell-stats/components/format";
import type { OrdersRequest } from "../modules/upsell-stats/queries/keys";
import { useShopReportQuery } from "../modules/upsell-stats/queries/useShopReportQuery";
import { useSyncMutation } from "../modules/upsell-stats/queries/useSyncMutation";
import type {
  OrderSort,
  ReportLine,
  ReportOrder,
  ShopCurrencyTotals,
} from "../modules/upsell-stats/reports.server";
import { loadShopStatuses } from "../modules/upsell-stats/reports.server";
import {
  buildShopReport,
  parseFilter,
  parseOrdersOptions,
} from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

// First paint comes from here; every later change of store, dates, sorting or
// page goes through /api/upsell-stats/orders (TanStack Query). Both read the
// database only — Shopify is asked by the background collector.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const params = new URL(request.url).searchParams;
  // The store picker lists what this store may see (access.server.ts).
  const shops = (await loadShopStatuses()).filter(
    (row) => row.shop === session.shop || seesAllStores(session.shop),
  );
  const requested = params.get("shop");
  const shop =
    requested && shops.some((row) => row.shop === requested) ? requested : session.shop;

  // A hand-edited URL with a bad filter falls back to the defaults.
  let filter = parseFilter(new URLSearchParams());
  try {
    filter = parseFilter(params);
  } catch {
    // keep the defaults
  }
  const options = parseOrdersOptions(new URLSearchParams());
  const initial = await buildShopReport(shop, filter, options);

  return {
    request: { shop, filter, ...options } satisfies OrdersRequest,
    initial,
    shops: shops.map((row) => ({ shop: row.shop, name: row.name })),
  };
};

type CurrencyMode = "shop" | "usd";

const SORT_BY_COLUMN: Array<OrderSort | null> = ["orderedAt", null, null, "revenue"];

function sumBy(rows: ShopCurrencyTotals[], pick: (row: ShopCurrencyTotals) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

// One figure of the cards: a single USD amount, or one amount per currency
// the store sold in (one, unless the store changed its currency).
function figure(
  rows: ShopCurrencyTotals[],
  mode: CurrencyMode,
  shopAmount: (row: ShopCurrencyTotals) => number,
  usdAmount: (row: ShopCurrencyTotals) => number,
): string {
  if (mode === "usd") return formatMoney(sumBy(rows, usdAmount), "USD");
  if (rows.length === 0) return "0.00";
  return rows.map((row) => formatMoney(shopAmount(row), row.currency)).join(" + ");
}

function StatCard({ title, value, hint }: { title: string; value: string; hint?: string }) {
  return (
    <Card>
      <BlockStack gap="100">
        <Text as="h3" variant="headingSm" tone="subdued">
          {title}
        </Text>
        <Text as="p" variant="headingLg">
          {value}
        </Text>
        {hint && (
          <Text as="p" variant="bodySm" tone="subdued">
            {hint}
          </Text>
        )}
      </BlockStack>
    </Card>
  );
}

function LineSummary({ line, currency }: { line: ReportLine; currency: string }) {
  const refunded = line.quantity - line.currentQuantity;
  return (
    <InlineStack gap="150" blockAlign="center" wrap>
      {line.isCartUpsell && <Badge tone="info">Slider</Badge>}
      {line.bundleDiscounts.map((name) => (
        <Badge key={name} tone="success">
          {name}
        </Badge>
      ))}
      <Text as="span">
        {line.title} × {line.quantity}: {formatMoney(line.netRevenue, currency)}
      </Text>
      {line.discountTotal > 0 && (
        <Text as="span" tone="subdued">
          (−{formatMoney(line.discountTotal, currency)} discount)
        </Text>
      )}
      {refunded > 0 && (
        <Text as="span" tone="subdued">
          ({refunded} of {line.quantity} refunded)
        </Text>
      )}
    </InlineStack>
  );
}

function orderRevenue(order: ReportOrder, mode: CurrencyMode): string {
  if (mode === "shop") return formatMoney(order.revenue, order.currency);
  return order.revenueUsd === null ? "no rate" : formatMoney(order.revenueUsd, "USD");
}

export default function UpsellAnalytics() {
  const loaderData = useLoaderData<typeof loader>();
  const [request, setRequest] = useState<OrdersRequest>(loaderData.request);
  const [mode, setMode] = useState<CurrencyMode>("shop");

  const isInitialRequest = request === loaderData.request;
  const report = useShopReportQuery(
    request,
    isInitialRequest ? (loaderData.initial ?? undefined) : undefined,
  );
  const sync = useSyncMutation();

  const shopOptions = useMemo(
    () => loaderData.shops.map((shop) => ({ label: shopLabel(shop), value: shop.shop })),
    [loaderData.shops],
  );

  const data = report.data;
  const update = (patch: Partial<OrdersRequest>) =>
    // Any change of what is shown starts again from the first page.
    setRequest((current) => ({ ...current, page: 1, ...patch }));

  if (!data) {
    return (
      <Page>
        <TitleBar title="Upsell Analytics" />
        <Banner tone={report.error ? "critical" : "info"}>
          <p>{report.error ? report.error.message : "Loading…"}</p>
        </Banner>
      </Page>
    );
  }

  const { totals, orders, shop } = data;
  const ordersCount = sumBy(totals, (row) => row.ordersCount);
  const withoutRate = sumBy(totals, (row) => row.ordersWithoutRate);
  const pageCount = Math.max(1, Math.ceil(orders.total / orders.pageSize));
  const sortColumnIndex = SORT_BY_COLUMN.indexOf(request.sort);

  return (
    <Page fullWidth>
      <TitleBar title="Upsell Analytics" />
      <Layout>
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <ReportFilters
                filter={request.filter}
                onChange={(filter) => update({ filter })}
              >
                <Select
                  label="Store"
                  options={shopOptions}
                  value={request.shop}
                  onChange={(value) => update({ shop: value })}
                />
              </ReportFilters>
              <InlineStack gap="400" align="space-between" blockAlign="center" wrap>
                <ButtonGroup variant="segmented">
                  <Button pressed={mode === "shop"} onClick={() => setMode("shop")}>
                    Store currency
                  </Button>
                  <Button pressed={mode === "usd"} onClick={() => setMode("usd")}>
                    USD
                  </Button>
                </ButtonGroup>
                <RemixLink to="/app/upsell-summary">All stores in USD →</RemixLink>
              </InlineStack>
              <SyncStatus
                shop={shop}
                onUpdate={() => sync.mutate(shop.shop)}
                isStarting={sync.isPending}
              />
              <Text as="p" tone="subdued" variant="bodySm">
                Counts line items added by the cart slider and line items with a bundle
                discount. Revenue is net of every discount on the line and of refunded
                quantity; money refunded without returning items is subtracted in
                proportion to the item's share of the order. "Order refunds" is all
                money refunded on the order, for reference. Days are in the store's timezone
                {shop.ianaTimezone ? ` (${shop.ianaTimezone})` : ""}.
                {mode === "usd"
                  ? ` USD at the exchange rate of each order's day${data.fxDay ? ` (rates up to ${data.fxDay})` : ""}.`
                  : ""}
              </Text>
            </BlockStack>
          </Card>
        </Layout.Section>

        {(report.error || sync.error) && (
          <Layout.Section>
            <Banner tone="critical" title="Something went wrong">
              <p>{(report.error ?? sync.error)?.message}</p>
            </Banner>
          </Layout.Section>
        )}

        {mode === "usd" && withoutRate > 0 && (
          <Layout.Section>
            <Banner tone="warning">
              <p>
                {withoutRate} {withoutRate === 1 ? "order has" : "orders have"} no exchange
                rate for their currency and day and are left out of the USD figures.
              </p>
            </Banner>
          </Layout.Section>
        )}

        <Layout.Section>
          <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
            <StatCard
              title={request.filter.kind === "all" ? "Total: slider + bundles" : "Total"}
              value={figure(totals, mode, (row) => row.revenue, (row) => row.revenueUsd)}
              hint={
                request.filter.kind === "all"
                  ? "An item that is both is counted once"
                  : undefined
              }
            />
            <StatCard title="Orders" value={String(ordersCount)} />
            <StatCard
              title="Cart slider"
              value={figure(totals, mode, (row) => row.sliderRevenue, (row) => row.sliderRevenueUsd)}
            />
            <StatCard
              title="Bundle discounts"
              value={figure(totals, mode, (row) => row.bundleRevenue, (row) => row.bundleRevenueUsd)}
            />
          </InlineGrid>
        </Layout.Section>

        <Layout.Section>
          <Card padding="0">
            <IndexTable
              resourceName={{ singular: "order", plural: "orders" }}
              itemCount={orders.orders.length}
              selectable={false}
              loading={report.isFetching}
              headings={[
                { title: "Date" },
                { title: "Order" },
                { title: "Counted items" },
                { title: mode === "usd" ? "Revenue, USD" : "Revenue", alignment: "end" },
              ]}
              sortable={SORT_BY_COLUMN.map((sort) => sort !== null)}
              sortColumnIndex={sortColumnIndex}
              sortDirection={request.descending ? "descending" : "ascending"}
              defaultSortDirection="descending"
              onSort={(index, direction) => {
                const sort = SORT_BY_COLUMN[index];
                if (sort) update({ sort, descending: direction === "descending" });
              }}
              emptyState={
                <EmptyState
                  heading="No cart sales in this range"
                  image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
                >
                  <p>
                    No order from {request.filter.from} to {request.filter.to} has a cart
                    slider item or a bundle discount.
                  </p>
                </EmptyState>
              }
              pagination={{
                hasPrevious: orders.page > 1,
                hasNext: orders.page < pageCount,
                onPrevious: () => setRequest((current) => ({ ...current, page: current.page - 1 })),
                onNext: () => setRequest((current) => ({ ...current, page: current.page + 1 })),
                label: `Page ${orders.page} of ${pageCount} · ${orders.total} orders`,
              }}
            >
              {orders.orders.map((order, index) => (
                <IndexTable.Row id={order.orderId} key={order.orderId} position={index}>
                  <IndexTable.Cell>
                    {formatDateTime(order.orderedAt, shop.ianaTimezone)}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <InlineStack gap="150" blockAlign="center" wrap={false}>
                      <Text as="span" fontWeight="semibold">
                        {order.name}
                      </Text>
                      {order.cancelledAt && <Badge tone="critical">Cancelled</Badge>}
                    </InlineStack>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <BlockStack gap="100">
                      {order.lines.map((line) => (
                        <LineSummary key={line.lineItemId} line={line} currency={order.currency} />
                      ))}
                    </BlockStack>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <BlockStack gap="050" inlineAlign="end">
                      <Text as="span" alignment="end" numeric>
                        {orderRevenue(order, mode)}
                      </Text>
                      {order.refundedTotal > 0 && (
                        <Text as="span" alignment="end" tone="subdued" variant="bodySm">
                          order refunds: {formatMoney(order.refundedTotal, order.currency)}
                        </Text>
                      )}
                    </BlockStack>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          </Card>
        </Layout.Section>

        <Layout.Section>
          <BundleDiscountSettings />
        </Layout.Section>
      </Layout>
    </Page>
  );
}
