import { addDays, dayAt, mondayOf, wallClock, type CalendarEntry, type CalendarInfo, type CalendarResponse, type Day } from "@heypi/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ApiError, createApi, UnauthorizedError, type HeyPiApi, type StatusResponse } from "../api";
import { buildWeek, clockText, type WeekView } from "./week";

export interface MonitorProps {
  readonly token: string | null;
  readonly createApi?: (token: string) => HeyPiApi;
  /** Lädt die Seite neu, wenn auf dem Pi eine neue Fassung läuft. */
  readonly reload?: () => void;
}

const CALENDAR_REFRESH_MS = 5 * 60_000;
const STATUS_REFRESH_MS = 15_000;
const IDLE_RETURN_MS = 10 * 60_000;
const CURSOR_HIDE_MS = 3_000;
/** Ein Klick in die äußeren 8 % links oder rechts blättert. */
const EDGE_FRACTION = 0.08;
/** Unter dieser Dauer passt nur eine Zeile in den Termin. */
const SHORT_MINUTES = 50;
const MIN_VISIBLE_MINUTES = 30;

const NEXT_KEYS = new Set(["ArrowRight", "PageDown", "n", "j"]);
const PREVIOUS_KEYS = new Set(["ArrowLeft", "PageUp", "p", "k"]);
const TODAY_KEYS = new Set(["t", "Home"]);
/** Enter oder / springt ins Feld für den Musikwunsch. */
const WISH_KEYS = new Set(["Enter", "/"]);
/** So lange steht die Antwort auf einen Befehl in der Fußzeile. */
const ANSWER_MS = 8_000;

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
  return entry.abgesagt ? { borderColor: color } : { backgroundColor: color, borderColor: color };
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

function WeekGrid({ view, colors }: { readonly view: WeekView; readonly colors: readonly CalendarInfo[] }) {
  const span = (view.lastHour - view.firstHour) * 60;
  const position = (minute: number) => ((minute - view.firstHour * 60) / span) * 100;
  const hours = Array.from({ length: view.lastHour - view.firstHour + 1 }, (_, index) => view.firstHour + index);
  const showNow = view.now !== null && view.now.minute >= view.firstHour * 60 && view.now.minute <= view.lastHour * 60;

  return (
    <div class="woche">
      <div class="ecke" />
      {view.days.map((day) => (
        <div class={classes("tag", day.today && "heute", day.past && "vergangen")} key={day.day}>
          {day.label}
        </div>
      ))}

      <div class="ganztags-achse" />
      <div class="ganztags">
        {view.allDay.map((bar) => (
          <div
            class={classes("balken", bar.entry.abgesagt && "abgesagt", bar.past && "vorbei", bar.continuesBefore && "davor", bar.continuesAfter && "danach")}
            key={bar.entry.id}
            title={describeEntry(bar.entry, null)}
            style={{ gridColumn: `${bar.first + 1} / ${bar.last + 2}`, gridRow: String(bar.row + 1), ...colorStyle(colors, bar.entry) }}
          >
            {bar.entry.titel}
          </div>
        ))}
      </div>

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
        {view.days.map((day, column) => (
          <div
            class={classes("spalte", day.today && "heute", day.past && "vergangen")}
            key={day.day}
            style={{ left: `${(column / 7) * 100}%`, width: `${100 / 7}%` }}
          >
            {view.timed
              .filter((block) => block.column === column)
              .map((block) => {
                const visibleEnd = Math.max(block.endMinute, block.startMinute + MIN_VISIBLE_MINUTES);
                const short = block.endMinute - block.startMinute < SHORT_MINUTES;
                return (
                  <div
                    class={classes(
                      "termin",
                      short && "kurz",
                      block.lanes > 1 && "schmal",
                      block.entry.abgesagt && "abgesagt",
                      block.past && "vorbei",
                    )}
                    key={`${block.entry.id}-${column}`}
                    title={describeEntry(block.entry, block.time)}
                    style={{
                      top: `${position(block.startMinute)}%`,
                      height: `${position(Math.min(visibleEnd, view.lastHour * 60)) - position(block.startMinute)}%`,
                      left: `${(block.lane / block.lanes) * 100}%`,
                      width: `${100 / block.lanes}%`,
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
  );
}

export function Monitor({ token, createApi: makeApi = createApi, reload = () => location.reload() }: MonitorProps) {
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
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wishField = useRef<HTMLInputElement>(null);
  const firstVersion = useRef<string | null>(null);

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
    async (week: Day) => {
      if (api === null) return;
      try {
        const data = await api.calendar(week, addDays(week, 6));
        if (shownMonday.current !== week) return;
        setCalendar({ monday: week, data });
        setCalendarProblem(null);
        if (data.zeitzone !== zone) setZone(data.zeitzone);
      } catch (error) {
        if (error instanceof UnauthorizedError) setAccessProblem(error.message);
        else setCalendarProblem(error instanceof ApiError ? error.message : "Kalender gerade nicht abrufbar.");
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
      const next = await api.status();
      setStatus(next);
      setStatusProblem(null);
      // Nach einem Update auf dem Pi die neue Seite laden.
      if (firstVersion.current === null) firstVersion.current = next.version;
      else if (firstVersion.current !== next.version) reload();
    } catch (error) {
      if (error instanceof UnauthorizedError) setAccessProblem(error.message);
      else setStatusProblem(error instanceof ApiError ? error.message : "HeyPi ist gerade nicht erreichbar.");
    }
  }, [api, reload]);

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

  const navigate = useCallback((change: number | "heute") => {
    setOffset((current) => (change === "heute" ? 0 : current + change));
    if (idleTimer.current !== null) clearTimeout(idleTimer.current);
    // Nach 10 Minuten ohne Eingabe wieder die aktuelle Woche.
    idleTimer.current = setTimeout(() => setOffset(0), IDLE_RETURN_MS);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      // Im Textfeld tippt man; Knöpfe bedienen Leertaste und Enter selbst.
      if (target?.closest("input, textarea")) {
        if (event.key === "Escape") target.blur();
        return;
      }
      if (target?.closest("button") && (event.key === " " || event.key === "Enter")) return;
      if (NEXT_KEYS.has(event.key)) navigate(1);
      else if (PREVIOUS_KEYS.has(event.key)) navigate(-1);
      else if (TODAY_KEYS.has(event.key)) navigate("heute");
      else if (event.key === " ") togglePause();
      else if (WISH_KEYS.has(event.key)) wishField.current?.focus();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, togglePause]);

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

  const current = calendar !== null && calendar.monday === monday ? calendar.data : null;
  const view = useMemo(() => buildWeek(monday, current?.termine ?? [], zone, nowMs), [monday, current, zone, nowMs]);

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
        if (event.target instanceof HTMLElement && event.target.closest("button, input, form, a")) return;
        if (event.clientX < window.innerWidth * EDGE_FRACTION) navigate(-1);
        else if (event.clientX > window.innerWidth * (1 - EDGE_FRACTION)) navigate(1);
      }}
    >
      <header class="kopf">
        <h1>
          {view.title}
          {offset !== 0 && <span class="abstand"> · {offsetLabel(offset)}</span>}
        </h1>
        {calendarHint !== "" && <p class="hinweis">{calendarHint}</p>}
        <p class="uhr">{clockText(wall.hour, wall.minute)}</p>
      </header>

      <section class="kachel kalender" aria-label="Kalender">
        <WeekGrid view={view} colors={current?.kalender ?? []} />
        {current !== null && !current.erreichbar && <p class="leer">{current.fehler ?? "Keine Termine verfügbar."}</p>}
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

      <div class="rand links" aria-hidden="true">
        ‹
      </div>
      <div class="rand rechts" aria-hidden="true">
        ›
      </div>
    </main>
  );
}
