import { answers } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { lastPowerlineLine, powerlineProgress, whenLabel, type PendingPowerline } from "./restart";

const ZONE = "Europe/Berlin";
const ASKED = Date.parse("2026-12-25T00:31:05.000Z");
const pending: PendingPowerline = { since: ASKED, until: ASKED + 360_000, entry: 7 };

describe("powerlineProgress", () => {
  it("zeigt ohne eigenen Neustart nur, dass einer läuft", () => {
    expect(powerlineProgress(null, { zustand: "laeuft", beginn: "2026-12-25T00:31:05.400Z" }, ASKED)).toEqual({ kind: "running" });
    expect(powerlineProgress(null, { zustand: "angefordert", angefordert: "2026-12-25T00:31:05.000Z" }, ASKED)).toEqual({ kind: "running" });
    expect(powerlineProgress(null, { zustand: "geklappt", dauer: 8 }, ASKED)).toEqual({ kind: "idle" });
    expect(powerlineProgress(null, null, ASKED)).toEqual({ kind: "idle" });
    expect(powerlineProgress(null, undefined, ASKED)).toEqual({ kind: "idle" });
  });

  it("wartet, solange der Lauf läuft oder der Pi schweigt", () => {
    expect(powerlineProgress(pending, { zustand: "angefordert", angefordert: "2026-12-25T00:31:05.000Z" }, ASKED + 1_000)).toEqual({ kind: "running" });
    expect(powerlineProgress(pending, { zustand: "laeuft", schritt: "wartet", beginn: "2026-12-25T00:31:05.400Z" }, ASKED + 5_000)).toEqual({ kind: "running" });
    expect(powerlineProgress(pending, undefined, ASKED + 9_000)).toEqual({ kind: "running" });
  });

  it("nimmt das Ergebnis des eigenen Laufs, nicht das vom letzten Mal", () => {
    const old = { zustand: "keine-antwort", beginn: "2026-12-24T23:38:00.000Z" } as const;
    expect(powerlineProgress(pending, old, ASKED + 2_000)).toEqual({ kind: "running" });
    expect(powerlineProgress(pending, { zustand: "geklappt", beginn: "2026-12-25T00:31:05.400Z", dauer: 8, kabel: true }, ASKED + 12_000)).toEqual({
      kind: "done",
      text: "Geklappt: Der Powerline-Adapter war nach 8 Sekunden wieder da.",
      ok: true,
    });
    expect(powerlineProgress(pending, { zustand: "keine-antwort", beginn: "2026-12-25T00:31:05.400Z" }, ASKED + 9_000)).toMatchObject({
      kind: "done",
      ok: false,
    });
    // Stellt der Server fest, dass der Dienst den Vermerk nicht geholt hat, zählt der Zeitpunkt der Anforderung.
    expect(powerlineProgress(pending, { zustand: "nicht-gestartet", angefordert: "2026-12-25T00:31:05.000Z" }, ASKED + 21_000)).toMatchObject({
      kind: "done",
      text: "Der Neustart des Powerline-Adapters ist nicht angelaufen. Am Pi: sudo heypi powerline",
    });
  });

  it("gibt nach sechs Minuten ohne Ausgang auf", () => {
    expect(powerlineProgress(pending, undefined, ASKED + 360_001)).toEqual({ kind: "done", text: answers.powerlineNoNews, ok: false });
    expect(powerlineProgress(pending, { zustand: "laeuft", beginn: "2026-12-25T00:31:05.400Z" }, ASKED + 360_001)).toMatchObject({ kind: "done", ok: false });
  });
});

describe("whenLabel", () => {
  const now = Date.parse("2026-12-25T00:40:00+01:00");
  it("sagt heute, gestern oder das Datum, nach der Uhr an der Wand", () => {
    expect(whenLabel(Date.parse("2026-12-25T00:31:00+01:00"), now, ZONE)).toBe("heute, 00:31 Uhr");
    expect(whenLabel(Date.parse("2026-12-24T23:38:00+01:00"), now, ZONE)).toBe("gestern, 23:38 Uhr");
    expect(whenLabel(Date.parse("2026-12-20T09:05:00+01:00"), now, ZONE)).toBe("20.12., 09:05 Uhr");
    expect(whenLabel(Date.parse("2025-12-24T23:38:00+01:00"), now, ZONE)).toBe("24.12.2025, 23:38 Uhr");
  });

  it("zählt Tage über die Zeitumstellung richtig", () => {
    expect(whenLabel(Date.parse("2027-03-27T22:00:00+01:00"), Date.parse("2027-03-28T23:30:00+02:00"), ZONE)).toBe("gestern, 22:00 Uhr");
  });
});

describe("lastPowerlineLine", () => {
  const now = Date.parse("2026-12-25T00:40:00+01:00");
  it("nennt den letzten Ausgang", () => {
    expect(lastPowerlineLine({ zustand: "geklappt", beginn: "2026-12-24T23:31:05.000Z", dauer: 8 }, now, ZONE)).toBe(
      "Zuletzt heute, 00:31 Uhr: nach 8 Sekunden wieder da",
    );
    expect(lastPowerlineLine({ zustand: "keine-antwort", beginn: "2026-12-24T22:38:00.000Z" }, now, ZONE)).toBe(
      "Zuletzt gestern, 23:38 Uhr: Adapter antwortete nicht",
    );
    expect(lastPowerlineLine({ zustand: "fehler" }, now, ZONE)).toBe("Zuletzt: nicht geklappt");
  });

  it("schweigt ohne Lauf und während einer läuft", () => {
    expect(lastPowerlineLine(null, now, ZONE)).toBeNull();
    expect(lastPowerlineLine({ zustand: "bereit" }, now, ZONE)).toBeNull();
    expect(lastPowerlineLine({ zustand: "laeuft", beginn: "2026-12-24T23:31:05.000Z" }, now, ZONE)).toBeNull();
  });
});
