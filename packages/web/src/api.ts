import type { CalendarResponse, Day } from "@heypi/core";

/** Antwort von `POST /api/befehl`. */
export interface CommandResponse {
  readonly verstanden: boolean;
  readonly aktion: string;
  readonly antwort: string;
  /** Der Satz, den HeyPi verstanden hat (bei mehreren Kandidaten der passende). */
  readonly erkannt?: string;
}

export type PlaybackState = "playing" | "paused" | "idle" | "unknown";

/** Antwort von `GET /api/status`. */
export interface StatusResponse {
  readonly version: string;
  readonly musik: {
    readonly erreichbar: boolean;
    readonly zustand: PlaybackState;
    readonly titel: string | null;
    readonly kuenstler: string | null;
    readonly lautstaerke: number | null;
    readonly fehler?: string;
  };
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
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const OFFLINE = "HeyPi ist gerade nicht erreichbar. Bist du im Heimnetz oder im VPN?";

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

  return {
    command: (candidates) =>
      request<CommandResponse>("/api/befehl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kandidaten: candidates }),
      }),
    status: (options) => request<StatusResponse>(options?.volume === false ? "/api/status?lautstaerke=nein" : "/api/status", { method: "GET" }),
    calendar: (from, to, options) =>
      request<CalendarResponse>(
        `/api/kalender?von=${encodeURIComponent(from)}&bis=${encodeURIComponent(to)}${options?.fresh === true ? "&neu=ja" : ""}`,
        { method: "GET" },
      ),
    reboot: () => request<CommandResponse>("/api/neustart", { method: "POST" }),
  };
}

/** Eine Zeile über die Musik für den Kopf der Seite. */
export function describeStatus(status: StatusResponse | null): string {
  if (status === null) return "Verbinde …";
  const { musik } = status;
  if (!musik.erreichbar) return musik.fehler ?? "Music Assistant antwortet gerade nicht.";
  const volume = musik.lautstaerke === null ? "" : ` · Lautstärke ${musik.lautstaerke} %`;
  const title = musik.titel === null ? null : musik.kuenstler === null ? musik.titel : `${musik.titel} – ${musik.kuenstler}`;
  if (musik.zustand === "playing" && title !== null) return `▶ ${title}${volume}`;
  if (musik.zustand === "paused" && title !== null) return `Pause: ${title}${volume}`;
  return `Keine Musik${volume}`;
}
