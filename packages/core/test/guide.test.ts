import { describe, expect, it } from "vitest";
import { COMMAND_GUIDE } from "../src/guide";
import { parseCommand } from "../src/parse";

describe("Befehlsübersicht", () => {
  const examples = COMMAND_GUIDE.flatMap((section) => section.examples.map((example) => [section.title, example.text, example.kind] as const));

  it.each(examples)("%s: „%s“ → %s", (_section, text, kind) => {
    expect(parseCommand(text).kind).toBe(kind);
  });

  it("nennt jeden Befehl, den HeyPi kennt", () => {
    const shown = new Set(examples.map(([, , kind]) => kind));
    const all = [
      "play", "station", "resume", "pause", "stop", "next", "previous", "repeat", "shuffle", "endless", "volumeUp", "volumeDown", "volumeSet",
      "favorite", "nowPlaying", "countdown", "help",
    ];
    expect([...shown].sort()).toEqual(all.sort());
  });

  it("hat keinen Satz doppelt", () => {
    const texts = examples.map(([, text]) => text);
    expect(new Set(texts).size).toBe(texts.length);
  });
});
