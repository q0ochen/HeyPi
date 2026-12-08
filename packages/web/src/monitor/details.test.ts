import type { CalendarEntry } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { attendeeText, longDate, whenText } from "./details";

const ZONE = "Europe/Berlin";

function entry(beginn: string, ende: string, ganztags = false): CalendarEntry {
  return { id: "x", titel: "Termin", beginn, ende, ganztags, abgesagt: false, kalender: 0 };
}

describe("Detailansicht", () => {
  it("schreibt das Datum aus", () => {
    expect(longDate("2026-12-09")).toBe("Mittwoch, 9. Dezember 2026");
    expect(longDate("2027-01-03")).toBe("Sonntag, 3. Januar 2027");
  });

  it("nennt Tag und Uhrzeit in der Zeitzone des Kalenders", () => {
    expect(whenText(entry("2026-12-10T17:00:00.000Z", "2026-12-10T18:30:00.000Z"), ZONE)).toBe("Donnerstag, 10. Dezember 2026 · 18:00–19:30 Uhr");
    // bis Mitternacht
    expect(whenText(entry("2026-12-11T21:00:00.000Z", "2026-12-11T23:00:00.000Z"), ZONE)).toBe("Freitag, 11. Dezember 2026 · 22:00–24:00 Uhr");
    // über Mitternacht hinaus
    expect(whenText(entry("2026-12-11T21:00:00.000Z", "2026-12-12T01:30:00.000Z"), ZONE)).toBe(
      "Freitag, 11. Dezember 2026, 22:00 Uhr – Samstag, 12. Dezember 2026, 2:30 Uhr",
    );
  });

  it("zeigt ganztägige Termine mit letztem Tag", () => {
    expect(whenText(entry("2026-12-13", "2026-12-14", true), ZONE)).toBe("Sonntag, 13. Dezember 2026 · ganztägig");
    expect(whenText(entry("2026-12-09", "2026-12-12", true), ZONE)).toBe("Mittwoch, 9. Dezember 2026 – Freitag, 11. Dezember 2026 · ganztägig");
  });

  it("übersetzt die Antworten der Eingeladenen", () => {
    expect(attendeeText({ name: "Frau Müller", antwort: "ja" })).toBe("Frau Müller – zugesagt");
    expect(attendeeText({ name: "Herr Schmidt", antwort: "offen" })).toBe("Herr Schmidt – keine Antwort");
  });
});
