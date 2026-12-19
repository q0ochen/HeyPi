// Aufruf, Zugang und Tasten der Text-Ansicht – ohne Ein- und Ausgabe, damit es sich testen lässt.
import type { Key } from "node:readline";
import { isDay, type Day } from "@heypi/core";
import type { ColorMode } from "@heypi/core";

export const USAGE = `heypi-monitor text [--einmal] [--woche JJJJ-MM-TT]
  Wochenkalender und laufende Musik im Terminal – auch per SSH: ssh -t q0ochen@<pi> heypi-monitor text
  --einmal   die Woche einmal ausgeben und beenden (so auch ohne Terminal, etwa ssh <pi> heypi-monitor text)
  --woche    eine andere Woche, z. B. --woche 2026-12-14
Tasten: ←/→ Woche · t heute · ↑/↓ Zeilen · r neu laden · Leertaste Pause/Weiter · > nächstes Lied
        / oder Enter Musikwunsch · q Ende`;

/** Falscher Aufruf oder fehlende Einrichtung: Meldung ohne Stapelspur. */
export class UsageError extends Error {
  override readonly name = "UsageError";
}

export interface TextOptions {
  readonly once: boolean;
  /** Ein Tag der gewünschten Woche; null: die laufende Woche. */
  readonly week: Day | null;
  readonly help: boolean;
}

export function parseArgs(args: readonly string[]): TextOptions {
  let once = false;
  let help = false;
  let week: Day | null = null;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--einmal") once = true;
    else if (arg === "--hilfe" || arg === "--help" || arg === "-h") help = true;
    else if (arg === "--woche" || arg.startsWith("--woche=")) {
      const value = arg === "--woche" ? args[++index] : arg.slice("--woche=".length);
      if (value === undefined || !isDay(value)) throw new UsageError("--woche braucht einen Tag wie 2026-12-14.");
      week = value;
    } else throw new UsageError(`Unbekannte Angabe: ${arg}\n${USAGE}`);
  }
  return { once, week, help };
}

/** Wohin die Text-Ansicht fragt: die Adresse von HeyPi und der Monitor-Schlüssel. */
export interface Access {
  readonly base: string;
  readonly token: string;
}

/** Liest `~/.config/heypi/monitor-adresse` („http://127.0.0.1:8930/monitor#token=…“, angelegt von `sudo heypi monitor an`). */
export function parseAddress(text: string): Access | null {
  const line = text.trim().split(/\s+/)[0] ?? "";
  const marker = line.indexOf("#token=");
  if (marker < 0) return null;
  let url: URL;
  let token: string;
  try {
    url = new URL(line.slice(0, marker));
    token = decodeURIComponent(line.slice(marker + "#token=".length));
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || token === "") return null;
  return { base: url.origin, token };
}

/** Farben nur im Terminal; NO_COLOR (https://no-color.org) und TERM=dumb schalten sie ab. */
export function colorMode(env: Readonly<Record<string, string | undefined>>, isTTY: boolean): ColorMode {
  if (!isTTY || (env.NO_COLOR ?? "") !== "" || env.TERM === "dumb") return "none";
  // Per SSH kommt COLORTERM meist nicht mit; die 256er-Palette kann dagegen fast jedes Terminal.
  return /^(truecolor|24bit)$/i.test(env.COLORTERM ?? "") ? "truecolor" : "256";
}

export type Action =
  | { readonly kind: "week"; readonly step: 1 | -1 }
  | { readonly kind: "today" }
  | { readonly kind: "scroll"; readonly step: 1 | -1 }
  | { readonly kind: "refresh" }
  | { readonly kind: "pause" }
  | { readonly kind: "next" }
  | { readonly kind: "wish" }
  | { readonly kind: "quit" }
  | { readonly kind: "none" };

const NEXT = new Set(["right", "pagedown", "n", "j"]);
const PREVIOUS = new Set(["left", "pageup", "p", "k"]);

/** Tasten wie am Browser-Monitor; dazu ↑/↓ für Zeilen und q zum Beenden. */
export function keyAction(text: string | undefined, key: Key | undefined): Action {
  const name = key?.name ?? text ?? "";
  if (key?.ctrl === true) return name === "c" || name === "d" ? { kind: "quit" } : { kind: "none" };
  if (key?.meta === true) return { kind: "none" };
  if (name === "q") return { kind: "quit" };
  if (NEXT.has(name)) return { kind: "week", step: 1 };
  if (PREVIOUS.has(name)) return { kind: "week", step: -1 };
  if (name === "t" || name === "home") return { kind: "today" };
  if (name === "up") return { kind: "scroll", step: -1 };
  if (name === "down") return { kind: "scroll", step: 1 };
  if (name === "r") return { kind: "refresh" };
  if (name === "space") return { kind: "pause" };
  if (text === ">") return { kind: "next" };
  if (text === "/" || name === "return" || name === "enter") return { kind: "wish" };
  return { kind: "none" };
}

export interface WishEdit {
  readonly text: string;
  readonly done: "send" | "cancel" | null;
}

const MAX_WISH = 120;
const graphemes = new Intl.Segmenter("de", { granularity: "grapheme" });

/** Eine Taste im Feld für den Musikwunsch. */
export function editWish(current: string, text: string | undefined, key: Key | undefined): WishEdit {
  const name = key?.name;
  if (name === "return" || name === "enter") return { text: current, done: "send" };
  if (name === "escape" || (key?.ctrl === true && (name === "c" || name === "d"))) return { text: current, done: "cancel" };
  if (name === "backspace") {
    const parts = [...graphemes.segment(current)];
    return { text: parts.slice(0, -1).map(({ segment }) => segment).join(""), done: null };
  }
  if (key?.ctrl === true || key?.meta === true || text === undefined) return { text: current, done: null };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(text) || [...current].length >= MAX_WISH) return { text: current, done: null };
  return { text: current + text, done: null };
}
