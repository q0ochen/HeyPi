import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import { answers, listArtists, understand } from "@heypi/core";
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from "fastify";
import { errorAnswer, executeCommand, type CommandResult } from "./handler";
import type { MusicPort, PlaybackState } from "./music/port";

export interface AppOptions {
  readonly token: string;
  readonly music: MusicPort;
  /** Ordner mit der gebauten Web-App; ohne `index.html` darin gibt es nur die Schnittstelle. */
  readonly webDir?: string | null;
  readonly logger?: FastifyServerOptions["logger"];
  readonly version?: string;
}

export interface StatusResult {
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

interface CommandBody {
  readonly text?: string;
  readonly kandidaten?: readonly string[];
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

/** Nur eigene Dateien, keine fremden Quellen, nicht einbettbar. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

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
  const music = options.music;

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    const type = String(reply.getHeader("content-type") ?? "");
    if (type.startsWith("text/html")) {
      reply.header("Content-Security-Policy", CONTENT_SECURITY_POLICY);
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

  // Alles unter /api außer /api/gesund nur mit Zugangsschlüssel. Der Haken hängt an den Routen dieses Plugins,
  // nicht an der Adresse, damit ihn keine andere Schreibweise der Adresse umgeht.
  await app.register(async (api) => {
    api.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
      const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? "");
      if (match === null || !timingSafeEqual(digest(match[1]), expectedToken)) {
        reply.header("WWW-Authenticate", 'Bearer realm="HeyPi"');
        return failure(reply, 401, answers.unauthorized, "Zugangsschlüssel fehlt oder stimmt nicht.");
      }
    });

    api.post<{ Body: CommandBody }>("/api/befehl", { schema: commandSchema }, async (request) => {
      const body = request.body ?? {};
      const candidates = [...(body.kandidaten ?? []), ...(body.text === undefined ? [] : [body.text])]
        .map((text) => text.trim())
        .filter((text) => text.length > 0);
      const { command, text } = understand(candidates);
      const result = await executeCommand(command, {
        music,
        onError: (error) => request.log.warn({ err: error, text }, "Musikquelle meldet einen Fehler"),
      });
      request.log.info({ text, aktion: result.aktion, verstanden: result.verstanden, antwort: result.antwort }, "Befehl");
      return { ...result, erkannt: text };
    });

    api.get("/api/status", async (request): Promise<StatusResult> => {
      try {
        const status = await music.status();
        const artists = status.nowPlaying === null ? "" : listArtists(status.nowPlaying.artists);
        return {
          version,
          musik: {
            erreichbar: true,
            zustand: status.state,
            titel: status.nowPlaying?.title ?? null,
            kuenstler: artists.length > 0 ? artists : null,
            lautstaerke: status.volume,
          },
        };
      } catch (error) {
        request.log.debug({ err: error }, "Status der Musikquelle nicht abrufbar");
        return {
          version,
          musik: { erreichbar: false, zustand: "unknown", titel: null, kuenstler: null, lautstaerke: null, fehler: errorAnswer(error) },
        };
      }
    });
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
  }

  return app;
}
