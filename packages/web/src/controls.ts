import type { StatusResponse } from "./api";

export type ControlIconName = "previous" | "play" | "pause" | "next" | "repeat" | "shuffle" | "quieter" | "louder";

/** Ein Knopf der Steuerleiste: Er schickt denselben Satz, den man auch sagen könnte. */
export interface Control {
  /** Fester Schlüssel je Platz in der Leiste (Pause und Weiter teilen sich einen). */
  readonly id: "previous" | "playPause" | "next" | "repeat" | "shuffle" | "quieter" | "louder";
  readonly icon: ControlIconName;
  /** Name für Screenreader und Tests; bei Schaltern immer derselbe, der Zustand steht in `pressed`. */
  readonly label: string;
  /** Hinweis beim Darüberfahren mit der Maus. */
  readonly hint: string;
  /** Der Satz, den der Knopf schickt. */
  readonly text: string;
  /** Nur bei Schaltern: an oder aus. */
  readonly pressed?: boolean;
  /**
   * Schalter, deren Zustand HeyPi nicht kennt – vor allem bei einem Sender, der selbst mischt. Sie bleiben antippbar,
   * dann erklärt HeyPi, warum es nicht geht.
   */
  readonly unknown?: boolean;
}

const LOCKED = "Bei einem Sender geht das nicht";

/** Die Steuerleiste: zurück, Pause oder Weiter, nächstes Lied, Wiederholen, Zufall, leiser, lauter. */
export function controls(status: StatusResponse | null): readonly Control[] {
  const musik = status?.musik.erreichbar === true ? status.musik : null;
  const repeat = musik?.wiederholen ?? null;
  const shuffle = musik?.zufall ?? null;
  const repeating = repeat === "one" || repeat === "all";
  // Ausdrücklich `null` von einem erreichbaren Music Assistant: ein Sender (fehlt das Feld, ist HeyPi älter).
  const repeatLocked = musik !== null && musik.wiederholen === null;
  const shuffleLocked = musik !== null && musik.zufall === null;
  return [
    { id: "previous", icon: "previous", label: "Zurück", hint: "Zurück zum vorigen Lied", text: "zurück" },
    musik?.zustand === "playing"
      ? { id: "playPause", icon: "pause", label: "Pause", hint: "Pause", text: "Pause" }
      : { id: "playPause", icon: "play", label: "Weiter", hint: "Weiterspielen", text: "weiter" },
    { id: "next", icon: "next", label: "Nächstes", hint: "Nächstes Lied", text: "nächstes Lied" },
    {
      id: "repeat",
      icon: "repeat",
      label: "Lied wiederholen",
      hint: repeatLocked ? `Lied wiederholen: ${LOCKED}` : repeating ? "Wiederholung ausschalten" : "Lied wiederholen",
      text: repeating ? "Wiederholung aus" : "Lied wiederholen",
      pressed: repeating,
      unknown: repeat === null,
    },
    {
      id: "shuffle",
      icon: "shuffle",
      label: "Zufallswiedergabe",
      hint: shuffleLocked ? `Zufallswiedergabe: ${LOCKED}` : shuffle === true ? "Zufallswiedergabe ausschalten" : "Zufallswiedergabe einschalten",
      text: shuffle === true ? "Zufallswiedergabe aus" : "Zufallswiedergabe an",
      pressed: shuffle === true,
      unknown: shuffle === null,
    },
    { id: "quieter", icon: "quieter", label: "Leiser", hint: "Leiser", text: "leiser" },
    { id: "louder", icon: "louder", label: "Lauter", hint: "Lauter", text: "lauter" },
  ];
}
