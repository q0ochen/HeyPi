/** Frühere Eingaben im Textfeld, wie im Terminal: ↑ holt ältere, ↓ wieder neuere. */
export const MAX_HISTORY = 50;

/**
 * Hängt eine abgeschickte Eingabe an. Eine Eingabe steht nur einmal im Verlauf, an der Stelle ihrer letzten
 * Verwendung – so reichen wenige Tastendrücke für „Pause“, „weiter“ und den letzten Musikwunsch.
 */
export function remember(entries: readonly string[], text: string, max = MAX_HISTORY): string[] {
  const value = text.trim();
  if (value.length === 0) return [...entries];
  return [...entries.filter((entry) => entry !== value), value].slice(-max);
}

/** Wo man im Verlauf steht: `index` zeigt in `entries`; `null` heißt: eigene Eingabe (`draft`). */
export interface Recall {
  readonly index: number | null;
  readonly draft: string;
}

export const AT_DRAFT: Recall = { index: null, draft: "" };

export interface Step {
  readonly recall: Recall;
  readonly text: string;
}

/** ↑: eine ältere Eingabe; beim ersten Schritt wird das Getippte zum Entwurf. `null`: nichts Älteres. */
export function older(entries: readonly string[], recall: Recall, current: string): Step | null {
  if (recall.index === null) {
    const last = entries.length - 1;
    return last < 0 ? null : { recall: { index: last, draft: current }, text: entries[last] };
  }
  if (recall.index <= 0) return null;
  const index = Math.min(recall.index, entries.length) - 1;
  return { recall: { ...recall, index }, text: entries[index] };
}

/** ↓: eine neuere Eingabe; hinter der neuesten wieder der Entwurf. `null`: schon beim Entwurf. */
export function newer(entries: readonly string[], recall: Recall): Step | null {
  if (recall.index === null) return null;
  const index = recall.index + 1;
  if (index >= entries.length) return { recall: AT_DRAFT, text: recall.draft };
  return { recall: { ...recall, index }, text: entries[index] };
}

/** Liest den gespeicherten Verlauf; Unlesbares zählt als leer. */
export function parseHistory(stored: string | null | undefined): string[] {
  if (stored === null || stored === undefined) return [];
  try {
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).slice(-MAX_HISTORY);
  } catch {
    return [];
  }
}
