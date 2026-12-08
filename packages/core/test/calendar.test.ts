import { describe, expect, it } from "vitest";
import { addDays, daysBetween, isDay, isoWeek, mondayOf, weekday, weekTitle } from "../src/calendar/dates";
import { dayAt, isTimeZone, startOfDay, wallClock, zonedToEpoch } from "../src/calendar/zone";

const BERLIN = "Europe/Berlin";

describe("Kalendertage", () => {
  it("prüft, ob es den Tag gibt", () => {
    expect(isDay("2026-12-08")).toBe(true);
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2026-02-29")).toBe(false);
    expect(isDay("2026-04-31")).toBe(false);
    expect(isDay("2026-12-8")).toBe(false);
    expect(isDay("heute")).toBe(false);
  });

  it("rechnet über Monats- und Jahresgrenzen", () => {
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(daysBetween("2026-12-07", "2026-12-14")).toBe(7);
    expect(daysBetween("2026-12-14", "2026-12-07")).toBe(-7);
  });

  it("beginnt die Woche am Montag", () => {
    expect(weekday("2026-12-07")).toBe(0);
    expect(weekday("2026-12-13")).toBe(6);
    expect(mondayOf("2026-12-08")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
  });

  it.each([
    ["2026-12-08", 2026, 50],
    ["2026-01-01", 2026, 1],
    ["2025-12-29", 2026, 1],
    ["2026-12-28", 2026, 53],
    ["2027-01-03", 2026, 53],
    ["2027-01-04", 2027, 1],
    ["2021-01-03", 2020, 53],
  ])("KW von %s: %i/%i", (day, year, week) => {
    expect(isoWeek(day)).toEqual({ year, week });
  });

  it("schreibt den Kopf der Woche", () => {
    expect(weekTitle("2026-12-07")).toBe("KW 50 · 7.–13. Dezember 2026");
    expect(weekTitle("2026-11-30")).toBe("KW 49 · 30. November – 6. Dezember 2026");
    expect(weekTitle("2026-12-28")).toBe("KW 53 · 28. Dezember 2026 – 3. Januar 2027");
  });
});

describe("Zeitzonen", () => {
  it("kennt gültige Zeitzonen", () => {
    expect(isTimeZone(BERLIN)).toBe(true);
    expect(isTimeZone("UTC")).toBe(true);
    expect(isTimeZone("Mitteleuropa")).toBe(false);
    expect(isTimeZone("")).toBe(false);
  });

  it("rechnet Wanduhrzeit in Zeitpunkte um, im Winter und im Sommer", () => {
    expect(new Date(zonedToEpoch({ year: 2026, month: 12, day: 8, hour: 10, minute: 0, second: 0 }, BERLIN)).toISOString()).toBe(
      "2026-12-08T09:00:00.000Z",
    );
    expect(new Date(zonedToEpoch({ year: 2026, month: 7, day: 1, hour: 10, minute: 0, second: 0 }, BERLIN)).toISOString()).toBe(
      "2026-07-01T08:00:00.000Z",
    );
  });

  it("überspringt die Lücke im Frühjahr und nimmt im Herbst die Winterzeit", () => {
    expect(new Date(zonedToEpoch({ year: 2026, month: 3, day: 29, hour: 2, minute: 30, second: 0 }, BERLIN)).toISOString()).toBe(
      "2026-03-29T01:30:00.000Z",
    );
    expect(new Date(zonedToEpoch({ year: 2026, month: 10, day: 25, hour: 2, minute: 30, second: 0 }, BERLIN)).toISOString()).toBe(
      "2026-10-25T01:30:00.000Z",
    );
  });

  it("liest die Wanduhr und den Tag", () => {
    const epoch = Date.parse("2026-12-08T23:30:00Z");
    expect(wallClock(epoch, BERLIN)).toEqual({ year: 2026, month: 12, day: 9, hour: 0, minute: 30, second: 0 });
    expect(dayAt(epoch, BERLIN)).toBe("2026-12-09");
    expect(dayAt(epoch, "UTC")).toBe("2026-12-08");
  });

  it("findet den Tagesbeginn auch an Umstellungstagen", () => {
    expect(new Date(startOfDay("2026-03-29", BERLIN)).toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(new Date(startOfDay("2026-03-30", BERLIN)).toISOString()).toBe("2026-03-29T22:00:00.000Z");
    expect(new Date(startOfDay("2026-10-26", BERLIN)).toISOString()).toBe("2026-10-25T23:00:00.000Z");
  });
});
