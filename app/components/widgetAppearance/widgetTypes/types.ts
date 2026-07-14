export type WidgetType =
  | "products-page"
  | "products-page-accessories"
  | "cart"
  | "checkout";

// PreviewTexts используется для products-page виджета
export interface PreviewTexts {
  title?: string;
  addedText?: string;
  addText?: string;
  totalPriceLabel?: string;
  discountText?: string;
  addToCartText?: string;
  maxDiscountText?: string;
  nextDiscountText?: string;
  widgetBackgroundColor?: string;
  buttonBackgroundColor?: string;
  addedButtonBackgroundColor?: string;
}

// AccessoriesTexts используется для products-page-accessories виджета.
// Это простой список аксессуаров на PDP: картинка, название, цена и кнопка
// "в корзину" на каждой строке. Скидок здесь нет — поэтому нет ни полей
// discountText/maxDiscountText, ни totalPriceLabel.
export interface AccessoriesTexts {
  title?: string;
  addToCartLabel?: string; // aria-label для кнопки-иконки
  widgetBackgroundColor?: string;
  titleColor?: string;
  productTitleColor?: string;
  priceColor?: string;
  buttonBackgroundColor?: string;
  buttonIconColor?: string;
}

// CheckoutTexts используется для checkout виджета
export interface CheckoutTexts {
  heading?: string;
  buttonText?: string;
  buttonVariant?: "primary" | "secondary" | "plain";
}

export type AnyWidgetTexts = PreviewTexts | CheckoutTexts | AccessoriesTexts;

export interface BaseWidgetSettingsProps {
  widgetId: string;
  widgetType: WidgetType;
  settings: any;
  appearanceTexts: Record<string, AnyWidgetTexts>;
  availableLocales: string[];
  onSave: (appearanceTexts: Record<string, AnyWidgetTexts>) => void;
  isSaving?: boolean;
}

export interface WidgetSettingsComponent {
  (props: BaseWidgetSettingsProps): JSX.Element;
}
