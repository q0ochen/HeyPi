import { addDays, dayParts, makeDay, MONTHS_DE, wallClock, weekday, type CalendarAttendee, type CalendarEntry, type Day } from "@heypi/core";
import { clockText } from "./week";

const WEEKDAYS_LONG_DE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"] as const;

/** „Mittwoch, 9. Dezember 2026“ */
export function longDate(day: Day): string {
  const [year, month, date] = dayParts(day);
  return `${WEEKDAYS_LONG_DE[weekday(day)]}, ${date}. ${MONTHS_DE[month - 1]} ${year}`;
}

/**
 * Wann ein Termin ist, ausgeschrieben für die Detailansicht:
 * „Mittwoch, 9. Dezember 2026 · 18:00–19:30 Uhr“, ganztags „… · ganztägig“, über mehrere Tage mit Bis-Datum.
 */
export function whenText(entry: CalendarEntry, zone: string): string {
  if (entry.ganztags) {
    const last = addDays(entry.ende, -1) < entry.beginn ? entry.beginn : addDays(entry.ende, -1);
    return last === entry.beginn ? `${longDate(entry.beginn)} · ganztägig` : `${longDate(entry.beginn)} – ${longDate(last)} · ganztägig`;
  }
  const start = wallClock(Date.parse(entry.beginn), zone);
  const end = wallClock(Date.parse(entry.ende), zone);
  const startDay = makeDay(start.year, start.month, start.day);
  const endDay = makeDay(end.year, end.month, end.day);
  const from = clockText(start.hour, start.minute);
  const until = clockText(end.hour, end.minute);
  // Endet um Mitternacht: gehört noch zum Starttag.
  if (startDay === endDay || (until === "0:00" && addDays(startDay, 1) === endDay)) {
    return `${longDate(startDay)} · ${from}–${until === "0:00" ? "24:00" : until} Uhr`;
  }
  return `${longDate(startDay)}, ${from} Uhr – ${longDate(endDay)}, ${until} Uhr`;
}

const ANSWER_TEXT: Readonly<Record<CalendarAttendee["antwort"], string>> = {
  ja: "zugesagt",
  nein: "abgesagt",
  vielleicht: "vielleicht",
  offen: "keine Antwort",
};

/** „Frau Müller – zugesagt“ */
export function attendeeText(attendee: CalendarAttendee): string {
  return `${attendee.name} – ${ANSWER_TEXT[attendee.antwort]}`;
}
