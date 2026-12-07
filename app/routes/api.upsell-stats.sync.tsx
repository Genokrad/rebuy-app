import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";

import { logError } from "../modules/error-log/errorLog.server";
import { seesAllStores } from "../modules/upsell-stats/access.server";
import { collectShop } from "../modules/upsell-stats/collector.server";
import { isConnectedShop } from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

// POST /api/upsell-stats/sync { shop?: string }
// Starts a collector run for one store now instead of waiting for the hourly
// sweep. Answers at once; the run's progress is in the store's status.
export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }
  const body = (await request.json().catch(() => null)) as { shop?: unknown } | null;
  const shop = typeof body?.shop === "string" ? body.shop : session.shop;
  if (shop !== session.shop && !seesAllStores(session.shop)) {
    return json({ error: "This store may only update itself" }, { status: 403 });
  }
  if (!(await isConnectedShop(shop))) {
    return json({ error: "Unknown or disconnected store" }, { status: 404 });
  }
  // collectShop never throws once started and refuses a second run of the
  // same store, so repeated clicks are harmless.
  void collectShop(shop).catch((error: unknown) => {
    console.error(`[upsell-stats] manual run for ${shop} crashed`, error);
    void logError("collector", error, { shop, context: { trigger: "manual" } });
  });
  return json({ started: true }, { status: 202 });
}
