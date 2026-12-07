import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";

import { seesAllStores } from "../modules/upsell-stats/access.server";
import { buildSettings } from "../modules/upsell-stats/reportViews.server";
import { replaceBundleDiscountNames } from "../modules/upsell-stats/upsellStore.server";
import { authenticate } from "../shopify.server";

const MAX_NAMES = 100;
const MAX_NAME_LENGTH = 100;

// GET /api/upsell-stats/settings — the bundle discount list.
export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  return Response.json(await buildSettings(seesAllStores(session.shop)));
}

// PUT /api/upsell-stats/settings { bundleDiscountNames: string[] }
// Replaces the list. Reports apply it when they are read: nothing is
// collected again.
export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  if (request.method !== "PUT") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  // The list is shared by all stores.
  if (!seesAllStores(session.shop)) {
    return Response.json(
      { error: "This store may not change settings shared by all stores" },
      { status: 403 },
    );
  }
  const body = (await request.json().catch(() => null)) as {
    bundleDiscountNames?: unknown;
  } | null;
  const names = body?.bundleDiscountNames;
  if (
    !Array.isArray(names) ||
    names.length > MAX_NAMES ||
    !names.every((name) => typeof name === "string" && name.length <= MAX_NAME_LENGTH)
  ) {
    return Response.json(
      { error: "`bundleDiscountNames` must be a list of names" },
      { status: 400 },
    );
  }
  const saved = await replaceBundleDiscountNames(names as string[]);
  return Response.json({ bundleDiscountNames: saved, canEdit: true });
}
