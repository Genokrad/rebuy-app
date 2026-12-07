// Who may see what of the cart sales statistics.
//
// Every store with the app sees its own figures and may start its own
// collection. Seeing the other stores, the all-stores table, starting a
// collection for another store and editing the app-wide bundle discount list
// are for the stores named in the environment:
//
//   UPSELL_STATS_ADMIN_SHOPS=one.myshopify.com,two.myshopify.com
//
// Unset or empty means no store is named: each sees only itself. The app is
// installable by any store (AppStore distribution), so the default must not
// be "everyone".

export class ForbiddenError extends Error {}

function adminShops(): Set<string> {
  return new Set(
    (process.env.UPSELL_STATS_ADMIN_SHOPS ?? "")
      .split(",")
      .map((shop) => shop.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function seesAllStores(sessionShop: string): boolean {
  return adminShops().has(sessionShop.toLowerCase());
}

// The store a request may act on: its own, or any when it sees all stores.
export function assertMayAccess(sessionShop: string, targetShop: string): void {
  if (targetShop !== sessionShop && !seesAllStores(sessionShop)) {
    throw new ForbiddenError("This store may only see its own statistics");
  }
}

export function assertSeesAllStores(sessionShop: string): void {
  if (!seesAllStores(sessionShop)) {
    throw new ForbiddenError("This store may not change settings shared by all stores");
  }
}
