import type { MusicPort } from "../music/port";

/**
 * Wohin „lauter“, „leiser“ und „Lautstärke …“ gehen. Auf dem Pi: die Lautstärke des ganzen Pi (PipeWire) über den
 * Helfer `heypi-lautstaerke`; Music Assistant spielt dann immer mit 100 %. Ohne Helfer: der Lautsprecher in Music Assistant.
 */
export interface VolumePort {
  /** Lautstärke 0–100; stummgeschaltet zählt als 0; `null`, wenn unbekannt. */
  get(): Promise<number | null>;
  set(percent: number): Promise<void>;
  /** Für Anzeigen wie den Status: darf etwas älter sein. Fehlt es, gilt `get()`. */
  recent?(): Promise<number | null>;
}

/** Die Lautstärke des Pi ist gerade nicht erreichbar (Helfer aus, PipeWire weg). */
export class VolumeUnavailableError extends Error {
  override readonly name = "VolumeUnavailableError";
}

export function clampPercent(percent: number): number {
  return Math.round(Math.min(100, Math.max(0, percent)));
}

/**
 * Merkt sich die zuletzt gelesene oder gesetzte Lautstärke. Anzeigen fragen über `recent()` höchstens einmal je
 * `maxAgeMs` nach: Jede Abfrage startet auf dem Pi ein wpctl, das sich bei PipeWire an- und wieder abmeldet –
 * ein Verdacht für kurze Aussetzer im Ton, solange Monitor und Web-App alle 15 Sekunden den Status holen.
 * Befehle („lauter“) lesen weiterhin frisch.
 */
export class RememberedVolume implements VolumePort {
  private last: { readonly value: number | null; readonly at: number } | null = null;
  private pending: Promise<number | null> | null = null;

  constructor(
    private readonly inner: VolumePort,
    private readonly maxAgeMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  async get(): Promise<number | null> {
    const value = await this.inner.get();
    this.last = { value, at: this.now() };
    return value;
  }

  async set(percent: number): Promise<void> {
    await this.inner.set(percent);
    this.last = { value: clampPercent(percent), at: this.now() };
  }

  recent(): Promise<number | null> {
    if (this.last !== null && this.now() - this.last.at < this.maxAgeMs) return Promise.resolve(this.last.value);
    this.pending ??= this.get().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
}

/** Lautstärke des Lautsprechers in Music Assistant – so wie vor dem Helfer, z. B. beim Entwickeln. */
export class PlayerVolume implements VolumePort {
  constructor(private readonly music: MusicPort) {}

  async get(): Promise<number | null> {
    return (await this.music.status()).volume;
  }

  async set(percent: number): Promise<void> {
    await this.music.setVolume(clampPercent(percent));
  }
}

/** Attrappe für Tests. */
export class FakeVolume implements VolumePort {
  readonly calls: number[] = [];
  failure: Error | null = null;
  reads = 0;

  constructor(public level = 40) {}

  async get(): Promise<number | null> {
    this.reads += 1;
    if (this.failure !== null) throw this.failure;
    return this.level;
  }

  async set(percent: number): Promise<void> {
    if (this.failure !== null) throw this.failure;
    this.level = clampPercent(percent);
    this.calls.push(this.level);
  }
}
