import type { AccessoriesTexts } from "../types";
import { withAccessoriesDefaults } from "./accessoriesDefaults";

const MOCK_ITEMS = [
  { title: "Beige mat M01", price: "3 291 ₴" },
  { title: "Kids rope swing for home", price: "1 299 ₴" },
  { title: "Double-sided slide, natural wood", price: "2 206 ₴" },
];

/** Иконка корзины с плюсом — та же, что рендерится на витрине. */
function CartPlusIcon({ color }: { color: string }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="9" cy="20" r="1.4" fill={color} stroke="none" />
      <circle cx="18" cy="20" r="1.4" fill={color} stroke="none" />
      <path d="M2 3h2.2l2.2 11.2a1.5 1.5 0 0 0 1.5 1.2h8.9a1.5 1.5 0 0 0 1.5-1.2L20 7H5" />
      <path d="M13 10h4M15 8v4" />
    </svg>
  );
}

export function AccessoriesWidgetPreview({
  texts,
}: {
  texts: AccessoriesTexts;
}) {
  const t = withAccessoriesDefaults(texts);

  return (
    <div
      style={{
        background: t.widgetBackgroundColor,
        borderRadius: 16,
        padding: 24,
      }}
    >
      <h2
        style={{
          color: t.titleColor,
          fontSize: 24,
          fontWeight: 700,
          margin: "0 0 20px",
        }}
      >
        {t.title}
      </h2>

      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "flex",
          flexDirection: "column",
          gap: 20,
        }}
      >
        {MOCK_ITEMS.map((item) => (
          <li
            key={item.title}
            style={{ display: "flex", alignItems: "center", gap: 16 }}
          >
            <div
              style={{
                width: 62,
                height: 62,
                borderRadius: 10,
                flexShrink: 0,
                background: "rgba(0,0,0,0.06)",
              }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  color: t.productTitleColor,
                  fontSize: 15,
                  marginBottom: 6,
                }}
              >
                {item.title}
              </div>
              <div
                style={{
                  color: t.priceColor,
                  fontSize: 17,
                  fontWeight: 700,
                }}
              >
                {item.price}
              </div>
            </div>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 10,
                flexShrink: 0,
                background: t.buttonBackgroundColor,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
              aria-label={t.addToCartLabel}
            >
              <CartPlusIcon color={t.buttonIconColor} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
