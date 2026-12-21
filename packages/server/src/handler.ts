import {
  ALL_MEDIA_KINDS,
  answers,
  defaultRanker,
  type Choice,
  type Command,
  type CountdownAction,
  type MediaKind,
  type PlayCommand,
  type Ranker,
} from "@heypi/core";
import { describeCountdown, type CountdownPort } from "./countdown";
import {
  FavoriteError,
  MusicAuthError,
  MusicNotSetUpError,
  MusicUnavailableError,
  PlayerNotFoundError,
  QueueLockedError,
  StationSeedError,
  type MusicItem,
  type MusicPort,
} from "./music/port";
import { PlayerVolume, VolumeUnavailableError, type VolumePort } from "./volume/port";

/** Antwort auf einen Befehl, so wie sie über `POST /api/befehl` hinausgeht. */
export interface CommandResult {
  readonly verstanden: boolean;
  readonly aktion: Command["kind"];
  /** Kurzer deutscher Satz zum Anzeigen und Vorlesen. */
  readonly antwort: string;
  /** Was gespielt wird (nur bei `play`). */
  readonly gespielt?: { readonly art: MediaKind; readonly name: string; readonly kuenstler: readonly string[] };
}

export interface HandlerDeps {
  readonly music: MusicPort;
  /** Wohin „lauter“, „leiser“ und „Lautstärke …“ gehen; ohne Angabe der Lautsprecher in Music Assistant. */
  readonly volume?: VolumePort;
  /** Music Assistant beim Abspielen auf 100 % stellen, weil die Lautstärke über den Pi läuft. */
  readonly fullMusicVolume?: boolean;
  readonly ranker?: Ranker;
  /** Der Countdown oben in HeyPi; ohne Angabe gibt es keinen. */
  readonly countdown?: CountdownPort;
  /** Zeitzone für „bis Montag, 4. Januar, 12:00 Uhr“; Standard Europe/Berlin. */
  readonly timeZone?: string;
  /** Uhr für den Countdown (Tests). */
  readonly now?: () => number;
  /** Meldet einen Fehler der Musikquelle (fürs Journal). */
  readonly onError?: (error: unknown, command: Command) => void;
}

/** „Wie lange noch?“, „Countdown aus“, „Countdown an“. Ausgeblendet bleibt der Countdown gespeichert. */
async function countdownCommand(action: CountdownAction, deps: HandlerDeps, command: Command): Promise<string> {
  const store = deps.countdown;
  const setting = store?.get() ?? null;
  if (store === undefined || setting === null) return action === "hide" ? answers.countdownHidden : answers.countdownNone;
  const now = deps.now?.() ?? Date.now();
  const zone = deps.timeZone ?? "Europe/Berlin";
  if (action === "ask") return describeCountdown(setting, now, zone);
  try {
    if (setting.an !== (action === "show")) await store.set({ ...setting, an: action === "show" });
  } catch (error) {
    deps.onError?.(error, command);
    return answers.countdownFailed;
  }
  return action === "show" ? answers.countdownShown(describeCountdown(setting, now, zone)) : answers.countdownHidden;
}

const VOLUME_STEP = 10;
/** Höchstens so viele Suchen je Befehl (z. B. „Bayern 3“, „Bayern drei“, „Radio Bayern 3“). */
const MAX_SEARCHES = 3;

/** Übersetzt einen Fehler der Musikquelle in einen Satz für Florian. */
export function errorAnswer(error: unknown): string {
  if (error instanceof FavoriteError) return error.reason === "nothing" ? answers.favoriteWithoutTrack : answers.favoriteFromRadio;
  if (error instanceof StationSeedError) return error.reason === "nothing" ? answers.stationWithoutTrack : answers.stationFromRadio;
  if (error instanceof QueueLockedError) return error.setting === "endless" ? answers.endlessStation : answers.queueLocked;
  if (error instanceof VolumeUnavailableError) return answers.volumeUnavailable;
  if (error instanceof PlayerNotFoundError) return answers.playerMissing(error.playerName);
  if (error instanceof MusicAuthError) return answers.musicUnauthorized;
  if (error instanceof MusicNotSetUpError) return answers.musicNotSetUp;
  if (error instanceof MusicUnavailableError) return answers.musicUnavailable;
  return answers.musicFailed;
}

function volumeStep(current: number | null, direction: 1 | -1): number {
  const level = current ?? 50;
  const target = direction > 0 ? Math.floor(level / VOLUME_STEP) * VOLUME_STEP + VOLUME_STEP : Math.ceil(level / VOLUME_STEP) * VOLUME_STEP - VOLUME_STEP;
  return Math.min(100, Math.max(0, target));
}

async function findBest(command: PlayCommand, music: MusicPort, ranker: Ranker): Promise<Choice<MusicItem> | null> {
  const kinds = command.mediaKind === null ? ALL_MEDIA_KINDS : [command.mediaKind];
  const found = new Map<string, MusicItem>();
  let choice: Choice<MusicItem> | null = null;
  for (const search of command.searches.slice(0, MAX_SEARCHES)) {
    for (const item of await music.search(search, kinds)) if (!found.has(item.uri)) found.set(item.uri, item);
    choice = ranker.choose(command, [...found.values()]);
    if (choice?.confident) break;
  }
  return choice;
}

/** Führt einen verstandenen Befehl aus und formuliert die Antwort. */
export async function executeCommand(command: Command, deps: HandlerDeps): Promise<CommandResult> {
  const { music } = deps;
  const volume = deps.volume ?? new PlayerVolume(music);
  const reply = (antwort: string, verstanden = true): CommandResult => ({ verstanden, aktion: command.kind, antwort });
  const isIdle = async () => (await music.status()).state === "idle";
  // Läuft die Lautstärke über den Pi, spielt Music Assistant immer mit 100 % (auch wenn jemand dort den Regler bewegt hat).
  // Neue Musik beendet „Lied wiederholen“: Es galt dem vorigen Lied, Music Assistant behielte es für die ganze Warteschlange.
  const settle = async (newMusic: boolean) => {
    if (deps.fullMusicVolume !== true && !newMusic) return;
    try {
      const status = await music.status();
      if (deps.fullMusicVolume === true && status.volume !== null && status.volume !== 100) await music.setVolume(100);
      if (newMusic && status.repeat === "one") await music.setRepeat("off");
    } catch (error) {
      deps.onError?.(error, command);
    }
  };
  try {
    switch (command.kind) {
      case "unknown":
        return reply(answers.unknown(command.text), false);
      case "help":
        return reply(answers.help);
      case "countdown":
        return reply(await countdownCommand(command.action, deps, command));
      case "play": {
        if (command.searches.length === 0) return reply(answers.askWhat(command.mediaKind));
        const choice = await findBest(command, music, deps.ranker ?? defaultRanker);
        if (choice === null) return reply(answers.notFound(command.query));
        await music.play(choice.item);
        await settle(true);
        const { kind, name, artists } = choice.item;
        return { ...reply(answers.played(choice.item)), gespielt: { art: kind, name, kuenstler: artists } };
      }
      case "resume": {
        if (!(await music.resume())) return reply(answers.nothingToResume);
        await settle(false);
        return reply(answers.resumed);
      }
      case "pause":
        if (await isIdle()) return reply(answers.nothingPlaying);
        await music.pause();
        return reply(answers.paused);
      case "stop":
        await music.stop();
        return reply(answers.stopped);
      case "next":
        if (await isIdle()) return reply(answers.nothingPlaying);
        await music.next();
        return reply(answers.next);
      case "previous":
        if (await isIdle()) return reply(answers.nothingPlaying);
        await music.previous();
        return reply(answers.previous);
      case "volumeUp":
      case "volumeDown": {
        const target = volumeStep(await volume.get(), command.kind === "volumeUp" ? 1 : -1);
        await volume.set(target);
        return reply(answers.volume(target));
      }
      case "volumeSet":
        await volume.set(command.percent);
        return reply(answers.volume(command.percent));
      case "nowPlaying": {
        const status = await music.status();
        return reply(answers.nowPlaying(status.state === "idle" ? null : status.nowPlaying));
      }
      case "station": {
        const seed = await music.startStation();
        await settle(false);
        return reply(answers.station(seed));
      }
      // „Lied wiederholen“ und „endlos weiterspielen“ schließen sich aus: Ein wiederholtes Lied endet nie.
      case "repeat":
        await music.setRepeat(command.on ? "one" : "off");
        if (command.on) await music.setEndless(false);
        return reply(answers.repeat(command.on));
      case "endless":
        await music.setEndless(command.on);
        if (command.on) await music.setRepeat("off");
        return reply(answers.endless(command.on));
      case "shuffle":
        await music.setShuffle(command.on);
        return reply(answers.shuffle(command.on));
      case "favorite": {
        const { track, already } = await music.addFavorite();
        return reply(answers.favorite(track, already));
      }
    }
  } catch (error) {
    // Kein Lied als Grundlage oder ein Sender, der selbst mischt, ist kein Fehler der Musikquelle – nur eine Antwort.
    if (!(error instanceof StationSeedError) && !(error instanceof QueueLockedError) && !(error instanceof FavoriteError)) deps.onError?.(error, command);
    return reply(errorAnswer(error));
  }
}
