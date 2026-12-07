import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadErrorLog, logError, pruneErrorLog } from "../app/modules/error-log/errorLog.server";
import { collectShop } from "../app/modules/upsell-stats/collector.server";
import { hasTestDatabase, prisma, resetStatistics } from "./database";

const SHOP = "one.myshopify.com";

describe.skipIf(!hasTestDatabase)("error log", () => {
  beforeEach(resetStatistics);

  it("stores an error with its stack, its own fields and the given context", async () => {
    const error = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    await logError("route", error, { shop: SHOP, context: { path: "/api/x", method: "GET" } });

    const [row] = await loadErrorLog(null);
    expect(row).toMatchObject({ source: "route", shop: SHOP, message: "Unique constraint failed" });
    expect(row.stack).toContain("errorLog.db.test.ts");
    expect(JSON.parse(row.context ?? "{}")).toEqual({
      name: "Error",
      code: "P2002",
      path: "/api/x",
      method: "GET",
    });
  });

  it("stores things that are not errors and context that cannot be serialized", async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    await logError("background", "plain text");
    await logError("background", { reason: 42 }, { context: circular });

    const rows = await loadErrorLog(null);
    expect(rows.map((row) => row.message).sort()).toEqual(["plain text", '{"reason":42}']);
  });

  it("never throws, even when the database refuses the row", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // The table is gone for a moment: the database refuses the write.
    await prisma.$executeRawUnsafe('ALTER TABLE "ErrorLog" RENAME TO "ErrorLog_away"');
    try {
      await expect(logError("route", new Error("boom"))).resolves.toBeUndefined();
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "ErrorLog_away" RENAME TO "ErrorLog"');
    }
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
    // The next error is stored again.
    await logError("route", new Error("after"));
    expect((await loadErrorLog(null)).map((row) => row.message)).toEqual(["after"]);
  });

  it("stores text with characters Postgres refuses", async () => {
    await logError("route", new Error("bad\u0000byte"), { context: { raw: "a\u0000b" } });
    const [row] = await loadErrorLog(null);
    expect(row.message).toBe("badbyte");
  });

  it("shows a store only its own errors and drops old ones", async () => {
    await logError("collector", new Error("mine"), { shop: SHOP });
    await logError("collector", new Error("theirs"), { shop: "two.myshopify.com" });
    await logError("background", new Error("nobody's"));
    expect((await loadErrorLog(SHOP)).map((row) => row.message)).toEqual(["mine"]);
    expect(await loadErrorLog(null)).toHaveLength(3);

    await prisma.errorLog.updateMany({
      where: { message: "theirs" },
      data: { occurredAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) },
    });
    expect(await pruneErrorLog()).toBe(1);
  });

  it("records a failed collector run with the run it belongs to", async () => {
    await prisma.shop.create({ data: { shop: SHOP } });
    await collectShop(SHOP, async () => {
      throw new Error("Can't reach database server");
    });
    const [row] = await loadErrorLog(null);
    const run = await prisma.upsellSyncRun.findFirstOrThrow();
    expect(row).toMatchObject({ source: "collector", shop: SHOP, message: "Can't reach database server" });
    expect(JSON.parse(row.context ?? "{}")).toMatchObject({ runId: run.id, outcome: "failed" });
  });
});
