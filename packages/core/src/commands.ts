/** Arten von Musik, nach denen Music Assistant sucht. */
export type MediaKind = "artist" | "album" | "track" | "playlist" | "radio";

export const ALL_MEDIA_KINDS: readonly MediaKind[] = ["artist", "album", "playlist", "track", "radio"];

/** Eine Lesart des Gesprochenen: Titel (oder Künstler, Album, Sender) und gegebenenfalls ein Künstler dazu. */
export interface Reading {
  readonly title: string;
  readonly artist: string | null;
}

/** „Spiel …“: was gesucht und wie das Ergebnis bewertet wird. */
export interface PlayCommand {
  readonly kind: "play";
  /** Gesuchte Art; `null` heißt: alles durchsuchen. */
  readonly mediaKind: MediaKind | null;
  /** Das Gewünschte, wie es gesagt wurde (für Antworten). */
  readonly query: string;
  /** Suchtexte für Music Assistant, der Reihe nach, bis etwas gefunden wird. */
  readonly searches: readonly string[];
  /** Lesarten zum Bewerten der Treffer, z. B. „Bolero“ von „Herbert von Karajan“. */
  readonly readings: readonly Reading[];
}

export type CountdownAction = "ask" | "show" | "hide";

export type Command =
  | PlayCommand
  | { readonly kind: "resume" }
  | { readonly kind: "pause" }
  | { readonly kind: "stop" }
  | { readonly kind: "next" }
  | { readonly kind: "previous" }
  | { readonly kind: "volumeUp" }
  | { readonly kind: "volumeDown" }
  | { readonly kind: "volumeSet"; readonly percent: number }
  | { readonly kind: "nowPlaying" }
  /** Ein Sender aus dem laufenden Titel – wie „Sender erstellen“ in Apple Music. */
  | { readonly kind: "station" }
  /** Das laufende Lied immer wieder spielen (`on`) oder die Wiederholung ausschalten. */
  | { readonly kind: "repeat"; readonly on: boolean }
  /** Zufallswiedergabe an oder aus. */
  | { readonly kind: "shuffle"; readonly on: boolean }
  /** Endlos weiterspielen: Ist die Warteschlange zu Ende, geht die Musik weiter („Don't stop the music“). */
  | { readonly kind: "endless"; readonly on: boolean }
  /** Das laufende Lied zu den Favoriten (Music Assistant gibt es an Apple Music weiter). Nur hinzufügen, nie entfernen. */
  | { readonly kind: "favorite" }
  /** Der Countdown oben in HeyPi: fragen, wie lange noch (`ask`), einblenden (`show`) oder ausblenden (`hide`). */
  | { readonly kind: "countdown"; readonly action: CountdownAction }
  | { readonly kind: "help" }
  | { readonly kind: "unknown"; readonly text: string };

export type CommandKind = Command["kind"];
