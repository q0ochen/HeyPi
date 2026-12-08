import {
  addDays,
  dayParts,
  isoWeek,
  mondayOf,
  zonedToEpoch,
  type CalendarEntry,
  type CalendarResponse,
  type Day,
} from "@heypi/core";
import { CALENDAR_COLORS, type CalendarPort } from "./port";

interface Pattern {
  readonly weekday: number;
  readonly title: string;
  readonly from?: string;
  readonly to?: string;
  /** Ganztags: so viele Tage ab `weekday`. */
  readonly days?: number;
  readonly calendar: number;
  readonly place?: string;
  readonly declined?: boolean;
  /** Steht auch in diesen Kalendern (`weitere`). */
  readonly also?: readonly number[];
  /** Für die Detailansicht. */
  readonly details?: Pick<CalendarEntry, "beschreibung" | "link" | "organisator" | "teilnehmer" | "serie">;
}

/** Jede Woche dasselbe: überlappende Termine, ein mehrtägiger ganztägiger, ein abgelehnter, einer in beiden Kalendern. */
const WEEK: readonly Pattern[] = [
  { weekday: 0, title: "Mathe 9a", from: "08:00", to: "09:30", calendar: 1, place: "Raum 204" },
  { weekday: 0, title: "Teamsitzung", from: "09:00", to: "10:00", calendar: 0, also: [1] },
  { weekday: 1, title: "Physik 10b", from: "13:15", to: "14:45", calendar: 1 },
  { weekday: 2, title: "Klassenfahrt", days: 3, calendar: 1 },
  {
    weekday: 3,
    title: "Elternabend",
    from: "18:00",
    to: "19:30",
    calendar: 0,
    declined: true,
    place: "Aula",
    details: {
      beschreibung: "Tagesordnung:\n• Klassenfahrt\n• Wahl der Elternsprecher",
      link: "https://example.org/elternabend",
      organisator: "Schulleitung",
      teilnehmer: [
        { name: "Florian", antwort: "nein" },
        { name: "Frau Müller", antwort: "ja" },
      ],
      serie: true,
    },
  },
  { weekday: 4, title: "Training", from: "16:00", to: "17:30", calendar: 0, place: "Halle" },
  { weekday: 5, title: "Wochenmarkt", from: "10:00", to: "11:00", calendar: 0 },
];

function at(day: Day, time: string, zone: string): string {
  const [year, month, date] = dayParts(day);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(zonedToEpoch({ year, month, day: date, hour, minute, second: 0 }, zone)).toISOString();
}

/** Kalender-Attrappe für Entwicklung und Tests: Die Kalenderwoche steht im Titel. */
export class FakeCalendar implements CalendarPort {
  constructor(private readonly zone = "Europe/Berlin") {}

  async events(from: Day, until: Day): Promise<CalendarResponse> {
    const termine: CalendarEntry[] = [];
    for (let monday = mondayOf(from); monday < until; monday = addDays(monday, 7)) {
      const { week } = isoWeek(monday);
      WEEK.forEach((pattern, index) => {
        const day = addDays(monday, pattern.weekday);
        const allDay = pattern.days !== undefined;
        const entry: CalendarEntry = {
          id: `attrappe-${monday}-${index}`,
          titel: `${pattern.title} · KW ${week}`,
          ...(pattern.place === undefined ? {} : { ort: pattern.place }),
          beginn: allDay ? day : at(day, pattern.from ?? "00:00", this.zone),
          ende: allDay ? addDays(day, pattern.days ?? 1) : at(day, pattern.to ?? "00:00", this.zone),
          ganztags: allDay,
          abgesagt: pattern.declined === true,
          kalender: pattern.calendar,
          ...(pattern.also === undefined ? {} : { weitere: pattern.also }),
          ...pattern.details,
        };
        const lastDay = allDay ? addDays(day, (pattern.days ?? 1) - 1) : day;
        if (lastDay >= from && day < until) termine.push(entry);
      });
    }
    return {
      erreichbar: true,
      stand: new Date().toISOString(),
      zeitzone: this.zone,
      kalender: [
        { name: "Florian", farbe: CALENDAR_COLORS[0] },
        { name: "Schule", farbe: CALENDAR_COLORS[1] },
      ],
      termine,
    };
  }
}
