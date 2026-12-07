import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";

import { logError } from "../modules/error-log/errorLog.server";
import { authenticate } from "../shopify.server";

// POST /api/error-log — TEMPORARY (see model ErrorLog). An error noticed in
// the browser of the embedded admin (reportClientError.ts).
export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.message !== "string") {
    return json({ error: "`message` is required" }, { status: 400 });
  }
  const what = typeof body.what === "string" ? body.what.slice(0, 60) : "unknown";
  const error = new Error(body.message);
  error.stack = typeof body.stack === "string" ? body.stack : undefined;
  await logError(`client:${what}`, error, {
    shop: session.shop,
    context: {
      page: typeof body.page === "string" ? body.page.slice(0, 300) : undefined,
      userAgent: request.headers.get("user-agent"),
      extra: body.extra,
    },
  });
  return new Response(null, { status: 204 });
}
