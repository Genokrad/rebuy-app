import { installGlobals } from "@remix-run/node";

// Production runs under remix-serve, which replaces the global fetch, Request
// and Response with Remix's own (no `Response.json`, a different
// ReadableStream). Tests run with the same globals, so code that only works
// with Node's native ones fails here and not in production.
installGlobals();
