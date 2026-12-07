// Who may see what of the cart sales statistics.
//
// By default every store with the app sees every store, may update any of
// them and edit the app-wide bundle discount list: the app is installed only
// in the owner's own stores (decided by the owner).
//
// If that ever stops being true, name the stores that keep this access:
//
//   UPSELL_STATS_ADMIN_SHOPS=one.myshopify.com,two.myshopify.com
//
// Every store not named then sees and updates only itself.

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
  const named = adminShops();
  return named.size === 0 || named.has(sessionShop.toLowerCase());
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
