import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { markShopDisconnected } from "../modules/shops/shops.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // If this webhook already ran, the session may have been deleted previously.
  if (session) {
    await db.session.deleteMany({ where: { shop } });
  }
  // Background jobs stop calling Shopify for this store; its collected
  // statistics stay. Idempotent, so webhook retries are harmless.
  await markShopDisconnected(shop, "App uninstalled");

  return new Response();
};
