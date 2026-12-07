import { normalizeGerman } from "./normalize";

const UNITS = [
  "null", "eins", "zwei", "drei", "vier", "fuenf", "sechs", "sieben", "acht", "neun",
  "zehn", "elf", "zwoelf", "dreizehn", "vierzehn", "fuenfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn",
];
const TENS = ["", "", "zwanzig", "dreissig", "vierzig", "fuenfzig", "sechzig", "siebzig", "achtzig", "neunzig"];

/** Normalisierte Zahlwörter von null bis hundert, z. B. „fuenfundzwanzig“ → 25. */
const NUMBER_WORDS: ReadonlyMap<string, number> = (() => {
  const words = new Map<string, number>();
  UNITS.forEach((word, value) => words.set(word, value));
  words.set("ein", 1);
  words.set("eine", 1);
  words.set("zwo", 2);
  for (let ten = 2; ten <= 9; ten++) {
    words.set(TENS[ten], ten * 10);
    for (let unit = 1; unit <= 9; unit++) {
      const prefix = unit === 1 ? "ein" : UNITS[unit];
      words.set(`${prefix}und${TENS[ten]}`, ten * 10 + unit);
    }
  }
  words.set("hundert", 100);
  words.set("einhundert", 100);
  return words;
})();

/**
 * Liest eine Zahl von 0 bis 100 aus einem einzelnen Wort: Ziffern („30“, „30%“) oder Zahlwort („dreißig“).
 * Gibt `null` zurück, wenn das Wort keine solche Zahl ist.
 */
export function parseNumberWord(word: string): number | null {
  const digits = /^(\d{1,3})%?$/.exec(word.trim());
  if (digits) {
    const value = Number(digits[1]);
    return value <= 100 ? value : null;
  }
  const normalized = normalizeGerman(word).replace(/ /g, "");
  return NUMBER_WORDS.get(normalized) ?? null;
}

/**
 * Sucht in normalisierten Wörtern die erste Zahl von 0 bis 100. Getrennt erkannte Zahlwörter
 * („fünf und zwanzig“) werden zusammengesetzt.
 */
export function findNumber(tokens: readonly string[]): number | null {
  for (let start = 0; start < tokens.length; start++) {
    for (let length = Math.min(3, tokens.length - start); length >= 1; length--) {
      const value = parseNumberWord(tokens.slice(start, start + length).join(""));
      if (value !== null) return value;
    }
  }
  return null;
}
