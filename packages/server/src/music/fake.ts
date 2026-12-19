import { germanTokens, type MediaKind } from "@heypi/core";
import {
  FavoriteError,
  MusicCommandError,
  QueueLockedError,
  StationSeedError,
  type FavoriteResult,
  type MusicItem,
  type MusicPort,
  type NowPlaying,
  type PlaybackState,
  type PlayerStatus,
  type RepeatMode,
} from "./port";

function favoriteKey(track: NowPlaying): string {
  return `${track.title}|${track.artists.join(", ")}`;
}

/** Ein kleiner Katalog für Entwicklung und Tests. */
export const FAKE_CATALOG: readonly MusicItem[] = [
  { kind: "artist", name: "Norah Jones", artists: [], uri: "fake://artist/norah-jones" },
  { kind: "album", name: "Come Away with Me (Remastered)", artists: ["Norah Jones"], uri: "fake://album/come-away-with-me" },
  { kind: "track", name: "Don't Know Why", artists: ["Norah Jones"], uri: "fake://track/dont-know-why" },
  { kind: "artist", name: "Queen", artists: [], uri: "fake://artist/queen" },
  { kind: "track", name: "Bohemian Rhapsody", artists: ["Queen"], uri: "fake://track/bohemian-rhapsody" },
  { kind: "artist", name: "Die Toten Hosen", artists: [], uri: "fake://artist/die-toten-hosen" },
  { kind: "track", name: "Hallelujah", artists: ["Jeff Buckley"], uri: "fake://track/hallelujah-buckley" },
  { kind: "track", name: "Hallelujah", artists: ["Leonard Cohen"], uri: "fake://track/hallelujah-cohen" },
  { kind: "playlist", name: "Sport", artists: [], uri: "fake://playlist/sport" },
  { kind: "radio", name: "BAYERN 3", artists: [], uri: "fake://radio/bayern-3" },
  { kind: "radio", name: "Deutschlandfunk", artists: [], uri: "fake://radio/deutschlandfunk" },
];

/** Zwei Wörter passen, wenn sie gleich anfangen (grobe Suche wie bei einem echten Dienst). */
function wordsMatch(query: string, word: string): boolean {
  const length = Math.min(3, query.length);
  return query.length > 0 && word.slice(0, length) === query.slice(0, length);
}

/** Musik-Attrappe: merkt sich alles, spielt nichts. */
export class FakeMusic implements MusicPort {
  state: PlaybackState = "idle";
  volume = 30;
  current: MusicItem | null = null;
  repeat: RepeatMode = "off";
  shuffle = false;
  endless = false;
  /** Ein Sender läuft: Wie Music Assistant mischt die Attrappe dann selbst und lehnt Wiederholen und Mischen ab. */
  dynamic = false;
  /** Favoriten nach Titel und Künstler (Lieder der Attrappe haben nicht immer eine eigene Kennung). */
  readonly favorites = new Set<string>();
  readonly calls: string[] = [];
  /** Wird gesetzt, damit der nächste Aufruf mit diesem Fehler scheitert. */
  failure: Error | null = null;

  constructor(private readonly catalog: readonly MusicItem[] = FAKE_CATALOG) {}

  private record(call: string): void {
    this.calls.push(call);
    if (this.failure !== null) throw this.failure;
  }

  async search(query: string, kinds: readonly MediaKind[]): Promise<MusicItem[]> {
    this.record(`search ${query}`);
    const queryWords = germanTokens(query).filter((word) => word.length >= 2);
    return this.catalog.filter((item) => {
      if (!kinds.includes(item.kind)) return false;
      const itemWords = germanTokens(`${item.name} ${item.artists.join(" ")}`);
      return queryWords.some((queryWord) => itemWords.some((itemWord) => wordsMatch(queryWord, itemWord)));
    });
  }

  async play(item: MusicItem): Promise<void> {
    this.record(`play ${item.uri}`);
    this.current = item;
    this.state = "playing";
    // Wie Music Assistant: Endet ein Sender, endet auch sein Mischen.
    if (this.dynamic) this.shuffle = false;
    this.dynamic = false;
  }

  async pause(): Promise<void> {
    this.record("pause");
    if (this.state === "playing") this.state = "paused";
  }

  async resume(): Promise<boolean> {
    this.record("resume");
    if (this.current === null) return false;
    this.state = "playing";
    return true;
  }

  async stop(): Promise<void> {
    this.record("stop");
    this.state = "idle";
  }

  async next(): Promise<void> {
    this.record("next");
    if (this.state === "idle") throw new MusicCommandError("player_queues/next", null, "Queue is not active");
  }

  async previous(): Promise<void> {
    this.record("previous");
    if (this.state === "idle") throw new MusicCommandError("player_queues/previous", null, "Queue is not active");
  }

  async setVolume(percent: number): Promise<void> {
    this.record(`volume ${percent}`);
    this.volume = Math.round(Math.min(100, Math.max(0, percent)));
  }

  async startStation(): Promise<NowPlaying> {
    this.record("station");
    const seed = this.describeCurrent();
    if (this.current === null || seed === null) throw new StationSeedError("nothing");
    if (this.current.kind === "radio") throw new StationSeedError("notTrack");
    const track = this.catalog.find((item) => item.kind === "track" && item.name === seed.title);
    this.current = { kind: "track", name: seed.title, artists: seed.artists, uri: `radio_playlist://playlist/${track?.uri ?? this.current.uri}` };
    this.state = "playing";
    this.dynamic = true;
    this.shuffle = true;
    this.repeat = "off";
    return seed;
  }

  async setRepeat(mode: RepeatMode): Promise<void> {
    this.record(`repeat ${mode}`);
    if (this.dynamic) throw new QueueLockedError("repeat");
    this.repeat = mode;
  }

  async setShuffle(on: boolean): Promise<void> {
    this.record(`shuffle ${on ? "an" : "aus"}`);
    if (this.dynamic) throw new QueueLockedError("shuffle");
    this.shuffle = on;
  }

  async setEndless(on: boolean): Promise<void> {
    this.record(`endlos ${on ? "an" : "aus"}`);
    if (this.dynamic) throw new QueueLockedError("endless");
    this.endless = on;
  }

  async addFavorite(): Promise<FavoriteResult> {
    this.record("favorit");
    const track = this.state === "idle" ? null : this.describeCurrent();
    if (track === null) throw new FavoriteError("nothing");
    if (track.kind !== "track") throw new FavoriteError("notTrack");
    const key = favoriteKey(track);
    const already = this.favorites.has(key);
    this.favorites.add(key);
    return { track, already };
  }

  async status(): Promise<PlayerStatus> {
    this.record("status");
    const nowPlaying = this.state === "idle" ? null : this.describeCurrent();
    return {
      state: this.state,
      volume: this.volume,
      nowPlaying,
      repeat: this.dynamic ? null : this.repeat,
      shuffle: this.dynamic ? null : this.shuffle,
      endless: this.dynamic ? null : this.endless,
      favorite: nowPlaying?.kind === "track" ? this.favorites.has(favoriteKey(nowPlaying)) : null,
    };
  }

  private describeCurrent(): NowPlaying | null {
    const current = this.current;
    if (current === null) return null;
    if (current.kind === "track" || current.kind === "radio") return { title: current.name, artists: current.artists, kind: current.kind };
    const artist = current.kind === "artist" ? current.name : current.artists[0];
    const track = this.catalog.find((item) => item.kind === "track" && artist !== undefined && item.artists.includes(artist));
    return track !== undefined
      ? { title: track.name, artists: track.artists, kind: "track" }
      : { title: `${current.name}, Titel 1`, artists: current.artists, kind: "track" };
  }
}
