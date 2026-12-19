import { describe, expect, it } from "vitest";
import { cells, covered, metrics } from "./draw";

describe("Konsole: Größe", () => {
  it("füllt mit 113 bzw. 56 Zeichen die Breite des Fernsehers", () => {
    // 960 × 540 Pixel bei Faktor 2 (Full HD), abzüglich Rand; DejaVu Sans Mono: 0,602 je Pixel Schriftgröße.
    const week = metrics(921.6, 516.24, 113, 0.602, 2);
    expect(week.fontSize).toBe(13.5);
    expect(week.lineHeight).toBe(15.5);
    expect(week.rows).toBe(33);
    expect(113 * 0.602 * week.fontSize).toBeLessThanOrEqual(921.6);
    const list = metrics(921.6, 516.24, 56, 0.602, 2);
    expect(list.fontSize).toBe(27.3);
    expect(list.rows).toBe(16);
  });

  it("bleibt bei winzigen Fenstern brauchbar", () => {
    expect(metrics(10, 10, 113, 0.602, 0)).toEqual({ fontSize: 4, lineHeight: 4, rows: 2 });
  });
});

describe("Konsole: Zeichen außerhalb der Schrift", () => {
  it("kennt die Zeichen der mitgelieferten Schrift", () => {
    for (const character of ["A", "ß", "Ł", "–", "…", "„", "€", "→", "─", "┼", "▌", "■", "□", "▶", "✗"]) expect(covered(character)).toBe(true);
    for (const character of ["👍", "日", "Ж", `e${String.fromCodePoint(0x301)}`]) expect(covered(character)).toBe(false);
  });

  it("legt fremde Zeichen in Kästchen so breit, wie der Zeichner zählt", () => {
    expect(cells("Grüße")).toEqual([{ text: "Grüße", box: 0 }]);
    expect(cells("Party 🎉 jetzt")).toEqual([
      { text: "Party ", box: 0 },
      { text: "🎉", box: 2 },
      { text: " jetzt", box: 0 },
    ]);
    expect(cells("Жк")).toEqual([
      { text: "Ж", box: 1 },
      { text: "к", box: 1 },
    ]);
  });
});
