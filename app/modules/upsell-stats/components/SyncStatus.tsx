import { Banner, Button, InlineStack, Spinner, Text } from "@shopify/polaris";

import type { ShopStatusView } from "../reportViews.server";
import { formatDateTime, shopLabel } from "./format";

type Props = {
  shop: ShopStatusView;
  onUpdate: () => void;
  isStarting: boolean;
};

// Where a store's figures come from and how fresh they are.
export function SyncStatus({ shop, onUpdate, isStarting }: Props) {
  if (shop.disconnectedAt) {
    return (
      <Banner tone="critical" title={`${shopLabel(shop)} is disconnected`}>
        <p>
          Orders are no longer collected for this store. The figures below end on{" "}
          {formatDateTime(shop.disconnectedAt)}. Open the app in that store's admin to
          reconnect it.
        </p>
      </Banner>
    );
  }

  const updateButton = (
    <Button onClick={onUpdate} loading={isStarting} disabled={shop.collecting}>
      Update now
    </Button>
  );

  if (!shop.syncedUntil) {
    return (
      <Banner tone="info" title="First load of this store's orders">
        <InlineStack gap="300" blockAlign="center">
          {shop.collecting && <Spinner size="small" accessibilityLabel="Loading orders" />}
          <Text as="span">
            {shop.collecting
              ? "Loading the last 60 days of orders from Shopify. The figures below fill in when it finishes."
              : shop.lastRun?.error
                ? `The last attempt failed: ${shop.lastRun.error}. It is retried every hour.`
                : "The last 60 days of orders load on the next hourly run."}
          </Text>
          {!shop.collecting && updateButton}
        </InlineStack>
      </Banner>
    );
  }

  return (
    <InlineStack gap="300" blockAlign="center">
      {shop.collecting && <Spinner size="small" accessibilityLabel="Updating" />}
      <Text as="span" tone="subdued">
        {shop.collecting ? "Updating… " : ""}
        Includes every order change up to {formatDateTime(shop.syncedUntil)}. Collected from
        Shopify every hour.
      </Text>
      {updateButton}
      {shop.lastRun?.error && !shop.collecting && (
        <Text as="span" tone="critical">
          Last update failed: {shop.lastRun.error}
        </Text>
      )}
    </InlineStack>
  );
}
