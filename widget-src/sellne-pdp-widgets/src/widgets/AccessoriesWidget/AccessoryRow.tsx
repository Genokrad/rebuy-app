import { useState } from "react";
import type { Product, ProductVariant } from "../../types";
import { useVariantSelection } from "../../hooks/useVariantSelection";
import { optimizeShopifyImageUrl } from "../../utils/imageOptimizer";
import { CURRENCY_SYMBOLS } from "../../utils/currencySymbols";
import VariantSelector from "../../components/productCard/variantSelector/VariantSelector";
import { CartPlusIcon } from "./CartPlusIcon";
import styles from "./AccessoriesWidget.module.css";

interface AccessoryRowProps {
  product: Product;
  currentMarketplace: string;
  shopId: string | null;
  productTitleColor: string;
  priceColor: string;
  buttonBackgroundColor: string;
  buttonIconColor: string;
  addToCartLabel: string;
  onAdd: (variant: ProductVariant) => Promise<void>;
}

/** Форматирует цену с символом валюты (например "3 291 ₴"). */
function formatPrice(price: string, currencyCode: string): string {
  if (!price) return "";
  const symbol = currencyCode
    ? CURRENCY_SYMBOLS[currencyCode] || currencyCode
    : "";
  // Если в цене уже есть символ/буквы валюты — оставляем как есть
  if (/[^\d.,\s]/.test(price)) return price;
  return symbol ? `${price} ${symbol}` : price;
}

export function AccessoryRow({
  product,
  currentMarketplace,
  shopId,
  productTitleColor,
  priceColor,
  buttonBackgroundColor,
  buttonIconColor,
  addToCartLabel,
  onAdd,
}: AccessoryRowProps) {
  const {
    selectedVariant,
    selectedColor,
    selectedCushion,
    setSelectedColor,
    setSelectedCushion,
    hasColorOption,
    hasCushionOption,
    colorOptions,
    cushionOptions,
    productImage,
    productUrl,
    price,
    currencyCode,
  } = useVariantSelection(product, currentMarketplace, shopId);

  const [isAdding, setIsAdding] = useState(false);

  const handleAdd = async () => {
    if (!selectedVariant || isAdding) return;
    setIsAdding(true);
    try {
      await onAdd(selectedVariant);
    } finally {
      setIsAdding(false);
    }
  };

  const imageUrl = productImage
    ? optimizeShopifyImageUrl(productImage, 100, 100)
    : "";

  const isAvailable =
    selectedVariant?.variantDetails?.availableForSale !== false;

  return (
    <li className={styles.item}>
      <a
        href={productUrl}
        target="_blank"
        rel="noreferrer"
        className={styles.imageLink}
      >
        <div className={styles.image}>
          {imageUrl && (
            <img
              src={imageUrl}
              alt={product.productTitle}
              width="100"
              height="100"
              loading="lazy"
            />
          )}
        </div>
      </a>

      <div className={styles.content}>
        <a
          href={productUrl}
          target="_blank"
          rel="noreferrer"
          className={styles.name}
          style={{ color: productTitleColor }}
        >
          {product.productTitle}
        </a>

        {(hasColorOption || hasCushionOption) && (
          <div className={styles.variants}>
            {hasColorOption && (
              <VariantSelector
                optionName="Color"
                optionValues={colorOptions}
                selectedValue={selectedColor}
                onSelect={setSelectedColor}
                productId={product.productId}
              />
            )}
            {hasCushionOption && (
              <VariantSelector
                optionName="Cushion"
                optionValues={cushionOptions}
                selectedValue={selectedCushion}
                onSelect={setSelectedCushion}
                productId={product.productId}
              />
            )}
          </div>
        )}

        <p className={styles.price} style={{ color: priceColor }}>
          {formatPrice(price, currencyCode)}
        </p>
      </div>

      <button
        type="button"
        className={styles.addButton}
        style={{ background: buttonBackgroundColor }}
        onClick={handleAdd}
        disabled={isAdding || !selectedVariant || !isAvailable}
        aria-label={`${addToCartLabel}: ${product.productTitle}`}
        title={addToCartLabel}
      >
        <CartPlusIcon color={buttonIconColor} />
      </button>
    </li>
  );
}
