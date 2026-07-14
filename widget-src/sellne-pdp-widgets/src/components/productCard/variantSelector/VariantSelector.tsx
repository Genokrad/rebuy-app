import { useState } from "react";
import styles from "../ProductCard.module.css";
import type { VariantSelectorProps } from "../../../types";
import { resolveSwatchColor, isLightSwatch } from "../../../utils/colorHex";

/**
 * Кружок варианта: показываем картинку свотча, а если её нет или она
 * не загрузилась (404) — заливаем кружок самим цветом.
 */
function Swatch({ value, imageUrl }: { value: string; imageUrl: string }) {
  const [imageFailed, setImageFailed] = useState(false);

  if (!imageUrl || imageFailed) {
    return (
      <span
        className={styles.variantsListSwatch}
        style={{
          display: "inline-block",
          width: 20,
          height: 20,
          borderRadius: "50%",
          background: resolveSwatchColor(value),
          // Светлые цвета иначе сливаются с белым фоном
          boxShadow: isLightSwatch(value)
            ? "inset 0 0 0 1px rgba(0,0,0,0.18)"
            : undefined,
        }}
        title={value}
        aria-label={value}
      />
    );
  }

  return (
    <span className={styles.variantsListSwatch}>
      <img
        src={imageUrl}
        alt={value}
        width="20"
        height="20"
        onError={() => setImageFailed(true)}
      />
    </span>
  );
}

const VariantSelector = ({
  optionName,
  optionValues,
  selectedValue,
  onSelect,
  productId,
}: VariantSelectorProps) => {
  if (optionValues.length === 0) return null;

  return (
    <div className={styles.variantsList}>
      {optionValues.map(({ value, imageUrl }) => {
        const isSelected = selectedValue === value;

        return (
          <label key={value} className={styles.variantsListItem}>
            <input
              type="radio"
              name={`sellence-${optionName.toLowerCase()}-${productId}`}
              value={value}
              checked={isSelected}
              onChange={() => onSelect(value)}
              className={styles.variantsListInput}
            />
            <Swatch value={value} imageUrl={imageUrl} />
          </label>
        );
      })}
    </div>
  );
};

export default VariantSelector;
