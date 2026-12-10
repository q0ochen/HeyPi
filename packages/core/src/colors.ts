/** Kalenderfarben: Schreibweise prüfen und Schrift darauf lesbar halten. */

/** „#abc“, „#aabbcc“, auch ohne #, beliebige Groß- und Kleinschreibung → „#aabbcc“; sonst `null`. */
export function normalizeColor(value: string): string | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (match === null) return null;
  const hex = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join("") : match[1];
  return `#${hex.toLowerCase()}`;
}

/** Relative Helligkeit nach WCAG 2: 0 ist Schwarz, 1 ist Weiß. Unlesbare Farben zählen als Schwarz. */
export function relativeLuminance(color: string): number {
  const hex = normalizeColor(color);
  if (hex === null) return 0;
  const channel = (offset: number): number => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export const LIGHT_TEXT = "#ffffff";
export const DARK_TEXT = "#1f1f1f";

/**
 * Schrift auf einer Kalenderfarbe: weiß, solange sie mindestens 3:1 Kontrast hat (WCAG für große Schrift), sonst
 * dunkel. So hält es auch Google Kalender: weiß auf Rot, Grün und Grau, dunkel auf Hellblau, Rosa und Gelbgrün.
 */
export function textColorOn(color: string): string {
  return relativeLuminance(color) > 0.3 ? DARK_TEXT : LIGHT_TEXT;
}
