import type { ProductVariant } from "../types";

/**
 * Добавление ОДНОГО товара в корзину — для виджета "Accessories".
 *
 * Отдельный хук (а не useAddToCart) намеренно: useAddToCart завязан на логику
 * скидок/бандла и добавляет пачку вариантов сразу. Здесь скидок нет, поэтому и
 * атрибуты скидки не выставляются — товар уходит в корзину по обычной цене.
 */

const extractNumericId = (gid: string): string | null => {
  if (!gid) return null;
  if (/^\d+$/.test(gid)) return gid;
  const match = gid.match(/\/(\d+)$/);
  return match ? match[1] : null;
};

const getOriginalPrice = (
  variant: ProductVariant,
  currentMarketplace: string,
): string | null => {
  const details = variant.variantDetails;
  if (!details) return null;

  if (currentMarketplace && details.marketsPrice) {
    const marketPrice = details.marketsPrice.find(
      (mp) => mp.countryCode === currentMarketplace,
    );
    if (marketPrice?.price) return marketPrice.price;
  }

  if (details.inventoryLevels) {
    const level =
      details.inventoryLevels.find(
        (l) => l.countryCode === currentMarketplace,
      ) || details.inventoryLevels[0];
    if (level?.price) return level.price;
  }

  return details.price || null;
};

interface AddSingleParams {
  variant: ProductVariant;
  currentMarketplace: string;
  widgetId: string;
  publishCartEvent: (responseJson: unknown) => Promise<void>;
}

export function useAddSingleToCart() {
  const addSingleToCart = async ({
    variant,
    currentMarketplace,
    widgetId,
    publishCartEvent,
  }: AddSingleParams) => {
    const variantId = variant.variantId || variant.variantDetails?.id;
    if (!variantId) {
      throw new Error("Variant has no id");
    }

    const numericId = extractNumericId(variantId);
    if (!numericId) {
      throw new Error("Could not resolve numeric variant id");
    }

    const originalPrice = getOriginalPrice(variant, currentMarketplace);

    // Атрибуты для аналитики. Скидочных атрибутов нет — этот виджет их не ставит.
    const properties: Record<string, string> = {
      _sellence_widget_id: widgetId,
      _sellence_widget_type: "products-page-accessories",
      _sellence_applied: "true",
    };
    if (originalPrice) {
      properties._sellence_original_price = originalPrice.toString();
    }

    const response = await fetch("/cart/add.js", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ id: numericId, quantity: 1, properties }],
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      const message =
        result.description || result.error || response.statusText;
      throw new Error(`Error adding to cart: ${message}`);
    }

    // Синхронизируем корзину и уведомляем тему (счётчик корзины и т.д.)
    try {
      await fetch("/cart.js");
    } catch {
      // не критично
    }

    await publishCartEvent(result).catch(() => {
      // не критично
    });

    return result;
  };

  return { addSingleToCart };
}
