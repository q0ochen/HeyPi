import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import {
  addDays,
  answers,
  cleanCountdownTitle,
  daysBetween,
  insightFingerprint,
  isDay,
  isPowerlineBusy,
  listArtists,
  MAX_CALENDAR_DAYS,
  MAX_COUNTDOWN_MS,
  understand,
  type CalendarResponse,
  type CountdownSetting,
  type MediaKind,
  type PowerlineState,
  type WeatherResponse,
} from "@heypi/core";
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from "fastify";
import { NoCalendar, type CalendarPort } from "./calendar/port";
import { describeCountdown, type CountdownPort } from "./countdown";
import { errorAnswer, executeCommand, type CommandResult } from "./handler";
import type { MusicPort, PlaybackState, RepeatMode } from "./music/port";
import type { PowerlinePort } from "./powerline";
import type { RebootPort } from "./reboot";
import type { VolumePort } from "./volume/port";
import { findPlace, placeFor, type Place } from "./weather/places";
import { noWeather, type WeatherPort } from "./weather/port";

declare module "fastify" {
  interface FastifyContextConfig {
    /** Diese Route darf auch der Monitor-Schlüssel aufrufen. */
    monitor?: boolean;
  }
}

export interface AppOptions {
  readonly token: string;
  /** Eigener Schlüssel für den Monitor (Kalender, Status, Musik steuern); getrennt widerrufbar. */
  readonly monitorToken?: string | null;
  readonly music: MusicPort;
  /** Lautstärke des ganzen Pi; ohne Angabe die des Lautsprechers in Music Assistant. */
  readonly volume?: VolumePort;
  /** Ohne Angabe: kein Kalender eingetragen. */
  readonly calendar?: CalendarPort;
  /** „Powerline und Pi“ bzw. ohne Adapter „Pi neu starten“; ohne Angabe gibt es den Knopf nicht. */
  readonly reboot?: RebootPort;
  /** „Nur Powerline“ (Adapter am Pi); ohne Angabe gibt es den Knopf nicht, und der Neustart startet nur den Pi. */
  readonly powerline?: PowerlinePort;
  /** Kalender (Namen), die langes OK an der Konsole am Fernseher aus- und einblendet. */
  readonly consoleHide?: readonly string[];
  /** Adresse der Statusseite, deren Zeile die Web-App zeigt (mit Schrägstrich am Ende). */
  readonly statusPage?: string | null;
  /** Orte für das Wetter in der Konsole; der Server wählt nach der Adresse des Aufrufers. */
  readonly places?: readonly Place[];
  /** Woher das Wetter kommt; ohne Angabe gibt es keins. */
  readonly weather?: WeatherPort;
  /** Der Countdown oben in der Web-App; ohne Angabe gibt es keinen. */
  readonly countdown?: CountdownPort;
  /** Zeitzone für vorgelesene Zeiten („bis Montag, 4. Januar, 12:00 Uhr“); Standard Europe/Berlin. */
  readonly timeZone?: string;
  /** Uhr (Tests). */
  readonly now?: () => number;
  /** Die TV-App (APK) zum Nachinstallieren unter /heypi.apk; ohne Angabe oder ohne Datei gibt es sie dort nicht. */
  readonly tvApp?: string | null;
  /** Ordner mit der gebauten Web-App; ohne `index.html` darin gibt es nur die Schnittstelle. */
  readonly webDir?: string | null;
  readonly logger?: FastifyServerOptions["logger"];
  readonly version?: string;
}

/** Antwort von `GET /api/konsole`: Einstellungen der Konsole am Fernseher. */
export interface ConsoleSettings {
  /** Namen der Kalender, die langes OK aus- und wieder einblendet (wie in `/api/kalender`, ohne Rücksicht auf Groß- und Kleinschreibung). */
  readonly ausblenden: readonly string[];
}

/** Antwort von `GET /api/statusseite` für den statusmelder auf dem Pi. */
export interface StatusPageInfo {
  /** Fingerabdruck des Schlüssels, mit dem die Statusseite ihre Einblicke zeigt (`insightFingerprint`). */
  readonly einblicke: string;
}

export interface StatusResult {
  readonly version: string;
  /** Statusseite des Pi; die Web-App holt sich die Zeile dort selbst, auch wenn der Pi weg ist. `null`: keine. */
  readonly statusseite: string | null;
  /** Der Countdown oben in der Web-App, auch ausgeblendet (`an: false`); `null`: nie gestellt. */
  readonly countdown: CountdownSetting | null;
  /** Was sich unten in der Web-App unter „Neustart“ neu starten lässt, und wie der letzte Neustart des Powerline-Adapters steht. */
  readonly neustart: {
    readonly pi: boolean;
    /** `null`: kein Powerline-Neustart eingerichtet (keine Adresse des Adapters). */
    readonly powerline: PowerlineState | null;
  };
  readonly musik: {
    readonly erreichbar: boolean;
    readonly zustand: PlaybackState;
    readonly titel: string | null;
    readonly kuenstler: string | null;
    /** Lied (`track`) oder Radiosender (`radio`): Nur aus einem Lied lässt sich ein Sender machen. */
    readonly art: MediaKind | null;
    readonly lautstaerke: number | null;
    /** Wiederholung (`off`, `one` = das Lied, `all`); `null` bei einem Sender oder wenn unbekannt. */
    readonly wiederholen: RepeatMode | null;
    /** Zufallswiedergabe; `null` bei einem Sender oder wenn unbekannt. */
    readonly zufall: boolean | null;
    /** Endlos weiterspielen (Autoplay); `null` bei einem Sender oder wenn unbekannt. */
    readonly endlos: boolean | null;
    /** Das laufende Lied ist ein Favorit; `null`, wenn kein Lied läuft (auch bei einem Radiosender). */
    readonly favorit: boolean | null;
    readonly fehler?: string;
  };
}

interface CommandBody {
  readonly text?: string;
  readonly kandidaten?: readonly string[];
}

/** `PUT /api/countdown`: einblenden mit Ende (und Name) oder ausblenden; ohne `ende` gilt das gespeicherte. */
interface CountdownBody {
  readonly an: boolean;
  readonly ende?: string;
  readonly titel?: string | null;
}

/** Antwort auf `POST /api/powerline`: wie ein Befehl, dazu wann der Neustart angefordert wurde (die Web-App erkennt daran ihren Lauf). */
export interface PowerlineResult extends Omit<CommandResult, "aktion"> {
  readonly aktion: "powerline";
  readonly angefordert: string;
}

/** Antwort auf `PUT /api/countdown`: wie ein Befehl, dazu der Countdown, wie er jetzt gilt. */
export interface CountdownResult extends Omit<CommandResult, "aktion"> {
  readonly aktion: "countdown";
  readonly countdown: CountdownSetting | null;
}

interface WeatherQuery {
  /** Ort nach Namen statt nach der Adresse des Aufrufers (zum Prüfen mit `heypi wetter`). */
  readonly ort?: string;
}

interface CalendarQuery {
  readonly von: string;
  readonly bis: string;
  /** „ja“: jetzt neu von Google laden („Aktualisieren“ am Monitor). */
  readonly neu?: string;
}

const MAX_TEXT_LENGTH = 500;
const MAX_CANDIDATES = 10;

const commandSchema = {
  body: {
    type: "object",
    properties: {
      text: { type: "string", maxLength: MAX_TEXT_LENGTH },
      kandidaten: { type: "array", maxItems: MAX_CANDIDATES, items: { type: "string", maxLength: MAX_TEXT_LENGTH } },
    },
  },
} as const;

const calendarSchema = {
  querystring: {
    type: "object",
    required: ["von", "bis"],
    properties: {
      von: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      bis: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      neu: { type: "string", enum: ["ja"] },
    },
  },
} as const;

const countdownSchema = {
  body: {
    type: "object",
    required: ["an"],
    additionalProperties: false,
    properties: {
      an: { type: "boolean" },
      ende: { type: "string", minLength: 1, maxLength: 40 },
      titel: { type: ["string", "null"], maxLength: 200 },
    },
  },
} as const;

const weatherSchema = {
  querystring: {
    type: "object",
    properties: {
      ort: { type: "string", minLength: 1, maxLength: 40 },
    },
  },
} as const;

/** Nur eigene Dateien, keine fremden Quellen, nicht einbettbar; einzige Ausnahme ist die eigene Statusseite. */
function contentSecurityPolicy(statusPage: string | null): string {
  return [
    "default-src 'self'",
    `connect-src 'self'${statusPage === null ? "" : ` ${new URL(statusPage).origin}`}`,
    "img-src 'self' data:",
    "style-src 'self'",
    "script-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Fehler als JSON mit einem vorlesbaren Satz, damit auch der Siri-Kurzbefehl etwas zu sagen hat. */
function failure(reply: FastifyReply, status: number, antwort: string, fehler: string): FastifyReply {
  const body: CommandResult & { fehler: string } = { verstanden: false, aktion: "unknown", antwort, fehler };
  return reply.code(status).send(body);
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const version = options.version ?? "entwicklung";
  const app = Fastify({
    logger: options.logger ?? false,
    // Keine Zeile je Anfrage ins Journal (die Web-App fragt alle 5 s nach dem Status); Befehle protokolliert die Route.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 16 * 1024,
    // Keine stillen Umwandlungen (42 → "42"): falsche Typen sind ein Fehler.
    ajv: { customOptions: { coerceTypes: false } },
    // nginx auf demselben Rechner reicht die Adresse des Aufrufers weiter.
    trustProxy: "127.0.0.1",
  });
  const expectedToken = digest(options.token);
  const monitorToken = options.monitorToken ?? null;
  const expectedMonitorToken = monitorToken === null ? null : digest(monitorToken);
  const music = options.music;
  const calendar = options.calendar ?? new NoCalendar("Europe/Berlin");
  const statusPage = options.statusPage ?? null;
  const securityPolicy = contentSecurityPolicy(statusPage);
  const insights = await insightFingerprint(options.token);
  const countdown = options.countdown ?? null;
  const timeZone = options.timeZone ?? "Europe/Berlin";
  const now = options.now ?? Date.now;

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    const type = String(reply.getHeader("content-type") ?? "");
    if (type.startsWith("text/html")) {
      reply.header("Content-Security-Policy", securityPolicy);
      reply.header("Cache-Control", "no-cache");
    }
    return payload;
  });

  app.setErrorHandler((error: { statusCode?: number }, request, reply) => {
    const status = typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, "Unerwarteter Fehler");
      return failure(reply, 500, answers.internalError, "Interner Fehler.");
    }
    return failure(reply, status, answers.badRequest, status === 413 ? "Die Anfrage ist zu groß." : "Die Anfrage ist ungültig.");
  });

  app.setNotFoundHandler((_request, reply) => failure(reply, 404, answers.badRequest, "Nicht gefunden."));

  app.get("/api/gesund", async () => ({ ok: true, version }));

  // Für den statusmelder: Er läuft auf demselben Rechner, kennt den Zugangsschlüssel nicht und gibt den Fingerabdruck an die
  // Statusseite weiter. Aus dem Netz (über nginx, dann steht in request.ip das andere Gerät) gibt es diese Adresse nicht.
  app.get("/api/statusseite", async (request, reply): Promise<StatusPageInfo | FastifyReply> =>
    request.ip === "127.0.0.1" ? { einblicke: insights } : failure(reply, 404, answers.badRequest, "Nicht gefunden."),
  );

  // Die TV-App zum Nachinstallieren, etwa mit der App „Downloader“ am Fernseher: kurze Adresse, ohne Schlüssel
  // (die APK steht ohnehin öffentlich auf GitHub). `heypi update` legt sie neben den Server.
  app.get("/heypi.apk", async (_request, reply) => {
    const file = options.tvApp ?? null;
    if (file === null || !existsSync(file)) {
      return reply.code(404).type("text/plain; charset=utf-8").send("Die TV-App liegt nicht auf dem Pi – sie kommt mit „sudo heypi update“.\n");
    }
    reply.header("Content-Type", "application/vnd.android.package-archive");
    reply.header("Content-Disposition", `attachment; filename="heypi-konsole-${version}.apk"`);
    reply.header("Cache-Control", "no-cache");
    return reply.send(createReadStream(file));
  });

  // Alles andere unter /api nur mit Zugangsschlüssel. Der Haken hängt an den Routen dieses Plugins,
  // nicht an der Adresse, damit ihn keine andere Schreibweise der Adresse umgeht.
  await app.register(async (api) => {
    api.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
      const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? "");
      const given = match === null ? null : digest(match[1]);
      if (given !== null && timingSafeEqual(given, expectedToken)) return;
      if (given !== null && expectedMonitorToken !== null && timingSafeEqual(given, expectedMonitorToken)) {
        if (request.routeOptions.config.monitor === true) return;
        return failure(reply, 403, answers.unauthorized, "Der Monitor-Schlüssel gilt hier nicht.");
      }
      reply.header("WWW-Authenticate", 'Bearer realm="HeyPi"');
      return failure(reply, 401, answers.unauthorized, "Zugangsschlüssel fehlt oder stimmt nicht.");
    });

    // Nur mit dem Hauptschlüssel: Der Monitor-Schlüssel steuert Musik und Kalender, nicht den Pi.
    api.post("/api/neustart", async (request, reply) => {
      const reboot = options.reboot;
      if (reboot === undefined) return failure(reply, 503, answers.rebootUnavailable, "Neustart ist nicht eingerichtet.");
      try {
        await reboot.request();
      } catch (error) {
        request.log.error({ err: error }, "Neustart ließ sich nicht anstoßen");
        return failure(reply, 500, answers.rebootFailed, "Neustart ließ sich nicht anstoßen.");
      }
      // Mit eingetragenem Adapter startet heypi-neustart.service ihn gleich mit neu (Knopf „Powerline und Pi“).
      const withPowerline = options.powerline !== undefined;
      request.log.warn(withPowerline ? "Neustart des Powerline-Adapters und des Pi angefordert" : "Neustart des Pi angefordert");
      // Dieselbe Form wie die Antwort auf einen Befehl, damit die Web-App sie genauso zeigt.
      const antwort = withPowerline ? answers.rebootingWithPowerline : answers.rebooting;
      const body: Omit<CommandResult, "aktion"> & { aktion: "reboot" } = { verstanden: true, aktion: "reboot", antwort };
      return reply.code(202).send(body);
    });

    // Den Powerline-Adapter am Pi neu starten, auch nur mit dem Hauptschlüssel. Wie beim Pi legt HeyPi nur einen Vermerk an;
    // den Rest macht heypi-powerline.service. Danach ist HeyPi kurz weg (am Kabel hängt es selbst an diesem Adapter):
    // Der Dienst wartet darum etwas, damit diese Antwort noch durchkommt.
    api.post("/api/powerline", async (request, reply) => {
      const powerline = options.powerline;
      if (powerline === undefined) return failure(reply, 503, answers.powerlineUnavailable, "Powerline-Neustart ist nicht eingerichtet.");
      if (isPowerlineBusy(powerline.state())) return failure(reply, 409, answers.powerlineBusy, "Der Powerline-Adapter startet schon neu.");
      let angefordert: string;
      try {
        angefordert = await powerline.request();
      } catch (error) {
        request.log.error({ err: error }, "Neustart des Powerline-Adapters ließ sich nicht anstoßen");
        return failure(reply, 500, answers.powerlineFailed, "Neustart des Powerline-Adapters ließ sich nicht anstoßen.");
      }
      request.log.warn("Neustart des Powerline-Adapters angefordert");
      const body: PowerlineResult = { verstanden: true, aktion: "powerline", antwort: answers.powerlineRestarting, angefordert };
      return reply.code(202).send(body);
    });

    // Den Countdown stellen, ein- oder ausblenden (Fußzeile der Web-App, „Timer“). Nur mit dem Hauptschlüssel: Der Monitor
    // zeigt ihn nicht und stellt ihn nicht; per Sprache („Countdown aus“) geht es über /api/befehl.
    api.put<{ Body: CountdownBody }>("/api/countdown", { schema: countdownSchema }, async (request, reply): Promise<CountdownResult | FastifyReply> => {
      if (countdown === null) return failure(reply, 503, answers.countdownFailed, "Der Countdown ist nicht eingerichtet.");
      const body = request.body;
      const stored = countdown.get();
      const at = now();
      let next: CountdownSetting | null = null;
      if (body.ende !== undefined) {
        const end = Date.parse(body.ende);
        if (!Number.isFinite(end)) return failure(reply, 400, answers.badRequest, "ende ist kein Zeitpunkt (ISO 8601).");
        if (body.an && end <= at) return failure(reply, 400, answers.countdownInPast, "Das Ende liegt in der Vergangenheit.");
        if (end - at > MAX_COUNTDOWN_MS) return failure(reply, 400, answers.countdownTooFar, "Das Ende liegt zu weit voraus.");
        next = { ende: new Date(end).toISOString(), titel: cleanCountdownTitle(body.titel ?? ""), an: body.an };
      } else if (stored !== null) {
        next = { ...stored, an: body.an, ...(body.titel === undefined ? {} : { titel: cleanCountdownTitle(body.titel ?? "") }) };
      }
      if (next === null) {
        if (body.an) return failure(reply, 400, answers.countdownNone, "Es ist noch kein Countdown gestellt.");
        return { verstanden: true, aktion: "countdown", antwort: answers.countdownHidden, countdown: null };
      }
      try {
        await countdown.set(next);
      } catch (error) {
        request.log.error({ err: error }, "Countdown ließ sich nicht speichern");
        return failure(reply, 500, answers.countdownFailed, "Der Countdown ließ sich nicht speichern.");
      }
      request.log.info({ ende: next.ende, an: next.an }, "Countdown");
      const antwort = next.an ? answers.countdownShown(describeCountdown(next, at, timeZone)) : answers.countdownHidden;
      return { verstanden: true, aktion: "countdown", antwort, countdown: next };
    });

    api.post<{ Body: CommandBody }>("/api/befehl", { schema: commandSchema, config: { monitor: true } }, async (request) => {
      const body = request.body ?? {};
      const candidates = [...(body.kandidaten ?? []), ...(body.text === undefined ? [] : [body.text])]
        .map((text) => text.trim())
        .filter((text) => text.length > 0);
      const { command, text } = understand(candidates);
      const result = await executeCommand(command, {
        music,
        volume: options.volume,
        fullMusicVolume: options.volume !== undefined,
        countdown: options.countdown,
        timeZone,
        now,
        onError: (error) => request.log.warn({ err: error, text }, "Musikquelle oder Lautstärke meldet einen Fehler"),
      });
      request.log.info({ text, aktion: result.aktion, verstanden: result.verstanden, antwort: result.antwort }, "Befehl");
      return { ...result, erkannt: text };
    });

    api.get<{ Querystring: { lautstaerke?: string } }>("/api/status", { config: { monitor: true } }, async (request): Promise<StatusResult> => {
      // Läuft die Lautstärke über den Pi, zeigt der Status die Lautstärke des Pi (höchstens eine Minute alt).
      // Der Monitor zeigt keine Lautstärke und fragt mit ?lautstaerke=nein – dann wird auch nichts abgefragt.
      const volume = options.volume;
      let systemVolume: Promise<number | null | undefined> = Promise.resolve(undefined);
      if (volume !== undefined) {
        systemVolume =
          request.query.lautstaerke === "nein"
            ? Promise.resolve(null)
            : (volume.recent?.() ?? volume.get()).catch((error: unknown) => {
                request.log.debug({ err: error }, "Lautstärke des Pi nicht abrufbar");
                return null;
              });
      }
      // Der Zustand des Powerline-Neustarts kommt von hier, ob die Musik antwortet oder nicht: So sieht die Web-App den Ausgang.
      const neustart = { pi: options.reboot !== undefined, powerline: options.powerline?.state() ?? null };
      try {
        const status = await music.status();
        const level = await systemVolume;
        const artists = status.nowPlaying === null ? "" : listArtists(status.nowPlaying.artists);
        return {
          version,
          statusseite: statusPage,
          countdown: countdown?.get() ?? null,
          neustart,
          musik: {
            erreichbar: true,
            zustand: status.state,
            titel: status.nowPlaying?.title ?? null,
            kuenstler: artists.length > 0 ? artists : null,
            art: status.nowPlaying?.kind ?? null,
            lautstaerke: level === undefined ? status.volume : level,
            wiederholen: status.repeat,
            zufall: status.shuffle,
            endlos: status.endless,
            favorit: status.favorite,
          },
        };
      } catch (error) {
        request.log.debug({ err: error }, "Status der Musikquelle nicht abrufbar");
        return {
          version,
          statusseite: statusPage,
          countdown: countdown?.get() ?? null,
          neustart,
          musik: {
            erreichbar: false,
            zustand: "unknown",
            titel: null,
            kuenstler: null,
            art: null,
            lautstaerke: null,
            wiederholen: null,
            zufall: null,
            endlos: null,
            favorit: null,
            fehler: errorAnswer(error),
          },
        };
      }
    });

    // Einstellungen der Konsole am Fernseher (/konsole); der Name des Kalenders steht auf dem Pi, nicht im Code.
    api.get("/api/konsole", { config: { monitor: true } }, async (): Promise<ConsoleSettings> => ({ ausblenden: options.consoleHide ?? [] }));

    // Wetter am Ort für die Zeile unten in der Konsole: der Ort, in dessen Netz der Aufrufer steht (HEYPI_ORTE).
    api.get<{ Querystring: WeatherQuery }>("/api/wetter", { schema: weatherSchema, config: { monitor: true } }, async (request): Promise<WeatherResponse> => {
      const places = options.places ?? [];
      const wanted = request.query.ort;
      const place = wanted === undefined ? placeFor(places, request.ip) : findPlace(places, wanted);
      if (place === null) {
        if (places.length === 0) return noWeather(null, "Kein Ort eingerichtet – auf dem Pi: sudo heypi wetter");
        return noWeather(null, wanted === undefined ? `Kein Ort für die Adresse ${request.ip} – sudo heypi wetter` : `Den Ort „${wanted}“ gibt es nicht.`);
      }
      if (options.weather === undefined) return noWeather(place.name, "Wetter ist nicht eingerichtet.");
      return options.weather.weather(place);
    });

    // Termine für den Monitor; `bis` ist der letzte Tag (einschließlich).
    api.get<{ Querystring: CalendarQuery }>(
      "/api/kalender",
      { schema: calendarSchema, config: { monitor: true } },
      async (request, reply): Promise<CalendarResponse | FastifyReply> => {
        const { von, bis } = request.query;
        if (!isDay(von) || !isDay(bis) || daysBetween(von, bis) < 0) {
          return failure(reply, 400, answers.badRequest, "von und bis sind Tage (JJJJ-MM-TT), bis nicht vor von.");
        }
        if (daysBetween(von, bis) + 1 > MAX_CALENDAR_DAYS) {
          return failure(reply, 400, answers.badRequest, `Höchstens ${MAX_CALENDAR_DAYS} Tage auf einmal.`);
        }
        return calendar.events(von, addDays(bis, 1), { fresh: request.query.neu === "ja" });
      },
    );
  });

  const webDir = options.webDir ?? null;
  if (webDir !== null && existsSync(join(webDir, "index.html"))) {
    await app.register(fastifyStatic, {
      root: webDir,
      prefix: "/",
      index: ["index.html"],
      wildcard: false,
      setHeaders(reply, path) {
        // Dateien mit Prüfsumme im Namen ändern sich nie; alles andere jedes Mal nachfragen.
        reply.header("Cache-Control", /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
    // Monitor und Konsole (Fernseher) haben eigene Einstiege, damit jede Seite nur das Nötige lädt.
    if (existsSync(join(webDir, "monitor.html"))) {
      app.get("/monitor", (_request, reply) => reply.sendFile("monitor.html"));
    }
    if (existsSync(join(webDir, "konsole.html"))) {
      app.get("/konsole", (_request, reply) => reply.sendFile("konsole.html"));
    }
  }

  return app;
}
