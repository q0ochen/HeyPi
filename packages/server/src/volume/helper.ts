/**
 * heypi-lautstaerke – kleiner Helfer für die Lautstärke des ganzen Pi.
 *
 * HeyPi läuft unter einem eigenen Benutzer und darf nicht an die PipeWire-Sitzung des Desktop-Benutzers. Dieser
 * Helfer läuft als Desktop-Benutzer (systemd: User=<Benutzer>, Group=heypi) und kann nur eines: die Lautstärke des
 * Standard-Ausgangs lesen und setzen (über `wpctl`). Er lauscht auf einer Unix-Steckdose, die nur der Desktop-Benutzer
 * und die Gruppe heypi öffnen dürfen.
 *
 *   GET /lautstaerke                      → { "prozent": 30, "stumm": false }
 *   PUT /lautstaerke  { "prozent": 40 }   → setzt, hebt Stummschaltung auf, antwortet wie GET
 */
import { execFile } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export const SINK = "@DEFAULT_AUDIO_SINK@";
const MAX_BODY = 1024;

export interface VolumeState {
  readonly prozent: number;
  readonly stumm: boolean;
}

/** Führt `wpctl` mit Argumenten aus und liefert die Ausgabe. */
export type WpctlRunner = (args: readonly string[]) => Promise<string>;

export function systemWpctl(binary = "wpctl", timeoutMs = 5_000): WpctlRunner {
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(binary, [...args], { timeout: timeoutMs }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    });
}

/** „Volume: 0.40 [MUTED]“ → { prozent: 40, stumm: true }. wpctl rechnet kubisch wie die Lautstärkeregler des Desktops. */
export function parseVolume(output: string): VolumeState | null {
  const match = /Volume:\s*(\d+(?:\.\d+)?)(\s*\[MUTED\])?/.exec(output);
  if (match === null) return null;
  return { prozent: Math.round(Number(match[1]) * 100), stumm: match[2] !== undefined };
}

export function volumeArgument(percent: number): string {
  return (Math.round(Math.min(100, Math.max(0, percent))) / 100).toFixed(2);
}

export class VolumeControl {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly wpctl: WpctlRunner) {}

  async read(): Promise<VolumeState> {
    const state = parseVolume(await this.wpctl(["get-volume", SINK]));
    if (state === null) throw new Error("wpctl lieferte keine Lautstärke");
    return state;
  }

  /**
   * Setzt die Lautstärke (höchstens 100 %) und hebt eine Stummschaltung auf. Beide wpctl-Aufrufe laufen gleichzeitig,
   * ohne Nachlesen – jeder Aufruf kostet auf dem Pi spürbar Zeit. Mehrere Änderungen laufen nacheinander, nie gleichzeitig.
   */
  set(percent: number): Promise<VolumeState> {
    const argument = volumeArgument(percent);
    const run = this.queue.then(async () => {
      await Promise.all([this.wpctl(["set-volume", "-l", "1.0", SINK, argument]), this.wpctl(["set-mute", SINK, "0"])]);
      return { prozent: Math.round(Number(argument) * 100), stumm: false };
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) });
  response.end(text);
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("zu groß"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

export function createVolumeServer(control: VolumeControl, onError: (message: string) => void = () => undefined): Server {
  return createServer(async (request, response) => {
    if (request.url !== "/lautstaerke") return send(response, 404, { fehler: "Nicht gefunden." });
    try {
      if (request.method === "GET") return send(response, 200, await control.read());
      if (request.method === "PUT") {
        let wanted: unknown;
        try {
          wanted = (JSON.parse(await readBody(request)) as { prozent?: unknown }).prozent;
        } catch {
          return send(response, 400, { fehler: "Erwartet: { \"prozent\": 0–100 }" });
        }
        if (typeof wanted !== "number" || !Number.isFinite(wanted) || wanted < 0 || wanted > 100) {
          return send(response, 400, { fehler: "Erwartet: { \"prozent\": 0–100 }" });
        }
        return send(response, 200, await control.set(wanted));
      }
      response.setHeader("Allow", "GET, PUT");
      return send(response, 405, { fehler: "Nur GET und PUT." });
    } catch (error) {
      const message = `PipeWire antwortet nicht: ${error instanceof Error ? error.message : String(error)}`;
      onError(message);
      return send(response, 503, { fehler: message });
    }
  });
}

/** Start als eigenes Programm: node heypi-lautstaerke.mjs /run/heypi-lautstaerke/socket */
export function main(argv: readonly string[]): void {
  const socket = argv[2] ?? process.env.HEYPI_LAUTSTAERKE_SOCKET ?? "/run/heypi-lautstaerke/socket";
  // Eine liegengebliebene Steckdose vom letzten Lauf blockiert sonst den Start.
  if (existsSync(socket)) unlinkSync(socket);
  const server = createVolumeServer(new VolumeControl(systemWpctl()), (message) => console.error(message));
  server.listen(socket, () => console.log(`heypi-lautstaerke lauscht auf ${socket}`));
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => server.close(() => process.exit(0)));
  }
}
