-- Stored statistics stop depending on the bundle discount list:
--   * a line's discounts become rows (UpsellLineDiscount) instead of two
--     arrays and a stored total; "is a bundle" is decided when a report is read;
--   * refunds become rows (UpsellRefund);
--   * a daily full read is tracked in Shop.upsellVerifiedAt.

-- The stored orders were picked with the old rule (only lines matching the
-- list of the day) and their per-discount amounts were never kept, so they
-- cannot be converted. They are a copy of Shopify: every store reads its
-- orders again on its next run.
TRUNCATE "UpsellOrderLine", "UpsellOrder";
UPDATE "Shop" SET "upsellSyncedUntil" = NULL;

ALTER TABLE "Shop" ADD COLUMN "upsellVerifiedAt" TIMESTAMPTZ(3);

ALTER TABLE "UpsellOrderLine" DROP CONSTRAINT "UpsellOrderLine_qualifies_check";
ALTER TABLE "UpsellOrderLine" DROP COLUMN "bundleDiscounts",
DROP COLUMN "discountNames",
DROP COLUMN "discountTotal";

ALTER TABLE "UpsellOrderLine" ADD CONSTRAINT "UpsellOrderLine_original_total_check"
  CHECK ("originalTotal" >= 0);

ALTER TABLE "UpsellSyncRun" ADD COLUMN "ordersRemoved" INTEGER;

CREATE TABLE "UpsellLineDiscount" (
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "lineItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "UpsellLineDiscount_pkey" PRIMARY KEY ("shop","orderId","lineItemId","name")
);

CREATE TABLE "UpsellRefund" (
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "refundId" TEXT NOT NULL,
    "refundedAt" TIMESTAMPTZ(3) NOT NULL,
    "totalRefunded" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "UpsellRefund_pkey" PRIMARY KEY ("shop","orderId","refundId")
);

ALTER TABLE "UpsellLineDiscount" ADD CONSTRAINT "UpsellLineDiscount_shop_orderId_lineItemId_fkey" FOREIGN KEY ("shop", "orderId", "lineItemId") REFERENCES "UpsellOrderLine"("shop", "orderId", "lineItemId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UpsellRefund" ADD CONSTRAINT "UpsellRefund_shop_orderId_fkey" FOREIGN KEY ("shop", "orderId") REFERENCES "UpsellOrder"("shop", "orderId") ON DELETE CASCADE ON UPDATE CASCADE;

-- The same spelling as BundleDiscountName, so the two compare with "=".
ALTER TABLE "UpsellLineDiscount" ADD CONSTRAINT "UpsellLineDiscount_name_check"
  CHECK ("name" = upper(btrim("name")));

ALTER TABLE "UpsellLineDiscount" ADD CONSTRAINT "UpsellLineDiscount_amount_check"
  CHECK ("amount" >= 0);

ALTER TABLE "UpsellRefund" ADD CONSTRAINT "UpsellRefund_total_check"
  CHECK ("totalRefunded" >= 0);
