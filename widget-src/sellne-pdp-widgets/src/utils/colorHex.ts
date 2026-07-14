import { normalizeColorForAsset } from "./colorNormalizer";

/**
 * HEX-цвета для свотчей — фолбэк, когда картинка свотча не найдена (404).
 *
 * Ключи совпадают с каноническими названиями из normalizeColorForAsset,
 * поэтому работает для любого языка ("Graphit", "графит" -> "graphite").
 */
const COLOR_HEX: Record<string, string> = {
  beige: "#E4D5B7",
  "beige-1": "#EFE2CC",
  ivory: "#F6F2E7",
  gray: "#9E9E9E",
  graphite: "#4A4A4A",
  pink: "#E8B4B8",
  blue: "#A3C1DA",
  green: "#A8C3A0",
};

/** Цвета, которым нужна видимая обводка — иначе сливаются с белым фоном. */
const LIGHT_COLORS = new Set(["ivory", "beige", "beige-1"]);

/**
 * Подбирает цвет заливки кружка по названию варианта.
 * Если название неизвестно, пробуем отдать его браузеру как есть
 * (сработает для валидных CSS-цветов вроде "red"), иначе — нейтральный серый.
 */
export function resolveSwatchColor(value: string): string {
  const normalized = normalizeColorForAsset(value);

  if (COLOR_HEX[normalized]) {
    return COLOR_HEX[normalized];
  }

  // Возможно, это уже валидный CSS-цвет ("red", "#fff", "navy")
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(normalized)) {
    return normalized;
  }
  if (/^[a-z]+$/.test(normalized) && isCssColor(normalized)) {
    return normalized;
  }

  return "#D9D9D9";
}

export function isLightSwatch(value: string): boolean {
  return LIGHT_COLORS.has(normalizeColorForAsset(value));
}

/** Проверяет, понимает ли браузер такое название цвета. */
function isCssColor(name: string): boolean {
  if (typeof document === "undefined") return false;
  const probe = new Option().style;
  probe.color = "";
  probe.color = name;
  return probe.color !== "";
}
