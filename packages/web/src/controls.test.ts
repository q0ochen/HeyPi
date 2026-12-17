import { describe, expect, it } from "vitest";
import type { StatusResponse } from "./api";
import { controls } from "./controls";

function status(musik: Partial<StatusResponse["musik"]>): StatusResponse {
  return {
    version: "0.2.8",
    musik: { erreichbar: true, zustand: "playing", titel: "Hallelujah", kuenstler: "Jeff Buckley", art: "track", lautstaerke: 30, ...musik },
  };
}

function byId(row: ReturnType<typeof controls>, id: string) {
  const control = row.find((entry) => entry.id === id);
  if (control === undefined) throw new Error(`Kein Knopf ${id}`);
  return control;
}

describe("Steuerleiste", () => {
  it("hat sieben Knöpfe in fester Reihenfolge, jeder mit Namen und Satz", () => {
    const row = controls(status({ wiederholen: "off", zufall: false }));
    expect(row.map((control) => control.id)).toEqual(["previous", "playPause", "next", "repeat", "shuffle", "quieter", "louder"]);
    for (const control of row) {
      expect(control.label.length).toBeGreaterThan(0);
      expect(control.text.length).toBeGreaterThan(0);
    }
  });

  it("zeigt Pause, solange Musik läuft, sonst Weiter", () => {
    expect(byId(controls(status({})), "playPause")).toMatchObject({ icon: "pause", label: "Pause", text: "Pause" });
    for (const zustand of ["paused", "idle", "unknown"] as const) {
      expect(byId(controls(status({ zustand })), "playPause")).toMatchObject({ icon: "play", label: "Weiter", text: "weiter" });
    }
    expect(byId(controls(null), "playPause").label).toBe("Weiter");
  });

  it("schaltet Wiederholen und Zufall um und zeigt, was an ist", () => {
    const off = controls(status({ wiederholen: "off", zufall: false }));
    expect(byId(off, "repeat")).toMatchObject({ label: "Lied wiederholen", pressed: false, unknown: false, text: "Lied wiederholen" });
    expect(byId(off, "shuffle")).toMatchObject({ label: "Zufallswiedergabe", pressed: false, unknown: false, text: "Zufallswiedergabe an" });
    const on = controls(status({ wiederholen: "one", zufall: true }));
    expect(byId(on, "repeat")).toMatchObject({ label: "Lied wiederholen", pressed: true, text: "Wiederholung aus" });
    expect(byId(on, "shuffle")).toMatchObject({ label: "Zufallswiedergabe", pressed: true, text: "Zufallswiedergabe aus" });
    // „Alles wiederholen“ aus Music Assistant gilt auch als an; der Knopf schaltet es aus.
    expect(byId(controls(status({ wiederholen: "all" })), "repeat")).toMatchObject({ pressed: true, text: "Wiederholung aus" });
  });

  it("macht Wiederholen und Zufall beim Sender blass, lässt sie aber antippen", () => {
    const station = controls(status({ wiederholen: null, zufall: null }));
    for (const id of ["repeat", "shuffle"]) {
      expect(byId(station, id)).toMatchObject({ pressed: false, unknown: true });
      expect(byId(station, id).hint).toContain("Bei einem Sender geht das nicht");
    }
    expect(byId(station, "repeat").text).toBe("Lied wiederholen");
  });

  it("weiß ohne Status oder bei einem älteren HeyPi nichts über die Schalter", () => {
    for (const row of [controls(null), controls(status({})), controls(status({ erreichbar: false, wiederholen: "one", zufall: true }))]) {
      expect(byId(row, "repeat")).toMatchObject({ pressed: false, unknown: true, hint: "Lied wiederholen" });
      expect(byId(row, "shuffle")).toMatchObject({ pressed: false, unknown: true, hint: "Zufallswiedergabe einschalten" });
    }
  });
});
