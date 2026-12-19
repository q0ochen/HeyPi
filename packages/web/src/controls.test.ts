import { describe, expect, it } from "vitest";
import type { StatusResponse } from "./api";
import { controls, loopMode } from "./controls";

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

  it("schaltet den Wiederholen-Knopf reihum: aus, Lied, endlos, aus", () => {
    const off = byId(controls(status({ wiederholen: "off", zufall: false, endlos: false })), "repeat");
    expect(off).toMatchObject({ icon: "repeat", label: "Wiederholen: aus", text: "Lied wiederholen", active: false, unknown: false });
    expect(off.pressed).toBeUndefined();
    const song = byId(controls(status({ wiederholen: "one", endlos: false })), "repeat");
    expect(song).toMatchObject({ icon: "repeat", label: "Wiederholen: Lied", text: "Endlos weiterspielen", active: true });
    const endless = byId(controls(status({ wiederholen: "off", endlos: true })), "repeat");
    expect(endless).toMatchObject({ icon: "endless", label: "Wiederholen: endlos", text: "Endlos aus", active: true });
    // Kommt beides zugleich aus Music Assistant, gilt das Wiederholen: Ein wiederholtes Lied endet nie.
    expect(byId(controls(status({ wiederholen: "one", endlos: true })), "repeat").label).toBe("Wiederholen: Lied");
    // „Alles wiederholen“ lässt sich nur in Music Assistant einstellen und zählt hier als Wiederholen.
    expect(byId(controls(status({ wiederholen: "all", endlos: false })), "repeat")).toMatchObject({ active: true, text: "Endlos weiterspielen" });
    // Ein älterer HeyPi meldet `endlos` nicht: dann aus.
    expect(byId(controls(status({ wiederholen: "off" })), "repeat").label).toBe("Wiederholen: aus");
  });

  it("liest die Stellung aus dem Status", () => {
    expect(loopMode(null)).toBeNull();
    expect(loopMode(status({ wiederholen: null, endlos: null }).musik)).toBeNull();
    expect(loopMode(status({ wiederholen: "off", endlos: false }).musik)).toBe("off");
    expect(loopMode(status({ wiederholen: "one", endlos: false }).musik)).toBe("song");
    expect(loopMode(status({ wiederholen: "off", endlos: true }).musik)).toBe("endless");
  });

  it("schaltet die Zufallswiedergabe an und aus", () => {
    const off = controls(status({ wiederholen: "off", zufall: false }));
    expect(byId(off, "shuffle")).toMatchObject({ label: "Zufallswiedergabe", pressed: false, active: false, unknown: false, text: "Zufallswiedergabe an" });
    const on = controls(status({ wiederholen: "off", zufall: true }));
    expect(byId(on, "shuffle")).toMatchObject({ label: "Zufallswiedergabe", pressed: true, active: true, text: "Zufallswiedergabe aus" });
  });

  it("macht Wiederholen und Zufall beim Sender blass, lässt sie aber antippen", () => {
    const station = controls(status({ wiederholen: null, zufall: null, endlos: null }));
    for (const id of ["repeat", "shuffle"]) {
      expect(byId(station, id)).toMatchObject({ unknown: true, active: false });
      expect(byId(station, id).hint).toContain("Bei einem Sender geht das nicht");
    }
    expect(byId(station, "repeat")).toMatchObject({ label: "Wiederholen", text: "Lied wiederholen" });
  });

  it("weiß ohne Status oder bei einem älteren HeyPi nichts über die Schalter", () => {
    for (const row of [controls(null), controls(status({})), controls(status({ erreichbar: false, wiederholen: "one", zufall: true }))]) {
      expect(byId(row, "repeat")).toMatchObject({ unknown: true, active: false, hint: "Lied wiederholen" });
      expect(byId(row, "shuffle")).toMatchObject({ pressed: false, unknown: true, hint: "Zufallswiedergabe einschalten" });
    }
  });
});
