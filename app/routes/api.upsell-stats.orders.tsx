import type { LoaderFunctionArgs } from "@remix-run/node";

import {
  badRequestResponse,
  buildShopReport,
  parseFilter,
  parseOrdersOptions,
} from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

// GET /api/upsell-stats/orders?shop&from&to&kind&includeCancelled&page&sort&direction
// One store's cart sales (the store the admin is open in unless `shop` names
// another: every store of the app may see every other, by decision).
export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  try {
    const params = new URL(request.url).searchParams;
    const report = await buildShopReport(
      params.get("shop") ?? session.shop,
      parseFilter(params),
      parseOrdersOptions(params),
    );
    if (!report) return Response.json({ error: "Unknown store" }, { status: 404 });
    return Response.json(report);
  } catch (error) {
    return badRequestResponse(error);
  }
}
