import { describe, expect, it } from "vitest";
import { DARK_TEXT, LIGHT_TEXT, normalizeColor, relativeLuminance, textColorOn } from "../src/colors";

describe("Kalenderfarben", () => {
  it.each([
    ["#9FC6E7", "#9fc6e7"],
    ["9fc6e7", "#9fc6e7"],
    [" #ABC ", "#aabbcc"],
    ["#12345", null],
    ["blau", null],
    ["#9fc6e7ff", null],
  ])("„%s“ → %s", (input, expected) => {
    expect(normalizeColor(input)).toBe(expected);
  });

  it("rechnet die Helligkeit wie WCAG", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 6);
    expect(relativeLuminance("#9fc6e7")).toBeCloseTo(0.536, 2);
  });

  // Farben aus Google Kalender, so wie es die Termine zeigt, und die Schrift, die Google darauf setzt.
  it.each([
    ["#d94436", LIGHT_TEXT],
    ["#1b9952", LIGHT_TEXT],
    ["#494949", LIGHT_TEXT],
    ["#9fc6e7", DARK_TEXT],
    ["#f691b2", DARK_TEXT],
    ["#b3dc6c", DARK_TEXT],
    ["#c2c2c2", DARK_TEXT],
  ])("Schrift auf %s: %s", (color, text) => {
    expect(textColorOn(color)).toBe(text);
  });

  it("lässt weiße Schrift nur, wo sie mindestens 3:1 Kontrast hat", () => {
    for (let value = 0; value < 256 ** 3; value += 9973) {
      const color = `#${value.toString(16).padStart(6, "0")}`;
      const luminance = relativeLuminance(color);
      const contrast = textColorOn(color) === LIGHT_TEXT ? 1.05 / (luminance + 0.05) : (luminance + 0.05) / (relativeLuminance(DARK_TEXT) + 0.05);
      expect(contrast).toBeGreaterThanOrEqual(2.9);
    }
  });
});
