import { describe, expect, it } from "vitest";
import { AT_DRAFT, MAX_HISTORY, newer, older, parseHistory, remember, type Recall } from "./history";

describe("Verlauf der Eingaben", () => {
  it("merkt sich jede Eingabe einmal, an der Stelle der letzten Verwendung", () => {
    let entries: string[] = [];
    for (const text of ["spiel Queen", "Pause", "weiter", "  Pause ", "", "   "]) entries = remember(entries, text);
    expect(entries).toEqual(["spiel Queen", "weiter", "Pause"]);
  });

  it("hält höchstens 50 Eingaben", () => {
    let entries: string[] = [];
    for (let i = 1; i <= MAX_HISTORY + 5; i++) entries = remember(entries, `Lautstärke ${i}`);
    expect(entries).toHaveLength(MAX_HISTORY);
    expect(entries[0]).toBe("Lautstärke 6");
    expect(entries.at(-1)).toBe(`Lautstärke ${MAX_HISTORY + 5}`);
  });

  it("geht mit ↑ zurück und mit ↓ wieder vor bis zum Getippten", () => {
    const entries = ["spiel Queen", "Pause", "weiter"];
    let recall: Recall = AT_DRAFT;
    const texts: string[] = [];
    const up = (current: string) => {
      const step = older(entries, recall, current);
      if (step !== null) ({ recall } = step);
      texts.push(step?.text ?? "–");
    };
    const down = () => {
      const step = newer(entries, recall);
      if (step !== null) ({ recall } = step);
      texts.push(step?.text ?? "–");
    };
    up("spiel No");
    up("weiter");
    up("Pause");
    up("spiel Queen");
    down();
    down();
    down();
    down();
    expect(texts).toEqual(["weiter", "Pause", "spiel Queen", "–", "Pause", "weiter", "spiel No", "–"]);
    expect(recall).toEqual(AT_DRAFT);
  });

  it("tut ohne Verlauf nichts", () => {
    expect(older([], AT_DRAFT, "abc")).toBeNull();
    expect(newer([], AT_DRAFT)).toBeNull();
  });

  it("liest nur Brauchbares aus dem Speicher", () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory("kaputt")).toEqual([]);
    expect(parseHistory('{"a":1}')).toEqual([]);
    expect(parseHistory('["Pause", 3, "", "weiter"]')).toEqual(["Pause", "weiter"]);
  });
});
