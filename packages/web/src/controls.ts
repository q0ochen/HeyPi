import type { StatusResponse } from "./api";

export type ControlIconName = "previous" | "play" | "pause" | "next" | "repeat" | "endless" | "shuffle" | "quieter" | "louder";

/** Stellung des Wiederholen-Knopfs: aus, das Lied wiederholen oder endlos weiterspielen; `null`, wenn unbekannt (Sender). */
export type LoopMode = "off" | "song" | "endless" | null;

/** Ein Knopf der Steuerleiste: Er schickt denselben Satz, den man auch sagen könnte. */
export interface Control {
  /** Fester Schlüssel je Platz in der Leiste (Pause und Weiter teilen sich einen). */
  readonly id: "previous" | "playPause" | "next" | "repeat" | "shuffle" | "quieter" | "louder";
  readonly icon: ControlIconName;
  /**
   * Name für Screenreader und Tests. Beim Schalter (Zufall) immer derselbe, der Zustand steht in `pressed`;
   * beim Wiederholen-Knopf mit drei Stellungen nennt er die Stellung („Wiederholen: endlos“).
   */
  readonly label: string;
  /** Hinweis beim Darüberfahren mit der Maus. */
  readonly hint: string;
  /** Der Satz, den der Knopf schickt. */
  readonly text: string;
  /** Nur beim Schalter mit zwei Stellungen: an oder aus (`aria-pressed`). */
  readonly pressed?: boolean;
  /** Hervorgehoben: Wiederholen, endlos oder Zufall ist an. */
  readonly active?: boolean;
  /**
   * Schalter, deren Zustand HeyPi nicht kennt – vor allem bei einem Sender, der selbst mischt. Sie bleiben antippbar,
   * dann erklärt HeyPi, warum es nicht geht.
   */
  readonly unknown?: boolean;
}

const LOCKED = "Bei einem Sender geht das nicht";

/** Stellung des Wiederholen-Knopfs aus dem Status; „alles wiederholen“ (nur in Music Assistant einstellbar) zählt als Wiederholen. */
export function loopMode(musik: StatusResponse["musik"] | null): LoopMode {
  const repeat = musik?.wiederholen ?? null;
  if (musik === null || repeat === null) return null;
  if (repeat !== "off") return "song";
  return musik.endlos === true ? "endless" : "off";
}

/** Der Wiederholen-Knopf schaltet reihum: aus → Lied wiederholen → endlos weiterspielen → aus. Beides zugleich gibt es nicht. */
function loopControl(mode: LoopMode, locked: boolean): Control {
  const base = { id: "repeat", unknown: mode === null, active: mode === "song" || mode === "endless" } as const;
  switch (mode) {
    case "song":
      return { ...base, icon: "repeat", label: "Wiederholen: Lied", hint: "Lied wird wiederholt · antippen: endlos weiterspielen", text: "Endlos weiterspielen" };
    case "endless":
      return { ...base, icon: "endless", label: "Wiederholen: endlos", hint: "Endlos weiterspielen · antippen: aus", text: "Endlos aus" };
    case "off":
      return { ...base, icon: "repeat", label: "Wiederholen: aus", hint: "Wiederholen aus · antippen: Lied wiederholen", text: "Lied wiederholen" };
    case null:
      return { ...base, icon: "repeat", label: "Wiederholen", hint: locked ? `Wiederholen und endlos: ${LOCKED}` : "Lied wiederholen", text: "Lied wiederholen" };
  }
}

/** Die Steuerleiste: zurück, Pause oder Weiter, nächstes Lied, Wiederholen/endlos, Zufall, leiser, lauter. */
export function controls(status: StatusResponse | null): readonly Control[] {
  const musik = status?.musik.erreichbar === true ? status.musik : null;
  const shuffle = musik?.zufall ?? null;
  // Ausdrücklich `null` von einem erreichbaren Music Assistant: ein Sender (fehlt das Feld, ist HeyPi älter).
  const repeatLocked = musik !== null && musik.wiederholen === null;
  const shuffleLocked = musik !== null && musik.zufall === null;
  return [
    { id: "previous", icon: "previous", label: "Zurück", hint: "Zurück zum vorigen Lied", text: "zurück" },
    musik?.zustand === "playing"
      ? { id: "playPause", icon: "pause", label: "Pause", hint: "Pause", text: "Pause" }
      : { id: "playPause", icon: "play", label: "Weiter", hint: "Weiterspielen", text: "weiter" },
    { id: "next", icon: "next", label: "Nächstes", hint: "Nächstes Lied", text: "nächstes Lied" },
    loopControl(loopMode(musik), repeatLocked),
    {
      id: "shuffle",
      icon: "shuffle",
      label: "Zufallswiedergabe",
      hint: shuffleLocked ? `Zufallswiedergabe: ${LOCKED}` : shuffle === true ? "Zufallswiedergabe ausschalten" : "Zufallswiedergabe einschalten",
      text: shuffle === true ? "Zufallswiedergabe aus" : "Zufallswiedergabe an",
      pressed: shuffle === true,
      active: shuffle === true,
      unknown: shuffle === null,
    },
    { id: "quieter", icon: "quieter", label: "Leiser", hint: "Leiser", text: "leiser" },
    { id: "louder", icon: "louder", label: "Lauter", hint: "Lauter", text: "lauter" },
  ];
}
