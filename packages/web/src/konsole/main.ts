// Konsole am Fernseher (/konsole): die Text-Ansicht des Monitors als Seite, bedient mit der Fernbedienung.
// ←/→ Woche · ↑/↓ scrollen · OK kurz: neu laden · OK lang: Kalender aus der Einstellung aus- und einblenden ·
// Zurück: Woche ↔ Liste, dabei zu heute. Unten steht das Wetter am Ort des Fernsehers (der Pi erkennt ihn am Netz),
// in beiden Wohnungen dieselbe Art Zeile. Fragt HeyPi: Kalender alle 5 min, Wetter alle 10 min, Fassung jede Minute.
import { clockTime, renderWeek, weatherLines, type CalendarResponse, type Day, type WeatherResponse } from "@heypi/core";
import { ApiError, createApi, UnauthorizedError, type ConsoleSettings, type HeyPiApi } from "../api";
import { calendarKeys, hiddenIndices, loadHidden, saveHidden, visibleEntries } from "../monitor/legend";
import { browserStore, reloadOnNewToken, screenToken, type KeyValueStore } from "../settings";
import { lineNodes, metrics } from "./draw";
import {
  COLUMNS,
  keyOf,
  OkPress,
  parseView,
  press,
  rest,
  toggleHidden,
  toggleTargets,
  VIEW_STORAGE_KEY,
  weekRange,
  type ConsoleState,
} from "./state";
import "./konsole.css";

/** Nur die Fassung (nach einem Update neu laden) und ob HeyPi lebt – ohne Musik, das schont Music Assistant. */
const HEALTH_EVERY = 60_000;
const CALENDAR_EVERY = 5 * 60_000;
/** Der Pi holt das Wetter höchstens alle 30 Minuten neu; öfter zu fragen, bringt nichts. */
const WEATHER_EVERY = 10 * 60_000;
/** Meldet der Pi einen Fehler (Bright Sky weg, kein Ort eingetragen), bald wieder fragen: Er versucht es nach 2 Minuten. */
const WEATHER_RETRY = 2 * 60_000;
const RETRY_AFTER = 30_000;
const IDLE_AFTER = 10 * 60_000;
const MESSAGE_FOR = 8_000;
/** Erst blättern, dann laden: Hält man ← oder →, fragt die Konsole nicht jede Woche einzeln ab. */
const SETTLE_MS = 250;
const FONT_FAMILY = "Konsole";
/** Von lang nach kurz: Die Liste ist nur 56 Zeichen breit. */
const NO_TOKEN = ["Kein Schlüssel: Startbefehl oder Link aus „sudo heypi konsole“ nehmen.", "Kein Schlüssel – siehe „sudo heypi konsole“."];
const WRONG_TOKEN = [
  "Der Monitor-Schlüssel gilt nicht (mehr): Startbefehl aus „sudo heypi konsole“ neu schicken.",
  "Schlüssel ungültig – siehe „sudo heypi konsole“.",
];

type Timer = ReturnType<typeof setTimeout>;

class Konsole {
  private state: ConsoleState;
  private healthProblem: string | null = null;
  private weather: WeatherResponse | null = null;
  private weatherProblem: string | null = null;
  private readonly calendars = new Map<Day, CalendarResponse>();
  private settings: ConsoleSettings | null = null;
  private hidden = loadHidden();
  private zone = "Europe/Berlin";
  /** Bleibt stehen (falscher Schlüssel); sonst zeigt die Zeile unten das Wetter oder kurz eine Meldung. */
  private problem: readonly string[] | null;
  private message: string | null = null;
  private shown = 0;
  private lastText = "";
  private advance = 0.602;
  private firstVersion: string | null = null;
  private readonly timers: Partial<Record<"health" | "calendar" | "weather" | "idle" | "clock" | "message", Timer>> = {};
  private readonly ok = new OkPress(
    () => this.refresh(),
    () => this.toggle(),
  );

  constructor(
    private readonly root: HTMLElement,
    private readonly api: HeyPiApi | null,
    private readonly store: KeyValueStore | null,
  ) {
    this.state = { view: parseView(this.read(VIEW_STORAGE_KEY)), week: 0, offset: null };
    this.problem = api === null ? NO_TOKEN : null;
  }

  start(): void {
    document.addEventListener("keydown", (event) => this.keydown(event));
    document.addEventListener("keyup", (event) => {
      if (keyOf(event.key) !== "ok") return;
      event.preventDefault();
      this.ok.up();
    });
    // Langes Drücken soll kein Menü öffnen und nichts markieren.
    document.addEventListener("contextmenu", (event) => event.preventDefault());
    addEventListener("blur", () => this.ok.cancel());
    addEventListener("resize", () => this.draw());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      // Der Fernseher war aus oder die App im Hintergrund: gleich nachsehen, was sich getan hat.
      this.loadHealthSoon(0);
      this.loadCalendarSoon(0);
      this.loadWeatherSoon(0);
      this.draw();
    });
    this.tick();
    this.draw();
    void document.fonts
      ?.load(`100px ${FONT_FAMILY}`)
      .then(() => document.fonts.load(`bold 100px ${FONT_FAMILY}`))
      .catch(() => undefined)
      .then(() => {
        this.measure();
        this.draw();
        document.body.dataset.fertig = "ja";
      });
    this.measure();
    this.loadHealthSoon(0);
    this.loadCalendarSoon(0);
    this.loadWeatherSoon(0);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Tasten

  private keydown(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const key = keyOf(event.key);
    if (key === null) return;
    event.preventDefault();
    this.touched();
    if (key === "ok") {
      this.ok.down();
      return;
    }
    // Gehaltene Pfeile scrollen weiter; Zurück zählt nur einmal.
    if (key === "back" && event.repeat) return;
    const before = this.state;
    this.state = press(before, key, this.shown);
    if (key === "back") this.write(VIEW_STORAGE_KEY, this.state.view);
    if (this.state.week !== before.week) this.loadCalendarSoon(SETTLE_MS);
    this.draw();
  }

  /** OK kurz: Kalender jetzt neu von Google (der Pi lädt höchstens alle 30 s neu), dazu Wetter und Fassung. */
  private refresh(): void {
    if (this.api === null) return;
    this.show("Lade den Kalender neu …");
    this.loadHealthSoon(0);
    this.loadCalendarSoon(0, true);
    this.loadWeatherSoon(0);
  }

  /** OK lang: die Kalender aus der Einstellung des Pi aus- oder wieder einblenden (gemerkt im Browser des Fernsehers). */
  private toggle(): void {
    const calendar = this.current() ?? [...this.calendars.values()].at(-1) ?? null;
    if (calendar === null) {
      this.show("Der Kalender ist noch nicht geladen.");
      return;
    }
    const names = this.settings?.ausblenden ?? [];
    if (names.length === 0) {
      this.show("Langes OK blendet nichts aus – auf dem Pi: sudo heypi konsole ausblenden 'Name'");
      return;
    }
    const targets = toggleTargets(calendar.kalender, names);
    if (targets.length === 0) {
      this.show(`Langes OK: „${names.join("“, „")}“ steht nicht unter den Kalendern.`);
      return;
    }
    const { hidden, away } = toggleHidden(this.hidden, targets);
    this.hidden = hidden;
    saveHidden(hidden);
    this.show(away ? `${targets.join(", ")} ausgeblendet – langes OK holt ${targets.length === 1 ? "ihn" : "sie"} zurück` : `${targets.join(", ")} wieder eingeblendet`);
  }

  private touched(): void {
    clearTimeout(this.timers.idle);
    this.timers.idle = setTimeout(() => {
      const next = rest(this.state);
      if (next === this.state) return;
      const weekChanged = next.week !== this.state.week;
      this.state = next;
      if (weekChanged) this.loadCalendarSoon(0);
      this.draw();
    }, IDLE_AFTER);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Daten

  private loadHealthSoon(ms: number): void {
    clearTimeout(this.timers.health);
    if (this.api === null || this.problem !== null) return;
    this.timers.health = setTimeout(() => void this.loadHealth(), ms);
  }

  private async loadHealth(): Promise<void> {
    if (this.api === null) return;
    try {
      const next = await this.api.health();
      // Nach einem Update auf dem Pi lädt sich die Seite selbst neu (Schlüssel und Ansicht sind gespeichert).
      if (this.firstVersion === null) this.firstVersion = next.version;
      else if (next.version !== this.firstVersion) {
        location.reload();
        return;
      }
      this.healthProblem = null;
    } catch (error) {
      this.healthProblem = error instanceof ApiError && error.status !== 0 ? error.message : "HeyPi ist gerade nicht erreichbar.";
    }
    this.draw();
    this.loadHealthSoon(HEALTH_EVERY);
  }

  private loadWeatherSoon(ms: number): void {
    clearTimeout(this.timers.weather);
    if (this.api === null || this.problem !== null) return;
    this.timers.weather = setTimeout(() => void this.loadWeather(), ms);
  }

  private async loadWeather(): Promise<void> {
    if (this.api === null) return;
    let next = WEATHER_EVERY;
    try {
      this.weather = await this.api.weather();
      this.weatherProblem = null;
      if (this.weather.fehler !== undefined) next = WEATHER_RETRY;
    } catch (error) {
      if (this.stopOnWrongToken(error)) return;
      next = RETRY_AFTER;
      this.weatherProblem = error instanceof ApiError && error.status !== 0 ? error.message : "HeyPi ist gerade nicht erreichbar.";
    }
    this.draw();
    this.loadWeatherSoon(next);
  }

  private loadCalendarSoon(ms: number, fresh = false): void {
    clearTimeout(this.timers.calendar);
    if (this.api === null || this.problem !== null) return;
    this.timers.calendar = setTimeout(() => void this.loadCalendar(fresh), ms);
  }

  private async loadCalendar(fresh: boolean): Promise<void> {
    if (this.api === null) return;
    const { monday, from, to } = weekRange(Date.now(), this.zone, this.state.week);
    let next = CALENDAR_EVERY;
    try {
      const [calendar, settings] = await Promise.all([
        this.api.calendar(from, to, { fresh }),
        // Ältere Fassungen von HeyPi kennen /api/konsole nicht: dann blendet langes OK nichts aus.
        this.api.consoleSettings().catch(() => this.settings),
      ]);
      this.calendars.set(monday, calendar);
      this.settings = settings;
      this.zone = calendar.zeitzone;
      if (fresh) {
        const stand = calendar.stand === null ? "" : ` · Stand ${clockTime(Date.parse(calendar.stand), calendar.zeitzone)}`;
        this.show(calendar.fehler === undefined ? `Kalender neu geladen${stand}` : `Kalender: ${calendar.fehler}`);
      }
    } catch (error) {
      if (this.stopOnWrongToken(error)) return;
      next = RETRY_AFTER;
      const reason = error instanceof ApiError && error.status !== 0 ? error.message : "HeyPi ist gerade nicht erreichbar.";
      this.show(`${reason} Neuer Versuch in 30 Sekunden.`);
    }
    this.draw();
    this.loadCalendarSoon(next);
  }

  private stopOnWrongToken(error: unknown): boolean {
    if (!(error instanceof UnauthorizedError)) return false;
    this.problem = WRONG_TOKEN;
    clearTimeout(this.timers.health);
    clearTimeout(this.timers.calendar);
    clearTimeout(this.timers.weather);
    this.draw();
    return true;
  }

  /** Antwort für die gezeigte Woche (die Konsole fragt je Woche zwei Wochen ab). */
  private current(): CalendarResponse | null {
    return this.calendars.get(weekRange(Date.now(), this.zone, this.state.week).monday) ?? null;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Zeichnen

  private show(text: string): void {
    this.message = text;
    clearTimeout(this.timers.message);
    this.timers.message = setTimeout(() => {
      this.message = null;
      this.draw();
    }, MESSAGE_FOR);
    this.draw();
  }

  /** Einmal je Minute neu zeichnen (Uhr, Jetzt-Linie), kurz nach dem Minutenwechsel. */
  private tick(): void {
    this.timers.clock = setTimeout(() => {
      this.draw();
      this.tick();
    }, 60_000 - (Date.now() % 60_000) + 50);
  }

  private measure(): void {
    const context = document.createElement("canvas").getContext("2d");
    if (context === null) return;
    context.font = `100px ${FONT_FAMILY}, "DejaVu Sans Mono", monospace`;
    const width = context.measureText("0").width / 100;
    if (width > 0.3 && width < 1) this.advance = width;
  }

  private draw(): void {
    const view = this.state.view;
    const style = getComputedStyle(document.body);
    const width = document.documentElement.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    const height = document.documentElement.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
    const size = metrics(width, height, COLUMNS[view], this.advance, devicePixelRatio);
    this.root.style.fontSize = `${size.fontSize}px`;
    this.root.style.lineHeight = `${size.lineHeight}px`;
    this.root.style.setProperty("--zeile", `${size.lineHeight}px`);

    const nowMs = Date.now();
    const { monday } = weekRange(nowMs, this.zone, this.state.week);
    const response = this.calendars.get(monday) ?? null;
    const hidden = response === null ? new Set<number>() : hiddenIndices(calendarKeys(response.kalender), this.hidden);
    const rendered = renderWeek({
      monday,
      calendar: response === null ? null : { ...response, termine: visibleEntries(response.termine, hidden) },
      music: this.problem ?? this.message ?? this.healthProblem ?? weatherLines(this.weather, this.weatherProblem),
      note: null,
      prompt: null,
      nowMs,
      zone: this.zone,
      width: COLUMNS[view],
      height: size.rows,
      offset: this.state.offset,
      color: "truecolor",
      interactive: false,
      stacked: true,
      listWeeks: 2,
      listWrap: true,
      corner: response?.stand ? `Stand ${clockTime(Date.parse(response.stand), this.zone)}` : null,
      hidden: [...hidden],
    });
    this.shown = rendered.offset;
    const text = rendered.lines.join("\n");
    if (text === this.lastText) return;
    this.lastText = text;
    this.root.replaceChildren(...lineNodes(document, rendered.lines));
    this.root.dataset.ansicht = view;
  }

  private read(key: string): string | null {
    try {
      return this.store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      this.store?.setItem(key, value);
    } catch {
      // Ohne Speicher gilt die Wahl bis zum Neuladen.
    }
  }
}

const root = document.getElementById("konsole");
if (root !== null) {
  const store = browserStore();
  const token = screenToken(store);
  reloadOnNewToken();
  new Konsole(root, token === null ? null : createApi(token), store).start();
}
