import type { CalendarEntry } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { placeSideBySide, stackBars } from "./layout";
import { buildWeek, DEFAULT_FIRST_HOUR, DEFAULT_LAST_HOUR } from "./week";

const ZONE = "Europe/Berlin";
const MONDAY = "2026-12-07";
/** Dienstag, 8. Dezember 2026, 16:25 Uhr in Berlin. */
const NOW = Date.parse("2026-12-08T15:25:00Z");

let counter = 0;
function timed(title: string, start: string, end: string, extra: Partial<CalendarEntry> = {}): CalendarEntry {
  return {
    id: `t${counter++}`,
    titel: title,
    beginn: new Date(`${start}+01:00`).toISOString(),
    ende: new Date(`${end}+01:00`).toISOString(),
    ganztags: false,
    abgesagt: false,
    kalender: 0,
    ...extra,
  };
}

function allDay(title: string, from: string, until: string): CalendarEntry {
  return { id: `a${counter++}`, titel: title, beginn: from, ende: until, ganztags: true, abgesagt: false, kalender: 0 };
}

describe("Anordnung", () => {
  const span = (item: { start: number; end: number }) => item;

  it("stellt überlappende Termine nebeneinander, getrennte Gruppen bleiben breit", () => {
    const items = [
      { name: "A", start: 480, end: 570 },
      { name: "B", start: 540, end: 600 },
      { name: "C", start: 585, end: 620 },
      { name: "D", start: 700, end: 760 },
    ];
    const placed = Object.fromEntries(placeSideBySide(items, span).map((p) => [p.item.name, [p.lane, p.lanes]]));
    expect(placed).toEqual({ A: [0, 2], B: [1, 2], C: [0, 2], D: [0, 1] });
  });

  it("legt drei gleichzeitige Termine in drei Spalten", () => {
    const items = [
      { name: "A", start: 600, end: 660 },
      { name: "B", start: 600, end: 630 },
      { name: "C", start: 610, end: 640 },
    ];
    const placed = placeSideBySide(items, span);
    expect(placed.map((p) => p.lanes)).toEqual([3, 3, 3]);
    expect(new Set(placed.map((p) => p.lane))).toEqual(new Set([0, 1, 2]));
  });

  it("stapelt ganztägige Balken, die sich überschneiden", () => {
    const bars = [
      { name: "Fahrt", first: 2, last: 4 },
      { name: "Ferien", first: 0, last: 6 },
      { name: "Geburtstag", first: 5, last: 5 },
    ];
    const { placed, rows } = stackBars(bars, (bar) => bar);
    expect(rows).toBe(2);
    expect(Object.fromEntries(placed.map((p) => [p.item.name, p.row]))).toEqual({ Ferien: 0, Fahrt: 1, Geburtstag: 1 });
  });
});

describe("Wochenansicht", () => {
  it("hat Kopf, Tage und die Jetzt-Linie am heutigen Dienstag", () => {
    const view = buildWeek(MONDAY, [], ZONE, NOW);
    expect(view.title).toBe("KW 50 · 7.–13. Dezember 2026");
    expect(view.days.map((day) => day.label)).toEqual(["Mo 7.12.", "Di 8.12.", "Mi 9.12.", "Do 10.12.", "Fr 11.12.", "Sa 12.12.", "So 13.12."]);
    expect(view.days.map((day) => [day.today, day.past])).toEqual([
      [false, true],
      [true, false],
      [false, false],
      [false, false],
      [false, false],
      [false, false],
      [false, false],
    ]);
    expect(view.now).toEqual({ column: 1, minute: 16 * 60 + 25 });
    expect([view.firstHour, view.lastHour]).toEqual([DEFAULT_FIRST_HOUR, DEFAULT_LAST_HOUR]);
    expect(buildWeek("2026-12-14", [], ZONE, NOW).now).toBeNull();
  });

  it("legt Termine in Spalten und Minuten, mit Uhrzeit und vergangen/abgelehnt", () => {
    const view = buildWeek(
      MONDAY,
      [
        timed("Mathe", "2026-12-07T08:00:00", "2026-12-07T09:30:00"),
        timed("Training", "2026-12-11T16:00:00", "2026-12-11T17:30:00"),
        timed("Elternabend", "2026-12-10T18:00:00", "2026-12-10T19:30:00", { abgesagt: true }),
      ],
      ZONE,
      NOW,
    );
    const byTitle = Object.fromEntries(view.timed.map((block) => [block.entry.titel, block]));
    expect(byTitle.Mathe).toMatchObject({ column: 0, startMinute: 480, endMinute: 570, time: "8:00–9:30", past: true });
    expect(byTitle.Training).toMatchObject({ column: 4, startMinute: 960, endMinute: 1050, past: false });
    expect(byTitle.Elternabend.entry.abgesagt).toBe(true);
  });

  it("erweitert das Raster für frühe und späte Termine", () => {
    const view = buildWeek(
      MONDAY,
      [timed("Frühdienst", "2026-12-08T05:30:00", "2026-12-08T06:30:00"), timed("Konzert", "2026-12-12T20:00:00", "2026-12-12T22:15:00")],
      ZONE,
      NOW,
    );
    expect([view.firstHour, view.lastHour]).toEqual([5, 23]);
  });

  it("stellt nur nebeneinander, was sich zeitlich überschneidet, und zeichnet nie in den nächsten Termin", () => {
    const view = buildWeek(
      MONDAY,
      [
        timed("Mails", "2026-12-08T13:30:00", "2026-12-08T13:45:00"),
        timed("Konferenz", "2026-12-08T13:45:00", "2026-12-08T14:30:00"),
        timed("Anruf", "2026-12-08T15:00:00", "2026-12-08T15:10:00"),
        timed("Pause", "2026-12-08T15:20:00", "2026-12-08T16:00:00"),
        timed("Erinnerung", "2026-12-08T17:00:00", "2026-12-08T17:00:00"),
        timed("Training", "2026-12-08T17:00:00", "2026-12-08T18:00:00"),
        timed("Notiz", "2026-12-08T19:00:00", "2026-12-08T19:05:00"),
      ],
      ZONE,
      NOW,
    );
    const byTitle = Object.fromEntries(view.timed.map((block) => [block.entry.titel, block]));
    // Grenzen sich berühren: nicht nebeneinander, und der kurze Termin endet am Beginn des nächsten.
    expect([byTitle.Mails.lanes, byTitle.Konferenz.lanes]).toEqual([1, 1]);
    expect(byTitle.Mails.drawEndMinute).toBe(13 * 60 + 45);
    // Kurzer Termin wirkt länger, aber nur bis zum nächsten (15:20).
    expect(byTitle.Anruf.drawEndMinute).toBe(15 * 60 + 20);
    expect([byTitle.Anruf.lanes, byTitle.Pause.lanes]).toEqual([1, 1]);
    // Ohne Dauer zur selben Zeit wie ein anderer: nebeneinander.
    expect([byTitle.Erinnerung.lanes, byTitle.Training.lanes]).toEqual([2, 2]);
    // Frei danach: 30 Minuten zum Lesen.
    expect(byTitle.Notiz.drawEndMinute).toBe(19 * 60 + 30);
    // Auf jedem Tag decken sich keine zwei gezeichneten Termine derselben Spalte.
    for (const a of view.timed) {
      for (const b of view.timed) {
        if (a === b || a.column !== b.column || a.lane !== b.lane || a.lanes !== b.lanes) continue;
        const apart = a.drawEndMinute <= b.startMinute || b.drawEndMinute <= a.startMinute;
        expect(apart, `${a.entry.titel} / ${b.entry.titel}`).toBe(true);
      }
    }
  });

  it("zeigt auf Wunsch den ganzen Tag (zum Scrollen am Monitor)", () => {
    const view = buildWeek(MONDAY, [timed("Konzert", "2026-12-12T20:00:00", "2026-12-12T22:15:00")], ZONE, NOW, { fullDay: true });
    expect([view.firstHour, view.lastHour]).toEqual([0, 24]);
    expect(view.timed[0]).toMatchObject({ startMinute: 20 * 60, endMinute: 22 * 60 + 15 });
  });

  it("teilt Termine über Mitternacht auf zwei Tage", () => {
    const view = buildWeek(MONDAY, [timed("Nachtfahrt", "2026-12-11T22:00:00", "2026-12-12T02:00:00")], ZONE, NOW);
    expect(view.timed.map((block) => [block.column, block.startMinute, block.endMinute, block.continuesBefore, block.continuesAfter])).toEqual([
      [4, 22 * 60, 24 * 60, false, true],
    ]);
    // Der Teil nach Mitternacht liegt vor 7 Uhr; das Raster beginnt deshalb nicht um 0 Uhr.
    expect(view.firstHour).toBe(DEFAULT_FIRST_HOUR);
    expect(view.lastHour).toBe(24);
  });

  it("zeigt ganztägige und mehrtägige Termine oben, auf die Woche zugeschnitten", () => {
    const view = buildWeek(
      MONDAY,
      [
        allDay("Ferien", "2026-12-05", "2026-12-09"),
        allDay("Klassenfahrt", "2026-12-09", "2026-12-12"),
        allDay("Neujahr", "2027-01-01", "2027-01-02"),
        timed("Tagung", "2026-12-12T10:00:00", "2026-12-14T16:00:00"),
      ],
      ZONE,
      NOW,
    );
    expect(view.allDay.map((bar) => [bar.entry.titel, bar.first, bar.last, bar.continuesBefore, bar.continuesAfter, bar.past])).toEqual([
      ["Ferien", 0, 1, true, false, false],
      ["Klassenfahrt", 2, 4, false, false, false],
      ["Tagung", 5, 6, false, true, false],
    ]);
    expect(view.allDayRows).toBe(1);
    expect(view.timed).toEqual([]);
  });

  it("rechnet in der Woche der Zeitumstellung mit Wanduhrzeit", () => {
    const view = buildWeek(
      "2026-03-23",
      [timed("Vorher", "2026-03-27T10:00:00", "2026-03-27T11:00:00"), { ...timed("Danach", "2026-03-30T10:00:00", "2026-03-30T11:00:00") }],
      ZONE,
      Date.parse("2026-03-25T12:00:00Z"),
    );
    expect(view.timed.map((block) => [block.entry.titel, block.column, block.startMinute])).toEqual([["Vorher", 4, 600]]);
    const sunday = buildWeek(
      "2026-03-23",
      [{ ...timed("Sommerzeit", "2026-03-29T00:00:00", "2026-03-29T01:00:00"), beginn: "2026-03-29T08:00:00.000Z", ende: "2026-03-29T09:00:00.000Z" }],
      ZONE,
      Date.parse("2026-03-25T12:00:00Z"),
    );
    expect(sunday.timed.map((block) => [block.column, block.startMinute, block.time])).toEqual([[6, 600, "10:00–11:00"]]);
  });
});
