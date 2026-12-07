import type { LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { Badge, BlockStack, Card, InlineStack, Layout, Page, Text } from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";

import { loadErrorLog } from "../modules/error-log/errorLog.server";
import { seesAllStores } from "../modules/upsell-stats/access.server";
import { authenticate } from "../shopify.server";

// TEMPORARY (see model ErrorLog): the latest errors the app noticed.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const onlyShop = seesAllStores(session.shop) ? null : session.shop;
  return { errors: await loadErrorLog(onlyShop) };
};

const PRE_STYLE = {
  margin: 0,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  fontSize: 12,
} as const;

export default function ErrorLogPage() {
  const { errors } = useLoaderData<typeof loader>();
  return (
    <Page fullWidth>
      <TitleBar title="Error log" />
      <Layout>
        <Layout.Section>
          <BlockStack gap="300">
            <Text as="p" tone="subdued">
              The latest {errors.length} errors the app noticed, newest first (times in UTC).
              Kept for 30 days. Reload the page to refresh.
            </Text>
            {errors.length === 0 && (
              <Card>
                <Text as="p">No errors recorded.</Text>
              </Card>
            )}
            {errors.map((error) => (
              <Card key={error.id}>
                <BlockStack gap="200">
                  <InlineStack gap="200" blockAlign="center" wrap>
                    <Text as="span" variant="bodySm" tone="subdued">
                      {error.occurredAt.replace("T", " ").replace("Z", "")}
                    </Text>
                    <Badge tone="critical">{error.source}</Badge>
                    {error.shop && <Badge>{error.shop}</Badge>}
                  </InlineStack>
                  <Text as="p" fontWeight="semibold" breakWord>
                    {error.message}
                  </Text>
                  {(error.context || error.stack) && (
                    <details>
                      <summary>Details</summary>
                      {error.context && <pre style={PRE_STYLE}>{error.context}</pre>}
                      {error.stack && <pre style={PRE_STYLE}>{error.stack}</pre>}
                    </details>
                  )}
                </BlockStack>
              </Card>
            ))}
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
