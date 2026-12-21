import { answers } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { readTimerFields, timerFields } from "./timer";

const ZONE = "Europe/Berlin";
const NOW = Date.parse("2026-12-21T12:11:20+01:00");

describe("Formular „Timer“", () => {
  it("schlägt ohne Countdown zwei Wochen ab heute um 12:00 vor", () => {
    expect(timerFields(null, NOW, ZONE)).toEqual({ date: "2027-01-04", time: "12:00", title: "" });
    // Kurz vor Mitternacht in Berlin ist in UTC noch der Vortag: es zählt die Uhr an der Wand.
    expect(timerFields(null, Date.parse("2026-12-21T23:30:00+01:00"), ZONE).date).toBe("2027-01-04");
  });

  it("zeigt einen gespeicherten Countdown in der Ortszeit", () => {
    expect(timerFields({ ende: "2027-01-04T11:00:00.000Z", titel: "Ferien", an: false }, NOW, ZONE)).toEqual({
      date: "2027-01-04",
      time: "12:00",
      title: "Ferien",
    });
  });

  it("liest Datum und Uhrzeit als Ortszeit, auch über die Zeitumstellung", () => {
    expect(readTimerFields({ date: "2027-01-04", time: "12:00", title: "" }, NOW, ZONE)).toEqual({ end: Date.parse("2027-01-04T11:00:00Z") });
    expect(readTimerFields({ date: "2027-07-01", time: "08:30:00", title: "" }, NOW, ZONE)).toEqual({ end: Date.parse("2027-07-01T06:30:00Z") });
  });

  it("sagt, was nicht stimmt", () => {
    const missing = { error: "Bitte Datum und Uhrzeit angeben." };
    expect(readTimerFields({ date: "", time: "12:00", title: "" }, NOW, ZONE)).toEqual(missing);
    expect(readTimerFields({ date: "2027-01-04", time: "", title: "" }, NOW, ZONE)).toEqual(missing);
    expect(readTimerFields({ date: "2027-02-30", time: "12:00", title: "" }, NOW, ZONE)).toEqual(missing);
    expect(readTimerFields({ date: "2027-01-04", time: "25:00", title: "" }, NOW, ZONE)).toEqual(missing);
    expect(readTimerFields({ date: "2026-12-21", time: "12:00", title: "" }, NOW, ZONE)).toEqual({ error: answers.countdownInPast });
    expect(readTimerFields({ date: "2040-01-01", time: "12:00", title: "" }, NOW, ZONE)).toEqual({ error: answers.countdownTooFar });
  });
});
