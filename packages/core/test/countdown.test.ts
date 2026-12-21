import { describe, expect, it } from "vitest";
import { answers } from "../src/answers";
import {
  cleanCountdownTitle,
  countdownCaption,
  countdownLeft,
  countdownLine,
  endLabel,
  hoursWord,
  readCountdown,
  spokenEnd,
  spokenLeft,
} from "../src/countdown";

const ZONE = "Europe/Berlin";
const START = Date.parse("2026-12-21T12:00:00+01:00");
const END = Date.parse("2027-01-04T12:00:00+01:00");
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("Countdown rechnen", () => {
  it("zählt zwei Wochen wie eine Stoppuhr: 336 Stunden am Anfang, eine Sekunde später 335", () => {
    expect(countdownLeft(END, START)).toEqual({ days: 14, hours: 0, minutes: 0, seconds: 0, totalHours: 336, over: false });
    expect(countdownLeft(END, START + SECOND)).toEqual({ days: 13, hours: 23, minutes: 59, seconds: 59, totalHours: 335, over: false });
    // Eine angebrochene Sekunde zählt noch ganz.
    expect(countdownLeft(END, START + 1)).toMatchObject({ days: 14, totalHours: 336 });
  });

  it("zeigt die Stunden insgesamt ohne Tage und Minuten", () => {
    const left = countdownLeft(END, END - (5 * DAY + 3 * HOUR + 59 * MINUTE + 30 * SECOND));
    expect(left).toMatchObject({ days: 5, hours: 3, minutes: 59, seconds: 30, totalHours: 123 });
    expect(countdownLine(left)).toBe("5 Tage · 3 Std · 59 Min · 30 Sek");
  });

  it("ist am Ende abgelaufen und bleibt bei null", () => {
    expect(countdownLeft(END, END)).toMatchObject({ totalHours: 0, seconds: 0, over: true });
    expect(countdownLeft(END, END + DAY)).toMatchObject({ days: 0, totalHours: 0, over: true });
    expect(countdownLeft(END, END - 1).over).toBe(false);
  });

  it("schreibt einen Tag und eine Stunde in der Einzahl", () => {
    expect(countdownLine(countdownLeft(END, END - (DAY + HOUR)))).toBe("1 Tag · 1 Std · 0 Min · 0 Sek");
    expect(hoursWord(1)).toBe("Stunde");
    expect(hoursWord(0)).toBe("Stunden");
    expect(hoursWord(335)).toBe("Stunden");
  });

  it("zählt über die Zeitumstellung echte Stunden", () => {
    // In der Nacht zum 28. März 2027 fehlt eine Stunde: von Samstag bis Montag 12 Uhr sind es 47, nicht 48.
    const saturday = Date.parse("2027-03-27T12:00:00+01:00");
    const monday = Date.parse("2027-03-29T12:00:00+02:00");
    expect(countdownLeft(monday, saturday)).toMatchObject({ days: 1, hours: 23, totalHours: 47 });
  });
});

describe("Countdown beschriften", () => {
  it("nennt das Ende kurz, ohne Jahr, solange es nah ist", () => {
    expect(endLabel(END, START, ZONE)).toBe("Mo 4. Januar, 12:00");
    expect(endLabel(END, END - 400 * DAY, ZONE)).toBe("Mo 4. Januar 2027, 12:00");
    expect(endLabel(Date.parse("2027-01-04T11:00:00Z"), START, "UTC")).toBe("Mo 4. Januar, 11:00");
  });

  it("setzt den Namen vor das Ende, sonst „Countdown“", () => {
    expect(countdownCaption(null, END, START, ZONE)).toBe("Countdown bis Mo 4. Januar, 12:00");
    expect(countdownCaption("Ferien", END, START, ZONE)).toBe("Ferien · bis Mo 4. Januar, 12:00");
  });
});

describe("Countdown vorlesen", () => {
  it("sagt erst die Stunden, dann Tage, Stunden und Minuten", () => {
    const left = countdownLeft(END, START + 11 * MINUTE + 20 * SECOND);
    expect(spokenLeft(left)).toBe("335 Stunden, also 13 Tage, 23 Stunden und 48 Minuten");
    expect(spokenLeft(countdownLeft(END, START))).toBe("336 Stunden, also 14 Tage");
    expect(spokenLeft(countdownLeft(END, END - (DAY + 5 * MINUTE)))).toBe("24 Stunden, also 1 Tag und 5 Minuten");
  });

  it("wird am letzten Tag knapper", () => {
    expect(spokenLeft(countdownLeft(END, END - (5 * HOUR + 12 * MINUTE + 30 * SECOND)))).toBe("5 Stunden und 12 Minuten");
    expect(spokenLeft(countdownLeft(END, END - HOUR))).toBe("1 Stunde");
    expect(spokenLeft(countdownLeft(END, END - 12 * MINUTE))).toBe("12 Minuten");
    expect(spokenLeft(countdownLeft(END, END - 30 * SECOND))).toBe("30 Sekunden");
    expect(spokenLeft(countdownLeft(END, END - SECOND))).toBe("1 Sekunde");
  });

  it("nennt das Ende ausgeschrieben, heute und morgen beim Namen", () => {
    expect(spokenEnd(END, START, ZONE)).toBe("Montag, 4. Januar, 12:00 Uhr");
    expect(spokenEnd(END, END - 3 * HOUR, ZONE)).toBe("heute, 12:00 Uhr");
    expect(spokenEnd(END, END - DAY, ZONE)).toBe("morgen, 12:00 Uhr");
    expect(spokenEnd(END, END + DAY, ZONE)).toBe("gestern, 12:00 Uhr");
  });

  it("baut daraus ganze Sätze für Siri", () => {
    const left = spokenLeft(countdownLeft(END, START + 11 * MINUTE));
    expect(answers.countdownLeft(null, left, spokenEnd(END, START, ZONE))).toBe(
      "Noch 335 Stunden, also 13 Tage, 23 Stunden und 49 Minuten – bis Montag, 4. Januar, 12:00 Uhr.",
    );
    expect(answers.countdownLeft("Ferien", "1 Stunde", "heute, 12:00 Uhr")).toBe("Countdown „Ferien“: noch 1 Stunde – bis heute, 12:00 Uhr.");
    expect(answers.countdownOver(null, "heute, 12:00 Uhr")).toBe("Der Countdown ist abgelaufen – seit heute, 12:00 Uhr.");
  });
});

describe("Countdown lesen", () => {
  it("nimmt Gespeichertes und Geschicktes, legt das Ende in UTC fest", () => {
    expect(readCountdown({ ende: "2027-01-04T12:00:00+01:00", titel: null, an: true })).toEqual({
      ende: "2027-01-04T11:00:00.000Z",
      titel: null,
      an: true,
    });
    expect(readCountdown({ ende: "2027-01-04T11:00:00.000Z", titel: "  Ferien  ", an: false })).toEqual({
      ende: "2027-01-04T11:00:00.000Z",
      titel: "Ferien",
      an: false,
    });
  });

  it("verwirft Unbrauchbares", () => {
    for (const value of [null, "x", 42, {}, { ende: "morgen", titel: null, an: true }, { ende: "2027-01-04T11:00:00Z", an: true }, { ende: "2027-01-04T11:00:00Z", titel: 3, an: true }, { ende: "2027-01-04T11:00:00Z", titel: null, an: "ja" }]) {
      expect(readCountdown(value)).toBeNull();
    }
  });

  it("säubert den Namen: ohne Steuerzeichen, höchstens 40 Zeichen, leer heißt keiner", () => {
    expect(cleanCountdownTitle("  Weihnachts\u0007ferien \u202E\n2026 ")).toBe("Weihnachts ferien 2026");
    expect(cleanCountdownTitle("   ")).toBeNull();
    expect(cleanCountdownTitle("x".repeat(50))).toHaveLength(40);
    expect(cleanCountdownTitle("🎄".repeat(41))).toBe("🎄".repeat(40));
  });
});
