import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CalendarResponse } from "@heypi/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyCalendarColors, parseCalendarColors, withCalendarColors } from "../src/calendar/colors";
import { FakeCalendar } from "../src/calendar/fake";
import { addressKey, calendarAddress, expand, IcalCalendar, parseCalendar, personalAddress, selfPerCalendar } from "../src/calendar/ical";
import { CalendarLoadError, createLoader, isValidLocation } from "../src/calendar/load";
import { CALENDAR_COLORS } from "../src/calendar/port";

const ZONE = "Europe/Berlin";
const ME = "florian@example.org";
const GOOGLE = "https://calendar.google.com/calendar/ical/florian%40example.org/private-0123456789abcdef/basic.ics";
/** Weiterer Kalender desselben Kontos: Google nennt ihn …@group.calendar.google.com. */
const WORK = "https://calendar.google.com/calendar/ical/abc123%40group.calendar.google.com/private-0123456789abcdef/basic.ics";
/** Hauptkalender eines Zweitkontos mit alter Adresse; eingeladen wird es als …@gmail.com. */
const HELPER = "https://calendar.google.com/calendar/ical/helfer%40googlemail.com/private-fedcba9876543210/basic.ics";

const BERLIN_VTIMEZONE = `BEGIN:VTIMEZONE
TZID:Europe/Berlin
X-LIC-LOCATION:Europe/Berlin
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;

/** Kalenderdatei wie von Google, mit CRLF-Zeilenenden. */
function ics(name: string, ...events: string[]): string {
  return [
    "BEGIN:VCALENDAR",
    "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${name}`,
    "X-WR-TIMEZONE:Europe/Berlin",
    BERLIN_VTIMEZONE,
    ...events,
    "END:VCALENDAR",
    "",
  ]
    .join("\n")
    .replace(/\n/g, "\r\n");
}

function vevent(...lines: string[]): string {
  return ["BEGIN:VEVENT", "DTSTAMP:20261201T120000Z", ...lines, "END:VEVENT"].join("\n");
}

function range(from: string, until: string): { start: number; end: number } {
  const start = new Date(`${from}T00:00:00+01:00`).getTime();
  const end = new Date(`${until}T00:00:00+01:00`).getTime();
  return { start, end };
}

function occurrences(text: string, from: string, until: string, self: string[] = [ME]) {
  return expand(parseCalendar(text, ZONE), range(from, until), { zone: ZONE, self: new Set(self) })
    .map((o) => ({ ...o, start: new Date(o.start).toISOString(), end: new Date(o.end).toISOString() }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

describe("iCal: Wiederholungen", () => {
  const series = ics(
    "Schule",
    vevent(
      "UID:mathe@example.org",
      "SUMMARY:Mathe 9a",
      "LOCATION:Raum 204",
      "DTSTART;TZID=Europe/Berlin:20261103T100000",
      "DTEND;TZID=Europe/Berlin:20261103T110000",
      "RRULE:FREQ=WEEKLY;BYDAY=TU",
      "EXDATE;TZID=Europe/Berlin:20261201T100000",
    ),
    vevent(
      "UID:mathe@example.org",
      "RECURRENCE-ID;TZID=Europe/Berlin:20261208T100000",
      "SUMMARY:Mathe 9a (verlegt)",
      "DTSTART;TZID=Europe/Berlin:20261208T120000",
      "DTEND;TZID=Europe/Berlin:20261208T130000",
    ),
  );

  it("lässt EXDATE weg und zeigt geänderte Vorkommen mit neuer Zeit", () => {
    const found = occurrences(series, "2026-11-23", "2026-12-21");
    expect(found.map((o) => [o.title, o.start, o.end])).toEqual([
      ["Mathe 9a", "2026-11-24T09:00:00.000Z", "2026-11-24T10:00:00.000Z"],
      ["Mathe 9a (verlegt)", "2026-12-08T11:00:00.000Z", "2026-12-08T12:00:00.000Z"],
      ["Mathe 9a", "2026-12-15T09:00:00.000Z", "2026-12-15T10:00:00.000Z"],
    ]);
    expect(found[0].location).toBe("Raum 204");
  });

  it("hält die Uhrzeit über die Zeitumstellung", () => {
    const text = ics(
      "Florian",
      vevent(
        "UID:montag@example.org",
        "SUMMARY:Wochenstart",
        "DTSTART;TZID=Europe/Berlin:20260302T100000",
        "DTEND;TZID=Europe/Berlin:20260302T103000",
        "RRULE:FREQ=WEEKLY",
      ),
    );
    expect(occurrences(text, "2026-03-23", "2026-04-06").map((o) => o.start)).toEqual([
      "2026-03-23T09:00:00.000Z",
      "2026-03-30T08:00:00.000Z",
    ]);
  });

  it("findet ein Vorkommen, das aus späteren Wochen in den Bereich verschoben wurde", () => {
    const text = ics(
      "Florian",
      vevent(
        "UID:spaeter@example.org",
        "SUMMARY:Sprechstunde",
        "DTSTART;TZID=Europe/Berlin:20261221T080000",
        "DTEND;TZID=Europe/Berlin:20261221T090000",
        "RRULE:FREQ=WEEKLY",
      ),
      vevent(
        "UID:spaeter@example.org",
        "RECURRENCE-ID;TZID=Europe/Berlin:20261221T080000",
        "SUMMARY:Sprechstunde (vorgezogen)",
        "DTSTART;TZID=Europe/Berlin:20261211T080000",
        "DTEND;TZID=Europe/Berlin:20261211T090000",
      ),
    );
    expect(occurrences(text, "2026-12-07", "2026-12-14").map((o) => [o.title, o.start])).toEqual([
      ["Sprechstunde (vorgezogen)", "2026-12-11T07:00:00.000Z"],
    ]);
  });

  it("bleibt bei einer alten täglichen Serie schnell", () => {
    const text = ics(
      "Florian",
      vevent("UID:taeglich@example.org", "SUMMARY:Zeitung", "DTSTART;TZID=Europe/Berlin:19900101T070000", "DURATION:PT15M", "RRULE:FREQ=DAILY"),
    );
    const started = performance.now();
    expect(occurrences(text, "2026-12-07", "2026-12-14")).toHaveLength(7);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});

describe("iCal: große Kalender", () => {
  it("lässt lange vergangene Einzeltermine weg, Serien und ihre Ausnahmen bleiben", () => {
    const text = ics(
      "Florian",
      vevent("UID:alt@example.org", "SUMMARY:Alt", "DTSTART;TZID=Europe/Berlin:20190301T100000", "DTEND;TZID=Europe/Berlin:20190301T110000"),
      vevent("UID:neu@example.org", "SUMMARY:Neu", "DTSTART;TZID=Europe/Berlin:20261208T100000", "DTEND;TZID=Europe/Berlin:20261208T110000"),
      vevent("UID:serie@example.org", "SUMMARY:Serie", "DTSTART;TZID=Europe/Berlin:20190304T080000", "DTEND;TZID=Europe/Berlin:20190304T090000", "RRULE:FREQ=WEEKLY"),
      vevent("UID:serie@example.org", "RECURRENCE-ID;TZID=Europe/Berlin:20190311T080000", "SUMMARY:Serie (alt verlegt)", "DTSTART;TZID=Europe/Berlin:20190311T090000", "DTEND;TZID=Europe/Berlin:20190311T100000"),
    );
    const parsed = parseCalendar(text, ZONE, "2025-11-01");
    expect(parsed.series.map((series) => series.uid).sort()).toEqual(["neu@example.org", "serie@example.org"]);
    expect(Object.keys(parsed.series.find((series) => series.uid === "serie@example.org")?.event.exceptions ?? {})).toHaveLength(1);
  });

  it("bleibt schnell, wenn die Datei eine benutzte Zeitzone nicht beschreibt", () => {
    const events = Array.from({ length: 3000 }, (_, index) =>
      vevent(`UID:e${index}@example.org`, `SUMMARY:Termin ${index}`, "DTSTART;TZID=America/New_York:20261208T090000", "DTEND;TZID=America/New_York:20261208T100000"),
    );
    const started = performance.now();
    const parsed = parseCalendar(ics("Viele", ...events), ZONE);
    expect(parsed.series).toHaveLength(3000);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});

describe("iCal: abgesagt und abgelehnt", () => {
  const text = ics(
    "Florian",
    vevent("UID:chor@example.org", "SUMMARY:Chor", "DTSTART;TZID=Europe/Berlin:20261105T190000", "DTEND;TZID=Europe/Berlin:20261105T210000", "RRULE:FREQ=WEEKLY"),
    vevent(
      "UID:chor@example.org",
      "RECURRENCE-ID;TZID=Europe/Berlin:20261210T190000",
      "STATUS:CANCELLED",
      "SUMMARY:Chor",
      "DTSTART;TZID=Europe/Berlin:20261210T190000",
      "DTEND;TZID=Europe/Berlin:20261210T210000",
    ),
    vevent("UID:storniert@example.org", "SUMMARY:Storniert", "STATUS:CANCELLED", "DTSTART:20261209T150000Z", "DTEND:20261209T160000Z"),
    vevent(
      "UID:elternabend@example.org",
      "SUMMARY:Elternabend",
      "DTSTART;TZID=Europe/Berlin:20261210T180000",
      "DTEND;TZID=Europe/Berlin:20261210T193000",
      "ORGANIZER;CN=Florian:mailto:florian@example.org",
      "ATTENDEE;CN=Florian;PARTSTAT=DECLINED;ROLE=REQ-PARTICIPANT:mailto:Florian@Example.org",
      "ATTENDEE;CN=schnippikeller@gmail.com;PARTSTAT=NEEDS-ACTION:mailto:schnippikeller@gmail.com",
    ),
    vevent(
      "UID:konferenz@example.org",
      "SUMMARY:Konferenz",
      "DTSTART;TZID=Europe/Berlin:20261211T140000",
      "DTEND;TZID=Europe/Berlin:20261211T160000",
      "ATTENDEE;PARTSTAT=ACCEPTED:mailto:florian@example.org",
      "ATTENDEE;PARTSTAT=DECLINED:mailto:kollegin@example.org",
    ),
  );

  it("lässt abgesagte Termine und abgesagte Vorkommen weg", () => {
    const titles = occurrences(text, "2026-11-30", "2026-12-14").map((o) => `${o.title} ${o.start.slice(0, 10)}`);
    expect(titles).toContain("Chor 2026-12-03");
    expect(titles).not.toContain("Chor 2026-12-10");
    expect(titles.some((title) => title.startsWith("Storniert"))).toBe(false);
  });

  it("erkennt die eigene Absage, nicht die der anderen", () => {
    const found = occurrences(text, "2026-12-07", "2026-12-14");
    expect(found.find((o) => o.title === "Elternabend")?.declined).toBe(true);
    expect(found.find((o) => o.title === "Konferenz")?.declined).toBe(false);
    expect(occurrences(text, "2026-12-07", "2026-12-14", []).find((o) => o.title === "Elternabend")?.declined).toBe(false);
  });

  it("liest die Adresse des Kalenders aus Googles Privatadresse, auch bei weiteren Kalendern", () => {
    expect(calendarAddress(GOOGLE)).toBe(ME);
    expect(calendarAddress(WORK)).toBe("abc123@group.calendar.google.com");
    expect(calendarAddress(HELPER)).toBe("helfer@gmail.com");
    expect(calendarAddress("/var/lib/heypi/ferien.ics")).toBeNull();
    expect(calendarAddress("https://calendar.google.com/calendar/ical/%E0%A4%A/private-x/basic.ics")).toBeNull();
    expect(personalAddress(GOOGLE)).toBe(ME);
    expect(personalAddress(HELPER)).toBe("helfer@gmail.com");
    expect(personalAddress(WORK)).toBeNull();
  });

  it("vergleicht Adressen ohne Rücksicht auf Schreibweise, googlemail.com wie gmail.com", () => {
    expect(addressKey(" MAILTO:Florian@GoogleMail.com")).toBe("florian@gmail.com");
    expect(addressKey("Florian@Example.org")).toBe("florian@example.org");
    expect(addressKey("x@googlemail.com.example.org")).toBe("x@googlemail.com.example.org");
  });

  it("zählt je Kalender dessen eigene Absage, Dateien nehmen die Hauptadressen", () => {
    const sets = selfPerCalendar([GOOGLE, WORK, HELPER, "/kalender/ferien.ics"], ["Zweite@Example.org"]);
    expect(sets.map((set) => [...set].sort())).toEqual([
      ["florian@example.org", "zweite@example.org"],
      ["abc123@group.calendar.google.com", "zweite@example.org"],
      ["helfer@gmail.com", "zweite@example.org"],
      ["florian@example.org", "helfer@gmail.com", "zweite@example.org"],
    ]);
  });
});

describe("Absagen wie in Google Kalender", () => {
  const WORK_SELF = "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=%s;CN=Work (fix);X-NUM-GUESTS=0:mailto:abc123@group.calendar.google.com";
  const HELPER_GUEST = "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=%s;CN=helfer@gmail.com;X-NUM-GUESTS=0:mailto:helfer@gmail.com";
  const answer = (line: string, partstat: string) => line.replace("%s", partstat);
  // So exportiert Google eine Stunde im weiteren Kalender „Work (fix)“, die an einem Tag abgelehnt ist.
  const work = ics(
    "Work (fix)",
    vevent(
      "UID:stunde@google.com",
      "SUMMARY:Ph 8.1",
      "DTSTART;TZID=Europe/Berlin:20261215T114500",
      "DTEND;TZID=Europe/Berlin:20261215T123000",
      "RRULE:FREQ=WEEKLY;BYDAY=TU",
      "ORGANIZER;CN=Work (fix):mailto:abc123@group.calendar.google.com",
      answer(HELPER_GUEST, "NEEDS-ACTION"),
      answer(WORK_SELF, "ACCEPTED"),
    ),
    vevent(
      "UID:stunde@google.com",
      "RECURRENCE-ID;TZID=Europe/Berlin:20261222T114500",
      "SUMMARY:Ph 8.1",
      "DTSTART;TZID=Europe/Berlin:20261222T114500",
      "DTEND;TZID=Europe/Berlin:20261222T123000",
      "ORGANIZER;CN=Work (fix):mailto:abc123@group.calendar.google.com",
      answer(HELPER_GUEST, "DECLINED"),
      answer(WORK_SELF, "DECLINED"),
    ),
    vevent(
      "UID:zweite-adresse@google.com",
      "SUMMARY:Konferenz",
      "DTSTART;TZID=Europe/Berlin:20261216T140000",
      "DTEND;TZID=Europe/Berlin:20261216T150000",
      answer(WORK_SELF, "ACCEPTED"),
      "ATTENDEE;PARTSTAT=DECLINED:mailto:zweite@example.org",
    ),
  );
  const main = ics(
    "Termine",
    vevent(
      "UID:schafkopf@google.com",
      "SUMMARY:Schafkopfabend",
      "DTSTART;TZID=Europe/Berlin:20261223T170000",
      "DTEND;TZID=Europe/Berlin:20261223T200000",
      "ATTENDEE;PARTSTAT=ACCEPTED:mailto:florian@example.org",
      answer(HELPER_GUEST, "DECLINED"),
    ),
    vevent(
      "UID:training@google.com",
      "SUMMARY:Training",
      "DTSTART;TZID=Europe/Berlin:20261223T190000",
      "DTEND;TZID=Europe/Berlin:20261223T203000",
      "ATTENDEE;PARTSTAT=DECLINED:mailto:florian@example.org",
      answer(HELPER_GUEST, "DECLINED"),
    ),
    vevent(
      "UID:eingeladen@google.com",
      "SUMMARY:Elternabend",
      "DTSTART;TZID=Europe/Berlin:20261217T180000",
      "DTEND;TZID=Europe/Berlin:20261217T193000",
      "ATTENDEE;PARTSTAT=ACCEPTED:mailto:florian@example.org",
      answer(WORK_SELF, "DECLINED"),
    ),
  );
  const helper = ics(
    "Work (flex)",
    vevent(
      "UID:verkauf@google.com",
      "SUMMARY:Verkauf",
      "DTSTART;TZID=Europe/Berlin:20261218T100000",
      "DTEND;TZID=Europe/Berlin:20261218T110000",
      answer(HELPER_GUEST, "DECLINED"),
    ),
    vevent(
      "UID:fremd@google.com",
      "SUMMARY:Aufsicht",
      "DTSTART;TZID=Europe/Berlin:20261218T120000",
      "DTEND;TZID=Europe/Berlin:20261218T130000",
      "ATTENDEE;PARTSTAT=ACCEPTED:mailto:helfer@googlemail.com",
      "ATTENDEE;PARTSTAT=DECLINED:mailto:florian@example.org",
    ),
  );
  const file = ics(
    "Ferien",
    vevent(
      "UID:datei@example.org",
      "SUMMARY:Ausflug",
      "DTSTART;TZID=Europe/Berlin:20261219T100000",
      "DTEND;TZID=Europe/Berlin:20261219T120000",
      "ATTENDEE;PARTSTAT=DECLINED:mailto:florian@example.org",
    ),
  );
  const sources: Record<string, string> = { [GOOGLE]: main, [WORK]: work, [HELPER]: helper, "/kalender/ferien.ics": file };

  async function declined(self?: string[]): Promise<Record<string, boolean>> {
    const subject = new IcalCalendar({
      locations: Object.keys(sources),
      self,
      zone: ZONE,
      refreshMinutes: 10,
      load: async (location) => sources[location],
      now: () => 0,
    });
    const response = await subject.events("2026-12-14", "2026-12-28");
    return Object.fromEntries(response.termine.map((entry) => [`${entry.titel} ${entry.beginn.slice(5, 10)}`, entry.abgesagt]));
  }

  it("streicht, was der Kalender selbst abgelehnt hat – im weiteren Kalender auch das einzelne Vorkommen", async () => {
    expect(await declined()).toEqual({
      "Ph 8.1 12-15": false,
      "Ph 8.1 12-22": true,
      "Konferenz 12-16": false,
      "Elternabend 12-17": false,
      "Verkauf 12-18": true,
      "Aufsicht 12-18": false,
      "Ausflug 12-19": true,
      "Schafkopfabend 12-23": false,
      "Training 12-23": true,
    });
  });

  it("nimmt HEYPI_KALENDER_ICH in allen Kalendern dazu", async () => {
    const found = await declined(["Zweite@Example.org"]);
    expect(found["Konferenz 12-16"]).toBe(true);
    expect(found["Schafkopfabend 12-23"]).toBe(false);
  });
});

describe("iCal: ganztägig und Zeitzonen", () => {
  it("liefert mehrtägige ganztägige Termine als Tage mit ausschließendem Ende", () => {
    const text = ics(
      "Schule",
      vevent("UID:fahrt@example.org", "SUMMARY:Klassenfahrt", "DTSTART;VALUE=DATE:20261209", "DTEND;VALUE=DATE:20261212"),
      vevent("UID:geburtstag@example.org", "SUMMARY:Geburtstag", "DTSTART;VALUE=DATE:20261213"),
    );
    const found = occurrences(text, "2026-12-07", "2026-12-14");
    expect(found.map((o) => [o.title, o.allDay, o.startDay, o.endDay])).toEqual([
      ["Klassenfahrt", true, "2026-12-09", "2026-12-12"],
      ["Geburtstag", true, "2026-12-13", "2026-12-14"],
    ]);
  });

  it("nimmt einen ganztägigen Termin mit, der vor dem Bereich beginnt", () => {
    const text = ics("Schule", vevent("UID:ferien@example.org", "SUMMARY:Ferien", "DTSTART;VALUE=DATE:20261205", "DTEND;VALUE=DATE:20261209"));
    expect(occurrences(text, "2026-12-07", "2026-12-14").map((o) => o.title)).toEqual(["Ferien"]);
    expect(occurrences(text, "2026-12-09", "2026-12-14")).toEqual([]);
  });

  it("rechnet UTC, fremde Zonen ohne VTIMEZONE und Zeiten ohne Zone richtig um", () => {
    const text = ics(
      "Florian",
      vevent("UID:utc@example.org", "SUMMARY:UTC", "DTSTART:20261208T090000Z", "DTEND:20261208T100000Z"),
      vevent("UID:ny@example.org", "SUMMARY:New York", "DTSTART;TZID=America/New_York:20261208T090000", "DTEND;TZID=America/New_York:20261208T100000"),
      vevent("UID:ohne@example.org", "SUMMARY:Ohne Zone", "DTSTART:20261208T090000", "DTEND:20261208T100000"),
    );
    const byTitle = Object.fromEntries(occurrences(text, "2026-12-07", "2026-12-14").map((o) => [o.title, o.start]));
    expect(byTitle).toEqual({
      UTC: "2026-12-08T09:00:00.000Z",
      "New York": "2026-12-08T14:00:00.000Z",
      "Ohne Zone": "2026-12-08T08:00:00.000Z",
    });
  });

  it("zeigt ein einzelnes geändertes Vorkommen ohne Serie als Einzeltermin", () => {
    const text = ics(
      "Florian",
      vevent(
        "UID:fremd@example.org",
        "RECURRENCE-ID:20261209T100000Z",
        "SUMMARY:Einladung zu einem Termin einer fremden Serie",
        "DTSTART:20261209T100000Z",
        "DTEND:20261209T110000Z",
      ),
    );
    expect(occurrences(text, "2026-12-07", "2026-12-14")).toHaveLength(1);
  });

  it("übersteht kaputte Termine und meldet kaputte Dateien", () => {
    const text = ics(
      "Florian",
      vevent("UID:kaputt@example.org", "SUMMARY:Ohne Beginn"),
      vevent("UID:gut@example.org", "SUMMARY:Gut", "DTSTART:20261208T090000Z", "DTEND:20261208T100000Z"),
    );
    expect(occurrences(text, "2026-12-07", "2026-12-14").map((o) => o.title)).toEqual(["Gut"]);
    expect(() => parseCalendar("Das ist kein Kalender.", ZONE)).toThrow();
  });
});

describe("Kalender aus mehreren Dateien", () => {
  const main = ics(
    "Florian",
    vevent(
      "UID:gemeinsam@example.org",
      "SUMMARY:Elternabend",
      "DTSTART;TZID=Europe/Berlin:20261210T180000",
      "DTEND;TZID=Europe/Berlin:20261210T193000",
      "ATTENDEE;PARTSTAT=DECLINED:mailto:florian@example.org",
    ),
  );
  const second = ics(
    "Schnippikeller",
    vevent(
      "UID:gemeinsam@example.org",
      "SUMMARY:Elternabend",
      "DTSTART;TZID=Europe/Berlin:20261210T180000",
      "DTEND;TZID=Europe/Berlin:20261210T193000",
    ),
    vevent("UID:nur-zweiter@example.org", "SUMMARY:Nur im zweiten", "DTSTART;VALUE=DATE:20261212", "DTEND;VALUE=DATE:20261213"),
  );

  function calendar(load: (location: string) => Promise<string>, now: () => number = () => 0, locations = [GOOGLE, "/kalender/zwei.ics"]) {
    return new IcalCalendar({ locations, zone: ZONE, refreshMinutes: 10, load, now });
  }

  it("zeigt doppelte Termine einmal, der zuerst eingetragene Kalender gewinnt, die anderen stehen in weitere", async () => {
    const response = await calendar(async (location) => (location === GOOGLE ? main : second)).events("2026-12-07", "2026-12-14");
    expect(response.erreichbar).toBe(true);
    expect(response.zeitzone).toBe(ZONE);
    expect(response.kalender).toEqual([
      { name: "Florian", farbe: CALENDAR_COLORS[0] },
      { name: "Schnippikeller", farbe: CALENDAR_COLORS[1] },
    ]);
    expect(response.termine).toEqual([
      {
        id: expect.any(String),
        titel: "Nur im zweiten",
        beginn: "2026-12-12",
        ende: "2026-12-13",
        ganztags: true,
        abgesagt: false,
        kalender: 1,
      },
      {
        id: expect.any(String),
        titel: "Elternabend",
        beginn: "2026-12-10T17:00:00.000Z",
        ende: "2026-12-10T18:30:00.000Z",
        ganztags: false,
        abgesagt: true,
        kalender: 0,
        weitere: [1],
        teilnehmer: [{ name: "florian@example.org", antwort: "nein" }],
      },
    ]);
    expect(response.fehler).toBeUndefined();
  });

  it("lädt alle 10 Minuten neu – gezählt ab Beginn des Abrufs, auch wenn der Monitor Sekunden zu früh fragt", async () => {
    let now = 0;
    let loads = 0;
    const subject = calendar(
      async (location) => {
        loads += 1;
        now += 3_000; // Abruf dauert 3 Sekunden
        return location === GOOGLE ? main : second;
      },
      () => now,
    );
    await subject.events("2026-12-07", "2026-12-14");
    expect(loads).toBe(2);
    // Der Monitor fragt alle 5 Minuten: nach 10 Minuten (ab seiner ersten Frage) wird neu geladen, nicht erst nach 15.
    now = 5 * 60_000;
    await subject.events("2026-12-07", "2026-12-14");
    expect(loads).toBe(2);
    now = 10 * 60_000 - 50;
    await subject.events("2026-12-07", "2026-12-14");
    expect(loads).toBe(4);
  });

  it("lädt auf Wunsch sofort neu, aber höchstens alle 30 Sekunden", async () => {
    let now = 0;
    let loads = 0;
    const subject = calendar(
      async (location) => {
        loads += 1;
        return location === GOOGLE ? main : second;
      },
      () => now,
    );
    await subject.events("2026-12-07", "2026-12-14");
    now += 20_000;
    await subject.events("2026-12-07", "2026-12-14", { fresh: true });
    expect(loads).toBe(2);
    now += 15_000;
    await subject.events("2026-12-07", "2026-12-14", { fresh: true });
    expect(loads).toBe(4);
  });

  it("liefert Beschreibung (ohne HTML), Link, Einladende, Teilnehmer und Serie für die Detailansicht", async () => {
    const detailed = ics(
      "Details",
      vevent(
        "UID:details@example.org",
        "SUMMARY:Fachkonferenz",
        "DTSTART;TZID=Europe/Berlin:20261209T140000",
        "DTEND;TZID=Europe/Berlin:20261209T153000",
        "DESCRIPTION:<b>Tagesordnung</b><br>1. Noten &amp; Zeugnisse<ul><li>Physik</li><li>Mathe</li></ul><script>alert(1)</script>Ende",
        "URL:https://example.org/konferenz",
        "ORGANIZER;CN=Schulleitung:mailto:leitung@example.org",
        "ATTENDEE;CN=Florian;PARTSTAT=ACCEPTED:mailto:florian@example.org",
        "ATTENDEE;PARTSTAT=TENTATIVE:mailto:kollegin@example.org",
        "ATTENDEE;CN=Herr Schmidt;PARTSTAT=NEEDS-ACTION:mailto:schmidt@example.org",
        "RRULE:FREQ=WEEKLY;COUNT=3",
      ),
    );
    const response = await calendar(async () => detailed, () => 0, ["/kalender/details.ics"]).events("2026-12-07", "2026-12-14");
    expect(response.termine).toHaveLength(1);
    expect(response.termine[0]).toMatchObject({
      titel: "Fachkonferenz",
      beschreibung: "Tagesordnung\n1. Noten & Zeugnisse\n• Physik\n• Mathe\nEnde",
      link: "https://example.org/konferenz",
      organisator: "Schulleitung",
      teilnehmer: [
        { name: "Florian", antwort: "ja" },
        { name: "kollegin@example.org", antwort: "vielleicht" },
        { name: "Herr Schmidt", antwort: "offen" },
      ],
      serie: true,
    });
  });

  it("holt nur bei Bedarf und nie zweimal gleichzeitig", async () => {
    let now = 0;
    let loads = 0;
    const subject = calendar(
      async (location) => {
        loads += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return location === GOOGLE ? main : second;
      },
      () => now,
    );
    await Promise.all([subject.events("2026-12-07", "2026-12-14"), subject.events("2026-12-14", "2026-12-21")]);
    expect(loads).toBe(2);
    now += 9 * 60_000;
    await subject.events("2026-12-07", "2026-12-14");
    expect(loads).toBe(2);
    now += 2 * 60_000;
    await subject.events("2026-12-07", "2026-12-14");
    expect(loads).toBe(4);
  });

  it("liefert bei Fehlern den letzten Stand, nennt die Adresse nicht und versucht es bald wieder", async () => {
    let now = Date.parse("2026-12-08T10:00:00Z");
    let broken = false;
    let loads = 0;
    const subject = calendar(
      async (location) => {
        loads += 1;
        if (broken && location === GOOGLE) throw new CalendarLoadError("Kalender antwortet nicht rechtzeitig");
        return location === GOOGLE ? main : second;
      },
      () => now,
    );
    expect((await subject.events("2026-12-07", "2026-12-14")).termine).toHaveLength(2);
    broken = true;
    now += 11 * 60_000;
    const stale = await subject.events("2026-12-07", "2026-12-14");
    expect(stale.erreichbar).toBe(true);
    expect(stale.termine).toHaveLength(2);
    expect(stale.fehler).toBe("Florian: Kalender antwortet nicht rechtzeitig");
    expect(stale.stand).toBe("2026-12-08T10:00:00.000Z");
    expect(JSON.stringify(stale)).not.toContain("private-0123456789abcdef");
    const loadsAfterFailure = loads;
    now += 30_000;
    await subject.events("2026-12-07", "2026-12-14");
    expect(loads).toBe(loadsAfterFailure);
    now += 31_000;
    broken = false;
    const healed = await subject.events("2026-12-07", "2026-12-14");
    expect(loads).toBe(loadsAfterFailure + 2);
    expect(healed.fehler).toBeUndefined();
  });

  it("meldet ohne jeden Abruf, dass nichts erreichbar ist", async () => {
    const subject = calendar(async () => {
      throw new Error("geheim: https://calendar.google.com/calendar/ical/x/private-y/basic.ics");
    });
    const response = await subject.events("2026-12-07", "2026-12-14");
    expect(response).toMatchObject({ erreichbar: false, stand: null, termine: [] });
    expect(response.fehler).toBe("Kalender 1: nicht abrufbar · Kalender 2: nicht abrufbar");
  });
});

describe("Kalender-Attrappe", () => {
  it("liefert jede Woche dasselbe Muster mit der KW im Titel", async () => {
    const response = await new FakeCalendar(ZONE).events("2026-12-07", "2026-12-14");
    const titles = response.termine.map((entry) => entry.titel);
    expect(titles).toContain("Mathe 9a · KW 50");
    expect(response.termine.find((entry) => entry.titel.startsWith("Elternabend"))?.abgesagt).toBe(true);
    expect(response.termine.find((entry) => entry.titel.startsWith("Klassenfahrt"))).toMatchObject({
      beginn: "2026-12-09",
      ende: "2026-12-12",
      ganztags: true,
    });
    const next = await new FakeCalendar(ZONE).events("2026-12-14", "2026-12-21");
    expect(next.termine.map((entry) => entry.titel)).toContain("Mathe 9a · KW 51");
  });
});

describe("Kalender holen", () => {
  let server: Server;
  let base: string;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "heypi-kalender-"));
    writeFileSync(join(dir, "ferien.ics"), ics("Ferien"));
    server = createServer((request, response) => {
      if (request.url === "/ok.ics") response.end(ics("Online"));
      else if (request.url === "/gross.ics") response.end("X".repeat(4096));
      else if (request.url === "/langsam.ics") setTimeout(() => response.end(ics("Langsam")), 2_000);
      else response.writeHead(404).end("nicht da");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    base = typeof address === "object" && address !== null ? `http://127.0.0.1:${address.port}` : "";
  });

  afterAll(() => {
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const load = createLoader({ timeoutMs: 300, maxBytes: 1024 * 1024 });

  it("lädt Adressen und Dateien", async () => {
    expect(await load(`${base}/ok.ics`)).toContain("X-WR-CALNAME:Online");
    expect(await load(join(dir, "ferien.ics"))).toContain("X-WR-CALNAME:Ferien");
    expect(await load(`file://${join(dir, "ferien.ics")}`)).toContain("X-WR-CALNAME:Ferien");
  });

  it.each([
    ["/fehlt.ics", "Kalender-Adresse gilt nicht mehr (HTTP 404)"],
    ["/langsam.ics", "Kalender antwortet nicht rechtzeitig"],
  ])("meldet %s ohne die Adresse zu nennen", async (path, message) => {
    const error = await load(`${base}${path}`).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CalendarLoadError);
    expect((error as Error).message).toBe(message);
  });

  it("bricht bei zu großen Dateien ab", async () => {
    await expect(createLoader({ timeoutMs: 1_000, maxBytes: 1_000 })(`${base}/gross.ics`)).rejects.toThrow("Kalender ist zu groß");
    await expect(load(join(dir, "fehlt.ics"))).rejects.toThrow("Kalenderdatei nicht lesbar");
  });

  it("prüft, was als Kalender-Adresse taugt", () => {
    expect(isValidLocation(GOOGLE)).toBe(true);
    expect(isValidLocation("webcal://example.org/kalender.ics")).toBe(true);
    expect(isValidLocation("/var/lib/heypi/ferien.ics")).toBe(true);
    expect(isValidLocation("file:///var/lib/heypi/ferien.ics")).toBe(true);
    expect(isValidLocation("ferien.ics")).toBe(false);
    expect(isValidLocation("ftp://example.org/x.ics")).toBe(false);
  });
});

describe("Eigene Kalenderfarben", () => {
  const response: CalendarResponse = {
    erreichbar: true,
    stand: null,
    zeitzone: "Europe/Berlin",
    kalender: [
      { name: "Termine", farbe: "#3b5bdb" },
      { name: "Work (fix)", farbe: "#0b7285" },
      { name: "Zeiträume", farbe: "#b35309" },
    ],
    termine: [],
  };

  it("nimmt die Farben nach Namen, ohne Rücksicht auf Groß- und Kleinschreibung", () => {
    const { colors } = parseCalendarColors(" termine = #9FC6E7 ;WORK (FIX)=#1b9952;Unbekannt=#000000; ");
    expect(applyCalendarColors(response, colors).kalender).toEqual([
      { name: "Termine", farbe: "#9fc6e7" },
      { name: "Work (fix)", farbe: "#1b9952" },
      { name: "Zeiträume", farbe: "#b35309" },
    ]);
    expect(applyCalendarColors(response, new Map())).toBe(response);
  });

  it("gilt auch für die Attrappe", async () => {
    const port = withCalendarColors(new FakeCalendar("Europe/Berlin"), parseCalendarColors("Schule=#fad165").colors);
    const week = await port.events("2026-12-07", "2026-12-14");
    expect(week.kalender.map((info) => info.farbe)).toEqual([CALENDAR_COLORS[0], "#fad165"]);
  });
});
