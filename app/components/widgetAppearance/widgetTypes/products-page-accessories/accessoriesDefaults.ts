import type { AccessoriesTexts } from "../types";

/**
 * Дефолты виджета "Accessories" (products-page-accessories).
 * Значения подобраны под референс-макет: кремовый фон, тёмный заголовок,
 * терракотовое название товара и такая же квадратная кнопка-корзина.
 */
export const ACCESSORIES_DEFAULTS: Required<AccessoriesTexts> = {
  title: "Accessories",
  addToCartLabel: "Add to cart",
  widgetBackgroundColor: "#FBF8F2",
  titleColor: "#232323",
  productTitleColor: "#A9673E",
  priceColor: "#1A1A1A",
  buttonBackgroundColor: "#A9673E",
  buttonIconColor: "#FFFFFF",
};

/** Сливает сохранённые тексты с дефолтами. */
export function withAccessoriesDefaults(
  texts?: Partial<AccessoriesTexts> | null,
): Required<AccessoriesTexts> {
  return { ...ACCESSORIES_DEFAULTS, ...(texts ?? {}) };
}
