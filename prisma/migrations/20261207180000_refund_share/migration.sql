-- Money refunded without returning items is subtracted from a line's net
-- revenue in proportion to the line's share of the order. For that an order
-- keeps the net value of all its items and Shopify's refund discrepancy.

-- 0 for orders stored before this: "no such refund" until the order is read
-- again. Clearing upsellVerifiedAt makes every store's next run a full read,
-- which rewrites every order within reach with the real values.
ALTER TABLE "UpsellOrder" ADD COLUMN "itemsNetTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN "refundDiscrepancy" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "UpsellOrder" ALTER COLUMN "itemsNetTotal" DROP DEFAULT,
ALTER COLUMN "refundDiscrepancy" DROP DEFAULT;

ALTER TABLE "UpsellOrder" ADD CONSTRAINT "UpsellOrder_items_net_total_check"
  CHECK ("itemsNetTotal" >= 0);

UPDATE "Shop" SET "upsellVerifiedAt" = NULL;
