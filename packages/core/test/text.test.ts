import { describe, expect, it } from "vitest";
import { answers, listArtists } from "../src/answers";
import { koelnerPhonetik } from "../src/text/koelnerPhonetik";
import { normalizeGerman } from "../src/text/normalize";
import { findNumber, parseNumberWord } from "../src/text/numbers";

describe("Zahlen", () => {
  it.each([
    ["30", 30],
    ["30%", 30],
    ["100", 100],
    ["dreißig", 30],
    ["fünfundzwanzig", 25],
    ["einundzwanzig", 21],
    ["zwölf", 12],
    ["hundert", 100],
  ])("„%s“ → %i", (word, value) => {
    expect(parseNumberWord(word)).toBe(value);
  });

  it("lehnt Unpassendes ab", () => {
    expect(parseNumberWord("101")).toBeNull();
    expect(parseNumberWord("lauter")).toBeNull();
  });

  it("setzt getrennt erkannte Zahlwörter zusammen", () => {
    expect(findNumber(["lautstaerke", "fuenf", "und", "zwanzig"])).toBe(25);
    expect(findNumber(["lautstaerke", "hoch"])).toBeNull();
  });
});

describe("Text", () => {
  it("vereinheitlicht Umlaute und Satzzeichen", () => {
    expect(normalizeGerman("Lautstärke: Größer!")).toBe("lautstaerke groesser");
  });

  it("kodiert ähnlich Klingendes gleich", () => {
    expect(koelnerPhonetik.encode("Norah")).toBe(koelnerPhonetik.encode("Nora"));
  });
});

describe("Antworten", () => {
  it("nennt Künstler in natürlicher Form", () => {
    expect(listArtists([])).toBe("");
    expect(listArtists(["A"])).toBe("A");
    expect(listArtists(["A", "B", "C"])).toBe("A, B und C");
  });

  it("sagt, was gespielt wird", () => {
    expect(answers.played({ kind: "artist", name: "Norah Jones", artists: [] })).toBe("Ich spiele Musik von Norah Jones.");
    expect(answers.played({ kind: "track", name: "Hallelujah", artists: ["Leonard Cohen"] })).toBe("Ich spiele Hallelujah von Leonard Cohen.");
    expect(answers.nowPlaying(null)).toBe("Gerade läuft nichts.");
    expect(answers.volume(30)).toBe("Lautstärke 30 Prozent.");
  });
});
