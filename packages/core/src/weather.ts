// Wetter am Ort für die Zeile unten in der Konsole am Fernseher: die Antwort von `GET /api/wetter` und die Zeile daraus.
// Nur Rechnen, keine Ein- und Ausgabe; die Daten holt der Server bei Bright Sky (Deutscher Wetterdienst).
import type { Day } from "./calendar/dates";

/** Wetterlage als Symbolname, wie ihn Bright Sky liefert. */
export type WeatherIcon =
  | "clear-day"
  | "clear-night"
  | "partly-cloudy-day"
  | "partly-cloudy-night"
  | "cloudy"
  | "fog"
  | "wind"
  | "rain"
  | "sleet"
  | "snow"
  | "hail"
  | "thunderstorm";

const WORDS: Readonly<Record<WeatherIcon, string>> = {
  "clear-day": "sonnig",
  "clear-night": "klar",
  "partly-cloudy-day": "wolkig",
  "partly-cloudy-night": "wolkig",
  cloudy: "bedeckt",
  fog: "Nebel",
  wind: "windig",
  rain: "Regen",
  sleet: "Schneeregen",
  snow: "Schnee",
  hail: "Hagel",
  thunderstorm: "Gewitter",
};

/** Niederschlag: Nur diese Lagen nennt die Zeile mit Uhrzeit („Regen ab 16 Uhr“). */
export const WET_ICONS: ReadonlySet<WeatherIcon> = new Set<WeatherIcon>(["rain", "sleet", "snow", "hail", "thunderstorm"]);

export function isWeatherIcon(value: unknown): value is WeatherIcon {
  return typeof value === "string" && Object.hasOwn(WORDS, value);
}

/** Das Wort zur Lage, z. B. „bedeckt“ oder „Regen“. */
export function weatherWord(icon: WeatherIcon): string {
  return WORDS[icon];
}

export interface WeatherDay {
  readonly tag: Day;
  /** Tiefst- und Höchstwert des Tages in °C; null: keine Werte. */
  readonly min: number | null;
  readonly max: number | null;
  /** Was den Tag prägt (tagsüber; heute ab jetzt); null: unbekannt. */
  readonly wetter: WeatherIcon | null;
  /** Erster Niederschlag (heute ab jetzt, morgen tagsüber) mit Stunde 0–23; null: trocken. */
  readonly nass: { readonly wetter: WeatherIcon; readonly ab: number } | null;
}

/** Antwort von `GET /api/wetter`: das Wetter am Ort des Aufrufers. */
export interface WeatherResponse {
  /** Ort aus `HEYPI_ORTE`, erkannt an der Adresse des Aufrufers; null: kein passender Ort. */
  readonly ort: string | null;
  /** Wann die Daten abgerufen wurden (ISO); null: noch nie. */
  readonly stand: string | null;
  readonly jetzt: { readonly temperatur: number | null; readonly wetter: WeatherIcon | null } | null;
  readonly heute: WeatherDay | null;
  readonly morgen: WeatherDay | null;
  /** Warnungen des Deutschen Wetterdienstes, die heute oder morgen gelten, z. B. „Glätte“. */
  readonly warnungen: readonly string[];
  /** Woher die Daten stammen (Nutzungsbedingungen des DWD). */
  readonly quelle: string;
  /** Abruf gescheitert; mit Daten: der letzte Stand. */
  readonly fehler?: string;
}

/** So zeigt die Zeile eine Temperatur: gerundet, mit echtem Minuszeichen, nie „−0“. */
export function degrees(value: number, unit: boolean): string {
  const rounded = Math.round(value);
  const text = rounded < 0 ? `−${-rounded}` : String(Math.abs(rounded));
  return `${text}${unit ? " °C" : "°"}`;
}

interface Detail {
  /** „°C“ statt „°“. */
  readonly unit: boolean;
  /** Das Wort zum Wetter jetzt („bedeckt“). */
  readonly nowWord: boolean;
  /** Der Ort vorn; ohne ihn steht „jetzt“ vor der Temperatur. */
  readonly place: boolean;
  /** „ab 16 Uhr“ statt „ab 16“. */
  readonly clock: boolean;
  /** Alle Warnungen statt nur der ersten. */
  readonly allWarnings: boolean;
  /** „Regen ab 16 Uhr“ bei heute. */
  readonly todayWet: boolean;
  /** „jetzt“ vor der Temperatur, wenn der Ort fehlt. */
  readonly nowLabel: boolean;
  /** „Schnee“ bei morgen. */
  readonly tomorrowWord: boolean;
  /** Tiefst- und Höchstwert von heute. */
  readonly todayRange: boolean;
}

const FULL: Detail = {
  unit: true,
  nowWord: true,
  place: true,
  clock: true,
  allWarnings: true,
  todayWet: true,
  nowLabel: true,
  tomorrowWord: true,
  todayRange: true,
};
/** Erst die Einheit, dann was man aus dem Fenster sieht, zuletzt die Zahlen von heute – morgen und Warnungen bleiben am längsten. */
const REDUCTIONS: readonly Partial<Detail>[] = [
  { unit: false },
  { nowWord: false },
  { clock: false },
  { place: false },
  { allWarnings: false },
  { todayWet: false },
  { nowLabel: false },
  { tomorrowWord: false },
  { todayRange: false },
];

function range(day: WeatherDay, unit: boolean): string | null {
  if (day.min === null || day.max === null) return null;
  const low = degrees(day.min, false).slice(0, -1);
  return Math.round(day.min) === Math.round(day.max) ? degrees(day.max, unit) : `${low} bis ${degrees(day.max, unit)}`;
}

function line(weather: WeatherResponse, detail: Detail): string {
  const parts: string[] = [];
  const now = weather.jetzt;
  const lead: string[] = [];
  if (detail.place && weather.ort !== null) lead.push(weather.ort);
  if (now !== null && now.temperatur !== null) {
    if (detail.nowLabel && (!detail.place || weather.ort === null)) lead.push("jetzt");
    let current = degrees(now.temperatur, detail.unit);
    if (detail.nowWord && now.wetter !== null) current += `, ${weatherWord(now.wetter)}`;
    lead.push(current);
  }
  if (lead.length > 0) parts.push(lead.join(" "));
  if (weather.warnungen.length > 0) {
    parts.push(`Warnung: ${(detail.allWarnings ? weather.warnungen : weather.warnungen.slice(0, 1)).join(", ")}`);
  }
  const today = weather.heute;
  if (today !== null) {
    const bits: string[] = [];
    const span = detail.todayRange ? range(today, detail.unit) : null;
    if (span !== null) bits.push(span);
    if (detail.todayWet && today.nass !== null) bits.push(`${weatherWord(today.nass.wetter)} ab ${today.nass.ab}${detail.clock ? " Uhr" : ""}`);
    if (bits.length > 0) parts.push(`heute ${bits.join(", ")}`);
  }
  const tomorrow = weather.morgen;
  if (tomorrow !== null) {
    const bits: string[] = [];
    const span = range(tomorrow, detail.unit);
    if (span !== null) bits.push(span);
    const word = tomorrow.nass?.wetter ?? tomorrow.wetter;
    if (detail.tomorrowWord && word !== null) bits.push(weatherWord(word));
    if (bits.length > 0) parts.push(`morgen ${bits.join(", ")}`);
  }
  return parts.join(" · ");
}

/**
 * Die Wetterzeile in Fassungen von ausführlich bis knapp; die Konsole nimmt die erste, die in die Zeile passt.
 * Ohne Daten ein Hinweis: `problem` (Abruf gescheitert) oder der Fehler der Antwort.
 */
export function weatherLines(weather: WeatherResponse | null, problem: string | null = null): string[] {
  const hasData = weather !== null && (weather.jetzt !== null || weather.heute !== null || weather.morgen !== null);
  if (!hasData) {
    if (problem !== null) return [`Wetter: ${problem}`];
    if (weather?.fehler !== undefined) return [`Wetter: ${weather.fehler}`];
    return [weather === null ? "Lade das Wetter …" : "Noch kein Wetter"];
  }
  const lines: string[] = [];
  let detail = FULL;
  for (const step of [{}, ...REDUCTIONS]) {
    detail = { ...detail, ...step };
    const text = line(weather, detail);
    if (text !== "" && !lines.includes(text)) lines.push(text);
  }
  return lines;
}
