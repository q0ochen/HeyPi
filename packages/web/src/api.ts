import type { CalendarResponse, CountdownSetting, Day, PowerlineState, WeatherResponse } from "@heypi/core";

/** Antwort von `POST /api/befehl`. */
export interface CommandResponse {
  readonly verstanden: boolean;
  readonly aktion: string;
  readonly antwort: string;
  /** Der Satz, den HeyPi verstanden hat (bei mehreren Kandidaten der passende). */
  readonly erkannt?: string;
}

export type PlaybackState = "playing" | "paused" | "idle" | "unknown";

export type RepeatMode = "off" | "one" | "all";

/** Antwort von `GET /api/status`. */
export interface StatusResponse {
  readonly version: string;
  /** Adresse der Statusseite, von der die Statuszeile kommt; `null`: keine. Erst ab 0.2.11. */
  readonly statusseite?: string | null;
  /** Der Countdown oben, auch ausgeblendet; `null`: nie gestellt. Erst ab 0.2.17. */
  readonly countdown?: CountdownSetting | null;
  /** Was sich unter „Neustart“ neu starten lässt, und der letzte Neustart des Powerline-Adapters (`null`: keiner eingerichtet). Erst ab 0.2.20. */
  readonly neustart?: { readonly pi: boolean; readonly powerline: PowerlineState | null };
  readonly musik: {
    readonly erreichbar: boolean;
    readonly zustand: PlaybackState;
    readonly titel: string | null;
    readonly kuenstler: string | null;
    /** Lied (`track`) oder Radiosender (`radio`); ältere Fassungen von HeyPi schicken das nicht. */
    readonly art?: string | null;
    readonly lautstaerke: number | null;
    /** Wiederholung: `off`, `one` (das Lied), `all`; `null` bei einem Sender. Erst ab 0.2.8. */
    readonly wiederholen?: RepeatMode | null;
    /** Zufallswiedergabe; `null` bei einem Sender. Erst ab 0.2.8. */
    readonly zufall?: boolean | null;
    /** Endlos weiterspielen (Autoplay); `null` bei einem Sender. Erst ab 0.2.9. */
    readonly endlos?: boolean | null;
    /** Das laufende Lied ist ein Favorit; `null`, wenn kein Lied läuft (auch bei einem Radiosender). Erst ab 0.2.10. */
    readonly favorit?: boolean | null;
    readonly fehler?: string;
  };
}

/** Was `PUT /api/countdown` schickt: einblenden mit Ende (und Name) oder ausblenden. */
export interface CountdownRequest {
  readonly an: boolean;
  /** Ende als ISO-Zeitpunkt; ohne Angabe gilt das gespeicherte. */
  readonly ende?: string;
  readonly titel?: string | null;
}

/** Antwort von `PUT /api/countdown`: ein Satz wie bei einem Befehl und der Countdown, wie er jetzt gilt. */
export interface CountdownResponse extends CommandResponse {
  readonly countdown: CountdownSetting | null;
}

/** Antwort von `POST /api/powerline`: ein Satz wie bei einem Befehl und wann der Pi den Neustart angefordert hat. */
export interface PowerlineResponse extends CommandResponse {
  /** ISO-Zeitpunkt nach der Uhr des Pi: Ein Lauf, der danach beginnt, ist dieser. */
  readonly angefordert: string;
}

/** Antwort von `GET /api/gesund` (ohne Schlüssel): lebt HeyPi, und in welcher Fassung. */
export interface HealthResponse {
  readonly ok: boolean;
  readonly version: string;
}

/** Antwort von `GET /api/konsole` (ab 0.2.10): Einstellungen der Konsole am Fernseher. */
export interface ConsoleSettings {
  /** Kalender (Namen), die langes OK aus- und wieder einblendet. */
  readonly ausblenden: readonly string[];
}

export class ApiError extends Error {
  override readonly name: string = "ApiError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Der Pi kennt den Zugangsschlüssel nicht (mehr). */
export class UnauthorizedError extends ApiError {
  override readonly name = "UnauthorizedError";
}

export interface HeyPiApi {
  command(candidates: readonly string[]): Promise<CommandResponse>;
  /** `volume: false`: ohne Lautstärke (der Monitor zeigt sie nicht; auf dem Pi spart das einen wpctl-Aufruf). */
  status(options?: { readonly volume?: boolean }): Promise<StatusResponse>;
  /** Termine vom Tag `from` bis einschließlich `to`. */
  calendar(from: Day, to: Day, options?: { readonly fresh?: boolean }): Promise<CalendarResponse>;
  /** Startet den Pi neu (nur mit dem Hauptschlüssel). */
  reboot(): Promise<CommandResponse>;
  /** Startet den Powerline-Adapter am Pi neu (nur mit dem Hauptschlüssel); wie es ausgeht, steht danach im Status. */
  powerline(): Promise<PowerlineResponse>;
  /** Stellt den Countdown oben, blendet ihn ein oder aus (nur mit dem Hauptschlüssel). */
  countdown(request: CountdownRequest): Promise<CountdownResponse>;
  /** Einstellungen der Konsole am Fernseher. */
  consoleSettings(): Promise<ConsoleSettings>;
  /** Wetter am Ort des Aufrufers (Konsole am Fernseher). */
  weather(): Promise<WeatherResponse>;
  /** Lebt HeyPi, und in welcher Fassung (ohne Musik: schont Music Assistant). */
  health(): Promise<HealthResponse>;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const OFFLINE = "HeyPi ist gerade nicht erreichbar. Bist du im Heimnetz oder im VPN?";
/** Ohne VPN läuft eine Anfrage an den Pi ins Leere, und der Browser wartet sonst bis zu einer Minute, bevor er das sagt. */
const STATUS_TIMEOUT_MS = 10_000;
/** So lange hat ein Befehl Zeit, bevor die App nachsieht, ob der Pi überhaupt da ist (danach immer wieder, bis die Antwort kommt). */
const PATIENCE_MS = 2_000;
/** So lange darf der Pi für ein Lebenszeichen brauchen; unterwegs ist das VPN manchmal zäh. */
const SIGN_OF_LIFE_MS = 5_000;

/** Wert des Headers „Authorization“ – so schickt ihn die Web-App, und so gehört er in den Siri-Kurzbefehl. */
export function authorizationValue(token: string): string {
  return `Bearer ${token}`;
}

export function createApi(token: string, fetchImpl: FetchLike = (url, init) => fetch(url, init), base = ""): HeyPiApi {
  async function request<T>(path: string, init: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string> | undefined), Authorization: authorizationValue(token) },
        cache: "no-store",
      });
    } catch {
      throw new ApiError(0, OFFLINE);
    }
    const body = (await response.json().catch(() => null)) as { antwort?: unknown } | null;
    const message = typeof body?.antwort === "string" ? body.antwort : `HeyPi meldet Fehler ${response.status}.`;
    if (response.status === 401) throw new UnauthorizedError(401, "Der Zugangsschlüssel stimmt nicht. Bitte gib ihn neu ein.");
    if (response.status === 403) throw new UnauthorizedError(403, message);
    if (!response.ok || body === null) throw new ApiError(response.status, response.ok ? OFFLINE : message);
    return body as T;
  }

  /** Ein Lebenszeichen des Pi. Auch eine Fehlermeldung ist eines (etwa 502 von nginx), Schweigen nicht. */
  const alive = () =>
    request<HealthResponse>("/api/gesund", { method: "GET", signal: AbortSignal.timeout(SIGN_OF_LIFE_MS) }).then(
      () => true,
      (error: unknown) => !(error instanceof ApiError && error.status === 0),
    );

  /**
   * Für alles, was am Pi etwas auslöst: Die Antwort darf dauern (Suche bei Apple Music), aber nur, solange der Pi da ist.
   * Schweigt er auch auf die Nachfrage, bricht die App ab. Ohne VPN hinge ein Knopf sonst über eine Minute bei „Einen Moment …“.
   */
  async function whileAlive<T>(path: string, init: RequestInit): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const check = async () => {
      if (!(await alive())) controller.abort();
      else if (!done) watch();
    };
    const watch = () => {
      timer = setTimeout(() => void check(), PATIENCE_MS);
    };
    watch();
    try {
      return await request<T>(path, { ...init, signal: controller.signal });
    } finally {
      done = true;
      clearTimeout(timer);
    }
  }

  return {
    command: (candidates) =>
      whileAlive<CommandResponse>("/api/befehl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kandidaten: candidates }),
      }),
    status: (options) =>
      request<StatusResponse>(options?.volume === false ? "/api/status?lautstaerke=nein" : "/api/status", {
        method: "GET",
        signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
      }),
    calendar: (from, to, options) =>
      request<CalendarResponse>(
        `/api/kalender?von=${encodeURIComponent(from)}&bis=${encodeURIComponent(to)}${options?.fresh === true ? "&neu=ja" : ""}`,
        { method: "GET" },
      ),
    reboot: () => whileAlive<CommandResponse>("/api/neustart", { method: "POST" }),
    powerline: () => whileAlive<PowerlineResponse>("/api/powerline", { method: "POST" }),
    countdown: (body) =>
      whileAlive<CountdownResponse>("/api/countdown", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    consoleSettings: () => request<ConsoleSettings>("/api/konsole", { method: "GET" }),
    weather: () => request<WeatherResponse>("/api/wetter", { method: "GET", signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) }),
    health: () => request<HealthResponse>("/api/gesund", { method: "GET", signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) }),
  };
}

/** Die zwei Zeilen unter der Überschrift: was läuft (mit Titel) und die Lautstärke. */
export interface MusicLines {
  /** Vor dem Titel („▶“, „Pause:“) oder die ganze Zeile, wenn kein Titel da ist. */
  readonly lead: string;
  /** „Titel – Künstler“, sonst `null`. */
  readonly title: string | null;
  /** Aus dem Titel lässt sich ein Sender machen (es ist ein Lied). */
  readonly station: boolean;
  /**
   * Der Stern neben dem Titel: `on` schon ein Favorit, `off` noch keiner, `unknown` geht hier nicht (Radiosender);
   * `null`: kein Stern (es läuft nichts).
   */
  readonly star: "on" | "off" | "unknown" | null;
  readonly volume: string;
}

/** Was der Kopf der Seite über die Musik zeigt. */
export function describeMusic(status: StatusResponse | null): MusicLines {
  if (status === null) return { lead: "Verbinde …", title: null, station: false, star: null, volume: "Lautstärke …" };
  const { musik } = status;
  const volume = musik.lautstaerke === null ? "Lautstärke unbekannt" : `Lautstärke ${musik.lautstaerke} %`;
  if (!musik.erreichbar) return { lead: musik.fehler ?? "Music Assistant antwortet gerade nicht.", title: null, station: false, star: null, volume };
  const title = musik.titel === null ? null : musik.kuenstler === null ? musik.titel : `${musik.titel} – ${musik.kuenstler}`;
  const station = musik.art === "track";
  const star = musik.favorit === true ? "on" : musik.favorit === false ? "off" : "unknown";
  if (musik.zustand === "playing" && title !== null) return { lead: "▶", title, station, star, volume };
  if (musik.zustand === "paused" && title !== null) return { lead: "Pause:", title, station, star, volume };
  return { lead: "Keine Musik", title: null, station: false, star: null, volume };
}
