import { PassThrough } from "stream";
import { renderToPipeableStream } from "react-dom/server";
import { RemixServer } from "@remix-run/react";
import {
  createReadableStreamFromReadable,
  type EntryContext,
} from "@remix-run/node";
import { isbot } from "isbot";
import { addDocumentResponseHeaders } from "./shopify.server";
import { startBackgroundJobs } from "./background.server";
import { installProcessErrorLogging, logError } from "./modules/error-log/errorLog.server";

startBackgroundJobs();
installProcessErrorLogging();

// TEMPORARY (see model ErrorLog). Remix calls this for every error thrown by
// a loader, an action or a render on the server — of every route, old and
// new. The console line is what Remix prints by default. Only the path is
// kept of the URL: the query of an embedded admin request carries tokens.
export function handleError(error: unknown, { request }: { request: Request }): void {
  if (request.signal.aborted) return;
  console.error(error);
  let path = "";
  let shop: string | null = null;
  try {
    const url = new URL(request.url);
    path = url.pathname;
    shop = url.searchParams.get("shop");
  } catch {
    // keep the defaults
  }
  void logError("route", error, { shop, context: { method: request.method, path } });
}

export const streamTimeout = 5000;

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  remixContext: EntryContext
) {
  addDocumentResponseHeaders(request, responseHeaders);
  const userAgent = request.headers.get("user-agent");
  const callbackName = isbot(userAgent ?? '')
    ? "onAllReady"
    : "onShellReady";

  return new Promise((resolve, reject) => {
    const { pipe, abort } = renderToPipeableStream(
      <RemixServer
        context={remixContext}
        url={request.url}
      />,
      {
        [callbackName]: () => {
          const body = new PassThrough();
          const stream = createReadableStreamFromReadable(body);

          responseHeaders.set("Content-Type", "text/html");
          resolve(
            new Response(stream, {
              headers: responseHeaders,
              status: responseStatusCode,
            })
          );
          pipe(body);
        },
        onShellError(error) {
          reject(error);
        },
        onError(error) {
          responseStatusCode = 500;
          console.error(error);
          void logError("render", error, { context: { path: new URL(request.url).pathname } });
        },
      }
    );

    // Automatically timeout the React renderer after 6 seconds, which ensures
    // React has enough time to flush down the rejected boundary contents
    setTimeout(abort, streamTimeout + 1000);
  });
}
