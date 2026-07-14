import { useState, useMemo, useCallback } from "react";
import type { Product, ProductVariant, VariantOption } from "../types";
import { normalizeColorForAsset } from "../utils/colorNormalizer";
import { normalizeOptionName } from "../utils/optionNormalizer";

/**
 * Выбор варианта товара (Color / Cushion), его цена и изображение.
 *
 * Вынесено из ProductCard, чтобы новый виджет Accessories мог переиспользовать
 * ту же логику. ProductCard намеренно НЕ переписан на этот хук — старый виджет
 * работает в проде, и трогать его ради рефакторинга здесь не стоит.
 */
export function useVariantSelection(
  product: Product,
  currentMarketplace: string,
  shopId: string | null,
) {
  const isColorOption = (name: string) => normalizeOptionName(name) === "Color";
  const isCushionOption = (name: string) =>
    normalizeOptionName(name) === "Cushion";

  const hasColorOption = product.variants.some((v) =>
    v.selectedOptions?.some((opt) => isColorOption(opt.name)),
  );
  const hasCushionOption = product.variants.some((v) =>
    v.selectedOptions?.some((opt) => isCushionOption(opt.name)),
  );

  const initialColor = useMemo(() => {
    if (!hasColorOption) return null;
    return (
      product.variants[0]?.selectedOptions?.find((o) => isColorOption(o.name))
        ?.value ?? null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.variants, hasColorOption]);

  const initialCushion = useMemo(() => {
    if (!hasCushionOption) return null;
    return (
      product.variants[0]?.selectedOptions?.find((o) => isCushionOption(o.name))
        ?.value ?? null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.variants, hasCushionOption]);

  const [selectedColor, setSelectedColor] = useState<string | null>(
    initialColor,
  );
  const [selectedCushion, setSelectedCushion] = useState<string | null>(
    initialCushion,
  );

  const findVariantByOptions = useCallback(
    (color: string | null, cushion: string | null) =>
      product.variants.find((variant) => {
        if (!variant.selectedOptions) return false;
        const colorMatch =
          !hasColorOption || !color
            ? true
            : variant.selectedOptions.some(
                (o) => isColorOption(o.name) && o.value === color,
              );
        const cushionMatch =
          !hasCushionOption || !cushion
            ? true
            : variant.selectedOptions.some(
                (o) => isCushionOption(o.name) && o.value === cushion,
              );
        return colorMatch && cushionMatch;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [product.variants, hasColorOption, hasCushionOption],
  );

  const selectedVariant: ProductVariant | null = useMemo(
    () =>
      findVariantByOptions(selectedColor, selectedCushion) ||
      product.variants[0] ||
      null,
    [findVariantByOptions, selectedColor, selectedCushion, product.variants],
  );

  // shopId нужен, чтобы собрать URL свотча (beige.svg и т.п.) из assets магазина
  const resolvedShopId = useMemo(() => {
    if (shopId) return shopId;
    const url =
      product.variants[0]?.variantDetails?.image?.url ||
      product.variants[0]?.variantDetails?.product?.featuredImage?.url ||
      "";
    const match = url.match(
      /(?:cdn\.shopify\.com\/s\/files\/1\/|cdn\.shopify\.com\/files\/1\/)(\d+\/\d+\/\d+)\//,
    );
    return match?.[1] ?? null;
  }, [shopId, product.variants]);

  const swatchUrl = useCallback(
    (value: string, fallback: ProductVariant) => {
      const file = `${normalizeColorForAsset(value)}.svg`.toLowerCase();
      if (resolvedShopId) {
        return `https://cdn.shopify.com/s/files/1/${resolvedShopId}/files/${file}`;
      }
      return (
        fallback.variantDetails?.image?.url ||
        fallback.variantDetails?.product?.featuredImage?.url ||
        ""
      );
    },
    [resolvedShopId],
  );

  const buildOptions = useCallback(
    (
      variants: ProductVariant[],
      matches: (name: string) => boolean,
    ): VariantOption[] => {
      const map = new Map<string, VariantOption>();
      variants.forEach((variant) => {
        const opt = variant.selectedOptions?.find((o) => matches(o.name));
        if (opt && !map.has(opt.value)) {
          map.set(opt.value, {
            value: opt.value,
            variant,
            imageUrl: swatchUrl(opt.value, variant),
          });
        }
      });
      return Array.from(map.values());
    },
    [swatchUrl],
  );

  const colorOptions = useMemo(
    () =>
      hasColorOption ? buildOptions(product.variants, isColorOption) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [product.variants, hasColorOption, buildOptions],
  );

  // Cushion фильтруем по выбранному цвету — как в старом виджете
  const cushionOptions = useMemo(() => {
    if (!hasCushionOption) return [];
    const variants = selectedColor
      ? product.variants.filter((v) =>
          v.selectedOptions?.some(
            (o) => isColorOption(o.name) && o.value === selectedColor,
          ),
        )
      : product.variants;
    return buildOptions(variants, isCushionOption);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.variants, hasCushionOption, selectedColor, buildOptions]);

  const productImage = useMemo(
    () =>
      selectedVariant?.variantDetails?.image?.url ||
      selectedVariant?.variantDetails?.product?.featuredImage?.url ||
      product.variants[0]?.variantDetails?.image?.url ||
      product.variants[0]?.variantDetails?.product?.featuredImage?.url ||
      "",
    [selectedVariant, product.variants],
  );

  // Цена берётся из marketsPrice текущего маркетплейса, иначе — базовая
  const { price, currencyCode } = useMemo(() => {
    const details = selectedVariant?.variantDetails;
    if (!details) return { price: "", currencyCode: "" };

    let price = details.price || "";
    let currencyCode = details.currencyCode || "";

    if (currentMarketplace && details.marketsPrice) {
      const marketPrice = details.marketsPrice.find(
        (mp) => mp.countryCode === currentMarketplace,
      );
      if (marketPrice) {
        price = marketPrice.price || price;
        currencyCode = marketPrice.currencyCode || currencyCode;
      }
    }

    return { price, currencyCode };
  }, [selectedVariant, currentMarketplace]);

  const productUrl = useMemo(() => {
    const handle = product.variants[0]?.variantDetails?.product?.handle;
    if (!handle) return "";
    try {
      const url = new URL(window.location.href);
      const base = `${url.origin}${url.pathname.replace(/\/[^/]*$/, "/")}`;
      return `${base}${handle}`;
    } catch {
      return "";
    }
  }, [product.variants]);

  return {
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
  };
}
