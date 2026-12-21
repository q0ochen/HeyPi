import { createHash } from "node:crypto";
import {
  addDays,
  dayAt,
  isTimeZone,
  MAX_ATTENDEES,
  MAX_DESCRIPTION,
  startOfDay,
  zonedToEpoch,
  type CalendarAttendee,
  type CalendarEntry,
  type CalendarResponse,
  type Day,
} from "@heypi/core";
import ICAL from "ical.js";
import { CalendarLoadError, type CalendarLoader } from "./load";
import { CALENDAR_COLORS, type CalendarPort, type CalendarRequestOptions } from "./port";

type IcalComponent = InstanceType<typeof ICAL.Component>;
type IcalEvent = InstanceType<typeof ICAL.Event>;
type IcalTime = InstanceType<typeof ICAL.Time>;
type IcalProperty = InstanceType<typeof ICAL.Property>;

const MS_PER_DAY = 86_400_000;
/** Spielraum für Näherungen: Zeitzonen liegen höchstens 14 Stunden neben UTC. */
const MARGIN_MS = 2 * MS_PER_DAY;
/** Obergrenze je Terminserie (eine tägliche Serie über 50 Jahre hat 18 000 Vorkommen). */
const MAX_STEPS = 50_000;
const UNTITLED = "(ohne Titel)";
/** Einzeltermine, die länger als so viele Tage vorbei sind, liest HeyPi gar nicht erst ein (Speicher, Zeit). */
export const KEEP_PAST_DAYS = 400;

/** Ein Einzeltermin oder eine Terminserie samt geänderter Vorkommen. */
interface Series {
  readonly uid: string;
  readonly event: IcalEvent;
  readonly recurring: boolean;
  /** Einzeltermin: Zeitspanne in ms zum schnellen Aussortieren. */
  readonly start: number;
  readonly end: number;
}

export interface ParsedCalendar {
  /** X-WR-CALNAME, so heißt der Kalender bei Google. */
  readonly name: string | null;
  readonly series: readonly Series[];
}

/** Ein Vorkommen im angefragten Bereich. */
export interface Occurrence {
  readonly uid: string;
  readonly title: string;
  readonly location: string | null;
  readonly allDay: boolean;
  /** Ganztags: erster Tag und Tag nach dem letzten; sonst null. */
  readonly startDay: Day | null;
  readonly endDay: Day | null;
  /** Zeitpunkte in ms (ganztags: Tagesgrenzen in der Zeitzone). */
  readonly start: number;
  readonly end: number;
  readonly declined: boolean;
  /** Für die Detailansicht am Monitor. */
  readonly description: string | null;
  readonly url: string | null;
  readonly organizer: string | null;
  readonly attendees: readonly CalendarAttendee[];
  readonly recurring: boolean;
}

export interface ExpandOptions {
  /** Zeitzone für Tagesgrenzen und Zeiten ohne Zone. */
  readonly zone: string;
  /** Eigene Adressen für „abgelehnt“, geschrieben wie `addressKey`. */
  readonly self: ReadonlySet<string>;
}

export interface Range {
  readonly start: number;
  readonly end: number;
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function tzidOf(event: IcalEvent, name: "dtstart" | "dtend"): string | null {
  const value: unknown = event.component.getFirstProperty(name)?.getParameter("tzid");
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Zeitpunkt in ms. Zeitzonen mit bekanntem Namen rechnet ICU um (zuverlässig über alle Umstellungen),
 * andere über die VTIMEZONE der Datei. Zeiten ohne Zone gelten in der TZID der Eigenschaft oder in `zone`.
 */
function toEpoch(time: IcalTime, tzidHint: string | null, zone: string): number {
  if (time.isDate) return startOfDay(time.toString(), zone);
  const wall = { year: time.year, month: time.month, day: time.day, hour: time.hour, minute: time.minute, second: time.second };
  if (time.zone === ICAL.Timezone.utcTimezone) return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  if (time.zone !== ICAL.Timezone.localTimezone && typeof time.zone?.tzid === "string") {
    return isTimeZone(time.zone.tzid) ? zonedToEpoch(wall, time.zone.tzid) : time.toUnixTime() * 1000;
  }
  return zonedToEpoch(wall, tzidHint !== null && isTimeZone(tzidHint) ? tzidHint : zone);
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/**
 * Googles Beschreibungen enthalten oft HTML. Der Monitor zeigt nur Text: Zeilenumbrüche bleiben, Listen werden zu
 * „• “, alle Tags fallen weg, Entitäten werden zu Zeichen. Nie als HTML ausgeben.
 */
export function plainText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let text = value
    .replace(/\r\n?/g, "\n")
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\s*\/\s*(p|div|ul|ol|h[1-6]|tr)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
      if (code[0] === "#") {
        const point = code[1] === "x" || code[1] === "X" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
        return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .replace(/[ \t\f\v\u00a0]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length === 0) return null;
  if (text.length > MAX_DESCRIPTION) text = `${text.slice(0, MAX_DESCRIPTION - 1).trimEnd()}…`;
  return text;
}

function addressOf(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replace(/^mailto:/i, "");
}

function personOf(property: IcalProperty | null | undefined): string | null {
  if (property === null || property === undefined) return null;
  const name = clean(property.getParameter("cn"));
  return name || addressOf(property.getFirstValue()) || null;
}

const ANSWERS: Readonly<Record<string, CalendarAttendee["antwort"]>> = { ACCEPTED: "ja", DECLINED: "nein", TENTATIVE: "vielleicht" };

function attendeesOf(event: IcalEvent): CalendarAttendee[] {
  return event.attendees.slice(0, MAX_ATTENDEES).flatMap((attendee) => {
    const name = personOf(attendee);
    if (name === null) return [];
    return [{ name, antwort: ANSWERS[String(attendee.getParameter("partstat") ?? "").toUpperCase()] ?? "offen" }];
  });
}

/** URL des Termins, sonst die Videokonferenz von Google. */
function linkOf(event: IcalEvent): string | null {
  for (const name of ["url", "x-google-conference"]) {
    const value = clean(event.component.getFirstPropertyValue(name));
    if (/^https?:\/\//i.test(value)) return value;
  }
  return null;
}

const GOOGLEMAIL = "@googlemail.com";

/** Adresse zum Vergleichen: klein, ohne „mailto:“; …@googlemail.com ist bei Google dasselbe Konto wie …@gmail.com. */
export function addressKey(address: string): string {
  const key = address.trim().toLowerCase().replace(/^mailto:/, "");
  return key.endsWith(GOOGLEMAIL) ? `${key.slice(0, -GOOGLEMAIL.length)}@gmail.com` : key;
}

function isDeclined(event: IcalEvent, self: ReadonlySet<string>): boolean {
  if (self.size === 0) return false;
  return event.attendees.some(
    (attendee) =>
      String(attendee.getParameter("partstat") ?? "").toUpperCase() === "DECLINED" &&
      self.has(addressKey(String(attendee.getFirstValue() ?? ""))),
  );
}

function describe(
  uid: string,
  item: IcalEvent,
  start: IcalTime,
  end: IcalTime | null,
  hints: { readonly start: string | null; readonly end: string | null },
  options: ExpandOptions,
  recurring: boolean,
  /** Beim Einlesen zählen nur die Zeiten; Details erst für den angefragten Bereich. */
  withDetails = true,
): Occurrence | null {
  // Abgesagte Termine und abgesagte Vorkommen zeigt Google nicht – wir auch nicht.
  if (String(item.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") return null;
  const common = {
    uid,
    title: clean(item.summary) || UNTITLED,
    location: clean(item.location) || null,
    declined: withDetails && isDeclined(item, options.self),
    description: withDetails ? plainText(item.description) : null,
    url: withDetails ? linkOf(item) : null,
    organizer: withDetails ? personOf(item.component.getFirstProperty("organizer")) : null,
    attendees: withDetails ? attendeesOf(item) : [],
    recurring,
  };
  if (start.isDate) {
    const startDay = start.toString();
    let endDay = end?.isDate === true ? end.toString() : null;
    if (endDay === null || endDay <= startDay) endDay = addDays(startDay, 1);
    return {
      ...common,
      allDay: true,
      startDay,
      endDay,
      start: startOfDay(startDay, options.zone),
      end: startOfDay(endDay, options.zone),
    };
  }
  const startMs = toEpoch(start, hints.start, options.zone);
  const endMs = end === null ? startMs : toEpoch(end, hints.end, options.zone);
  return { ...common, allDay: false, startDay: null, endDay: null, start: startMs, end: Math.max(startMs, endMs) };
}

function overlaps(occurrence: Occurrence, range: Range): boolean {
  if (occurrence.end > occurrence.start) return occurrence.start < range.end && occurrence.end > range.start;
  return occurrence.start >= range.start && occurrence.start < range.end;
}

function singleHints(event: IcalEvent): { start: string | null; end: string | null } {
  const start = tzidOf(event, "dtstart");
  return { start, end: tzidOf(event, "dtend") ?? start };
}

function* occurrencesOf(series: Series, range: Range, options: ExpandOptions): Generator<Occurrence> {
  const { event, uid } = series;
  if (!series.recurring) {
    const single = describe(uid, event, event.startDate, event.endDate, singleHints(event), options, false);
    if (single !== null && overlaps(single, range)) yield single;
    return;
  }
  // ical.js führt die geänderten Vorkommen als Objekt, Schlüssel ist die RECURRENCE-ID.
  const exceptions = event.exceptions as unknown as Record<string, IcalEvent>;
  const hasExceptions = Object.keys(exceptions).length > 0;
  const seriesHint = tzidOf(event, "dtstart");
  const hints = { start: seriesHint, end: seriesHint };
  const duration = Math.max(0, event.endDate.toUnixTime() - event.startDate.toUnixTime()) * 1000;
  const seen = new Set<string>();
  const iterator = event.iterator();
  for (let step = 0; step < MAX_STEPS; step++) {
    const next = iterator.next() as IcalTime | undefined;
    if (next === undefined || next === null) break;
    // Wanduhrzeit als UTC gelesen: höchstens 14 Stunden daneben, aber viel billiger als eine Zonenrechnung.
    const approx = Date.UTC(next.year, next.month - 1, next.day, next.hour, next.minute, next.second);
    if (approx >= range.end + MARGIN_MS) break;
    const keys = hasExceptions ? [next.toString(), next.convertToZone(ICAL.Timezone.utcTimezone).toString()] : [];
    const changed = keys.some((key) => key in exceptions);
    // Vorkommen weit vor dem Bereich überspringen – außer ein geändertes Vorkommen wurde in den Bereich verschoben.
    if (!changed && approx + duration + MARGIN_MS < range.start) continue;
    for (const key of keys) seen.add(key);
    const details = event.getOccurrenceDetails(next);
    const occurrence =
      details.item === event
        ? describe(uid, event, details.startDate, details.endDate, hints, options, true)
        : describe(uid, details.item, details.startDate, details.endDate, singleHints(details.item), options, true);
    if (occurrence !== null && overlaps(occurrence, range)) yield occurrence;
  }
  // Geänderte Vorkommen, deren ursprüngliche Zeit außerhalb lag, die aber in den Bereich verschoben wurden.
  for (const [key, exception] of Object.entries(exceptions)) {
    if (seen.has(key)) continue;
    const occurrence = describe(uid, exception, exception.startDate, exception.endDate, singleHints(exception), options, true);
    if (occurrence !== null && overlaps(occurrence, range)) yield occurrence;
  }
}

type JcalProperty = [string, Record<string, unknown>, string, ...unknown[]];
type JcalComponent = [string, JcalProperty[], JcalComponent[]];

/**
 * Googles Kalender enthält alle Termine seit Jahren. Einzeltermine, die vor `keepAfter` endeten, fliegen
 * schon vor dem Aufbau der Objekte heraus; Serien und ihre geänderten Vorkommen bleiben immer.
 */
function isOldSingleEvent(component: JcalComponent, keepAfter: Day): boolean {
  if (component[0] !== "vevent") return false;
  let end: unknown = null;
  let start: unknown = null;
  for (const [name, , , value] of component[1]) {
    if (name === "rrule" || name === "rdate" || name === "recurrence-id") return false;
    if (name === "dtend") end = value;
    else if (name === "dtstart") start = value;
  }
  const last = end ?? start;
  return typeof last === "string" && last.slice(0, 10) < keepAfter;
}

/** Liest eine Kalenderdatei einmal ein; aufgeklappt wird erst für den angefragten Bereich. */
export function parseCalendar(text: string, zone: string, keepAfter: Day | null = null): ParsedCalendar {
  const jcal: unknown = ICAL.parse(text);
  const data = (Array.isArray(jcal) && typeof jcal[0] === "string" ? [jcal] : (jcal as unknown[])) as JcalComponent[];
  if (keepAfter !== null) {
    for (const root of data) {
      if (Array.isArray(root[2])) root[2] = root[2].filter((component) => !isOldSingleEvent(component, keepAfter));
    }
  }
  const roots = data.map((root) => new ICAL.Component(root as unknown as ConstructorParameters<typeof ICAL.Component>[0]));
  for (const root of roots) {
    // ical.js merkt sich nur gefundene Zeitzonen; fehlt eine VTIMEZONE, durchsucht es bei jedem Termin die ganze Datei.
    const lookup = root.getTimeZoneByID.bind(root);
    const known = new Map<string, ReturnType<typeof lookup>>();
    root.getTimeZoneByID = (tzid: string) => {
      if (!known.has(tzid)) known.set(tzid, lookup(tzid));
      // Laut Typ nie null, tatsächlich null, wenn die Zone fehlt – wie im Original.
      return known.get(tzid) as ReturnType<typeof lookup>;
    };
  }
  const calendars = roots.filter((root) => root.name === "vcalendar");
  if (calendars.length === 0) throw new Error("Keine iCal-Datei (VCALENDAR fehlt).");
  const name = clean(calendars[0].getFirstPropertyValue("x-wr-calname")) || null;

  const groups = new Map<string, { master: IcalComponent | null; exceptions: IcalComponent[] }>();
  let anonymous = 0;
  for (const component of calendars.flatMap((calendar) => calendar.getAllSubcomponents("vevent"))) {
    const uid = clean(component.getFirstPropertyValue("uid")) || `ohne-uid-${anonymous++}`;
    let group = groups.get(uid);
    if (group === undefined) {
      group = { master: null, exceptions: [] };
      groups.set(uid, group);
    }
    if (component.hasProperty("recurrence-id")) group.exceptions.push(component);
    else if (group.master === null) group.master = component;
  }

  const series: Series[] = [];
  const add = (uid: string, event: IcalEvent) => {
    const recurring = event.isRecurring();
    if (recurring) {
      // Eine ganz abgesagte Serie braucht niemand aufzuklappen.
      if (String(event.component.getFirstPropertyValue("status") ?? "").toUpperCase() !== "CANCELLED") {
        series.push({ uid, event, recurring, start: -Infinity, end: Infinity });
      }
      return;
    }
    const occurrence = describe(uid, event, event.startDate, event.endDate, singleHints(event), { zone, self: new Set() }, false, false);
    if (occurrence !== null) series.push({ uid, event, recurring, start: occurrence.start, end: occurrence.end });
  };
  for (const [uid, group] of groups) {
    try {
      // Die Ausnahmen ausdrücklich übergeben: Sonst durchsucht ical.js für jeden Termin die ganze Datei.
      if (group.master !== null) add(uid, new ICAL.Event(group.master, { strictExceptions: false, exceptions: group.exceptions }));
      else for (const exception of group.exceptions) add(uid, new ICAL.Event(exception, { exceptions: [] }));
    } catch {
      // Ein kaputter Termin soll nicht den ganzen Kalender verhindern.
    }
  }
  return { name, series };
}

/** Alle Vorkommen eines Kalenders im Bereich. */
export function expand(calendar: ParsedCalendar, range: Range, options: ExpandOptions): Occurrence[] {
  const result: Occurrence[] = [];
  for (const series of calendar.series) {
    if (!series.recurring && (series.start >= range.end || (series.end <= range.start && series.end > series.start))) continue;
    try {
      for (const occurrence of occurrencesOf(series, range, options)) result.push(occurrence);
    } catch {
      // Unlesbare Wiederholungsregel: diesen Termin auslassen.
    }
  }
  return result;
}

function entryKey(occurrence: Occurrence): string {
  return `${occurrence.uid}|${occurrence.allDay ? occurrence.startDay : occurrence.start}`;
}

/**
 * Zusammenführen: gleicher Termin (UID) mit gleichem Beginn nur einmal, der zuerst eingetragene Kalender gewinnt.
 * Die anderen Kalender stehen in `weitere`, damit der Termin sichtbar bleibt, wenn nur der erste ausgeblendet ist.
 */
export function toEntries(perCalendar: readonly (readonly Occurrence[])[]): CalendarEntry[] {
  const entries = new Map<string, { readonly entry: CalendarEntry; readonly more: number[] }>();
  perCalendar.forEach((occurrences, calendar) => {
    for (const occurrence of occurrences) {
      const key = entryKey(occurrence);
      const known = entries.get(key);
      if (known !== undefined) {
        if (known.entry.kalender !== calendar && !known.more.includes(calendar)) known.more.push(calendar);
        continue;
      }
      entries.set(key, {
        entry: {
          id: createHash("sha256").update(key).digest("base64url").slice(0, 16),
          titel: occurrence.title,
          ...(occurrence.location === null ? {} : { ort: occurrence.location }),
          beginn: occurrence.allDay ? (occurrence.startDay as Day) : new Date(occurrence.start).toISOString(),
          ende: occurrence.allDay ? (occurrence.endDay as Day) : new Date(occurrence.end).toISOString(),
          ganztags: occurrence.allDay,
          abgesagt: occurrence.declined,
          kalender: calendar,
          ...(occurrence.description === null ? {} : { beschreibung: occurrence.description }),
          ...(occurrence.url === null ? {} : { link: occurrence.url }),
          ...(occurrence.organizer === null ? {} : { organisator: occurrence.organizer }),
          ...(occurrence.attendees.length === 0 ? {} : { teilnehmer: occurrence.attendees }),
          ...(occurrence.recurring ? { serie: true } : {}),
        },
        more: [],
      });
    }
  });
  return [...entries.values()].map(({ entry, more }) => (more.length === 0 ? entry : { ...entry, weitere: more })).sort(
    (a, b) => Number(b.ganztags) - Number(a.ganztags) || a.beginn.localeCompare(b.beginn) || a.titel.localeCompare(b.titel, "de"),
  );
}

/**
 * Adresse des Kalenders aus Googles Privatadresse …/calendar/ical/<id>/private-…: beim Hauptkalender die
 * Gmail-Adresse, bei weiteren Kalendern …@group.calendar.google.com. Google zeigt einen Termin durchgestrichen,
 * wenn diese Adresse abgelehnt hat – bei weiteren Kalendern sagt also der Kalender selbst ab, nicht das Konto.
 */
export function calendarAddress(location: string): string | null {
  const match = /\/calendar\/ical\/([^/]+)\//i.exec(location);
  if (match === null) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return id.includes("@") ? addressKey(id) : null;
}

/** Adresse eines Kontos (Hauptkalender), nicht die eines weiteren Kalenders. */
export function personalAddress(location: string): string | null {
  const address = calendarAddress(location);
  return address !== null && !address.endsWith(".calendar.google.com") ? address : null;
}

/**
 * Wessen Absage einen Termin dieses Kalenders streicht: die Adresse des Kalenders (wie bei Google) und
 * `HEYPI_KALENDER_ICH`. Kalender ohne Google-Adresse (Dateien, andere Anbieter) nehmen dazu die Hauptadressen
 * der Google-Kalender. Fremde Absagen zählen nicht – auch nicht die eines eingeladenen Zweitkontos: Es lehnt ab,
 * sobald seine Kopie gelöscht wird, auch bei Terminen, die stattfinden.
 */
export function selfPerCalendar(locations: readonly string[], configured: readonly string[] = []): ReadonlySet<string>[] {
  const own = configured.map(addressKey);
  const personal = locations.map(personalAddress).filter((address): address is string => address !== null);
  return locations.map((location) => {
    const address = calendarAddress(location);
    return new Set([...own, ...(address === null ? personal : [address])]);
  });
}

export interface IcalCalendarOptions {
  /** Adressen oder Dateien; die Reihenfolge bestimmt Farbe und Vorrang. */
  readonly locations: readonly string[];
  /** Zusätzliche eigene Adressen für „abgelehnt“ (gelten für alle Kalender). */
  readonly self?: readonly string[];
  readonly zone: string;
  /** So lange gilt ein Abruf. */
  readonly refreshMinutes: number;
  readonly load: CalendarLoader;
  readonly now?: () => number;
  /** Abruf gescheitert – mit der Nummer des Kalenders, nie mit seiner Adresse. */
  readonly onError?: (calendar: number, message: string) => void;
}

interface Feed {
  readonly location: string;
  /** Wessen Absage hier zählt (`selfPerCalendar`). */
  readonly self: ReadonlySet<string>;
  name: string;
  data: ParsedCalendar | null;
  fetchedAt: number | null;
  error: string | null;
}

/** Nach einem Fehler früher wieder versuchen als nach einem Erfolg. */
const RETRY_MS = 60_000;
/** Höchstens so viel (und höchstens 5 % der Wartezeit) darf eine Anfrage zu früh kommen und trotzdem neu laden. */
const DUE_SLACK_MS = 30_000;
const FORCED_GAP_MS = 30_000;
/** Aufgeklappte Bereiche bis zum nächsten Abruf merken (der Monitor fragt alle 5 Minuten dieselbe Woche). */
const CACHE_SIZE = 12;

/** Kalender aus iCal-Dateien: holt nur bei Bedarf, nie zwei Abrufe gleichzeitig, bei Fehlern gilt der letzte Stand. */
export class IcalCalendar implements CalendarPort {
  private readonly feeds: Feed[];
  private readonly now: () => number;
  private refreshing: Promise<void> | null = null;
  private nextRefresh = 0;
  private dueSlack = 0;
  private lastStart: number | null = null;
  private readonly cache = new Map<string, CalendarResponse>();

  constructor(private readonly options: IcalCalendarOptions) {
    const self = selfPerCalendar(options.locations, options.self);
    this.feeds = options.locations.map((location, index) => ({
      location,
      self: self[index],
      name: `Kalender ${index + 1}`,
      data: null,
      fetchedAt: null,
      error: null,
    }));
    this.now = options.now ?? Date.now;
  }

  async events(from: Day, until: Day, options: CalendarRequestOptions = {}): Promise<CalendarResponse> {
    await (options.fresh === true ? this.refreshNow() : this.refreshIfDue());
    const key = `${from}|${until}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    const response = this.build(from, until);
    this.cache.set(key, response);
    if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value as string);
    return response;
  }

  private refreshIfDue(): Promise<void> {
    if (this.refreshing !== null) return this.refreshing;
    // Etwas Spielraum: Der Monitor fragt alle 5 Minuten und käme sonst oft Sekunden zu früh (dann erst nach 15 Minuten).
    if (this.now() < this.nextRefresh - this.dueSlack) return Promise.resolve();
    return this.startRefresh();
  }

  /** „Aktualisieren“ am Monitor: sofort neu laden – aber höchstens alle 30 Sekunden, Google zuliebe. */
  private refreshNow(): Promise<void> {
    if (this.refreshing !== null) return this.refreshing;
    if (this.lastStart !== null && this.now() - this.lastStart < FORCED_GAP_MS) return Promise.resolve();
    return this.startRefresh();
  }

  private startRefresh(): Promise<void> {
    this.refreshing = this.refresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async refresh(): Promise<void> {
    const refreshMs = this.options.refreshMinutes * 60_000;
    // Die Wartezeit zählt ab dem Beginn des Abrufs, nicht ab seinem Ende.
    const started = this.now();
    this.lastStart = started;
    let failed = false;
    try {
      const results = await Promise.allSettled(this.feeds.map((feed) => this.options.load(feed.location)));
      const fetchedAt = this.now();
      results.forEach((result, index) => {
        const feed = this.feeds[index];
        if (result.status === "fulfilled") {
          try {
            const keepAfter = addDays(dayAt(fetchedAt, this.options.zone), -KEEP_PAST_DAYS);
            const data = parseCalendar(result.value, this.options.zone, keepAfter);
            feed.data = data;
            feed.fetchedAt = fetchedAt;
            feed.error = null;
            if (data.name !== null) feed.name = data.name;
            return;
          } catch {
            feed.error = "keine gültige iCal-Datei";
          }
        } else {
          feed.error = result.reason instanceof CalendarLoadError ? result.reason.message : "nicht abrufbar";
        }
        failed = true;
        this.options.onError?.(index + 1, feed.error);
      });
    } catch {
      failed = true;
    }
    this.cache.clear();
    const wait = failed ? Math.min(RETRY_MS, refreshMs) : refreshMs;
    this.nextRefresh = started + wait;
    this.dueSlack = Math.min(DUE_SLACK_MS, wait * 0.05);
  }

  private build(from: Day, until: Day): CalendarResponse {
    const zone = this.options.zone;
    const range = { start: startOfDay(from, zone), end: startOfDay(until, zone) };
    const loaded = this.feeds.filter((feed) => feed.data !== null);
    const perCalendar = this.feeds.map((feed) => (feed.data === null ? [] : expand(feed.data, range, { zone, self: feed.self })));
    const errors = this.feeds.flatMap((feed) => (feed.error === null ? [] : [`${feed.name}: ${feed.error}`]));
    const oldest = Math.min(...loaded.map((feed) => feed.fetchedAt ?? Infinity));
    return {
      erreichbar: loaded.length > 0,
      stand: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null,
      zeitzone: zone,
      kalender: this.feeds.map((feed, index) => ({ name: feed.name, farbe: CALENDAR_COLORS[index % CALENDAR_COLORS.length] })),
      termine: toEntries(perCalendar),
      ...(errors.length > 0 ? { fehler: errors.join(" · ") } : {}),
    };
  }
}
