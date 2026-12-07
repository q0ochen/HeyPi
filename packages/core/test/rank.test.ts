import { describe, expect, it } from "vitest";
import type { PlayCommand } from "../src/commands";
import { parseCommand } from "../src/parse";
import { baseName, defaultRanker, type RankableItem } from "../src/rank";

function play(text: string): PlayCommand {
  const command = parseCommand(text);
  if (command.kind !== "play") throw new Error(`kein Spielbefehl: ${text}`);
  return command;
}

const catalog: RankableItem[] = [
  { kind: "artist", name: "Leonard Cohen", artists: [] },
  { kind: "track", name: "Hallelujah", artists: ["Jeff Buckley"] },
  { kind: "track", name: "Hallelujah", artists: ["Leonard Cohen"] },
  { kind: "artist", name: "Norah Jones", artists: [] },
  { kind: "track", name: "Don't Know Why", artists: ["Norah Jones"] },
  { kind: "album", name: "Come Away with Me (Remastered)", artists: ["Norah Jones"] },
  { kind: "radio", name: "BAYERN 3", artists: [] },
  { kind: "radio", name: "Radio Bamberg", artists: [] },
];

describe("Bewertung der Treffer", () => {
  it("findet den Künstler", () => {
    expect(defaultRanker.choose(play("Spiel Norah Jones"), catalog)).toMatchObject({ item: { name: "Norah Jones" }, confident: true });
  });

  it("nimmt bei „Titel von Künstler“ den passenden Künstler", () => {
    const choice = defaultRanker.choose(play("Spiel Hallelujah von Leonard Cohen"), catalog);
    expect(choice?.item).toEqual({ kind: "track", name: "Hallelujah", artists: ["Leonard Cohen"] });
    expect(choice?.confident).toBe(true);
  });

  it("übersieht Zusätze wie „(Remastered)“", () => {
    expect(baseName("Come Away with Me (Remastered)")).toBe("Come Away with Me");
    expect(baseName("Hallelujah - Live")).toBe("Hallelujah");
    expect(defaultRanker.choose(play("Spiel das Album Come Away with Me"), catalog)?.item.kind).toBe("album");
  });

  it("verzeiht Erkennungsfehler, die ähnlich klingen", () => {
    expect(defaultRanker.choose(play("Spiel Nora Jones"), catalog)).toMatchObject({ item: { name: "Norah Jones" }, confident: true });
  });

  it("erkennt Sender in Großbuchstaben", () => {
    expect(defaultRanker.choose(play("Spiel Radio Bayern 3"), catalog)).toMatchObject({ item: { name: "BAYERN 3" }, confident: true });
  });

  it("ist bei schwachen Treffern unsicher und bei leerer Liste ratlos", () => {
    expect(defaultRanker.choose(play("Spiel Mozart Requiem"), catalog)?.confident).toBe(false);
    expect(defaultRanker.choose(play("Spiel Mozart"), [])).toBeNull();
  });
});
