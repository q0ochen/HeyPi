import { addDays, dayAt, mondayOf, textColorOn, wallClock, type CalendarEntry, type CalendarInfo, type CalendarResponse, type Day } from "@heypi/core";
import type { RefObject } from "preact";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { ApiError, createApi, UnauthorizedError, type HeyPiApi, type StatusResponse } from "../api";
import { calendarKeys, hiddenIndices, loadHidden, saveHidden, visibleEntries } from "./legend";
import { attendeeText, whenText } from "./details";
import { buildWeek, clockText, type WeekView } from "./week";

export interface MonitorProps {
  readonly token: string | null;
  readonly createApi?: (token: string) => HeyPiApi;
  /** Lädt die Seite neu, wenn auf dem Pi eine neue Fassung läuft. */
  readonly reload?: () => void;
  /** Schließt das Fenster; im Kiosk am Pi endet damit Chromium. */
  readonly close?: () => void;
}

const CALENDAR_REFRESH_MS = 5 * 60_000;
const STATUS_REFRESH_MS = 15_000;
const IDLE_RETURN_MS = 10 * 60_000;
const CURSOR_HIDE_MS = 3_000;
/** Ein Klick in die äußeren 8 % links oder rechts blättert. */
const EDGE_FRACTION = 0.08;
/** So viele Stunden zeigt das Raster auf einmal; darin scrollt man. */
const VISIBLE_HOURS = 8;
/** Ohne eigenes Scrollen steht jetzt so viele Stunden unter dem oberen Rand: 2 Stunden zurück, 6 voraus. */
const HOURS_BEFORE_NOW = 2;
/** Zwei Zeilen (Zeit, Titel) brauchen etwa so viel Höhe (in der Schriftgröße des Monitors). */
const TWO_LINES_EM = 2.6;
/** Bis die Höhe gemessen ist: Unter dieser Dauer passt nur eine Zeile in den Termin. */
const DEFAULT_SHORT_MINUTES = 50;

const NEXT_KEYS = new Set(["ArrowRight", "PageDown", "n", "j"]);
const PREVIOUS_KEYS = new Set(["ArrowLeft", "PageUp", "p", "k"]);
const TODAY_KEYS = new Set(["t", "Home"]);
/** Pfeil hoch/runter: eine Stunde scrollen. */
const SCROLL_KEYS: Readonly<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 };
/** g: ganztägige Termine auf- und zuklappen. */
const ALL_DAY_KEY = "g";
/** r: Kalender jetzt neu von Google laden. */
const REFRESH_KEY = "r";
/** Enter oder / springt ins Feld für den Musikwunsch. */
const WISH_KEYS = new Set(["Enter", "/"]);
/** So lange steht die Antwort auf einen Befehl in der Fußzeile. */
const ANSWER_MS = 8_000;
/** Ist das Fenster danach noch da, ging Schließen nicht (normales Browserfenster). */
const CLOSE_CHECK_MS = 500;
const NO_CALENDARS: readonly CalendarInfo[] = [];

function classes(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

function offsetLabel(offset: number): string {
  if (offset === 1) return "nächste Woche";
  if (offset === -1) return "letzte Woche";
  return offset > 1 ? `in ${offset} Wochen` : `vor ${-offset} Wochen`;
}

/** Farbe des Kalenders: Abgelehntes nur umrandet, damit es nicht wie ein aktiver Termin wirkt. */
function colorStyle(colors: readonly CalendarInfo[], entry: CalendarEntry): Record<string, string> {
  const color = colors[entry.kalender]?.farbe ?? "#3b5bdb";
  // Helle Farben (wie Hellblau oder Gelbgrün aus Google Kalender) bekommen dunkle Schrift.
  return entry.abgesagt ? { borderColor: color } : { backgroundColor: color, borderColor: color, color: textColorOn(color) };
}

function describeEntry(entry: CalendarEntry, time: string | null): string {
  return [time, entry.titel, entry.ort, entry.abgesagt ? "(abgelehnt)" : null].filter(Boolean).join(" · ");
}

function musicLine(status: StatusResponse | null, problem: string | null): { text: string; quiet: boolean } {
  if (problem !== null) return { text: problem, quiet: true };
  if (status === null) return { text: "", quiet: true };
  const { musik } = status;
  if (!musik.erreichbar) return { text: `Musik: ${musik.fehler ?? "nicht erreichbar"}`, quiet: true };
  if (musik.titel === null) return { text: "", quiet: false };
  const title = musik.kuenstler === null ? musik.titel : `${musik.titel} – ${musik.kuenstler}`;
  if (musik.zustand === "playing") return { text: `Läuft gerade: ${title}`, quiet: false };
  if (musik.zustand === "paused") return { text: `Pausiert: ${title}`, quiet: true };
  return { text: "", quiet: false };
}

interface HourScroll {
  readonly ref: RefObject<HTMLDivElement>;
  readonly weekRef: RefObject<HTMLDivElement>;
  readonly onScroll: () => void;
  /** Mausrad oder Leiste: Was danach scrollt, hat der Mensch gescrollt. */
  readonly onWheel: () => void;
  readonly onPointerDown: () => void;
  /** Um so viele Stunden weiter (positiv) oder zurück scrollen. */
  readonly byHours: (hours: number) => void;
  /** Kürzere Termine bekommen nur eine Zeile (Zeit und Titel nebeneinander). */
  readonly shortMinutes: number;
  /** Oberer Rand des sichtbaren Fensters in Minuten seit Mitternacht (null: noch nicht gemessen). */
  readonly topMinute: number | null;
  readonly pxPerMinute: number;
}

/**
 * Stundenraster zum Scrollen: Sichtbar sind VISIBLE_HOURS Stunden. Ohne eigenes Scrollen bestimmt die Uhrzeit das
 * Fenster (oben steht `startHour`, es wandert mit). Wer selbst scrollt, behält seine Stunde, bis `resetKey` wechselt.
 */
function useHourScroll(firstHour: number, lastHour: number, startHour: number, resetKey: number, onUserScroll: () => void): HourScroll {
  const ref = useRef<HTMLDivElement>(null);
  const weekRef = useRef<HTMLDivElement>(null);
  const userHour = useRef<number | null>(null);
  // Nur Scrollen kurz nach Mausrad, Leiste oder Pfeiltaste zählt als eigenes Scrollen – nicht das Nachführen nach
  // der Uhrzeit oder Anpassungen des Browsers.
  const gestureUntil = useRef(0);
  const dragging = useRef(false);
  const [shortMinutes, setShortMinutes] = useState(DEFAULT_SHORT_MINUTES);
  const [pxPerMinute, setPxPerMinute] = useState(0);
  const [topMinute, setTopMinute] = useState<number | null>(null);
  const span = Math.max(1, lastHour - firstHour);
  const range = useRef({ firstHour, span, startHour });
  range.current = { firstHour, span, startHour };

  /** Merkt sich, welche Minute oben steht – angeschnittene Termine rücken ihre Schrift ins Sichtbare. */
  const measureTop = useCallback(() => {
    const element = ref.current;
    if (element === null || element.scrollHeight === 0) return;
    const { firstHour: first, span: hours } = range.current;
    const minute = Math.round((first + (element.scrollTop / element.scrollHeight) * hours) * 60);
    setTopMinute((before) => (before === minute ? before : minute));
  }, []);

  const apply = useCallback(() => {
    const element = ref.current;
    if (element === null) return;
    const { firstHour: first, span: hours, startHour: start } = range.current;
    const latest = Math.max(first, first + hours - VISIBLE_HOURS);
    const hour = Math.min(Math.max(userHour.current ?? start, first), latest);
    const top = Math.round(((hour - first) / hours) * element.scrollHeight);
    if (Math.abs(element.scrollTop - top) > 1) element.scrollTop = top;
    measureTop();
  }, [measureTop]);

  const markGesture = useCallback((ms = 1_500) => {
    gestureUntil.current = Date.now() + ms;
  }, []);

  useEffect(() => {
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      markGesture(500);
    };
    window.addEventListener("pointerup", onUp);
    return () => window.removeEventListener("pointerup", onUp);
  }, [markGesture]);

  useLayoutEffect(() => {
    userHour.current = null;
  }, [resetKey]);
  useLayoutEffect(apply, [apply, firstHour, lastHour, startHour, resetKey]);

  // Bei neuer Größe (Fenster, Ganztägiges auf- oder zugeklappt) bleibt dieselbe Stunde oben. Dazu: Breite der
  // Scrollleiste für die Spalten darüber und ab wann ein Termin nur noch eine Zeile hat.
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      apply();
      weekRef.current?.style.setProperty("--leiste", `${element.offsetWidth - element.clientWidth}px`);
      const perMinute = element.clientHeight / (VISIBLE_HOURS * 60);
      const fontPx = Number.parseFloat(getComputedStyle(element).fontSize) || 16;
      setPxPerMinute(perMinute);
      if (perMinute > 0) setShortMinutes(Math.ceil((TWO_LINES_EM * fontPx) / perMinute));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [apply]);

  const onScroll = useCallback(() => {
    const element = ref.current;
    if (element === null) return;
    measureTop();
    if (!dragging.current && Date.now() > gestureUntil.current) return;
    const { firstHour: first, span: hours } = range.current;
    userHour.current = first + (element.scrollTop / element.scrollHeight) * hours;
    onUserScroll();
  }, [measureTop, onUserScroll]);

  const onWheel = useCallback(() => markGesture(), [markGesture]);
  const onPointerDown = useCallback(() => {
    dragging.current = true;
  }, []);

  const byHours = useCallback(
    (hours: number) => {
      const element = ref.current;
      if (element === null) return;
      markGesture();
      element.scrollBy({ top: (hours / range.current.span) * element.scrollHeight });
    },
    [markGesture],
  );

  return { ref, weekRef, onScroll, onWheel, onPointerDown, byHours, shortMinutes, topMinute, pxPerMinute };
}

interface WeekGridProps {
  readonly view: WeekView;
  readonly colors: readonly CalendarInfo[];
  readonly allDayOpen: boolean;
  readonly onToggleAllDay: () => void;
  readonly scroll: HourScroll;
  /** Klick auf einen Termin: alle Angaben zeigen. */
  readonly onOpen: (entry: CalendarEntry) => void;
}

function WeekGrid({ view, colors, allDayOpen, onToggleAllDay, scroll, onOpen }: WeekGridProps) {
  const span = view.lastHour - view.firstHour;
  const position = (minute: number) => ((minute - view.firstHour * 60) / (span * 60)) * 100;
  const hours = Array.from({ length: span + 1 }, (_, index) => view.firstHour + index);
  const showNow = view.now !== null && view.now.minute >= view.firstHour * 60 && view.now.minute <= view.lastHour * 60;
  const allDayCount = view.allDay.length;

  return (
    <div class="woche" ref={scroll.weekRef}>
      <div class="ecke" />
      {view.days.map((day) => (
        <div class={classes("tag", day.today && "heute", day.past && "vergangen")} key={day.day}>
          {day.label}
        </div>
      ))}

      {allDayCount > 0 && !allDayOpen ? (
        <button type="button" class="ganztags-zu" aria-expanded="false" title="Ganztägige Termine zeigen (Taste g)" onClick={onToggleAllDay}>
          ▸ {allDayCount === 1 ? "1 ganztägiger Termin" : `${allDayCount} ganztägige Termine`}
        </button>
      ) : (
        <>
          <div class="ganztags-achse">
            {allDayCount > 0 && (
              <button
                type="button"
                class="ganztags-auf"
                aria-expanded="true"
                aria-label="Ganztägige Termine ausblenden"
                title="Ganztägige Termine ausblenden (Taste g)"
                onClick={onToggleAllDay}
              >
                ▾
              </button>
            )}
          </div>
          <div class="ganztags">
            {view.allDay.map((bar) => (
              <div
                class={classes("balken", bar.entry.abgesagt && "abgesagt", bar.past && "vorbei", bar.continuesBefore && "davor", bar.continuesAfter && "danach")}
                key={bar.entry.id}
                title={describeEntry(bar.entry, null)}
                onClick={() => onOpen(bar.entry)}
                style={{ gridColumn: `${bar.first + 1} / ${bar.last + 2}`, gridRow: String(bar.row + 1), ...colorStyle(colors, bar.entry) }}
              >
                {bar.entry.titel}
              </div>
            ))}
          </div>
        </>
      )}

      <div class="verlauf" ref={scroll.ref} onScroll={scroll.onScroll} onWheel={scroll.onWheel} onPointerDown={scroll.onPointerDown}>
        <div class="verlauf-inhalt" style={{ height: `${Math.max(1, span / VISIBLE_HOURS) * 100}%` }}>
          <div class="achse" aria-hidden="true">
            {hours.slice(0, -1).map((hour) => (
              <span class="stunde" key={hour} style={{ top: `${position(hour * 60)}%` }}>
                {hour}:00
              </span>
            ))}
          </div>
          <div class="raster">
            {hours.map((hour) => (
              <div class="linie" key={hour} style={{ top: `${position(hour * 60)}%` }} />
            ))}
            {hours.slice(0, -1).map((hour) => (
              <div class="linie halb" key={`${hour}-30`} style={{ top: `${position(hour * 60 + 30)}%` }} />
            ))}
            {view.days.map((day, column) => (
              <div
                class={classes("spalte", day.today && "heute", day.past && "vergangen")}
                key={day.day}
                style={{ left: `${(column / 7) * 100}%`, width: `${100 / 7}%` }}
              >
                {view.timed
                  .filter((block) => block.column === column)
                  .map((block) => {
                    const visibleEnd = block.drawEndMinute;
                    // Oben angeschnitten: Zeit und Titel rücken an den sichtbaren Rand.
                    const top = scroll.topMinute;
                    const cut = top !== null && block.startMinute < top && visibleEnd > top ? top - block.startMinute : 0;
                    const shown = visibleEnd - block.startMinute - cut;
                    const short = shown < scroll.shortMinutes;
                    // Kaum eine Zeile hoch: kleinere Schrift, kein Innenabstand.
                    const tiny = shown < scroll.shortMinutes / 2;
                    return (
                      <div
                        class={classes(
                          "termin",
                          short && "kurz",
                          tiny && "winzig",
                          block.lanes > 1 && "schmal",
                          block.lanes > 2 && "sehr-schmal",
                          block.entry.abgesagt && "abgesagt",
                          block.past && "vorbei",
                        )}
                        key={`${block.entry.id}-${column}`}
                        title={describeEntry(block.entry, block.time)}
                        onClick={() => onOpen(block.entry)}
                        style={{
                          // 2 px Luft nach unten und zur Seite: Aneinandergrenzende Termine bleiben getrennt.
                          top: `${position(block.startMinute)}%`,
                          height: `calc(${position(Math.min(visibleEnd, view.lastHour * 60)) - position(block.startMinute)}% - 2px)`,
                          left: `${(block.lane / block.lanes) * 100}%`,
                          width: `calc(${100 / block.lanes}% - 2px)`,
                          ...(cut > 0 && scroll.pxPerMinute > 0 ? { paddingTop: `calc(0.12em + ${Math.round(cut * scroll.pxPerMinute)}px)` } : {}),
                          ...colorStyle(colors, block.entry),
                        }}
                      >
                        <span class="zeit">{block.time}</span> <span class="titel">{block.entry.titel}</span>
                        {!short && block.entry.ort !== undefined && <span class="ort">{block.entry.ort}</span>}
                      </div>
                    );
                  })}
                {showNow && view.now?.column === column && <div class="jetzt" style={{ top: `${position(view.now.minute)}%` }} />}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface DetailsProps {
  readonly entry: CalendarEntry;
  readonly calendars: readonly CalendarInfo[];
  readonly zone: string;
  readonly onClose: () => void;
}

/** Alle Angaben eines Termins; schließt mit ×, Escape oder Klick daneben. Links nur als Text: Der Kiosk bleibt hier. */
function EntryDetails({ entry, calendars, zone, onClose }: DetailsProps) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => closeButton.current?.focus(), []);
  const calendar = calendars[entry.kalender];
  const others = (entry.weitere ?? []).map((index) => calendars[index]?.name).filter((name): name is string => name !== undefined);
  const status = [entry.abgesagt && "Abgelehnt", entry.serie === true && "Teil einer Serie"].filter(Boolean).join(" · ");
  return (
    <div class="details-hintergrund" onClick={onClose}>
      <div
        class="details"
        role="dialog"
        aria-modal="true"
        aria-labelledby="details-titel"
        style={{ borderLeftColor: calendar?.farbe ?? "#3b5bdb" }}
        onClick={(event) => event.stopPropagation()}
      >
        <button ref={closeButton} type="button" class="details-zu" aria-label="Details schließen" title="Schließen (Esc)" onClick={onClose}>
          ×
        </button>
        <h2 id="details-titel" class={classes(entry.abgesagt && "abgesagt")}>
          {entry.titel}
        </h2>
        <dl>
          <dt>Wann</dt>
          <dd>{whenText(entry, zone)}</dd>
          {entry.ort !== undefined && (
            <>
              <dt>Wo</dt>
              <dd>{entry.ort}</dd>
            </>
          )}
          {calendar !== undefined && (
            <>
              <dt>Kalender</dt>
              <dd>
                {calendar.name}
                {others.length > 0 && <span class="leise"> · auch in {others.join(", ")}</span>}
              </dd>
            </>
          )}
          {status !== "" && (
            <>
              <dt>Status</dt>
              <dd>{status}</dd>
            </>
          )}
          {entry.link !== undefined && (
            <>
              <dt>Link</dt>
              <dd class="link">{entry.link}</dd>
            </>
          )}
          {entry.organisator !== undefined && (
            <>
              <dt>Eingeladen von</dt>
              <dd>{entry.organisator}</dd>
            </>
          )}
          {entry.teilnehmer !== undefined && entry.teilnehmer.length > 0 && (
            <>
              <dt>Teilnehmer</dt>
              <dd>
                <ul>
                  {entry.teilnehmer.map((person) => (
                    <li key={person.name}>{attendeeText(person)}</li>
                  ))}
                </ul>
              </dd>
            </>
          )}
        </dl>
        {entry.beschreibung !== undefined && <p class="beschreibung">{entry.beschreibung}</p>}
      </div>
    </div>
  );
}

interface LegendProps {
  readonly calendars: readonly CalendarInfo[];
  readonly keys: readonly string[];
  readonly hidden: ReadonlySet<number>;
  readonly onToggle: (key: string) => void;
  readonly onShowAll: () => void;
}

/** Legende: Farbe und Name je Kalender; ein Klick blendet den Kalender aus oder wieder ein. */
function Legend({ calendars, keys, hidden, onToggle, onShowAll }: LegendProps) {
  return (
    <div class="legende" role="group" aria-label="Kalender ein- und ausblenden">
      {calendars.map((info, index) => {
        const off = hidden.has(index);
        const key = keys[index] ?? info.name;
        return (
          <button
            type="button"
            class={classes("eintrag", off && "aus")}
            key={key}
            aria-pressed={off ? "false" : "true"}
            title={off ? `${info.name} einblenden` : `${info.name} ausblenden`}
            onClick={() => onToggle(key)}
          >
            <span
              class="farbe"
              aria-hidden="true"
              style={off ? { borderColor: info.farbe } : { backgroundColor: info.farbe, borderColor: info.farbe }}
            />
            {info.name}
          </button>
        );
      })}
      {hidden.size > 0 && (
        <button type="button" class="alle" onClick={onShowAll}>
          Alle zeigen
        </button>
      )}
    </div>
  );
}

// Feste Funktionen als Standardwerte: Ein Pfeil in der Parameterliste wäre bei jedem Zeichnen eine neue Funktion.
// Bis 0.2.3 startete das die Status-Abfrage nach jeder Antwort sofort neu – die Seite fragte ununterbrochen
// (1316-mal in 3 Sekunden statt einmal; am Pi Chromium 74 % eines Kerns, HeyPi an seiner Grenze).
const reloadPage = (): void => location.reload();
const closeBrowserWindow = (): void => window.close();

export function Monitor({
  token,
  createApi: makeApi = createApi,
  reload = reloadPage,
  close = closeBrowserWindow,
}: MonitorProps) {
  const api = useMemo(() => (token === null ? null : makeApi(token)), [token, makeApi]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin");
  const [offset, setOffset] = useState(0);
  const [calendar, setCalendar] = useState<{ readonly monday: Day; readonly data: CalendarResponse } | null>(null);
  const [calendarProblem, setCalendarProblem] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [statusProblem, setStatusProblem] = useState<string | null>(null);
  const [accessProblem, setAccessProblem] = useState<string | null>(null);
  const [cursor, setCursor] = useState(false);
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ readonly text: string; readonly ok: boolean } | null>(null);
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(() => loadHidden());
  // Ganztägiges erst auf Wunsch; nach 10 Minuten ohne Eingabe wieder zu.
  const [allDayOpen, setAllDayOpen] = useState(false);
  const [scrollReset, setScrollReset] = useState(0);
  const [details, setDetails] = useState<CalendarEntry | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshBusy = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wishField = useRef<HTMLInputElement>(null);
  const scrollByHours = useRef<(hours: number) => void>(() => undefined);
  const firstVersion = useRef<string | null>(null);
  // loadStatus hängt nur an `api`: Was es sonst braucht, steht in Refs und startet die Abfrage nicht neu.
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  const today = dayAt(nowMs, zone);
  const monday = addDays(mondayOf(today), offset * 7);
  const shownMonday = useRef(monday);
  shownMonday.current = monday;

  // Uhr und Jetzt-Linie: einmal pro Minute, pünktlich zum Minutenwechsel.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setNowMs(Date.now());
        schedule();
      }, 60_000 - (Date.now() % 60_000) + 50);
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);

  const loadCalendar = useCallback(
    async (week: Day, fresh = false): Promise<CalendarResponse | null> => {
      if (api === null) return null;
      try {
        const data = await api.calendar(week, addDays(week, 6), { fresh });
        if (shownMonday.current !== week) return data;
        setCalendar({ monday: week, data });
        setCalendarProblem(null);
        if (data.zeitzone !== zone) setZone(data.zeitzone);
        return data;
      } catch (error) {
        if (error instanceof UnauthorizedError) setAccessProblem(error.message);
        else setCalendarProblem(error instanceof ApiError ? error.message : "Kalender gerade nicht abrufbar.");
        return null;
      }
    },
    [api, zone],
  );

  useEffect(() => {
    void loadCalendar(monday);
    const timer = setInterval(() => void loadCalendar(shownMonday.current), CALENDAR_REFRESH_MS);
    return () => clearInterval(timer);
  }, [loadCalendar, monday]);

  const loadStatus = useCallback(async () => {
    if (api === null) return;
    try {
      const next = await api.status({ volume: false });
      setStatus(next);
      setStatusProblem(null);
      // Nach einem Update auf dem Pi die neue Seite laden.
      if (firstVersion.current === null) firstVersion.current = next.version;
      else if (firstVersion.current !== next.version) reloadRef.current();
    } catch (error) {
      if (error instanceof UnauthorizedError) setAccessProblem(error.message);
      else setStatusProblem(error instanceof ApiError ? error.message : "HeyPi ist gerade nicht erreichbar.");
    }
  }, [api]);

  useEffect(() => {
    void loadStatus();
    const timer = setInterval(() => void loadStatus(), STATUS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [loadStatus]);

  const showAnswer = useCallback((text: string, ok: boolean) => {
    setAnswer({ text, ok });
    if (answerTimer.current !== null) clearTimeout(answerTimer.current);
    answerTimer.current = setTimeout(() => setAnswer(null), ANSWER_MS);
  }, []);

  /** Schickt einen Befehl wie die Web-App; die Antwort steht kurz in der Fußzeile. */
  const sendCommand = useCallback(
    async (candidates: readonly string[]) => {
      if (api === null) return;
      setBusy(true);
      try {
        const result = await api.command(candidates);
        showAnswer(result.antwort, result.verstanden);
        void loadStatus();
      } catch (error) {
        if (error instanceof UnauthorizedError) setAccessProblem(error.message);
        else showAnswer(error instanceof ApiError ? error.message : "Das hat nicht geklappt.", false);
      } finally {
        setBusy(false);
      }
    },
    [api, loadStatus, showAnswer],
  );

  const playing = status?.musik.zustand === "playing";
  const togglePause = useCallback(() => void sendCommand([playing ? "Pause" : "weiter"]), [playing, sendCommand]);

  /** Nach 10 Minuten ohne Eingabe: aktuelle Woche, Ganztägiges zu, Raster wieder nach der Uhrzeit. */
  const noteInput = useCallback(() => {
    if (idleTimer.current !== null) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      setOffset(0);
      setAllDayOpen(false);
      setDetails(null);
      setScrollReset((count) => count + 1);
    }, IDLE_RETURN_MS);
  }, []);

  /** „Aktualisieren“ (Knopf oben, Taste r): Der Pi lädt die Kalender sofort neu von Google. */
  const refreshCalendar = useCallback(async () => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    setRefreshing(true);
    noteInput();
    const data = await loadCalendar(shownMonday.current, true);
    refreshBusy.current = false;
    setRefreshing(false);
    if (data === null) {
      showAnswer("Kalender gerade nicht abrufbar.", false);
      return;
    }
    const stand = data.stand === null ? null : wallClock(Date.parse(data.stand), data.zeitzone);
    const text = stand === null ? "Kalender aktualisiert." : `Kalender aktualisiert – Stand ${clockText(stand.hour, stand.minute)}.`;
    showAnswer(data.fehler === undefined ? text : `${text} ${data.fehler}`, data.fehler === undefined);
  }, [loadCalendar, noteInput, showAnswer]);

  const openDetails = useCallback(
    (entry: CalendarEntry) => {
      setDetails(entry);
      noteInput();
    },
    [noteInput],
  );

  const navigate = useCallback(
    (change: number | "heute") => {
      setOffset((current) => (change === "heute" ? 0 : current + change));
      if (change === "heute") setScrollReset((count) => count + 1);
      noteInput();
    },
    [noteInput],
  );

  const toggleAllDay = useCallback(() => {
    setAllDayOpen((open) => !open);
    noteInput();
  }, [noteInput]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      // Offene Details: Escape schließt, sonst bleibt alles stehen.
      if (details !== null) {
        if (event.key === "Escape") {
          setDetails(null);
          event.preventDefault();
        }
        return;
      }
      const target = event.target instanceof HTMLElement ? event.target : null;
      // Im Textfeld tippt man; Knöpfe bedienen Leertaste und Enter selbst.
      if (target?.closest("input, textarea")) {
        if (event.key === "Escape") target.blur();
        return;
      }
      if (target?.closest("button") && (event.key === " " || event.key === "Enter")) return;
      const scrollHours = SCROLL_KEYS[event.key];
      if (NEXT_KEYS.has(event.key)) navigate(1);
      else if (PREVIOUS_KEYS.has(event.key)) navigate(-1);
      else if (TODAY_KEYS.has(event.key)) navigate("heute");
      else if (scrollHours !== undefined) scrollByHours.current(scrollHours);
      else if (event.key === ALL_DAY_KEY) toggleAllDay();
      else if (event.key === REFRESH_KEY) void refreshCalendar();
      else if (event.key === " ") togglePause();
      else if (WISH_KEYS.has(event.key)) wishField.current?.focus();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, togglePause, toggleAllDay, refreshCalendar, details]);

  // Der Mauszeiger verschwindet nach 3 Sekunden ohne Bewegung.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onMove = () => {
      setCursor(true);
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => setCursor(false), CURSOR_HIDE_MS);
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  useEffect(
    () => () => {
      if (idleTimer.current !== null) clearTimeout(idleTimer.current);
      if (answerTimer.current !== null) clearTimeout(answerTimer.current);
    },
    [],
  );

  // Sofort beim Zeichnen speichern, nicht erst nach dem nächsten Bild: Wer gleich danach neu lädt oder das Fenster schließt, behält die Auswahl.
  useLayoutEffect(() => saveHidden(hiddenKeys), [hiddenKeys]);

  const toggleCalendar = useCallback((key: string) => {
    setHiddenKeys((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);
  const showAllCalendars = useCallback(() => setHiddenKeys(new Set()), []);

  const current = calendar !== null && calendar.monday === monday ? calendar.data : null;
  // Die Legende bleibt beim Blättern stehen: Kalender aus dem letzten Abruf.
  const calendars = calendar?.data.kalender ?? NO_CALENDARS;
  const keys = useMemo(() => calendarKeys(calendars), [calendars]);
  const hidden = useMemo(() => hiddenIndices(keys, hiddenKeys), [keys, hiddenKeys]);
  const view = useMemo(
    () => buildWeek(monday, visibleEntries(current?.termine ?? [], hidden), zone, nowMs, { fullDay: true }),
    [monday, current, hidden, zone, nowMs],
  );
  // Die Uhrzeit bestimmt das Fenster: 2 Stunden zurück, 6 voraus – in jeder Woche dieselbe Tageszeit.
  const nowWall = wallClock(nowMs, zone);
  const startHour = nowWall.hour + nowWall.minute / 60 - HOURS_BEFORE_NOW;
  const scroll = useHourScroll(view.firstHour, view.lastHour, startHour, scrollReset, noteInput);
  scrollByHours.current = scroll.byHours;

  if (token === null || accessProblem !== null) {
    return (
      <main class="monitor meldung">
        <h1>HeyPi-Monitor</h1>
        <p>{accessProblem ?? "Diesem Bildschirm fehlt der Schlüssel."}</p>
        <p class="leise">
          Einmal mit Schlüssel öffnen: <code>/monitor#token=…</code> – auf dem Pi zeigt <code>sudo heypi schluessel</code> den Link.
        </p>
      </main>
    );
  }

  const wall = wallClock(nowMs, zone);
  const music = musicLine(status, statusProblem);
  let calendarHint = "";
  if (calendarProblem !== null) calendarHint = `Kalender: ${calendarProblem}`;
  else if (current === null) calendarHint = "Lade Termine …";
  else if (current.fehler !== undefined && current.erreichbar) {
    const stand = current.stand === null ? null : wallClock(Date.parse(current.stand), zone);
    calendarHint = `Kalender${stand === null ? "" : ` von ${clockText(stand.hour, stand.minute)}`} – ${current.fehler}`;
  }

  const standWall = current?.stand == null ? null : wallClock(Date.parse(current.stand), zone);
  const standText = standWall === null ? "" : clockText(standWall.hour, standWall.minute);

  // Schließen klappt nur, wenn die Seite allein im Fenster steht (Kiosk am Pi); sonst ein Hinweis.
  const closeWindow = () => {
    close();
    setTimeout(() => showAnswer("Schließen geht hier nicht – Alt+F4 schließt das Fenster.", false), CLOSE_CHECK_MS);
  };

  const onWish = (event: Event) => {
    event.preventDefault();
    const text = wish.trim();
    if (text.length === 0) return;
    setWish("");
    wishField.current?.blur();
    // „Norah Jones“ allein ist kein Befehl – dann als „spiel Norah Jones“ verstehen; „Pause“ bleibt „Pause“.
    void sendCommand([text, `spiel ${text}`]);
  };

  return (
    <main
      class={classes("monitor", cursor ? "zeiger" : "ohne-zeiger")}
      onClick={(event) => {
        if (event.target instanceof HTMLElement && event.target.closest("button, input, form, a, .termin, .balken, .details-hintergrund")) return;
        const area = scroll.ref.current;
        if (event.target === area && area !== null && event.offsetX >= area.clientWidth) return;
        if (event.clientX < window.innerWidth * EDGE_FRACTION) navigate(-1);
        else if (event.clientX > window.innerWidth * (1 - EDGE_FRACTION)) navigate(1);
      }}
    >
      <header class="kopf">
        <h1 title={offset === 0 ? view.title : `${view.title} · ${offsetLabel(offset)}`}>
          {view.title}
          {offset !== 0 && <span class="abstand"> · {offsetLabel(offset)}</span>}
        </h1>
        <button
          type="button"
          class="aktualisieren"
          disabled={refreshing}
          title={`Kalender jetzt neu von Google laden (Taste r)${standText === "" ? "" : ` – Stand ${standText}`}`}
          onClick={() => void refreshCalendar()}
        >
          {refreshing ? "Lädt …" : "↻ Aktualisieren"}
        </button>
        <div class="rechts">
          {calendarHint !== "" && <p class="hinweis">{calendarHint}</p>}
          <p class="uhr">{clockText(wall.hour, wall.minute)}</p>
          <button type="button" class="schliessen" aria-label="Monitor schließen" title="Monitor schließen (Alt+F4)" onClick={closeWindow}>
            ×
          </button>
        </div>
      </header>

      <section class="kachel kalender" aria-label="Kalender">
        {(calendars.length > 1 || hidden.size > 0) && (
          <Legend calendars={calendars} keys={keys} hidden={hidden} onToggle={toggleCalendar} onShowAll={showAllCalendars} />
        )}
        <WeekGrid
          view={view}
          colors={current?.kalender ?? []}
          allDayOpen={allDayOpen}
          onToggleAllDay={toggleAllDay}
          scroll={scroll}
          onOpen={openDetails}
        />
        {current !== null && !current.erreichbar && <p class="leer">{current.fehler ?? "Keine Termine verfügbar."}</p>}
        {current?.erreichbar === true && calendars.length > 0 && hidden.size === calendars.length && (
          <p class="leer">Alle Kalender sind ausgeblendet.</p>
        )}
      </section>

      <footer class="kachel fuss">
        <p class={classes("musik", answer === null ? music.quiet && "leise" : !answer.ok && "fehler")} aria-live="polite">
          {answer === null ? music.text : answer.text}
        </p>
        <form class="wunsch" onSubmit={onWish}>
          <input
            ref={wishField}
            type="text"
            aria-label="Musikwunsch"
            placeholder="Musikwunsch, z. B. Norah Jones"
            autocomplete="off"
            enterkeyhint="send"
            value={wish}
            onInput={(event) => setWish(event.currentTarget.value)}
          />
          <button type="submit" disabled={busy || wish.trim().length === 0}>
            Spielen
          </button>
        </form>
        <div class="tasten" role="group" aria-label="Musik steuern">
          <button type="button" disabled={busy} onClick={togglePause}>
            {playing ? "Pause" : "Weiter"}
          </button>
          <button type="button" disabled={busy} onClick={() => void sendCommand(["nächstes Lied"])}>
            Nächstes
          </button>
        </div>
      </footer>

      {details !== null && <EntryDetails entry={details} calendars={calendars} zone={zone} onClose={() => setDetails(null)} />}

      <div class="rand links" aria-hidden="true">
        ‹
      </div>
      <div class="rand rechts" aria-hidden="true">
        ›
      </div>
    </main>
  );
}
