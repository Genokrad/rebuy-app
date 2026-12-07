import type { HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { Link, Outlet, useLoaderData, useRouteError } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { AppProvider } from "@shopify/shopify-app-remix/react";
import { NavMenu } from "@shopify/app-bridge-react";
import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";

import { authenticate } from "../shopify.server";
import { createQueryClient } from "../utils/createQueryClient";
import { registerShop } from "../modules/shops/shops.server";

export const links = () => [{ rel: "stylesheet", href: polarisStyles }];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  // Statistics are collected in the background per registered store; a failed
  // registration must not block the admin.
  await registerShop(session.shop).catch((error: unknown) => {
    console.error("[shops] failed to register shop", error);
  });

  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();
  // One client per app instance (never shared between server requests).
  const [queryClient] = useState(createQueryClient);

  return (
    <AppProvider isEmbeddedApp apiKey={apiKey}>
      <NavMenu>
        <Link to="/app" rel="home">
          Home
        </Link>
        <Link to="/app/additional">Additional page</Link>
        <Link to="/app/analytics">Analytics</Link>
        <Link to="/app/products-analytics">Products Analytics</Link>
        <Link to="/app/upsell-analytics">Upsell Analytics</Link>
        <Link to="/app/upsell-summary">Upsell Analytics: all stores</Link>
      </NavMenu>
      <QueryClientProvider client={queryClient}>
        <Outlet />
      </QueryClientProvider>
    </AppProvider>
  );
}

// Shopify needs Remix to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
