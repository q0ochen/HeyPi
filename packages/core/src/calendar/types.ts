/** Antwort von `GET /api/kalender` – geteilt zwischen Server und Monitor-Seite. */

/** Höchstens so viele Tage auf einmal (sechs Wochen). */
export const MAX_CALENDAR_DAYS = 42;

export interface CalendarInfo {
  readonly name: string;
  /** Farbe als #rrggbb; weiße Schrift muss darauf lesbar sein. */
  readonly farbe: string;
}

export interface CalendarEntry {
  /** Stabil je Vorkommen (gleicher Termin, gleicher Beginn → gleiche id). */
  readonly id: string;
  readonly titel: string;
  readonly ort?: string;
  /** Ganztags: Tag „JJJJ-MM-TT“; sonst Zeitpunkt als ISO-Text in UTC. */
  readonly beginn: string;
  /** Ganztags: der Tag nach dem letzten Tag (ausschließend); sonst Zeitpunkt als ISO-Text in UTC. */
  readonly ende: string;
  readonly ganztags: boolean;
  /** Abgelehnt (eigene Teilnahme „DECLINED“): durchgestrichen zeigen. */
  readonly abgesagt: boolean;
  /** Index in `kalender`. */
  readonly kalender: number;
  /**
   * Weitere Kalender (Indizes), in denen derselbe Termin steht; fehlt, wenn es keine gibt.
   * Ist `kalender` ausgeblendet, zeigt der Monitor den Termin im ersten sichtbaren davon.
   */
  readonly weitere?: readonly number[];
}

export interface CalendarResponse {
  /** false: keine Termine verfügbar (nichts eingetragen oder noch nie abrufbar). */
  readonly erreichbar: boolean;
  /** Zeitpunkt des ältesten verwendeten Abrufs (ISO) oder null. */
  readonly stand: string | null;
  /** Zeitzone für Tagesgrenzen und Uhrzeiten, z. B. „Europe/Berlin“. */
  readonly zeitzone: string;
  readonly kalender: readonly CalendarInfo[];
  readonly termine: readonly CalendarEntry[];
  /** Was beim letzten Abruf schiefging; die Termine sind dann ggf. älter. */
  readonly fehler?: string;
}
