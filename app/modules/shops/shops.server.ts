import prisma from "../../db.server";

export type ShopRow = {
  shop: string;
  name: string | null;
  currency: string | null;
  ianaTimezone: string | null;
  disconnectedAt: Date | null;
};

// Called on every embedded admin visit: the visit proves the app is installed
// and the token works, so the store is (re)connected. One statement; a no-op
// write for a store that is already connected.
export async function registerShop(shop: string): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "Shop" ("shop") VALUES (${shop})
    ON CONFLICT ("shop") DO UPDATE
      SET "disconnectedAt" = NULL, "disconnectReason" = NULL
      WHERE "Shop"."disconnectedAt" IS NOT NULL
  `;
}

// Stores whose offline session exists but that nobody has opened since the
// registry was added. Background jobs call this before listing stores.
export async function registerShopsFromSessions(): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "Shop" ("shop")
    SELECT DISTINCT "shop" FROM "Session" WHERE "isOnline" = false
    ON CONFLICT ("shop") DO NOTHING
  `;
}

export async function markShopDisconnected(
  shop: string,
  reason: string,
): Promise<void> {
  await prisma.shop.updateMany({
    where: { shop, disconnectedAt: null },
    data: { disconnectedAt: new Date(), disconnectReason: reason.slice(0, 500) },
  });
}

export function listConnectedShops(): Promise<ShopRow[]> {
  return prisma.shop.findMany({
    where: { disconnectedAt: null },
    orderBy: { shop: "asc" },
    select: {
      shop: true,
      name: true,
      currency: true,
      ianaTimezone: true,
      disconnectedAt: true,
    },
  });
}

// Every store that ever had the app, connected or not: reports keep showing
// the history of an uninstalled store.
export function listAllShops(): Promise<ShopRow[]> {
  return prisma.shop.findMany({
    orderBy: { shop: "asc" },
    select: {
      shop: true,
      name: true,
      currency: true,
      ianaTimezone: true,
      disconnectedAt: true,
    },
  });
}

export async function saveShopDetails(
  shop: string,
  details: { name: string; currency: string; ianaTimezone: string },
): Promise<void> {
  await prisma.shop.update({ where: { shop }, data: details });
}
