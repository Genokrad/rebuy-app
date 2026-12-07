-- Shopify ids of the statistics tables become the number at the end of the
-- gid ("gid://shopify/Order/6000000012345" -> 6000000012345). They are part
-- of every key and index here; the prefix only repeated the type.
-- A value that does not end in digits converts to NULL and fails the
-- NOT NULL constraint: the migration stops rather than invent an id.

ALTER TABLE "UpsellLineDiscount" DROP CONSTRAINT "UpsellLineDiscount_shop_orderId_lineItemId_fkey";
ALTER TABLE "UpsellOrderLine" DROP CONSTRAINT "UpsellOrderLine_shop_orderId_fkey";
ALTER TABLE "UpsellRefund" DROP CONSTRAINT "UpsellRefund_shop_orderId_fkey";

ALTER TABLE "UpsellOrder"
  ALTER COLUMN "orderId" TYPE BIGINT USING substring("orderId" from '[0-9]+$')::bigint;

ALTER TABLE "UpsellOrderLine"
  ALTER COLUMN "orderId" TYPE BIGINT USING substring("orderId" from '[0-9]+$')::bigint,
  ALTER COLUMN "lineItemId" TYPE BIGINT USING substring("lineItemId" from '[0-9]+$')::bigint,
  ALTER COLUMN "variantId" TYPE BIGINT USING substring("variantId" from '[0-9]+$')::bigint;

ALTER TABLE "UpsellLineDiscount"
  ALTER COLUMN "orderId" TYPE BIGINT USING substring("orderId" from '[0-9]+$')::bigint,
  ALTER COLUMN "lineItemId" TYPE BIGINT USING substring("lineItemId" from '[0-9]+$')::bigint;

ALTER TABLE "UpsellRefund"
  ALTER COLUMN "orderId" TYPE BIGINT USING substring("orderId" from '[0-9]+$')::bigint,
  ALTER COLUMN "refundId" TYPE BIGINT USING substring("refundId" from '[0-9]+$')::bigint;

ALTER TABLE "UpsellOrderLine" ADD CONSTRAINT "UpsellOrderLine_shop_orderId_fkey" FOREIGN KEY ("shop", "orderId") REFERENCES "UpsellOrder"("shop", "orderId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UpsellLineDiscount" ADD CONSTRAINT "UpsellLineDiscount_shop_orderId_lineItemId_fkey" FOREIGN KEY ("shop", "orderId", "lineItemId") REFERENCES "UpsellOrderLine"("shop", "orderId", "lineItemId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UpsellRefund" ADD CONSTRAINT "UpsellRefund_shop_orderId_fkey" FOREIGN KEY ("shop", "orderId") REFERENCES "UpsellOrder"("shop", "orderId") ON DELETE CASCADE ON UPDATE CASCADE;
