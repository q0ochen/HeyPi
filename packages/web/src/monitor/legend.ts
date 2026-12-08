import type { CalendarEntry, CalendarInfo } from "@heypi/core";

/** Ausgeblendete Kalender merkt sich der Browser des Monitors, auch über einen Neustart hinweg. */
export const HIDDEN_STORAGE_KEY = "heypi.ausgeblendet";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem" | "removeItem">;

function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Schlüssel je Kalender: sein Name, damit die Auswahl hält, wenn sich die Reihenfolge ändert.
 * Gleiche Namen bekommen einen Zähler („Arbeit“, „Arbeit (2)“).
 */
export function calendarKeys(calendars: readonly CalendarInfo[]): string[] {
  const seen = new Map<string, number>();
  return calendars.map(({ name }) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} (${count})`;
  });
}

/** Indizes der ausgeblendeten Kalender. */
export function hiddenIndices(keys: readonly string[], hidden: ReadonlySet<string>): Set<number> {
  const result = new Set<number>();
  keys.forEach((key, index) => {
    if (hidden.has(key)) result.add(index);
  });
  return result;
}

/**
 * Termine der sichtbaren Kalender. Steht ein Termin auch in einem sichtbaren Kalender (`weitere`),
 * bleibt er und erscheint in dessen Farbe.
 */
export function visibleEntries(entries: readonly CalendarEntry[], hidden: ReadonlySet<number>): readonly CalendarEntry[] {
  if (hidden.size === 0) return entries;
  const result: CalendarEntry[] = [];
  for (const entry of entries) {
    if (!hidden.has(entry.kalender)) {
      result.push(entry);
      continue;
    }
    const other = entry.weitere?.find((index) => !hidden.has(index));
    if (other !== undefined) {
      result.push({ ...entry, kalender: other, weitere: [entry.kalender, ...(entry.weitere ?? []).filter((index) => index !== other)] });
    }
  }
  return result;
}

export function loadHidden(storage: ReadStorage | null = browserStorage()): Set<string> {
  try {
    const raw = storage?.getItem(HIDDEN_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveHidden(hidden: ReadonlySet<string>, storage: WriteStorage | null = browserStorage()): void {
  try {
    if (hidden.size === 0) storage?.removeItem(HIDDEN_STORAGE_KEY);
    else storage?.setItem(HIDDEN_STORAGE_KEY, JSON.stringify([...hidden].sort()));
  } catch {
    // Ohne Speicher gilt die Auswahl bis zum Neuladen.
  }
}
