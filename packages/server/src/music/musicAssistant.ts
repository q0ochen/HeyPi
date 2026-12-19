import { randomUUID } from "node:crypto";
import { ALL_MEDIA_KINDS, normalizeGerman, type MediaKind } from "@heypi/core";
import {
  FavoriteError,
  MusicAuthError,
  MusicCommandError,
  MusicNotSetUpError,
  MusicUnavailableError,
  PlayerNotFoundError,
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

/**
 * Befehle der HTTP-Schnittstelle von Music Assistant (`POST /api`, Antwort ist das Ergebnis als JSON).
 * Nachschlagen in der laufenden Version unter `http://<pi>:8095/api-docs`.
 */
export const MA_COMMANDS = {
  search: "music/search",
  players: "players/all",
  queue: "player_queues/get",
  playMedia: "player_queues/play_media",
  play: "player_queues/play",
  resume: "player_queues/resume",
  pause: "player_queues/pause",
  stop: "player_queues/stop",
  next: "player_queues/next",
  previous: "player_queues/previous",
  volumeSet: "players/cmd/volume_set",
  repeat: "player_queues/repeat",
  shuffle: "player_queues/shuffle",
  /** „Don't stop the music“, seit 2.10 „Autoplay“ (der alte Name `player_queues/dont_stop_the_music` ist nur noch ein Alias). */
  endless: "player_queues/autoplay",
  /** Fügt ein Lied (URI) zu den Favoriten; Music Assistant gibt es an den Anbieter weiter (Apple Music: Bewertung „Favorit“). */
  favorite: "music/favorites/add_item",
} as const;

/** So viele Favoriten merkt sich HeyPi selbst (bis Music Assistant sie in der Warteschlange meldet). */
const REMEMBERED_FAVORITES = 500;

/**
 * Sender aus einem Titel: Seit 2.10 baut Music Assistant ihn als „Endless Mix“ – eine dynamische Playlist
 * `radio_playlist://playlist/<URI des Titels>` (das frühere `radio_mode` übersetzt es genauso). Bei Apple Music holt
 * Music Assistant die ähnlichen Titel aus dem Song-Sender (`me/stations/next-tracks/ra.<id>`), also wie „Sender
 * erstellen“ in der Apple-Music-App.
 */
export const MA_STATION_PREFIX = "radio_playlist://playlist/";

/** Schlüssel der Suchergebnisse je Art. */
const SEARCH_KEYS: readonly (readonly [string, MediaKind])[] = [
  ["artists", "artist"],
  ["albums", "album"],
  ["tracks", "track"],
  ["playlists", "playlist"],
  ["radio", "radio"],
];

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface MusicAssistantOptions {
  /** z. B. `http://127.0.0.1:8095` */
  readonly url: string;
  /** Langlebiger Zugangsschlüssel aus Music Assistant (Einstellungen → Profil). */
  readonly token: string | null;
  /** Name des Lautsprechers, z. B. „1337-Pi“ (squeezelite). */
  readonly playerName: string;
  readonly fetch?: FetchLike;
  readonly timeoutMs?: number;
  /** Die Suche bei Apple Music dauert länger als ein Steuerbefehl. */
  readonly searchTimeoutMs?: number;
  /** Treffer je Art. */
  readonly searchLimit?: number;
}

interface Player {
  readonly id: string;
  readonly name: string;
  /** Anzeigename und Name vom Anbieter; beide passen beim Suchen. */
  readonly names: readonly string[];
  readonly state: PlaybackState;
  readonly volume: number | null;
  readonly media: NowPlaying | null;
}

interface Queue {
  readonly state: PlaybackState;
  readonly items: number;
  readonly current: NowPlaying | null;
  /** Kennung des laufenden Titels, z. B. `apple_music://track/123`. */
  readonly currentUri: string | null;
  /** Music Assistant führt den laufenden Titel als Favorit. */
  readonly currentFavorite: boolean;
  readonly repeat: RepeatMode | null;
  readonly shuffle: boolean | null;
  readonly endless: boolean | null;
  /** Ein Sender („Endless Mix“): Music Assistant mischt selbst und lehnt Wiederholen und Mischen ab. */
  readonly dynamic: boolean;
}

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function string(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function playbackState(value: unknown): PlaybackState {
  return value === "playing" || value === "paused" || value === "idle" ? value : "unknown";
}

function repeatMode(value: unknown): RepeatMode | null {
  return value === "off" || value === "one" || value === "all" ? value : null;
}

/** Art aus `media_type` von Music Assistant; was HeyPi nicht kennt (Hörbuch, Podcast …), wird `null`. */
function mediaKind(value: unknown): MediaKind | null {
  const kind = string(value);
  return ALL_MEDIA_KINDS.find((known) => known === kind) ?? null;
}

function artistNames(value: unknown): string[] {
  return list(value)
    .map((artist) => string(record(artist)?.name))
    .filter((name): name is string => name !== null);
}

function simplify(name: string): string {
  return normalizeGerman(name).replace(/ /g, "");
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const cause = record((error as { cause?: unknown }).cause);
    const code = string(cause?.code);
    return code ?? (error.name === "TimeoutError" ? "Zeitüberschreitung" : error.message);
  }
  return String(error);
}

/** Wandelt einen Suchtreffer von Music Assistant um; Unbrauchbares ergibt `null`. */
export function toMusicItem(raw: unknown, kind: MediaKind): MusicItem | null {
  const item = record(raw);
  const name = string(item?.name);
  if (item === null || name === null) return null;
  const provider = string(item.provider);
  const itemId = string(item.item_id);
  const uri = string(item.uri) ?? (provider !== null && itemId !== null ? `${provider}://${kind}/${itemId}` : null);
  if (uri === null) return null;
  return { kind, name, artists: artistNames(item.artists), uri };
}

/** Steuert einen Lautsprecher über die HTTP-Schnittstelle von Music Assistant. */
export class MusicAssistantMusic implements MusicPort {
  private readonly url: string;
  private readonly fetch: FetchLike;
  private readonly timeoutMs: number;
  private readonly searchTimeoutMs: number;
  private readonly searchLimit: number;
  /** Lieder (URIs), die HeyPi zu den Favoriten gelegt hat: Die Warteschlange meldet das erst bei neuen Einträgen. */
  private readonly favorites = new Set<string>();

  constructor(private readonly options: MusicAssistantOptions) {
    this.url = options.url.replace(/\/+$/, "");
    this.fetch = options.fetch ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.searchTimeoutMs = options.searchTimeoutMs ?? 20_000;
    this.searchLimit = options.searchLimit ?? 5;
  }

  async search(query: string, kinds: readonly MediaKind[]): Promise<MusicItem[]> {
    if (query.trim().length === 0 || kinds.length === 0) return [];
    const result = record(
      await this.call(MA_COMMANDS.search, { search_query: query, media_types: kinds, limit: this.searchLimit }, this.searchTimeoutMs),
    );
    if (result === null) return [];
    const items: MusicItem[] = [];
    for (const [key, kind] of SEARCH_KEYS) {
      if (!kinds.includes(kind)) continue;
      for (const raw of list(result[key])) {
        const item = toMusicItem(raw, kind);
        if (item !== null) items.push(item);
      }
    }
    return items;
  }

  async play(item: MusicItem): Promise<void> {
    const player = await this.player();
    await this.call(MA_COMMANDS.playMedia, { queue_id: player.id, media: item.uri, option: "replace" });
  }

  async pause(): Promise<void> {
    const player = await this.player();
    await this.call(MA_COMMANDS.pause, { queue_id: player.id });
  }

  async resume(): Promise<boolean> {
    const player = await this.player();
    const queue = await this.queue(player.id);
    if (queue?.state === "playing") return true;
    if (queue?.state === "paused") {
      await this.call(MA_COMMANDS.play, { queue_id: player.id });
      return true;
    }
    if (queue === null || queue.items === 0) return false;
    await this.call(MA_COMMANDS.resume, { queue_id: player.id });
    return true;
  }

  async stop(): Promise<void> {
    const player = await this.player();
    await this.call(MA_COMMANDS.stop, { queue_id: player.id });
  }

  async next(): Promise<void> {
    const player = await this.player();
    await this.call(MA_COMMANDS.next, { queue_id: player.id });
  }

  async previous(): Promise<void> {
    const player = await this.player();
    await this.call(MA_COMMANDS.previous, { queue_id: player.id });
  }

  async setVolume(percent: number): Promise<void> {
    const player = await this.player();
    await this.call(MA_COMMANDS.volumeSet, { player_id: player.id, volume_level: Math.round(Math.min(100, Math.max(0, percent))) });
  }

  async startStation(): Promise<NowPlaying> {
    const player = await this.player();
    const queue = record(await this.call(MA_COMMANDS.queue, { queue_id: player.id }));
    const current = record(queue?.current_item);
    const media = record(current?.media_item);
    const uri = string(media?.uri);
    if (media === null || uri === null) throw new StationSeedError("nothing");
    if (string(media.media_type) !== "track") throw new StationSeedError("notTrack");
    // Der Mix sucht erst ähnliche Titel (bei Apple Music über das Netz): darum die längere Wartezeit der Suche.
    await this.call(MA_COMMANDS.playMedia, { queue_id: player.id, media: `${MA_STATION_PREFIX}${uri}`, option: "replace" }, this.searchTimeoutMs);
    return { title: string(media.name) ?? string(current?.name) ?? "", artists: artistNames(media.artists), kind: "track" };
  }

  async setRepeat(mode: RepeatMode): Promise<void> {
    const player = await this.player();
    if ((await this.queue(player.id))?.dynamic === true) throw new QueueLockedError("repeat");
    await this.call(MA_COMMANDS.repeat, { queue_id: player.id, repeat_mode: mode });
  }

  async setShuffle(on: boolean): Promise<void> {
    const player = await this.player();
    if ((await this.queue(player.id))?.dynamic === true) throw new QueueLockedError("shuffle");
    await this.call(MA_COMMANDS.shuffle, { queue_id: player.id, shuffle_enabled: on });
  }

  async setEndless(on: boolean): Promise<void> {
    const player = await this.player();
    // Music Assistant nähme es an, aber ein Sender füllt sich selbst: Ein Schalter hätte dort keine Wirkung.
    if ((await this.queue(player.id))?.dynamic === true) throw new QueueLockedError("endless");
    await this.call(MA_COMMANDS.endless, { queue_id: player.id, autoplay_enabled: on });
  }

  async addFavorite(): Promise<FavoriteResult> {
    const player = await this.player();
    const queue = record(await this.call(MA_COMMANDS.queue, { queue_id: player.id }));
    const current = record(queue?.current_item);
    const media = record(current?.media_item);
    const uri = string(media?.uri);
    if (media === null || uri === null) throw new FavoriteError("nothing");
    if (string(media.media_type) !== "track") throw new FavoriteError("notTrack");
    const track: NowPlaying = { title: string(media.name) ?? string(current?.name) ?? "", artists: artistNames(media.artists), kind: "track" };
    if (media.favorite === true || this.favorites.has(uri)) return { track, already: true };
    // Legt das Lied auch in die Bibliothek und fragt dabei Apple Music: darum die längere Wartezeit der Suche.
    await this.call(MA_COMMANDS.favorite, { item: uri }, this.searchTimeoutMs);
    this.favorites.add(uri);
    if (this.favorites.size > REMEMBERED_FAVORITES) this.favorites.delete(this.favorites.values().next().value ?? uri);
    return { track, already: false };
  }

  async status(): Promise<PlayerStatus> {
    const player = await this.player();
    const queue = await this.queue(player.id);
    const state = queue !== null && queue.state !== "unknown" ? queue.state : player.state;
    const media = state === "idle" ? null : (player.media ?? queue?.current ?? null);
    // Sagt der Lautsprecher nicht, was es ist, weiß es die Warteschlange.
    const nowPlaying = media === null ? null : { ...media, kind: media.kind ?? queue?.current?.kind ?? null };
    // Ein Sender meldet „gemischt, keine Wiederholung“, lässt beides aber nicht ändern: darum unbekannt.
    const settable = queue !== null && !queue.dynamic;
    return {
      state,
      volume: player.volume,
      nowPlaying,
      repeat: settable ? queue.repeat : null,
      shuffle: settable ? queue.shuffle : null,
      endless: settable ? queue.endless : null,
      favorite: this.favoriteOf(state, queue),
    };
  }

  /** Favorit nur bei einem Lied aus der Warteschlange; was HeyPi selbst gemerkt hat, zählt mit. */
  private favoriteOf(state: PlaybackState, queue: Queue | null): boolean | null {
    if (state === "idle" || queue === null || queue.current?.kind !== "track") return null;
    return queue.currentFavorite || (queue.currentUri !== null && this.favorites.has(queue.currentUri));
  }

  /** Sucht den Lautsprecher bei jedem Befehl neu: Music Assistant kann ihn umbenennen oder neu anlegen. */
  private async player(): Promise<Player> {
    const players = list(await this.call(MA_COMMANDS.players, {}))
      .map((raw) => this.toPlayer(raw))
      .filter((player): player is Player => player !== null);
    const wanted = simplify(this.options.playerName);
    const found =
      players.find((player) => player.names.some((name) => simplify(name) === wanted)) ??
      players.find((player) => player.id === this.options.playerName);
    if (found === undefined) throw new PlayerNotFoundError(this.options.playerName, players.map((player) => player.name));
    return found;
  }

  private toPlayer(raw: unknown): Player | null {
    const player = record(raw);
    const id = string(player?.player_id);
    if (player === null || id === null) return null;
    const media = record(player.current_media);
    const title = string(media?.title);
    const artist = string(media?.artist);
    const names = [string(player.display_name), string(player.name)].filter((name): name is string => name !== null);
    return {
      id,
      name: names[0] ?? id,
      names,
      state: playbackState(player.playback_state ?? player.state),
      volume: number(player.volume_level),
      media: title === null ? null : { title, artists: artist === null ? [] : [artist], kind: mediaKind(media?.media_type) },
    };
  }

  private async queue(queueId: string): Promise<Queue | null> {
    const queue = record(await this.call(MA_COMMANDS.queue, { queue_id: queueId }));
    if (queue === null) return null;
    const current = record(queue.current_item);
    const title = string(current?.name);
    const mediaItem = record(current?.media_item);
    return {
      state: playbackState(queue.state),
      items: number(queue.items) ?? 0,
      current:
        title === null ? null : { title: string(mediaItem?.name) ?? title, artists: artistNames(mediaItem?.artists), kind: mediaKind(mediaItem?.media_type) },
      currentUri: string(mediaItem?.uri),
      currentFavorite: mediaItem?.favorite === true,
      repeat: repeatMode(queue.repeat_mode),
      shuffle: typeof queue.shuffle_enabled === "boolean" ? queue.shuffle_enabled : null,
      endless: typeof queue.autoplay_enabled === "boolean" ? queue.autoplay_enabled : null,
      dynamic: queue.is_dynamic === true,
    };
  }

  private async call(command: string, args: Json, timeoutMs = this.timeoutMs): Promise<unknown> {
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
    if (this.options.token !== null) headers.Authorization = `Bearer ${this.options.token}`;
    let response: Response;
    try {
      response = await this.fetch(`${this.url}/api`, {
        method: "POST",
        headers,
        body: JSON.stringify({ message_id: randomUUID(), command, args }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new MusicUnavailableError(`Music Assistant unter ${this.url} antwortet nicht (${describe(error)}).`, { cause: error });
    }
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      throw new MusicUnavailableError(`Music Assistant hat die Antwort auf ${command} abgebrochen (${describe(error)}).`, { cause: error });
    }
    let body: unknown;
    try {
      body = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    const json = record(body);
    if (response.status === 401 || response.status === 403) {
      throw new MusicAuthError(`Music Assistant lehnt den Zugang ab (${response.status}): ${string(json?.details) ?? text.slice(0, 200)}`);
    }
    if (response.status === 503 && /setup required/i.test(text)) {
      throw new MusicNotSetUpError("Music Assistant ist noch nicht eingerichtet (kein Konto angelegt).");
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new MusicUnavailableError(`Music Assistant ist nicht bereit (${response.status}): ${string(json?.details) ?? text.slice(0, 200)}`);
    }
    if (!response.ok || (json !== null && "error_code" in json && !("result" in json))) {
      const details = string(json?.details) ?? (text.slice(0, 200) || `HTTP ${response.status}`);
      throw new MusicCommandError(command, number(json?.error_code), details);
    }
    // Ältere Versionen verpacken das Ergebnis wie über den WebSocket.
    if (json !== null && "message_id" in json && "result" in json) return json.result;
    return body;
  }
}
