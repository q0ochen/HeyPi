import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { parseCommand } from "@heypi/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executeCommand } from "../src/handler";
import { FakeMusic } from "../src/music/fake";
import { createVolumeServer, parseVolume, VolumeControl, volumeArgument, type WpctlRunner } from "../src/volume/helper";
import { FakeVolume, RememberedVolume, VolumeUnavailableError } from "../src/volume/port";
import { SystemVolume } from "../src/volume/system";

/** wpctl-Attrappe: merkt sich Lautstärke und Stummschaltung wie PipeWire. */
function fakeWpctl(start = 0.4, muted = false) {
  const state = { volume: start, muted, calls: [] as string[] };
  const run: WpctlRunner = async (args) => {
    state.calls.push(args.join(" "));
    if (args[0] === "get-volume") return `Volume: ${state.volume.toFixed(2)}${state.muted ? " [MUTED]" : ""}\n`;
    if (args[0] === "set-volume") state.volume = Number(args[args.length - 1]);
    if (args[0] === "set-mute") state.muted = args[2] === "1";
    return "";
  };
  return { state, run };
}

describe("Lautstärke im Handler", () => {
  const say = (music: FakeMusic, volume: FakeVolume, text: string, fullMusicVolume = true) =>
    executeCommand(parseCommand(text), { music, volume, fullMusicVolume });

  it("stellt die Lautstärke des Pi und lässt Music Assistant in Ruhe", async () => {
    const music = new FakeMusic();
    const volume = new FakeVolume(37);
    expect((await say(music, volume, "lauter")).antwort).toBe("Lautstärke 40 Prozent.");
    expect((await say(music, volume, "leiser")).antwort).toBe("Lautstärke 30 Prozent.");
    expect((await say(music, volume, "Lautstärke auf 85 Prozent")).antwort).toBe("Lautstärke 85 Prozent.");
    expect(volume.calls).toEqual([40, 30, 85]);
    expect(music.calls.filter((call) => call.startsWith("volume"))).toEqual([]);
  });

  it("dreht Music Assistant beim Abspielen und Weiterspielen auf 100 %", async () => {
    const music = new FakeMusic();
    music.volume = 35;
    const volume = new FakeVolume();
    await say(music, volume, "spiel Queen");
    expect(music.volume).toBe(100);
    music.volume = 20;
    await say(music, volume, "Pause");
    expect(music.volume).toBe(20);
    expect((await say(music, volume, "weiter")).antwort).toBe("Weiter geht's.");
    expect(music.volume).toBe(100);
  });

  it("sagt verständlich, wenn die Lautstärke des Pi nicht erreichbar ist", async () => {
    const volume = new FakeVolume();
    volume.failure = new VolumeUnavailableError("Helfer aus");
    const reported: unknown[] = [];
    const result = await executeCommand(parseCommand("lauter"), { music: new FakeMusic(), volume, onError: (error) => reported.push(error) });
    expect(result.antwort).toBe("Die Lautstärke des Pi kann ich gerade nicht ändern.");
    expect(reported).toHaveLength(1);
  });
});

describe("Gemerkte Lautstärke für den Status", () => {
  it("fragt höchstens einmal pro Minute nach, nimmt Gesetztes sofort und liest für Befehle frisch", async () => {
    let now = 0;
    const inner = new FakeVolume(40);
    const volume = new RememberedVolume(inner, 60_000, () => now);
    const [first, second] = await Promise.all([volume.recent(), volume.recent()]);
    expect([first, second, inner.reads]).toEqual([40, 40, 1]);
    now = 59_000;
    expect(await volume.recent()).toBe(40);
    expect(inner.reads).toBe(1);
    await volume.set(55);
    expect(await volume.recent()).toBe(55);
    expect(inner.reads).toBe(1);
    now = 120_000;
    inner.level = 70;
    expect(await volume.recent()).toBe(70);
    expect(await volume.get()).toBe(70);
    expect(inner.reads).toBe(3);
  });
});

describe("Helfer heypi-lautstaerke", () => {
  it("liest die Ausgabe von wpctl", () => {
    expect(parseVolume("Volume: 0.40\n")).toEqual({ prozent: 40, stumm: false });
    expect(parseVolume("Volume: 1.00 [MUTED]")).toEqual({ prozent: 100, stumm: true });
    expect(parseVolume("Volume: 0.335")).toEqual({ prozent: 34, stumm: false });
    expect(parseVolume("Translate ID error")).toBeNull();
    expect(volumeArgument(30)).toBe("0.30");
    expect(volumeArgument(140)).toBe("1.00");
    expect(volumeArgument(-5)).toBe("0.00");
  });

  it("setzt die Lautstärke höchstens auf 100 % und hebt die Stummschaltung auf – zwei Aufrufe, ohne Nachlesen", async () => {
    const { state, run } = fakeWpctl(0.4, true);
    const control = new VolumeControl(run);
    expect(await control.set(25)).toEqual({ prozent: 25, stumm: false });
    expect(state.calls).toEqual(["set-volume -l 1.0 @DEFAULT_AUDIO_SINK@ 0.25", "set-mute @DEFAULT_AUDIO_SINK@ 0"]);
    expect(state.muted).toBe(false);
    expect(await control.set(140)).toEqual({ prozent: 100, stumm: false });
    expect(state.volume).toBe(1);
  });

  describe("über die Steckdose", () => {
    let dir: string;
    let socket: string;
    let server: Server;
    let wpctl: ReturnType<typeof fakeWpctl>;

    beforeEach(async () => {
      dir = mkdtempSync(join(tmpdir(), "heypi-lautstaerke-"));
      socket = join(dir, "socket");
      wpctl = fakeWpctl(0.3);
      server = createVolumeServer(new VolumeControl(wpctl.run));
      await new Promise<void>((resolve) => server.listen(socket, resolve));
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    });

    it("liefert und setzt die Lautstärke für HeyPi", async () => {
      const volume = new SystemVolume(socket);
      expect(await volume.get()).toBe(30);
      await volume.set(55);
      expect(await volume.get()).toBe(55);
      wpctl.state.muted = true;
      expect(await volume.get()).toBe(0);
    });

    it.each([
      ["PUT", JSON.stringify({ prozent: 120 }), 400],
      ["PUT", "kein JSON", 400],
      ["POST", JSON.stringify({ prozent: 20 }), 405],
    ])("lehnt %s %s ab", async (method, body, status) => {
      const code = await new Promise<number>((resolve, reject) => {
        const outgoing = request({ socketPath: socket, path: "/lautstaerke", method }, (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        });
        outgoing.on("error", reject);
        outgoing.end(body);
      });
      expect(code).toBe(status);
      expect(wpctl.state.volume).toBe(0.3);
    });

    it("meldet PipeWire-Fehler als nicht erreichbar", async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      server = createVolumeServer(
        new VolumeControl(async () => {
          throw new Error("PipeWire läuft nicht");
        }),
      );
      await new Promise<void>((resolve) => server.listen(socket, resolve));
      await expect(new SystemVolume(socket).get()).rejects.toBeInstanceOf(VolumeUnavailableError);
    });
  });

  it("meldet einen fehlenden Helfer als nicht erreichbar", async () => {
    await expect(new SystemVolume("/tmp/heypi-gibt-es-nicht/socket").get()).rejects.toBeInstanceOf(VolumeUnavailableError);
  });
});
