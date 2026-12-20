// Wetter von Bright Sky (https://brightsky.dev): offene Daten des Deutschen Wetterdienstes, kostenlos und ohne Schlüssel.
// Geholt wird nur, wenn jemand fragt, und höchstens alle 30 Minuten je Ort; nie zwei Abrufe für denselben Ort zugleich.
import {
  addDays,
  cleanText,
  dayAt,
  isWeatherIcon,
  startOfDay,
  wallClock,
  WET_ICONS,
  type Day,
  type WeatherDay,
  type WeatherIcon,
  type WeatherResponse,
} from "@heypi/core";
import type { Place } from "./places";
import { noWeather, WEATHER_SOURCE, type WeatherPort } from "./port";

export type FetchJson = (url: string, signal: AbortSignal) => Promise<unknown>;

export class BrightSkyError extends Error {
  override readonly name = "BrightSkyError";
}

const HOUR_MS = 3_600_000;
/** Tagsüber (für „morgen“): von 7 bis einschließlich 19 Uhr. */
const DAYTIME_FIRST = 7;
const DAYTIME_LAST = 19;
const MAX_WARNINGS = 3;
const SEVERITY: Readonly<Record<string, number>> = { extreme: 4, severe: 3, moderate: 2, minor: 1 };

/** Abruf per fetch: JSON oder ein Fehler mit verständlichem Satz. */
export async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { Accept: "application/json", "User-Agent": "HeyPi (https://github.com/q0ochen/HeyPi)" } });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new BrightSkyError("Bright Sky antwortet nicht rechtzeitig.");
    }
    throw new BrightSkyError("Bright Sky ist nicht erreichbar.");
  }
  if (!response.ok) throw new BrightSkyError(`Bright Sky meldet Fehler ${response.status}.`);
  try {
    return await response.json();
  } catch {
    throw new BrightSkyError("Bright Sky antwortet nicht wie erwartet.");
  }
}

interface Hour {
  readonly at: number;
  readonly day: Day;
  readonly hour: number;
  readonly temperature: number | null;
  readonly icon: WeatherIcon | null;
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function hoursOf(body: unknown, zone: string): Hour[] {
  const list = record(body)?.weather;
  if (!Array.isArray(list)) throw new BrightSkyError("Bright Sky liefert keine Stundenwerte.");
  return list.flatMap((item) => {
    const fields = record(item);
    const at = typeof fields?.timestamp === "string" ? Date.parse(fields.timestamp) : Number.NaN;
    if (fields === null || !Number.isFinite(at)) return [];
    return [{ at, day: dayAt(at, zone), hour: wallClock(at, zone).hour, temperature: number(fields.temperature), icon: isWeatherIcon(fields.icon) ? fields.icon : null }];
  });
}

/** Für den Tag zählen Nacht und Tag gleich: Um 7 Uhr ist es im Winter noch dunkel. */
function daylight(icon: WeatherIcon): WeatherIcon {
  if (icon === "clear-night") return "clear-day";
  if (icon === "partly-cloudy-night") return "partly-cloudy-day";
  return icon;
}

/** Die häufigste Lage; bei Gleichstand die frühere. */
function mostCommon(icons: readonly WeatherIcon[]): WeatherIcon | null {
  const counts = new Map<WeatherIcon, number>();
  for (const icon of icons) counts.set(icon, (counts.get(icon) ?? 0) + 1);
  let best: WeatherIcon | null = null;
  let most = 0;
  for (const [icon, count] of counts) {
    if (count > most) {
      best = icon;
      most = count;
    }
  }
  return best;
}

interface DayRule {
  /** Lage und Niederschlag erst ab hier (heute: jetzt). */
  readonly fromMs: number;
  /** Heute zählt jede Stunde bis Mitternacht, morgen nur tagsüber. */
  readonly daytimeOnly: boolean;
  /** So viele nasse Stunden, damit der Tag „Regen“ heißt: heute eine, morgen zwei – sonst hieße jeder Schauer so. */
  readonly wetHours: number;
}

/** Ein Tag: Tiefst- und Höchstwert über alle Stunden, Lage und erster Niederschlag nach `rule`. */
function dayOf(hours: readonly Hour[], day: Day, rule: DayRule): WeatherDay | null {
  const all = hours.filter((hour) => hour.day === day);
  if (all.length === 0) return null;
  const temperatures = all.map((hour) => hour.temperature).filter((value): value is number => value !== null);
  const ahead = all.filter((hour) => hour.at + HOUR_MS > rule.fromMs);
  const daytime = ahead.filter((hour) => hour.hour >= DAYTIME_FIRST && hour.hour <= DAYTIME_LAST);
  const icons = (daytime.length > 0 ? daytime : ahead).flatMap((hour) => (hour.icon === null ? [] : [daylight(hour.icon)]));
  const wet = icons.filter((icon) => WET_ICONS.has(icon));
  const wetHours = (rule.daytimeOnly ? daytime : ahead).filter((hour) => hour.icon !== null && WET_ICONS.has(hour.icon));
  // Regnet es schon (die laufende Stunde ist nass), sagt das „jetzt“; „Regen ab 12 Uhr“ um halb eins wäre schief.
  const raining = wetHours.length > 0 && wetHours[0].at <= rule.fromMs;
  const first = wetHours.length >= rule.wetHours && !raining ? wetHours[0] : undefined;
  return {
    tag: day,
    min: temperatures.length === 0 ? null : Math.min(...temperatures),
    max: temperatures.length === 0 ? null : Math.max(...temperatures),
    wetter: wet.length >= 2 ? mostCommon(wet) : (mostCommon(icons.filter((icon) => !WET_ICONS.has(icon))) ?? mostCommon(icons)),
    nass: first === undefined || first.icon === null ? null : { wetter: first.icon, ab: first.hour },
  };
}

/** DWD schreibt Ereignisse groß („GLÄTTE“, „STARKER WIND“); die Zeile schreibt „Glätte“, „Starker Wind“. */
export function eventName(text: string): string {
  const clean = cleanText(text).slice(0, 40);
  if (/\p{Ll}/u.test(clean)) return clean;
  return clean.toLocaleLowerCase("de").replace(/(^|[\s-])(\p{L})/gu, (_match, gap: string, letter: string) => gap + letter.toLocaleUpperCase("de"));
}

/** Warnungen, die jetzt oder bis `untilMs` gelten; schwerste zuerst, jede nur einmal. */
function warningsOf(body: unknown, nowMs: number, untilMs: number): string[] {
  const list = record(body)?.alerts;
  if (!Array.isArray(list)) return [];
  const found: { readonly name: string; readonly level: number }[] = [];
  for (const item of list) {
    const alert = record(item);
    if (alert === null || (alert.status !== undefined && alert.status !== "actual")) continue;
    const expires = typeof alert.expires === "string" ? Date.parse(alert.expires) : Number.NaN;
    const onset = typeof alert.onset === "string" ? Date.parse(alert.onset) : Number.NaN;
    if ((Number.isFinite(expires) && expires <= nowMs) || (Number.isFinite(onset) && onset >= untilMs)) continue;
    if (typeof alert.event_de !== "string" || cleanText(alert.event_de) === "") continue;
    found.push({ name: eventName(alert.event_de), level: typeof alert.severity === "string" ? (SEVERITY[alert.severity] ?? 0) : 0 });
  }
  const names: string[] = [];
  for (const { name } of found.sort((a, b) => b.level - a.level)) {
    if (!names.some((known) => known.toLocaleLowerCase("de") === name.toLocaleLowerCase("de"))) names.push(name);
  }
  return names.slice(0, MAX_WARNINGS);
}

export interface RawWeather {
  /** Antwort von /weather (Stundenwerte von heute 0 Uhr bis übermorgen 0 Uhr); Pflicht. */
  readonly hourly: unknown;
  /** Antwort von /current_weather; ohne: die Stunde von jetzt aus den Stundenwerten. */
  readonly current: unknown;
  /** Antwort von /alerts; ohne: keine Warnungen. */
  readonly alerts: unknown;
}

/** Aus den Antworten von Bright Sky wird die Antwort von `GET /api/wetter`. */
export function summarize(raw: RawWeather, nowMs: number, zone: string, place: string): WeatherResponse {
  const hours = hoursOf(raw.hourly, zone);
  const today = dayAt(nowMs, zone);
  const tomorrow = addDays(today, 1);
  const currentFields = record(record(raw.current)?.weather);
  const thisHour = hours.find((hour) => hour.at <= nowMs && hour.at + HOUR_MS > nowMs) ?? null;
  const temperature = number(currentFields?.temperature) ?? thisHour?.temperature ?? null;
  const icon = isWeatherIcon(currentFields?.icon) ? currentFields.icon : (thisHour?.icon ?? null);
  return {
    ort: place,
    stand: new Date(nowMs).toISOString(),
    jetzt: temperature === null && icon === null ? null : { temperatur: temperature, wetter: icon },
    heute: dayOf(hours, today, { fromMs: nowMs, daytimeOnly: false, wetHours: 1 }),
    morgen: dayOf(hours, tomorrow, { fromMs: startOfDay(tomorrow, zone), daytimeOnly: true, wetHours: 2 }),
    warnungen: warningsOf(raw.alerts, nowMs, startOfDay(addDays(tomorrow, 1), zone)),
    quelle: WEATHER_SOURCE,
  };
}

export interface BrightSkyOptions {
  /** Zeitzone für Tage und Stunden, z. B. Europe/Berlin. */
  readonly zone: string;
  readonly fetchJson?: FetchJson;
  readonly base?: string;
  /** So lange gilt ein Abruf. */
  readonly freshMinutes?: number;
  /** Nach einem Fehler erst nach so vielen Minuten neu versuchen. */
  readonly retryMinutes?: number;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  /** Für das Journal: Ort und Fehler als Satz. */
  readonly onError?: (place: string, message: string) => void;
}

interface Entry {
  /** Letzter gelungener Abruf. */
  readonly data: WeatherResponse | null;
  readonly fetchedAt: number;
  readonly failure: { readonly at: number; readonly message: string } | null;
}

export class BrightSkyWeather implements WeatherPort {
  private readonly entries = new Map<string, Entry>();
  private readonly running = new Map<string, Promise<WeatherResponse>>();
  private readonly fetchJson: FetchJson;
  private readonly base: string;
  private readonly freshMs: number;
  private readonly retryMs: number;
  private readonly timeoutMs: number;
  private readonly now: () => number;

  constructor(private readonly options: BrightSkyOptions) {
    this.fetchJson = options.fetchJson ?? fetchJson;
    this.base = (options.base ?? "https://api.brightsky.dev").replace(/\/+$/, "");
    this.freshMs = (options.freshMinutes ?? 30) * 60_000;
    this.retryMs = (options.retryMinutes ?? 2) * 60_000;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.now = options.now ?? Date.now;
  }

  async weather(place: Place): Promise<WeatherResponse> {
    const now = this.now();
    const entry = this.entries.get(place.name);
    if (entry !== undefined) {
      if (entry.data !== null && entry.failure === null && now - entry.fetchedAt < this.freshMs) return entry.data;
      if (entry.failure !== null && now - entry.failure.at < this.retryMs) return this.fallback(entry, entry.failure.message, now);
    }
    const running = this.running.get(place.name);
    if (running !== undefined) return running;
    const load = this.load(place).finally(() => this.running.delete(place.name));
    this.running.set(place.name, load);
    return load;
  }

  /** Nach einem Fehler: der letzte Stand, solange er von heute ist; sonst nur der Fehler. */
  private fallback(entry: Entry | undefined, message: string, now: number): WeatherResponse {
    const data = entry?.data ?? null;
    if (data !== null && data.heute?.tag === dayAt(now, this.options.zone)) return { ...data, fehler: message };
    return noWeather(data?.ort ?? null, message);
  }

  private async load(place: Place): Promise<WeatherResponse> {
    const started = this.now();
    const zone = this.options.zone;
    const today = dayAt(started, zone);
    const query = `lat=${place.lat}&lon=${place.lon}&tz=${encodeURIComponent(zone)}`;
    try {
      const [hourly, current, alerts] = await Promise.allSettled([
        this.get(`/weather?${query}&date=${today}&last_date=${addDays(today, 2)}`),
        this.get(`/current_weather?${query}`),
        this.get(`/alerts?${query}`),
      ]);
      if (hourly.status === "rejected") throw hourly.reason;
      const data = summarize(
        {
          hourly: hourly.value,
          current: current.status === "fulfilled" ? current.value : null,
          alerts: alerts.status === "fulfilled" ? alerts.value : null,
        },
        started,
        zone,
        place.name,
      );
      this.entries.set(place.name, { data, fetchedAt: started, failure: null });
      return data;
    } catch (error) {
      const message = error instanceof BrightSkyError ? error.message : "Das Wetter ließ sich nicht abrufen.";
      this.options.onError?.(place.name, message);
      const previous = this.entries.get(place.name);
      this.entries.set(place.name, { data: previous?.data ?? null, fetchedAt: previous?.fetchedAt ?? 0, failure: { at: started, message } });
      return this.fallback(previous, message, started);
    }
  }

  private get(path: string): Promise<unknown> {
    return this.fetchJson(`${this.base}${path}`, AbortSignal.timeout(this.timeoutMs));
  }
}
