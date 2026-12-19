import { describe, expect, it, vi } from "vitest";
import { keyOf, OkPress, parseView, press, rest, toggleHidden, toggleTargets, weekRange, type ConsoleState, type Timers } from "./state";

const start: ConsoleState = { view: "woche", week: 0, offset: null };

describe("Konsole: Tasten", () => {
  it("kennt die Tasten der Fernbedienung und die Ersatztasten am Rechner", () => {
    expect(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].map(keyOf)).toEqual(["left", "right", "up", "down", "ok"]);
    expect(["GoBack", "BrowserBack", "Escape", "Backspace"].map(keyOf)).toEqual(["back", "back", "back", "back"]);
    expect(keyOf("q")).toBeNull();
  });

  it("blättert Wochen und scrollt von der gezeigten Zeile aus", () => {
    expect(press(start, "right", 0)).toEqual({ view: "woche", week: 1, offset: null });
    expect(press({ ...start, offset: 9 }, "left", 9)).toEqual({ view: "woche", week: -1, offset: null });
    expect(press(start, "down", 4)).toEqual({ view: "woche", week: 0, offset: 7 });
    expect(press(start, "up", 2)).toEqual({ view: "woche", week: 0, offset: 0 });
  });

  it("wechselt mit Zurück zwischen Woche und Liste und springt dabei zu heute", () => {
    expect(press({ view: "woche", week: 3, offset: 6 }, "back", 6)).toEqual({ view: "liste", week: 0, offset: null });
    expect(press({ view: "liste", week: -1, offset: null }, "back", 0)).toEqual({ view: "woche", week: 0, offset: null });
  });

  it("kehrt nach einer Pause zu heute zurück und behält die Ansicht", () => {
    expect(rest({ view: "liste", week: 2, offset: 5 })).toEqual({ view: "liste", week: 0, offset: null });
    expect(rest(start)).toBe(start);
    expect(parseView("liste")).toBe("liste");
    expect(parseView(null)).toBe("woche");
    expect(parseView("kaputt")).toBe("woche");
  });

  it("fragt zwei Wochen ab dem Montag der gezeigten Woche ab", () => {
    const now = Date.parse("2026-12-20T22:30:00Z"); // Sonntag 23:30 in Berlin, Montag in UTC
    expect(weekRange(now, "Europe/Berlin", 0)).toEqual({ monday: "2026-12-14", from: "2026-12-14", to: "2026-12-27" });
    expect(weekRange(now, "Europe/Berlin", -1).monday).toBe("2026-12-07");
  });
});

describe("Konsole: OK kurz und lang", () => {
  function fakeTimers() {
    let pending: (() => void) | null = null;
    const timers: Timers = {
      set: (callback) => {
        pending = callback;
        return 1;
      },
      clear: () => {
        pending = null;
      },
    };
    return { timers, elapse: () => pending?.() };
  }

  it("zählt kurzes Drücken beim Loslassen", () => {
    const short = vi.fn();
    const long = vi.fn();
    const { timers } = fakeTimers();
    const ok = new OkPress(short, long, 600, timers);
    ok.down();
    ok.down(); // die Fernbedienung wiederholt Enter, solange OK gedrückt ist
    ok.up();
    expect(short).toHaveBeenCalledTimes(1);
    expect(long).not.toHaveBeenCalled();
  });

  it("zählt langes Drücken nach der Zeit, auch ohne Loslassen, und danach kein kurzes", () => {
    const short = vi.fn();
    const long = vi.fn();
    const { timers, elapse } = fakeTimers();
    const ok = new OkPress(short, long, 600, timers);
    ok.down();
    elapse();
    expect(long).toHaveBeenCalledTimes(1);
    ok.down();
    ok.up();
    expect(short).not.toHaveBeenCalled();
    ok.up();
    expect(short).not.toHaveBeenCalled();
  });

  it("vergisst einen Druck, wenn die Seite den Fokus verliert", () => {
    const short = vi.fn();
    const long = vi.fn();
    const { timers, elapse } = fakeTimers();
    const ok = new OkPress(short, long, 600, timers);
    ok.down();
    ok.cancel();
    elapse();
    ok.up();
    expect(short).not.toHaveBeenCalled();
    expect(long).not.toHaveBeenCalled();
  });
});

describe("Konsole: Kalender aus- und einblenden", () => {
  const calendars = [
    { name: "Termine", farbe: "#9fc6e7" },
    { name: "Work & Family", farbe: "#bf9608" },
    { name: "Work & Family", farbe: "#bf9608" },
  ];

  it("findet die Kalender aus der Einstellung ohne Rücksicht auf Groß- und Kleinschreibung", () => {
    expect(toggleTargets(calendars, ["work & family"])).toEqual(["Work & Family", "Work & Family (2)"]);
    expect(toggleTargets(calendars, ["Gibt es nicht"])).toEqual([]);
    expect(toggleTargets(calendars, [])).toEqual([]);
  });

  it("blendet alle aus und holt alle zurück, sobald einer fehlt", () => {
    const away = toggleHidden(new Set(["Termine"]), ["Work & Family"]);
    expect(away).toEqual({ hidden: new Set(["Termine", "Work & Family"]), away: true });
    expect(toggleHidden(away.hidden, ["Work & Family"])).toEqual({ hidden: new Set(["Termine"]), away: false });
    expect(toggleHidden(new Set(["Work & Family"]), ["Work & Family", "Work & Family (2)"]).away).toBe(false);
  });
});
