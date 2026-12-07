-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Widget" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "products" TEXT,
    "settings" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Widget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WidgetProduct" (
    "id" TEXT NOT NULL,
    "widgetId" TEXT NOT NULL,
    "parentProductId" TEXT NOT NULL,
    "order" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WidgetProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WidgetChildProduct" (
    "id" TEXT NOT NULL,
    "widgetProductId" TEXT NOT NULL,
    "childProductId" TEXT NOT NULL,
    "order" INTEGER,

    CONSTRAINT "WidgetChildProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChildProduct" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "ChildProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VariantDetails" (
    "id" TEXT NOT NULL,
    "childProductId" TEXT NOT NULL,
    "inventoryQuantity" INTEGER NOT NULL,
    "availableForSale" BOOLEAN NOT NULL,
    "inventoryPolicy" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "price" TEXT NOT NULL,
    "compareAtPrice" TEXT,
    "imageUrl" TEXT,
    "productId" TEXT NOT NULL,
    "productTitle" TEXT NOT NULL,
    "productHandle" TEXT,
    "selectedOptions" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VariantDetails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryLevel" (
    "id" TEXT NOT NULL,
    "variantDetailsId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "locationName" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "shipsInventory" BOOLEAN NOT NULL,
    "price" TEXT NOT NULL,
    "compareAtPrice" TEXT,
    "currencyCode" TEXT NOT NULL,
    "marketId" TEXT,
    "marketName" TEXT,
    "locale" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketPrice" (
    "id" TEXT NOT NULL,
    "variantDetailsId" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "marketName" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "price" TEXT NOT NULL,
    "compareAtPrice" TEXT,
    "currencyCode" TEXT NOT NULL,
    "warehouses" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopOrderMetric" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderName" TEXT,
    "currency" TEXT,
    "totalPrice" TEXT,
    "subtotalPrice" TEXT,
    "totalDiscounts" TEXT,
    "totalTax" TEXT,
    "pluginInvolved" BOOLEAN NOT NULL DEFAULT false,
    "pluginRevenue" TEXT,
    "pluginDiscountTotal" TEXT,
    "orderCreatedAt" TIMESTAMP(3),
    "rawPayload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopOrderMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopOrderLineItem" (
    "id" TEXT NOT NULL,
    "orderMetricId" TEXT NOT NULL,
    "lineItemId" TEXT NOT NULL,
    "productId" TEXT,
    "variantId" TEXT,
    "title" TEXT,
    "variantTitle" TEXT,
    "quantity" INTEGER NOT NULL,
    "price" TEXT,
    "linePrice" TEXT,
    "discountedPrice" TEXT,
    "discountAllocations" JSONB,
    "properties" JSONB,
    "widgetId" TEXT,
    "widgetType" TEXT,
    "sellenceDiscount" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShopOrderLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WidgetClickEvent" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "widgetId" TEXT NOT NULL,
    "widgetType" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WidgetClickEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketWarehouse" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "marketName" TEXT,
    "warehouses" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketWarehouse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Widget_shop_idx" ON "Widget"("shop");

-- CreateIndex
CREATE INDEX "WidgetProduct_widgetId_idx" ON "WidgetProduct"("widgetId");

-- CreateIndex
CREATE INDEX "WidgetProduct_parentProductId_idx" ON "WidgetProduct"("parentProductId");

-- CreateIndex
CREATE INDEX "WidgetChildProduct_childProductId_idx" ON "WidgetChildProduct"("childProductId");

-- CreateIndex
CREATE INDEX "WidgetChildProduct_widgetProductId_idx" ON "WidgetChildProduct"("widgetProductId");

-- CreateIndex
CREATE UNIQUE INDEX "WidgetChildProduct_widgetProductId_childProductId_key" ON "WidgetChildProduct"("widgetProductId", "childProductId");

-- CreateIndex
CREATE INDEX "ChildProduct_productId_idx" ON "ChildProduct"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ChildProduct_variantId_key" ON "ChildProduct"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "VariantDetails_childProductId_key" ON "VariantDetails"("childProductId");

-- CreateIndex
CREATE INDEX "VariantDetails_variantId_idx" ON "VariantDetails"("variantId");

-- CreateIndex
CREATE INDEX "VariantDetails_childProductId_idx" ON "VariantDetails"("childProductId");

-- CreateIndex
CREATE INDEX "InventoryLevel_countryCode_idx" ON "InventoryLevel"("countryCode");

-- CreateIndex
CREATE INDEX "InventoryLevel_marketId_idx" ON "InventoryLevel"("marketId");

-- CreateIndex
CREATE INDEX "InventoryLevel_variantDetailsId_idx" ON "InventoryLevel"("variantDetailsId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryLevel_variantDetailsId_locationId_key" ON "InventoryLevel"("variantDetailsId", "locationId");

-- CreateIndex
CREATE INDEX "MarketPrice_marketId_idx" ON "MarketPrice"("marketId");

-- CreateIndex
CREATE INDEX "MarketPrice_countryCode_idx" ON "MarketPrice"("countryCode");

-- CreateIndex
CREATE INDEX "MarketPrice_variantDetailsId_idx" ON "MarketPrice"("variantDetailsId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketPrice_variantDetailsId_marketId_key" ON "MarketPrice"("variantDetailsId", "marketId");

-- CreateIndex
CREATE INDEX "ShopOrderMetric_shop_idx" ON "ShopOrderMetric"("shop");

-- CreateIndex
CREATE INDEX "ShopOrderMetric_shop_pluginInvolved_idx" ON "ShopOrderMetric"("shop", "pluginInvolved");

-- CreateIndex
CREATE INDEX "ShopOrderMetric_orderCreatedAt_idx" ON "ShopOrderMetric"("orderCreatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrderMetric_shop_orderId_key" ON "ShopOrderMetric"("shop", "orderId");

-- CreateIndex
CREATE INDEX "ShopOrderLineItem_orderMetricId_idx" ON "ShopOrderLineItem"("orderMetricId");

-- CreateIndex
CREATE INDEX "ShopOrderLineItem_sellenceDiscount_idx" ON "ShopOrderLineItem"("sellenceDiscount");

-- CreateIndex
CREATE INDEX "WidgetClickEvent_shop_idx" ON "WidgetClickEvent"("shop");

-- CreateIndex
CREATE INDEX "WidgetClickEvent_widgetId_idx" ON "WidgetClickEvent"("widgetId");

-- CreateIndex
CREATE INDEX "WidgetClickEvent_widgetType_idx" ON "WidgetClickEvent"("widgetType");

-- CreateIndex
CREATE INDEX "MarketWarehouse_shop_idx" ON "MarketWarehouse"("shop");

-- CreateIndex
CREATE INDEX "MarketWarehouse_marketId_idx" ON "MarketWarehouse"("marketId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketWarehouse_shop_marketId_key" ON "MarketWarehouse"("shop", "marketId");

-- AddForeignKey
ALTER TABLE "WidgetProduct" ADD CONSTRAINT "WidgetProduct_widgetId_fkey" FOREIGN KEY ("widgetId") REFERENCES "Widget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WidgetChildProduct" ADD CONSTRAINT "WidgetChildProduct_widgetProductId_fkey" FOREIGN KEY ("widgetProductId") REFERENCES "WidgetProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WidgetChildProduct" ADD CONSTRAINT "WidgetChildProduct_childProductId_fkey" FOREIGN KEY ("childProductId") REFERENCES "ChildProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariantDetails" ADD CONSTRAINT "VariantDetails_childProductId_fkey" FOREIGN KEY ("childProductId") REFERENCES "ChildProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryLevel" ADD CONSTRAINT "InventoryLevel_variantDetailsId_fkey" FOREIGN KEY ("variantDetailsId") REFERENCES "VariantDetails"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketPrice" ADD CONSTRAINT "MarketPrice_variantDetailsId_fkey" FOREIGN KEY ("variantDetailsId") REFERENCES "VariantDetails"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopOrderLineItem" ADD CONSTRAINT "ShopOrderLineItem_orderMetricId_fkey" FOREIGN KEY ("orderMetricId") REFERENCES "ShopOrderMetric"("id") ON DELETE CASCADE ON UPDATE CASCADE;

