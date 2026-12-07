import type { LoaderFunctionArgs } from "@remix-run/node";

import {
  badRequestResponse,
  buildSummary,
  parseFilter,
} from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

// GET /api/upsell-stats/summary?from&to&kind&includeCancelled
// Cart sales of every store, read from the database only.
export async function loader({ request }: LoaderFunctionArgs) {
  await authenticate.admin(request);
  try {
    const filter = parseFilter(new URL(request.url).searchParams);
    return Response.json(await buildSummary(filter));
  } catch (error) {
    return badRequestResponse(error);
  }
}
