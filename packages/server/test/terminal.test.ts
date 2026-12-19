import { describe, expect, it } from "vitest";
import { colorMode, editWish, keyAction, parseAddress, parseArgs, UsageError } from "../src/terminal/options";

const ESC = String.fromCharCode(27);

describe("Text-Ansicht: Aufruf und Tasten", () => {
  it("liest die Angaben", () => {
    expect(parseArgs([])).toEqual({ once: false, week: null, help: false });
    expect(parseArgs(["--einmal", "--woche", "2026-12-14"])).toEqual({ once: true, week: "2026-12-14", help: false });
    expect(parseArgs(["--woche=2026-12-14", "-h"])).toEqual({ once: false, week: "2026-12-14", help: true });
    expect(() => parseArgs(["--woche", "14.12."])).toThrow(UsageError);
    expect(() => parseArgs(["--woche"])).toThrow(UsageError);
    expect(() => parseArgs(["--farbe"])).toThrow(/Unbekannte Angabe: --farbe/);
  });

  it("liest die Adresse aus der Datei von heypi monitor an", () => {
    expect(parseAddress("http://127.0.0.1:8930/monitor#token=abc%2Bdef\n")).toEqual({ base: "http://127.0.0.1:8930", token: "abc+def" });
    expect(parseAddress("http://127.0.0.1:8930/monitor")).toBeNull();
    expect(parseAddress("http://127.0.0.1:8930/monitor#token=")).toBeNull();
    expect(parseAddress("file:///etc/passwd#token=x")).toBeNull();
    expect(parseAddress("Unsinn#token=x")).toBeNull();
  });

  it("nimmt Farben nur im Terminal", () => {
    expect(colorMode({}, false)).toBe("none");
    expect(colorMode({}, true)).toBe("256");
    expect(colorMode({ COLORTERM: "truecolor" }, true)).toBe("truecolor");
    expect(colorMode({ NO_COLOR: "1", COLORTERM: "truecolor" }, true)).toBe("none");
    expect(colorMode({ NO_COLOR: "" }, true)).toBe("256");
    expect(colorMode({ TERM: "dumb" }, true)).toBe("none");
  });

  it("kennt die Tasten des Browser-Monitors", () => {
    expect(keyAction("q", { name: "q" })).toEqual({ kind: "quit" });
    expect(keyAction("c", { name: "c", ctrl: true })).toEqual({ kind: "quit" });
    expect(keyAction(undefined, { name: "right" })).toEqual({ kind: "week", step: 1 });
    expect(keyAction("n", { name: "n" })).toEqual({ kind: "week", step: 1 });
    expect(keyAction(undefined, { name: "pageup" })).toEqual({ kind: "week", step: -1 });
    expect(keyAction("k", { name: "k" })).toEqual({ kind: "week", step: -1 });
    expect(keyAction("T", { name: "t", shift: true })).toEqual({ kind: "today" });
    expect(keyAction(undefined, { name: "home" })).toEqual({ kind: "today" });
    expect(keyAction(undefined, { name: "down" })).toEqual({ kind: "scroll", step: 1 });
    expect(keyAction("r", { name: "r" })).toEqual({ kind: "refresh" });
    expect(keyAction(" ", { name: "space" })).toEqual({ kind: "pause" });
    expect(keyAction(">", { sequence: ">" })).toEqual({ kind: "next" });
    expect(keyAction("/", { sequence: "/" })).toEqual({ kind: "wish" });
    expect(keyAction("\r", { name: "return" })).toEqual({ kind: "wish" });
    expect(keyAction("x", { name: "x" })).toEqual({ kind: "none" });
  });

  it("bearbeitet den Musikwunsch", () => {
    expect(editWish("Nor", "a", { name: "a" })).toEqual({ text: "Nora", done: null });
    expect(editWish("Bj", "ö", { sequence: "ö" })).toEqual({ text: "Bjö", done: null });
    expect(editWish("Norah", " ", { name: "space" })).toEqual({ text: "Norah ", done: null });
    expect(editWish("Hi👍", undefined, { name: "backspace" })).toEqual({ text: "Hi", done: null });
    expect(editWish("Nora", "\r", { name: "return" })).toEqual({ text: "Nora", done: "send" });
    expect(editWish("Nora", undefined, { name: "escape" })).toEqual({ text: "Nora", done: "cancel" });
    expect(editWish("Nora", `${ESC}[A`, { name: "up" })).toEqual({ text: "Nora", done: null });
  });
});
