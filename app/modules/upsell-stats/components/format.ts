export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    // A code Intl does not know.
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function formatDateTime(iso: string, timeZone?: string | null): string {
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  };
  try {
    return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: timeZone ?? undefined }).format(
      new Date(iso),
    );
  } catch {
    return new Intl.DateTimeFormat("en-GB", options).format(new Date(iso));
  }
}

export function shopLabel(shop: { shop: string; name: string | null }): string {
  return shop.name ?? shop.shop.replace(/\.myshopify\.com$/, "");
}
