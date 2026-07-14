import { useState } from "react";
import {
  Card,
  BlockStack,
  InlineStack,
  Text,
  TextField,
  Select,
} from "@shopify/polaris";
import type { BaseWidgetSettingsProps, AccessoriesTexts } from "../types";
import { AccessoriesWidgetPreview } from "./AccessoriesWidgetPreview";
import { ACCESSORIES_DEFAULTS, withAccessoriesDefaults } from "./accessoriesDefaults";

/** Поле выбора цвета: нативный color input + текстовое поле для HEX. */
function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <InlineStack gap="200" blockAlign="center">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        style={{
          width: 40,
          height: 40,
          border: "1px solid #ddd",
          borderRadius: 8,
          padding: 2,
          cursor: "pointer",
          background: "transparent",
        }}
      />
      <div style={{ flex: 1, minWidth: 180 }}>
        <TextField
          label={label}
          value={value}
          onChange={onChange}
          autoComplete="off"
        />
      </div>
    </InlineStack>
  );
}

export function AccessoriesWidgetSettings({
  appearanceTexts: initialAppearanceTexts,
  availableLocales,
  onSave,
  isSaving = false,
}: BaseWidgetSettingsProps) {
  const initialLocale = Object.keys(initialAppearanceTexts)[0] || "en";
  const [currentLocale, setCurrentLocale] = useState(initialLocale);

  // Приводим сохранённые тексты к AccessoriesTexts, подмешивая дефолты.
  // Виджет мог быть склонирован из products-page — тогда часть полей
  // (title, widgetBackgroundColor, buttonBackgroundColor) переиспользуется,
  // а поля скидок просто игнорируются.
  const [textsByLocale, setTextsByLocale] = useState<
    Record<string, AccessoriesTexts>
  >(() => {
    const converted: Record<string, AccessoriesTexts> = {};
    Object.keys(initialAppearanceTexts ?? {}).forEach((locale) => {
      converted[locale] = withAccessoriesDefaults(
        initialAppearanceTexts[locale] as Partial<AccessoriesTexts>,
      );
    });
    if (Object.keys(converted).length === 0) {
      converted.en = { ...ACCESSORIES_DEFAULTS };
    }
    return converted;
  });

  const currentTexts = withAccessoriesDefaults(
    textsByLocale[currentLocale] ?? textsByLocale.en,
  );

  const handleChange = (key: keyof AccessoriesTexts, value: string) => {
    setTextsByLocale((prev) => ({
      ...prev,
      [currentLocale]: { ...currentTexts, ...prev[currentLocale], [key]: value },
    }));
  };

  return (
    <BlockStack gap="200">
      <Card>
        <BlockStack gap="300">
          <Text as="h3" variant="headingMd">
            Accessories Widget Settings
          </Text>
          <Text as="p" tone="subdued" variant="bodySm">
            A simple accessory list on the product page: image, title, price and
            an add-to-cart button per row. No bundle discount — each product is
            added independently.
          </Text>

          <Select
            label="Language"
            options={availableLocales.map((loc) => ({
              label: loc,
              value: loc,
            }))}
            value={currentLocale}
            onChange={setCurrentLocale}
          />

          <TextField
            label="Title"
            value={currentTexts.title}
            onChange={(v) => handleChange("title", v)}
            placeholder={ACCESSORIES_DEFAULTS.title}
            helpText="Heading shown above the list"
            autoComplete="off"
          />

          <TextField
            label="Add to cart label"
            value={currentTexts.addToCartLabel}
            onChange={(v) => handleChange("addToCartLabel", v)}
            placeholder={ACCESSORIES_DEFAULTS.addToCartLabel}
            helpText="Accessibility label for the cart icon button"
            autoComplete="off"
          />

          <Text as="h4" variant="headingSm">
            Colors
          </Text>

          <ColorField
            label="Widget background"
            value={currentTexts.widgetBackgroundColor}
            onChange={(v) => handleChange("widgetBackgroundColor", v)}
          />
          <ColorField
            label="Title color"
            value={currentTexts.titleColor}
            onChange={(v) => handleChange("titleColor", v)}
          />
          <ColorField
            label="Product title color"
            value={currentTexts.productTitleColor}
            onChange={(v) => handleChange("productTitleColor", v)}
          />
          <ColorField
            label="Price color"
            value={currentTexts.priceColor}
            onChange={(v) => handleChange("priceColor", v)}
          />
          <ColorField
            label="Button background"
            value={currentTexts.buttonBackgroundColor}
            onChange={(v) => handleChange("buttonBackgroundColor", v)}
          />
          <ColorField
            label="Button icon color"
            value={currentTexts.buttonIconColor}
            onChange={(v) => handleChange("buttonIconColor", v)}
          />

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => onSave(textsByLocale)}
              disabled={isSaving}
              style={{
                padding: "10px 18px",
                borderRadius: 8,
                border: "1px solid #4B3E34",
                background: "#4B3E34",
                color: "#fff",
                cursor: isSaving ? "not-allowed" : "pointer",
                fontSize: 14,
                fontWeight: 500,
                opacity: isSaving ? 0.6 : 1,
              }}
            >
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="200">
          <Text as="h3" variant="headingMd">
            Preview
          </Text>
          <AccessoriesWidgetPreview texts={currentTexts} />
        </BlockStack>
      </Card>
    </BlockStack>
  );
}
