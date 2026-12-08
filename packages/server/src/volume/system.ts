import { request } from "node:http";
import { clampPercent, VolumeUnavailableError, type VolumePort } from "./port";

interface HelperState {
  readonly prozent: number;
  readonly stumm: boolean;
}

/** Lautstärke des ganzen Pi über den Helfer `heypi-lautstaerke` (Unix-Steckdose). */
export class SystemVolume implements VolumePort {
  constructor(
    private readonly socketPath: string,
    // Großzügig: Auf dem Pi startet wpctl je Aufruf spürbar langsam.
    private readonly timeoutMs = 15_000,
  ) {}

  private call(method: "GET" | "PUT", body?: unknown): Promise<HelperState> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const outgoing = request(
        {
          socketPath: this.socketPath,
          path: "/lautstaerke",
          method,
          timeout: this.timeoutMs,
          headers: payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => {
            try {
              const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Partial<HelperState> & { fehler?: string };
              if (response.statusCode === 200 && typeof parsed.prozent === "number") {
                resolve({ prozent: parsed.prozent, stumm: parsed.stumm === true });
              } else {
                reject(new VolumeUnavailableError(parsed.fehler ?? `Helfer meldet HTTP ${response.statusCode}`));
              }
            } catch {
              reject(new VolumeUnavailableError("Helfer antwortet unverständlich"));
            }
          });
          response.on("error", (error) => reject(new VolumeUnavailableError(error.message)));
        },
      );
      outgoing.on("timeout", () => outgoing.destroy(new Error("Zeitüberschreitung")));
      outgoing.on("error", (error) => reject(error instanceof VolumeUnavailableError ? error : new VolumeUnavailableError(error.message)));
      outgoing.end(payload);
    });
  }

  async get(): Promise<number | null> {
    const state = await this.call("GET");
    return state.stumm ? 0 : state.prozent;
  }

  async set(percent: number): Promise<void> {
    await this.call("PUT", { prozent: clampPercent(percent) });
  }
}
