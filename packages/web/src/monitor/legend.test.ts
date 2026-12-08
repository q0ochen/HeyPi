import type { CalendarEntry, CalendarInfo } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { calendarKeys, HIDDEN_STORAGE_KEY, hiddenIndices, loadHidden, saveHidden, visibleEntries } from "./legend";

const CALENDARS: readonly CalendarInfo[] = [
  { name: "Termine", farbe: "#3b5bdb" },
  { name: "Familie", farbe: "#0b7285" },
  { name: "Hours", farbe: "#b35309" },
];

function entry(titel: string, kalender: number, weitere?: readonly number[]): CalendarEntry {
  return {
    id: titel,
    titel,
    beginn: "2026-12-08T09:00:00.000Z",
    ende: "2026-12-08T10:00:00.000Z",
    ganztags: false,
    abgesagt: false,
    kalender,
    ...(weitere === undefined ? {} : { weitere }),
  };
}

class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

describe("calendarKeys", () => {
  it("nimmt den Namen und zählt gleiche Namen durch", () => {
    expect(calendarKeys(CALENDARS)).toEqual(["Termine", "Familie", "Hours"]);
    expect(calendarKeys([...CALENDARS, { name: "Familie", farbe: "#a61e4d" }, { name: "Familie", farbe: "#2f7d32" }])).toEqual([
      "Termine",
      "Familie",
      "Hours",
      "Familie (2)",
      "Familie (3)",
    ]);
  });

  it("findet ausgeblendete Kalender über den Namen, auch nach dem Umsortieren", () => {
    const hidden = new Set(["Hours", "gibt es nicht mehr"]);
    expect([...hiddenIndices(calendarKeys(CALENDARS), hidden)]).toEqual([2]);
    expect([...hiddenIndices(calendarKeys([CALENDARS[2], CALENDARS[0]]), hidden)]).toEqual([0]);
  });
});

describe("visibleEntries", () => {
  const entries = [entry("Zahnarzt", 0), entry("Geburtstag", 0, [1]), entry("Stunden", 2), entry("Treffen", 0, [2, 1])];

  it("lässt alles stehen, solange nichts ausgeblendet ist", () => {
    expect(visibleEntries(entries, new Set())).toBe(entries);
  });

  it("lässt Termine ausgeblendeter Kalender weg", () => {
    expect(visibleEntries(entries, new Set([2])).map((item) => item.titel)).toEqual(["Zahnarzt", "Geburtstag", "Treffen"]);
  });

  it("zeigt einen doppelten Termin im ersten sichtbaren weiteren Kalender", () => {
    const shown = visibleEntries(entries, new Set([0]));
    expect(shown.map((item) => [item.titel, item.kalender])).toEqual([
      ["Geburtstag", 1],
      ["Stunden", 2],
      ["Treffen", 2],
    ]);
    // Der ursprüngliche Kalender steht danach unter „weitere“ (für die Detailansicht).
    expect(shown.find((item) => item.titel === "Treffen")?.weitere).toEqual([0, 1]);
    expect(visibleEntries(entries, new Set([0, 2])).map((item) => [item.titel, item.kalender])).toEqual([
      ["Geburtstag", 1],
      ["Treffen", 1],
    ]);
    expect(visibleEntries(entries, new Set([0, 1, 2]))).toEqual([]);
  });
});

describe("loadHidden und saveHidden", () => {
  it("speichert sortiert und liest wieder", () => {
    const storage = new MemoryStorage();
    saveHidden(new Set(["Hours", "Familie"]), storage);
    expect(storage.items.get(HIDDEN_STORAGE_KEY)).toBe('["Familie","Hours"]');
    expect(loadHidden(storage)).toEqual(new Set(["Familie", "Hours"]));
    saveHidden(new Set(), storage);
    expect(storage.items.has(HIDDEN_STORAGE_KEY)).toBe(false);
    expect(loadHidden(storage)).toEqual(new Set());
  });

  it("übersteht Kaputtes und fehlenden Speicher", () => {
    const storage = new MemoryStorage();
    storage.setItem(HIDDEN_STORAGE_KEY, "{kaputt");
    expect(loadHidden(storage)).toEqual(new Set());
    storage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(["Hours", 3, null]));
    expect(loadHidden(storage)).toEqual(new Set(["Hours"]));
    expect(loadHidden(null)).toEqual(new Set());
    expect(() => saveHidden(new Set(["Hours"]), null)).not.toThrow();
    const full = {
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => undefined,
    };
    expect(() => saveHidden(new Set(["Hours"]), full)).not.toThrow();
  });
});
