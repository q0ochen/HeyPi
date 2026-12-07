import { describe, expect, it } from "vitest";
import { MA_COMMANDS, MusicAssistantMusic, toMusicItem, type FetchLike } from "../src/music/musicAssistant";
import { MusicAuthError, MusicCommandError, MusicNotSetUpError, MusicUnavailableError, PlayerNotFoundError } from "../src/music/port";

interface Sent {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly command: string;
  readonly args: Record<string, unknown>;
}

type Answer = { status?: number; body?: unknown; raw?: string } | Error;

const PLAYERS = [
  { player_id: "aa:bb:cc", name: "Küche", available: true, playback_state: "idle", volume_level: 20 },
  {
    player_id: "dc:a6:32:00:00:01",
    name: "1337-pi",
    available: true,
    playback_state: "playing",
    volume_level: 35,
    current_media: { uri: "apple_music://track/1", title: "Don't Know Why", artist: "Norah Jones" },
  },
];

const QUEUE = {
  queue_id: "dc:a6:32:00:00:01",
  active: true,
  state: "playing",
  items: 12,
  current_item: { name: "Norah Jones - Don't Know Why", media_item: { name: "Don't Know Why", artists: [{ name: "Norah Jones" }] } },
};

/** Music Assistant zum Mitschreiben: antwortet je Befehl mit festen Daten. */
function fakeServer(answers: Partial<Record<string, Answer>> = {}) {
  const sent: Sent[] = [];
  const defaults: Record<string, Answer> = { [MA_COMMANDS.players]: { body: PLAYERS }, [MA_COMMANDS.queue]: { body: QUEUE } };
  const fetch: FetchLike = async (url, init) => {
    const message = JSON.parse(String(init.body)) as { message_id: string; command: string; args: Record<string, unknown> };
    expect(message.message_id).toMatch(/^[0-9a-f-]{36}$/);
    sent.push({ url, headers: init.headers as Record<string, string>, command: message.command, args: message.args });
    const answer = answers[message.command] ?? defaults[message.command] ?? { body: null };
    if (answer instanceof Error) throw answer;
    return new Response(answer.raw ?? JSON.stringify(answer.body ?? null), { status: answer.status ?? 200, headers: { "Content-Type": "application/json" } });
  };
  return { sent, fetch };
}

function adapter(fetch: FetchLike, token: string | null = "ma-token") {
  return new MusicAssistantMusic({ url: "http://127.0.0.1:8095/", token, playerName: "1337-Pi", fetch });
}

describe("Music Assistant", () => {
  it("schickt Befehle mit Zugangsschlüssel an /api", async () => {
    const server = fakeServer();
    await adapter(server.fetch).pause();
    expect(server.sent.map((call) => call.command)).toEqual([MA_COMMANDS.players, MA_COMMANDS.pause]);
    expect(server.sent[1]).toMatchObject({
      url: "http://127.0.0.1:8095/api",
      headers: { Authorization: "Bearer ma-token", "Content-Type": "application/json" },
      args: { queue_id: "dc:a6:32:00:00:01" },
    });
  });

  it("lässt den Schlüssel weg, wenn keiner eingestellt ist", async () => {
    const server = fakeServer();
    await adapter(server.fetch, null).stop();
    expect(server.sent[0].headers.Authorization).toBeUndefined();
  });

  it("sucht und wandelt die Treffer um", async () => {
    const server = fakeServer({
      [MA_COMMANDS.search]: {
        body: {
          artists: [{ item_id: "1", provider: "apple_music", name: "Norah Jones", uri: "apple_music://artist/1", media_type: "artist" }],
          albums: [{ item_id: "2", provider: "apple_music", name: "Come Away with Me", artists: [{ name: "Norah Jones" }] }],
          tracks: [{ name: "" }, { item_id: "3", provider: "library", name: "Sunrise", uri: "library://track/3", artists: [{ name: "Norah Jones" }, { item_id: "x" }] }],
          playlists: "kaputt",
          radio: [{ item_id: "4", provider: "radiobrowser", name: "BAYERN 3", uri: "radiobrowser://radio/4" }],
        },
      },
    });
    const items = await adapter(server.fetch).search("Norah Jones", ["artist", "album", "track", "playlist", "radio"]);
    expect(server.sent[0]).toMatchObject({
      command: "music/search",
      args: { search_query: "Norah Jones", media_types: ["artist", "album", "track", "playlist", "radio"], limit: 5 },
    });
    expect(items).toEqual([
      { kind: "artist", name: "Norah Jones", artists: [], uri: "apple_music://artist/1" },
      { kind: "album", name: "Come Away with Me", artists: ["Norah Jones"], uri: "apple_music://album/2" },
      { kind: "track", name: "Sunrise", artists: ["Norah Jones"], uri: "library://track/3" },
      { kind: "radio", name: "BAYERN 3", artists: [], uri: "radiobrowser://radio/4" },
    ]);
  });

  it("übergeht Arten, nach denen nicht gefragt wurde, und sucht nicht ohne Text", async () => {
    const server = fakeServer({ [MA_COMMANDS.search]: { body: { artists: [{ item_id: "1", provider: "p", name: "A" }], radio: [{ item_id: "2", provider: "p", name: "R" }] } } });
    expect(await adapter(server.fetch).search("R", ["radio"])).toEqual([{ kind: "radio", name: "R", artists: [], uri: "p://radio/2" }]);
    expect(await adapter(server.fetch).search("  ", ["radio"])).toEqual([]);
    expect(server.sent).toHaveLength(1);
  });

  it("spielt auf dem eingestellten Lautsprecher und ersetzt die Warteschlange", async () => {
    const server = fakeServer();
    await adapter(server.fetch).play({ kind: "track", name: "Sunrise", artists: [], uri: "library://track/3" });
    expect(server.sent[1]).toMatchObject({ command: "player_queues/play_media", args: { queue_id: "dc:a6:32:00:00:01", media: "library://track/3", option: "replace" } });
  });

  it("setzt die Lautstärke und liest den Status", async () => {
    const server = fakeServer();
    const music = adapter(server.fetch);
    await music.setVolume(130);
    expect(server.sent[1]).toMatchObject({ command: "players/cmd/volume_set", args: { player_id: "dc:a6:32:00:00:01", volume_level: 100 } });
    expect(await music.status()).toEqual({ state: "playing", volume: 35, nowPlaying: { title: "Don't Know Why", artists: ["Norah Jones"] } });
  });

  it("nimmt die Warteschlange, wenn der Lautsprecher nichts meldet", async () => {
    const players = [{ ...PLAYERS[1], current_media: null }];
    const server = fakeServer({ [MA_COMMANDS.players]: { body: players } });
    expect((await adapter(server.fetch).status()).nowPlaying).toEqual({ title: "Don't Know Why", artists: ["Norah Jones"] });
  });

  it("meldet nichts, wenn die Warteschlange steht", async () => {
    const server = fakeServer({ [MA_COMMANDS.queue]: { body: { ...QUEUE, state: "idle" } } });
    expect(await adapter(server.fetch).status()).toEqual({ state: "idle", volume: 35, nowPlaying: null });
  });

  it("spielt nach einer Pause weiter, setzt nach Stopp fort und meldet eine leere Warteschlange", async () => {
    const paused = fakeServer({ [MA_COMMANDS.queue]: { body: { ...QUEUE, state: "paused" } } });
    expect(await adapter(paused.fetch).resume()).toBe(true);
    expect(paused.sent.map((call) => call.command)).toContain("player_queues/play");

    const stopped = fakeServer({ [MA_COMMANDS.queue]: { body: { ...QUEUE, state: "idle" } } });
    expect(await adapter(stopped.fetch).resume()).toBe(true);
    expect(stopped.sent.map((call) => call.command)).toContain("player_queues/resume");

    const empty = fakeServer({ [MA_COMMANDS.queue]: { body: { ...QUEUE, state: "idle", items: 0, current_item: null } } });
    expect(await adapter(empty.fetch).resume()).toBe(false);
    expect(empty.sent.map((call) => call.command)).toEqual([MA_COMMANDS.players, MA_COMMANDS.queue]);
  });

  it("findet den Lautsprecher auch über den Anzeigenamen", async () => {
    const server = fakeServer({ [MA_COMMANDS.players]: { body: [{ player_id: "x", name: "squeezelite", display_name: "1337 Pi" }] } });
    await adapter(server.fetch).next();
    expect(server.sent[1]).toMatchObject({ command: "player_queues/next", args: { queue_id: "x" } });
  });

  it("nennt die bekannten Lautsprecher, wenn der eingestellte fehlt", async () => {
    const server = fakeServer({ [MA_COMMANDS.players]: { body: [PLAYERS[0]] } });
    const error = await adapter(server.fetch).pause().catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(PlayerNotFoundError);
    expect((error as PlayerNotFoundError).knownPlayers).toEqual(["Küche"]);
  });

  it("packt Ergebnisse älterer Versionen aus", async () => {
    const server = fakeServer({ [MA_COMMANDS.players]: { body: { message_id: "1", result: PLAYERS } } });
    expect((await adapter(server.fetch).status()).volume).toBe(35);
  });

  it.each([
    ["abgelehnter Schlüssel", { status: 401, body: { message_id: "1", error_code: 20, details: "Authentication required" } }, MusicAuthError],
    ["fehlendes Recht", { status: 403, body: { message_id: "1", error_code: 21, details: "Insufficient permissions" } }, MusicAuthError],
    ["Einrichtung fehlt", { status: 503, raw: "Setup required" }, MusicNotSetUpError],
    ["Neustart", { status: 503, raw: "Service Unavailable" }, MusicUnavailableError],
    ["abgelehnter Befehl", { status: 400, body: { message_id: "1", error_code: 3, details: "Queue is not active" } }, MusicCommandError],
    ["Fehler mit Status 200", { status: 200, body: { message_id: "1", error_code: 999, details: "Internal server error" } }, MusicCommandError],
    ["nicht erreichbar", Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }), MusicUnavailableError],
  ])("meldet %s verständlich", async (_name, answer, errorClass) => {
    const server = fakeServer({ [MA_COMMANDS.players]: answer as Answer });
    await expect(adapter(server.fetch).pause()).rejects.toBeInstanceOf(errorClass);
  });

  it("nennt Code und Text eines abgelehnten Befehls", async () => {
    const server = fakeServer({ [MA_COMMANDS.next]: { status: 400, body: { message_id: "1", error_code: 3, details: "Queue is not active" } } });
    await expect(adapter(server.fetch).next()).rejects.toMatchObject({ command: "player_queues/next", code: 3, details: "Queue is not active" });
  });

  it("nennt den Grund, wenn Music Assistant nicht antwortet", async () => {
    const server = fakeServer({ [MA_COMMANDS.players]: Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }) });
    await expect(adapter(server.fetch).pause()).rejects.toThrow("Music Assistant unter http://127.0.0.1:8095 antwortet nicht (ECONNREFUSED).");
  });

  it("baut fehlende Kennungen aus Anbieter und Nummer", () => {
    expect(toMusicItem({ name: "X", provider: "apple_music", item_id: "9" }, "playlist")?.uri).toBe("apple_music://playlist/9");
    expect(toMusicItem({ name: "X" }, "playlist")).toBeNull();
    expect(toMusicItem("kaputt", "track")).toBeNull();
  });
});
