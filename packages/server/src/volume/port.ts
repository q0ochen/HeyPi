import type { MusicPort } from "../music/port";

/**
 * Wohin „lauter“, „leiser“ und „Lautstärke …“ gehen. Auf dem Pi: die Lautstärke des ganzen Pi (PipeWire) über den
 * Helfer `heypi-lautstaerke`; Music Assistant spielt dann immer mit 100 %. Ohne Helfer: der Lautsprecher in Music Assistant.
 */
export interface VolumePort {
  /** Lautstärke 0–100; stummgeschaltet zählt als 0; `null`, wenn unbekannt. */
  get(): Promise<number | null>;
  set(percent: number): Promise<void>;
}

/** Die Lautstärke des Pi ist gerade nicht erreichbar (Helfer aus, PipeWire weg). */
export class VolumeUnavailableError extends Error {
  override readonly name = "VolumeUnavailableError";
}

export function clampPercent(percent: number): number {
  return Math.round(Math.min(100, Math.max(0, percent)));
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

  constructor(public level = 40) {}

  async get(): Promise<number | null> {
    if (this.failure !== null) throw this.failure;
    return this.level;
  }

  async set(percent: number): Promise<void> {
    if (this.failure !== null) throw this.failure;
    this.level = clampPercent(percent);
    this.calls.push(this.level);
  }
}
