import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";

import { seesAllStores } from "../modules/upsell-stats/access.server";
import {
  badRequestResponse,
  buildSummary,
  parseFilter,
} from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

// GET /api/upsell-stats/summary?from&to&kind&includeCancelled
// Cart sales of every store — or of the asking store alone, unless it is
// one of the stores that see all (access.server.ts). Database only.
export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  try {
    const filter = parseFilter(new URL(request.url).searchParams);
    return json(
      await buildSummary(filter, seesAllStores(session.shop) ? null : session.shop),
    );
  } catch (error) {
    return badRequestResponse(error);
  }
}
