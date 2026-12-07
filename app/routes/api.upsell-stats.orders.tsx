import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";

import { assertMayAccess } from "../modules/upsell-stats/access.server";
import {
  badRequestResponse,
  buildShopReport,
  parseFilter,
  parseOrdersOptions,
} from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

// GET /api/upsell-stats/orders?shop&from&to&kind&includeCancelled&page&sort&direction
// One store's cart sales: the store the admin is open in, or the one `shop`
// names if the asking store sees all stores (access.server.ts; else 403).
export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  try {
    const params = new URL(request.url).searchParams;
    const shop = params.get("shop") ?? session.shop;
    assertMayAccess(session.shop, shop);
    const report = await buildShopReport(
      shop,
      parseFilter(params),
      parseOrdersOptions(params),
    );
    if (!report) return json({ error: "Unknown store" }, { status: 404 });
    return json(report);
  } catch (error) {
    return badRequestResponse(error);
  }
}
