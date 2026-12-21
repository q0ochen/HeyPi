import type { CommandKind } from "./commands";

/** Ein Beispielsatz der Befehlsübersicht. */
export interface GuideExample {
  /** So steht er in der Übersicht und so landet er im Eingabefeld. */
  readonly text: string;
  /** Was HeyPi daraus macht; der Test prüft, dass das stimmt. */
  readonly kind: CommandKind;
}

export interface GuideSection {
  readonly title: string;
  readonly examples: readonly GuideExample[];
  readonly note?: string;
}

/** Was HeyPi versteht – für den Link „Befehle“ der Web-App. Jeder Satz geht genau so. */
export const COMMAND_GUIDE: readonly GuideSection[] = [
  {
    title: "Musik spielen",
    examples: [
      { text: "Spiel Musik von Norah Jones", kind: "play" },
      { text: "Spiel das Album Come Away with Me", kind: "play" },
      { text: "Spiel das Lied Hallelujah von Leonard Cohen", kind: "play" },
      { text: "Spiel meine Playlist Sport", kind: "play" },
      { text: "Spiel Radio Bayern 3", kind: "play" },
      { text: "Spiel Queen", kind: "play" },
    ],
    note:
      "„Spiel …“ allein sucht Künstler, Alben, Lieder, Playlists und Sender. So geht es auch: „Kannst du … spielen?“, " +
      "„Ich will … hören“, „Mach … an“, „Leg … auf“. „Hey Pi“ davor und „bitte“ stören nicht.",
  },
  {
    title: "Sender aus dem laufenden Lied",
    examples: [
      { text: "Sender aus diesem Lied", kind: "station" },
      { text: "Spiel was Ähnliches", kind: "station" },
    ],
    note: "Oder oben auf den Titel tippen. Das Lied beginnt dabei von vorn, danach kommen ähnliche. Geht nur mit Liedern, nicht mit Radiosendern.",
  },
  {
    title: "Favoriten",
    examples: [
      { text: "Lied als Favorit merken", kind: "favorite" },
      { text: "Das Lied gefällt mir", kind: "favorite" },
    ],
    note:
      "Oder den Stern rechts neben dem Titel antippen. Music Assistant gibt den Favoriten an Apple Music weiter. " +
      "Entfernen geht nur in Apple Music: Music Assistant meldete Apple sonst „Weniger vorschlagen“.",
  },
  {
    title: "Steuern",
    examples: [
      { text: "Pause", kind: "pause" },
      { text: "Weiter", kind: "resume" },
      { text: "Nächstes Lied", kind: "next" },
      { text: "Zurück", kind: "previous" },
      { text: "Stopp", kind: "stop" },
    ],
  },
  {
    title: "Wiederholen, endlos, Zufall",
    examples: [
      { text: "Lied wiederholen", kind: "repeat" },
      { text: "Wiederholung aus", kind: "repeat" },
      { text: "Endlos weiterspielen", kind: "endless" },
      { text: "Endlos aus", kind: "endless" },
      { text: "Zufallswiedergabe an", kind: "shuffle" },
      { text: "Zufallswiedergabe aus", kind: "shuffle" },
    ],
    note:
      "Der Knopf mit der Schleife schaltet reihum: Lied wiederholen, endlos weiterspielen, aus – beides zugleich gibt es nicht. " +
      "Die gekreuzten Pfeile schalten die Zufallswiedergabe. Ein Sender sucht die Lieder selbst aus: Dort geht nichts davon.",
  },
  {
    title: "Lautstärke",
    examples: [
      { text: "Lauter", kind: "volumeUp" },
      { text: "Leiser", kind: "volumeDown" },
      { text: "Lautstärke 30 Prozent", kind: "volumeSet" },
    ],
    note: "Gilt für den ganzen Pi; lauter und leiser gehen in Zehnerschritten.",
  },
  {
    title: "Countdown",
    examples: [
      { text: "Wie lange noch?", kind: "countdown" },
      { text: "Countdown aus", kind: "countdown" },
      { text: "Countdown an", kind: "countdown" },
    ],
    note:
      "Stellen geht ganz unten unter „Timer“: Ende, Uhrzeit und ein Name, wenn du willst. Der Pfeil oben klappt den Countdown " +
      "zusammen; das merkt sich jedes Gerät selbst. Siri liest auf „Wie lange noch?“ die Stunden vor.",
  },
  {
    title: "Fragen",
    examples: [
      { text: "Was läuft gerade?", kind: "nowPlaying" },
      { text: "Hilfe", kind: "help" },
    ],
  },
];
