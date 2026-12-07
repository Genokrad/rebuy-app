-- At most one open collector run per store, enforced by the database rather
-- than by one process's memory. Prisma's schema cannot express a partial
-- index, so this one exists only here.

-- Runs a dead process left open would break the index (and block the store).
-- A run that is in fact still going rewrites its outcome when it finishes.
UPDATE "UpsellSyncRun"
SET "finishedAt" = now(), "error" = 'Interrupted by a restart'
WHERE "finishedAt" IS NULL;

CREATE UNIQUE INDEX "UpsellSyncRun_one_open_per_shop"
  ON "UpsellSyncRun" ("shop")
  WHERE "finishedAt" IS NULL;
