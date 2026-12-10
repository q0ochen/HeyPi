import { normalizeColor, type CalendarResponse, type Day } from "@heypi/core";
import type { CalendarPort, CalendarRequestOptions } from "./port";

/**
 * Eigene Kalenderfarben, wie in Google Kalender (HEYPI_KALENDER_FARBEN): Die Privatadresse im iCal-Format nennt keine
 * Farbe – Google merkt sie sich je Nutzer. Ohne Eintrag gilt die Farbe nach der Reihenfolge.
 */
export interface CalendarColors {
  /** Name des Kalenders (verglichen über `calendarNameKey`) → #rrggbb. */
  readonly colors: ReadonlyMap<string, string>;
  /** Einträge, die nicht „Name=#RRGGBB“ sind; sie gelten nicht. */
  readonly invalid: readonly string[];
}

export const NO_CALENDAR_COLORS: CalendarColors = { colors: new Map(), invalid: [] };

/** Wie Namen verglichen werden: Leerraum außen und Groß- und Kleinschreibung zählen nicht. */
export function calendarNameKey(name: string): string {
  return name.normalize("NFC").trim().toLocaleLowerCase("de");
}

/** „Termine=#9fc6e7; Holzmarkt / Bamberg=#c2c2c2“ – Name wie in Google, Farbe als Hexwert, getrennt durch Semikolon. */
export function parseCalendarColors(value: string | undefined): CalendarColors {
  const colors = new Map<string, string>();
  const invalid: string[] = [];
  for (const part of (value ?? "").split(";")) {
    const entry = part.trim();
    if (entry === "") continue;
    const at = entry.lastIndexOf("=");
    const name = at > 0 ? entry.slice(0, at).trim() : "";
    const color = at > 0 ? normalizeColor(entry.slice(at + 1)) : null;
    if (name === "" || color === null) invalid.push(entry);
    else colors.set(calendarNameKey(name), color);
  }
  return { colors, invalid };
}

/** Setzt die eigenen Farben ein; Kalender ohne Eintrag behalten ihre. */
export function applyCalendarColors(response: CalendarResponse, colors: ReadonlyMap<string, string>): CalendarResponse {
  if (colors.size === 0) return response;
  return {
    ...response,
    kalender: response.kalender.map((info) => ({ ...info, farbe: colors.get(calendarNameKey(info.name)) ?? info.farbe })),
  };
}

/** Kalenderquelle mit eigenen Farben – gleich für Google und die Attrappe. */
export function withCalendarColors(port: CalendarPort, colors: ReadonlyMap<string, string>): CalendarPort {
  if (colors.size === 0) return port;
  return {
    events: async (from: Day, until: Day, options?: CalendarRequestOptions) => applyCalendarColors(await port.events(from, until, options), colors),
  };
}
