import type { MediaKind } from "@heypi/core";

/** Ein Suchtreffer, den der Lautsprecher spielen kann. */
export interface MusicItem {
  readonly kind: MediaKind;
  readonly name: string;
  readonly artists: readonly string[];
  /** Kennung für das Abspielen, z. B. `apple_music://track/123`. */
  readonly uri: string;
}

export type PlaybackState = "playing" | "paused" | "idle" | "unknown";

export interface NowPlaying {
  readonly title: string;
  readonly artists: readonly string[];
  /** Was läuft: ein Lied (`track`) oder ein Radiosender (`radio`); `null`, wenn die Quelle es nicht sagt. */
  readonly kind: MediaKind | null;
}

export interface PlayerStatus {
  readonly state: PlaybackState;
  /** Lautstärke 0–100, `null`, wenn unbekannt. */
  readonly volume: number | null;
  readonly nowPlaying: NowPlaying | null;
}

/** Was HeyPi von einer Musikquelle braucht. Adapter: Music Assistant; Attrappe für Tests. */
export interface MusicPort {
  search(query: string, kinds: readonly MediaKind[]): Promise<MusicItem[]>;
  /** Ersetzt die Warteschlange und spielt sofort. */
  play(item: MusicItem): Promise<void>;
  pause(): Promise<void>;
  /** Spielt weiter; `false`, wenn nichts zum Weiterspielen da ist. */
  resume(): Promise<boolean>;
  stop(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  setVolume(percent: number): Promise<void>;
  status(): Promise<PlayerStatus>;
  /**
   * Ersetzt die Warteschlange durch einen Sender aus dem laufenden Titel (wie „Sender erstellen“ in Apple Music)
   * und gibt den Titel zurück, aus dem der Sender entstand.
   * @throws StationSeedError, wenn kein Lied läuft oder ein Radiosender.
   */
  startStation(): Promise<NowPlaying>;
}

export class MusicError extends Error {
  override readonly name: string = "MusicError";
}

/** Die Musikquelle antwortet nicht (aus, startet gerade, Netz weg, Zeitüberschreitung). */
export class MusicUnavailableError extends MusicError {
  override readonly name: string = "MusicUnavailableError";
}

/** Music Assistant läuft, hat aber noch kein Konto (Ersteinrichtung im Browser fehlt). */
export class MusicNotSetUpError extends MusicUnavailableError {
  override readonly name = "MusicNotSetUpError";
}

/** Die Musikquelle lehnt den Zugangsschlüssel ab. */
export class MusicAuthError extends MusicError {
  override readonly name = "MusicAuthError";
}

export class PlayerNotFoundError extends MusicError {
  override readonly name = "PlayerNotFoundError";
  constructor(
    readonly playerName: string,
    readonly knownPlayers: readonly string[],
  ) {
    super(
      `Lautsprecher „${playerName}“ nicht gefunden` +
        (knownPlayers.length > 0 ? `; bekannt: ${knownPlayers.join(", ")}.` : "; Music Assistant kennt keinen Lautsprecher."),
    );
  }
}

/** Aus dem, was läuft, lässt sich kein Sender machen: nichts in der Warteschlange oder ein Radiosender. */
export class StationSeedError extends MusicError {
  override readonly name = "StationSeedError";
  constructor(readonly reason: "nothing" | "notTrack") {
    super(reason === "nothing" ? "Kein Titel, aus dem ein Sender werden kann." : "Ein Radiosender taugt nicht als Grundlage für einen Sender.");
  }
}

/** Die Musikquelle hat den Befehl abgelehnt oder ist dabei gescheitert. */
export class MusicCommandError extends MusicError {
  override readonly name = "MusicCommandError";
  constructor(
    readonly command: string,
    readonly code: number | null,
    readonly details: string,
  ) {
    super(`${command}: ${details}${code === null ? "" : ` (Fehler ${code})`}`);
  }
}
