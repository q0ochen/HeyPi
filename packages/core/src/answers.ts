import type { MediaKind } from "./commands";

/** Was gespielt wird, für die Antwort. */
export interface DescribedItem {
  readonly kind: MediaKind;
  readonly name: string;
  readonly artists: readonly string[];
}

/** Was gerade läuft. */
export interface NowPlayingInfo {
  readonly title: string;
  readonly artists: readonly string[];
}

/** „A“, „A und B“, „A, B und C“. */
export function listArtists(artists: readonly string[]): string {
  if (artists.length <= 1) return artists[0] ?? "";
  return `${artists.slice(0, -1).join(", ")} und ${artists[artists.length - 1]}`;
}

const EXAMPLE = "Sag zum Beispiel: Spiel Musik von Norah Jones.";

/** Antworten als kurze, ganze Sätze zum Anzeigen und Vorlesen. */
export const answers = {
  played(item: DescribedItem): string {
    const by = item.artists.length > 0 ? ` von ${listArtists(item.artists)}` : "";
    switch (item.kind) {
      case "artist":
        return `Ich spiele Musik von ${item.name}.`;
      case "album":
        return `Ich spiele das Album ${item.name}${by}.`;
      case "track":
        return `Ich spiele ${item.name}${by}.`;
      case "playlist":
        return `Ich spiele die Playlist ${item.name}.`;
      case "radio":
        return `Ich spiele ${item.name}.`;
    }
  },
  notFound(query: string): string {
    return `Dazu habe ich nichts gefunden: ${query}.`;
  },
  askWhat(kind: MediaKind | null): string {
    switch (kind) {
      case "radio":
        return "Welchen Sender soll ich spielen?";
      case "album":
        return "Welches Album soll ich spielen?";
      case "playlist":
        return "Welche Playlist soll ich spielen?";
      case "track":
        return "Welches Lied soll ich spielen?";
      default:
        return `Was soll ich spielen? ${EXAMPLE}`;
    }
  },
  resumed: "Weiter geht's.",
  nothingToResume: `Gerade ist nichts in der Warteschlange. ${EXAMPLE}`,
  paused: "Pause.",
  stopped: "Musik ist aus.",
  next: "Nächstes Lied.",
  previous: "Zurück zum vorigen Lied.",
  volume(percent: number): string {
    return `Lautstärke ${percent} Prozent.`;
  },
  nothingPlaying: "Gerade läuft nichts.",
  station(info: NowPlayingInfo): string {
    const by = info.artists.length > 0 ? ` von ${listArtists(info.artists)}` : "";
    return `Ich spiele einen Sender zu ${info.title}${by}.`;
  },
  stationWithoutTrack: "Gerade läuft kein Lied, aus dem ich einen Sender machen kann.",
  stationFromRadio: "Aus einem Radiosender kann ich keinen eigenen Sender machen. Das geht nur mit einem Lied.",
  repeat(on: boolean): string {
    return on ? "Wiederholung an: Das Lied läuft in Dauerschleife." : "Wiederholung aus.";
  },
  shuffle(on: boolean): string {
    return on ? "Zufallswiedergabe an." : "Zufallswiedergabe aus.";
  },
  endless(on: boolean): string {
    return on
      ? "Endloswiedergabe an: Nach dem letzten Lied geht die Musik weiter."
      : "Endloswiedergabe aus: Nach dem letzten Lied ist Schluss.";
  },
  /** Endlos weiterspielen bei einem Sender: Der hört ohnehin nicht auf. */
  endlessStation: "Ein Sender spielt sowieso endlos weiter.",
  favorite(info: NowPlayingInfo, already: boolean): string {
    return already ? `${info.title} ist schon ein Favorit.` : `${info.title} ist jetzt ein Favorit.`;
  },
  favoriteWithoutTrack: "Gerade läuft kein Lied, das ich zu den Favoriten nehmen kann.",
  favoriteFromRadio: "Bei einem Radiosender kenne ich das einzelne Lied nicht. Favoriten gehen nur mit Liedern.",
  /** Ein Sender (dynamische Warteschlange) lässt sich weder wiederholen noch mischen. */
  queueLocked: "Bei einem Sender geht das nicht: Er sucht die Lieder selbst aus.",
  nowPlaying(info: NowPlayingInfo | null): string {
    if (info === null) return "Gerade läuft nichts.";
    return info.artists.length > 0 ? `Gerade läuft ${info.title} von ${listArtists(info.artists)}.` : `Gerade läuft ${info.title}.`;
  },
  /** `left`: „335 Stunden, also 13 Tage …“ (`spokenLeft`), `until`: „Montag, 4. Januar, 12:00 Uhr“ (`spokenEnd`). */
  countdownLeft(title: string | null, left: string, until: string): string {
    return `${title === null ? "Noch" : `Countdown „${title}“: noch`} ${left} – bis ${until}.`;
  },
  countdownOver(title: string | null, since: string): string {
    return `Der Countdown${title === null ? "" : ` „${title}“`} ist abgelaufen – seit ${since}.`;
  },
  countdownShown(state: string): string {
    return `Countdown eingeblendet. ${state}`;
  },
  countdownHidden: "Countdown ausgeblendet.",
  countdownNone: "Gerade läuft kein Countdown. Stellen kannst du ihn in HeyPi ganz unten unter „Timer“.",
  countdownInPast: "Das Ende liegt schon in der Vergangenheit.",
  countdownTooFar: "So weit voraus geht der Countdown nicht, höchstens zehn Jahre.",
  countdownFailed: "Den Countdown konnte ich nicht speichern.",
  help:
    "Ich kann Musik spielen, zum Beispiel: Spiel Musik von Norah Jones, spiel das Album Come Away with Me oder spiel Radio Bayern 3. " +
    "Außerdem verstehe ich Pause, weiter, nächstes Lied, zurück, lauter, leiser, Lautstärke 30 Prozent, " +
    "Sender aus diesem Lied, Lied wiederholen, endlos weiterspielen, Zufallswiedergabe an, Countdown aus und die Fragen: Was läuft gerade? Wie lange noch?",
  unknown(text: string): string {
    return text.length === 0 ? `Ja? ${EXAMPLE}` : `Das habe ich nicht verstanden: „${text}“. ${EXAMPLE}`;
  },
  musicUnavailable: "Music Assistant antwortet gerade nicht.",
  musicNotSetUp: "Music Assistant ist noch nicht eingerichtet. Lege dort zuerst das Konto an.",
  musicUnauthorized: "Music Assistant lässt mich nicht rein. Der Zugangsschlüssel stimmt wohl nicht mehr.",
  musicFailed: "Das hat nicht geklappt, Music Assistant hat einen Fehler gemeldet.",
  playerMissing(name: string): string {
    return `Ich finde den Lautsprecher ${name} nicht in Music Assistant.`;
  },
  unauthorized: "Der Zugangsschlüssel für HeyPi fehlt oder stimmt nicht.",
  rebooting: "Der Pi startet neu. In etwa einer Minute ist HeyPi wieder da.",
  rebootingWithPowerline: "Der Powerline-Adapter und der Pi starten neu. In etwa einer Minute ist HeyPi wieder da.",
  rebootUnavailable: "Neu starten ist auf diesem Pi nicht eingerichtet.",
  rebootFailed: "Den Neustart konnte ich nicht anstoßen.",
  powerlineRestarting: "Der Powerline-Adapter am Pi startet neu. HeyPi ist gleich kurz weg, meist etwa 10 Sekunden.",
  powerlineBusy: "Der Powerline-Adapter startet gerade schon neu.",
  powerlineUnavailable: "Den Powerline-Adapter neu zu starten ist auf diesem Pi nicht eingerichtet.",
  powerlineFailed: "Den Neustart des Powerline-Adapters konnte ich nicht anstoßen.",
  powerlineNoNews: "Vom Pi kommt keine Rückmeldung. Ob der Powerline-Adapter neu gestartet hat, zeigt am Pi: sudo heypi powerline",
  volumeUnavailable: "Die Lautstärke des Pi kann ich gerade nicht ändern.",
  badRequest: "Das konnte ich nicht lesen. Schick mir einen Satz als Text.",
  internalError: "Da ist bei mir etwas schiefgegangen.",
} as const;
