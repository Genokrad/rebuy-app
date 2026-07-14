import { useMemo, useCallback } from "react";
import type {
  AccessoriesTexts,
  ProductVariant,
  UseWidgetDataResult,
} from "../../types";
import { usePublishCartEvent } from "../../hooks/usePublishCartEvent";
import { useAddSingleToCart } from "../../hooks/useAddSingleToCart";
import { AccessoryRow } from "./AccessoryRow";
import styles from "./AccessoriesWidget.module.css";

const DEFAULT_LOCALE = "en";

/** Должны совпадать с ACCESSORIES_DEFAULTS в админке. */
const fallbackTexts: Required<AccessoriesTexts> = {
  title: "Accessories",
  addToCartLabel: "Add to cart",
  widgetBackgroundColor: "#FBF8F2",
  titleColor: "#232323",
  productTitleColor: "#A9673E",
  priceColor: "#1A1A1A",
  buttonBackgroundColor: "#A9673E",
  buttonIconColor: "#FFFFFF",
};

interface AccessoriesWidgetProps {
  widgetData: UseWidgetDataResult;
}

/**
 * Виджет "Accessories" на странице товара.
 *
 * Плоский список: картинка, название, (опционально) селектор вариантов, цена и
 * кнопка "в корзину" на каждой строке. Скидок/бандла здесь нет — каждый товар
 * добавляется в корзину отдельно.
 */
export function AccessoriesWidget({ widgetData }: AccessoriesWidgetProps) {
  const {
    products,
    settings,
    currentMarketplace,
    locale,
    shopId,
    widgetId,
  } = widgetData;

  const { publishAjaxProductAdded } = usePublishCartEvent();
  const { addSingleToCart } = useAddSingleToCart();

  // Ограничиваем количество товаров, как в products-page виджете
  const slideCount = settings?.slideCount || products.length;
  const displayedProducts = useMemo(
    () => products.slice(0, slideCount),
    [products, slideCount],
  );

  // Тексты текущей локали с фолбэком на EN и на дефолты
  const texts: Required<AccessoriesTexts> = useMemo(() => {
    const byLocale = settings?.appearanceTexts;
    const saved =
      (locale && byLocale?.[locale]) ||
      byLocale?.[DEFAULT_LOCALE] ||
      (byLocale ? Object.values(byLocale)[0] : undefined);

    return { ...fallbackTexts, ...(saved ?? {}) };
  }, [settings, locale]);

  const handleAdd = useCallback(
    async (variant: ProductVariant) => {
      try {
        await addSingleToCart({
          variant,
          currentMarketplace,
          widgetId,
          publishCartEvent: publishAjaxProductAdded,
        });
      } catch (error) {
        console.error("[AccessoriesWidget] add to cart failed:", error);
      }
    },
    [addSingleToCart, currentMarketplace, widgetId, publishAjaxProductAdded],
  );

  if (displayedProducts.length === 0) return null;

  return (
    <div
      className={styles.widget}
      style={{ background: texts.widgetBackgroundColor }}
    >
      <h2 className={styles.title} style={{ color: texts.titleColor }}>
        {texts.title}
      </h2>

      <ul className={styles.list}>
        {displayedProducts.map((product) => (
          <AccessoryRow
            key={product.productId}
            product={product}
            currentMarketplace={currentMarketplace}
            shopId={shopId}
            productTitleColor={texts.productTitleColor}
            priceColor={texts.priceColor}
            buttonBackgroundColor={texts.buttonBackgroundColor}
            buttonIconColor={texts.buttonIconColor}
            addToCartLabel={texts.addToCartLabel}
            onAdd={handleAdd}
          />
        ))}
      </ul>
    </div>
  );
}
