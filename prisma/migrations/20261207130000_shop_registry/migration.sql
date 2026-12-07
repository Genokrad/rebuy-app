-- CreateTable
CREATE TABLE "Shop" (
    "shop" TEXT NOT NULL,
    "name" TEXT,
    "currency" VARCHAR(3),
    "ianaTimezone" TEXT,
    "installedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnectedAt" TIMESTAMPTZ(3),
    "disconnectReason" TEXT,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("shop")
);


-- A reason only exists for a disconnected store.
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_disconnect_reason_check"
  CHECK ("disconnectReason" IS NULL OR "disconnectedAt" IS NOT NULL);

-- Stores that installed the app before the registry existed.
INSERT INTO "Shop" ("shop")
SELECT DISTINCT "shop" FROM "Session" WHERE "isOnline" = false
ON CONFLICT ("shop") DO NOTHING;
