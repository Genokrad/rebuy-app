-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "upsellSyncedUntil" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "UpsellOrder" (
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "orderedAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),
    "currency" VARCHAR(3) NOT NULL,
    "shopifyUpdatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UpsellOrder_pkey" PRIMARY KEY ("shop","orderId")
);

-- CreateTable
CREATE TABLE "UpsellOrderLine" (
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "lineItemId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sku" TEXT,
    "variantId" TEXT,
    "quantity" INTEGER NOT NULL,
    "currentQuantity" INTEGER NOT NULL,
    "originalTotal" DECIMAL(18,2) NOT NULL,
    "discountTotal" DECIMAL(18,2) NOT NULL,
    "isCartUpsell" BOOLEAN NOT NULL,
    "bundleDiscounts" TEXT[],
    "discountNames" TEXT[],

    CONSTRAINT "UpsellOrderLine_pkey" PRIMARY KEY ("shop","orderId","lineItemId")
);

-- CreateTable
CREATE TABLE "UpsellSyncRun" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "error" TEXT,
    "changedSince" TIMESTAMPTZ(3),
    "ordersFetched" INTEGER,
    "ordersStored" INTEGER,

    CONSTRAINT "UpsellSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BundleDiscountName" (
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BundleDiscountName_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "UpsellOrder_shop_orderedAt_idx" ON "UpsellOrder"("shop", "orderedAt");

-- CreateIndex
CREATE INDEX "UpsellSyncRun_shop_startedAt_idx" ON "UpsellSyncRun"("shop", "startedAt");

-- AddForeignKey
ALTER TABLE "UpsellOrder" ADD CONSTRAINT "UpsellOrder_shop_fkey" FOREIGN KEY ("shop") REFERENCES "Shop"("shop") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpsellOrderLine" ADD CONSTRAINT "UpsellOrderLine_shop_orderId_fkey" FOREIGN KEY ("shop", "orderId") REFERENCES "UpsellOrder"("shop", "orderId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpsellSyncRun" ADD CONSTRAINT "UpsellSyncRun_shop_fkey" FOREIGN KEY ("shop") REFERENCES "Shop"("shop") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A stored line always qualifies by at least one of the two rules.
ALTER TABLE "UpsellOrderLine" ADD CONSTRAINT "UpsellOrderLine_qualifies_check"
  CHECK ("isCartUpsell" OR cardinality("bundleDiscounts") > 0);

ALTER TABLE "UpsellOrderLine" ADD CONSTRAINT "UpsellOrderLine_quantity_check"
  CHECK ("quantity" >= 0 AND "currentQuantity" >= 0);

-- An error only exists for a finished run.
ALTER TABLE "UpsellSyncRun" ADD CONSTRAINT "UpsellSyncRun_error_check"
  CHECK ("error" IS NULL OR "finishedAt" IS NOT NULL);

ALTER TABLE "BundleDiscountName" ADD CONSTRAINT "BundleDiscountName_upper_check"
  CHECK ("name" = upper("name") AND "name" <> '');

-- The names the report matched while they were hardcoded.
INSERT INTO "BundleDiscountName" ("name") VALUES
  ('ARTDUO'), ('GYMDUO'), ('JUNGLEDUO'), ('KISSENDUO'), ('CUSHIONDUO')
ON CONFLICT ("name") DO NOTHING;
