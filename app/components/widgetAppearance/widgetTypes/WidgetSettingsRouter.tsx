import type { BaseWidgetSettingsProps } from "./types";
import { ProductsPageWidgetSettings } from "./products-page";
import { AccessoriesWidgetSettings } from "./products-page-accessories";
import { CartWidgetSettings } from "./CartWidgetSettings";
import { CheckoutWidgetSettings } from "./checkout";

export function WidgetSettingsRouter(props: BaseWidgetSettingsProps) {
  const { widgetType } = props;

  switch (widgetType) {
    case "products-page":
      return <ProductsPageWidgetSettings {...props} />;
    case "products-page-accessories":
      return <AccessoriesWidgetSettings {...props} />;
    case "cart":
      return <CartWidgetSettings {...props} />;
    case "checkout":
      return <CheckoutWidgetSettings {...props} />;
    default:
      return (
        <div>
          Unknown widget type: {widgetType}. Please use one of: products-page,
          products-page-accessories, cart, checkout
        </div>
      );
  }
}
