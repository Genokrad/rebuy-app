// Shopify global ids ("gid://shopify/Order/6000000012345") are stored as the
// number at their end: the prefix only repeats the type, which the column
// already says, and these ids sit in every key and index of the statistics
// tables. Everything outside the database (Shopify, the JSON the routes
// return) keeps the gid form.

export type ShopifyIdType = "Order" | "LineItem" | "Refund" | "ProductVariant";

const GID = /^gid:\/\/shopify\/([A-Za-z]+)\/(\d+)$/;

// Throws on anything that is not a gid of the expected type, so a row never
// gets an id that only looks right.
export function gidToId(gid: string, type: ShopifyIdType): bigint {
  const match = GID.exec(gid);
  if (!match || match[1] !== type) {
    throw new Error(`Expected a Shopify ${type} id, got "${gid}"`);
  }
  return BigInt(match[2]);
}

export function idToGid(id: bigint | number | string, type: ShopifyIdType): string {
  return `gid://shopify/${type}/${id}`;
}
