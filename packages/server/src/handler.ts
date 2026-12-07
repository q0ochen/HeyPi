import { ALL_MEDIA_KINDS, answers, defaultRanker, type Choice, type Command, type MediaKind, type PlayCommand, type Ranker } from "@heypi/core";
import { MusicAuthError, MusicNotSetUpError, MusicUnavailableError, PlayerNotFoundError, type MusicItem, type MusicPort } from "./music/port";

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
  readonly ranker?: Ranker;
  /** Meldet einen Fehler der Musikquelle (fürs Journal). */
  readonly onError?: (error: unknown, command: Command) => void;
}

const VOLUME_STEP = 10;
/** Höchstens so viele Suchen je Befehl (z. B. „Bayern 3“, „Bayern drei“, „Radio Bayern 3“). */
const MAX_SEARCHES = 3;

/** Übersetzt einen Fehler der Musikquelle in einen Satz für Florian. */
export function errorAnswer(error: unknown): string {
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
  const reply = (antwort: string, verstanden = true): CommandResult => ({ verstanden, aktion: command.kind, antwort });
  const isIdle = async () => (await music.status()).state === "idle";
  try {
    switch (command.kind) {
      case "unknown":
        return reply(answers.unknown(command.text), false);
      case "help":
        return reply(answers.help);
      case "play": {
        if (command.searches.length === 0) return reply(answers.askWhat(command.mediaKind));
        const choice = await findBest(command, music, deps.ranker ?? defaultRanker);
        if (choice === null) return reply(answers.notFound(command.query));
        await music.play(choice.item);
        const { kind, name, artists } = choice.item;
        return { ...reply(answers.played(choice.item)), gespielt: { art: kind, name, kuenstler: artists } };
      }
      case "resume":
        return reply((await music.resume()) ? answers.resumed : answers.nothingToResume);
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
        const target = volumeStep((await music.status()).volume, command.kind === "volumeUp" ? 1 : -1);
        await music.setVolume(target);
        return reply(answers.volume(target));
      }
      case "volumeSet":
        await music.setVolume(command.percent);
        return reply(answers.volume(command.percent));
      case "nowPlaying": {
        const status = await music.status();
        return reply(answers.nowPlaying(status.state === "idle" ? null : status.nowPlaying));
      }
    }
  } catch (error) {
    deps.onError?.(error, command);
    return reply(errorAnswer(error));
  }
}
