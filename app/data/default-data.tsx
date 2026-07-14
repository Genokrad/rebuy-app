import { CartSvg, PageSvg, ProductSvg } from "../svg";

export const widgetCards = [
  {
    id: "products-page",
    // title: "Products page",
    title: "Create widget",
    type: "products-page",
    description: "Create an upsell widget on the product page",
    icon: <ProductSvg />,
  },
  {
    id: "products-page-accessories",
    title: "Accessories widget",
    type: "products-page-accessories",
    description:
      "Simple accessory list on the product page: image, title, price and an add-to-cart button per row. No bundle discount.",
    icon: <ProductSvg />,
  },
  {
    id: "cart",
    title: "Cart",
    type: "cart",
    description: "Create an upsell widget on the Cart",
    icon: <CartSvg />,
  },
  {
    id: "checkout",
    title: "Checkout page",
    type: "checkout",
    description: "Create an upsell widget on the checkout page",
    icon: <PageSvg />,
  },
];
