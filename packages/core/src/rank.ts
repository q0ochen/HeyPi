import type { MediaKind, PlayCommand } from "./commands";
import { normalizeGerman } from "./text/normalize";
import { PhoneticTextSimilarity, type TextSimilarity } from "./text/similarity";

/** Ein Suchtreffer, so weit er für die Bewertung zählt. */
export interface RankableItem {
  readonly kind: MediaKind;
  readonly name: string;
  readonly artists: readonly string[];
}

export interface Ranked<T> {
  readonly item: T;
  readonly score: number;
}

export interface Choice<T> {
  readonly item: T;
  readonly score: number;
  /** `true`, wenn der Treffer gut zum Gesagten passt; sonst ist er nur der beste von schwachen. */
  readonly confident: boolean;
}

/** Ab diesem Wert gilt ein Treffer als sicher. */
export const CONFIDENT_SCORE = 0.82;
/** Bei Gleichstand ohne gewünschte Art: Künstler vor Playlist vor Album vor Titel vor Sender. */
const KIND_BONUS: Readonly<Record<MediaKind, number>> = { artist: 0.004, playlist: 0.003, album: 0.002, track: 0.001, radio: 0 };
/** Name und Künstler zusammengesetzt zählen etwas weniger als der Name allein. */
const COMBINED_PENALTY = 0.02;
const TITLE_WEIGHT = 0.6;
const ARTIST_WEIGHT = 0.4;

const defaultSimilarity: TextSimilarity = new PhoneticTextSimilarity();

function compact(text: string): string {
  return normalizeGerman(text).replace(/ /g, "");
}

/** Name ohne Zusätze wie „(Remastered 2011)“ oder „ - Live“. */
export function baseName(name: string): string {
  const withoutBrackets = name.replace(/\s*[([][^)\]]*[)\]]/g, "").trim();
  const beforeDash = withoutBrackets.split(" - ")[0].trim();
  return beforeDash.length > 0 ? beforeDash : name;
}

const LEADING_ARTICLE = /^(der|die|das|the)\s+(?=\S)/i;

/** Die Namensformen, mit denen verglichen wird: wie gefunden, ohne Zusätze, ohne Artikel vorne. */
function nameForms(name: string): string[] {
  const base = baseName(name);
  return [...new Set([name, base, base.replace(LEADING_ARTICLE, "")])];
}

/** Bewertet Treffer von Music Assistant danach, wie gut sie zum Gesagten passen. */
export class Ranker {
  constructor(private readonly similarity: TextSimilarity = defaultSimilarity) {}

  private sim(a: string, b: string): number {
    const left = compact(a);
    const right = compact(b);
    if (left.length === 0 || right.length === 0) return 0;
    return this.similarity.similarity(left, right);
  }

  score(command: PlayCommand, item: RankableItem): number {
    const names = nameForms(item.name);
    let best = 0;
    for (const reading of command.readings) {
      for (const name of names) {
        if (reading.artist !== null) {
          if (item.kind === "artist" || item.artists.length === 0) continue;
          const artist = reading.artist;
          const titleScore = this.sim(reading.title, name);
          const artistScore = Math.max(...item.artists.flatMap(nameForms).map((candidate) => this.sim(artist, candidate)));
          best = Math.max(best, TITLE_WEIGHT * titleScore + ARTIST_WEIGHT * artistScore);
        } else {
          best = Math.max(best, this.sim(reading.title, name));
          for (const artist of item.artists.slice(0, 1)) {
            best = Math.max(best, this.sim(reading.title, `${name} ${artist}`) - COMBINED_PENALTY);
            best = Math.max(best, this.sim(reading.title, `${artist} ${name}`) - COMBINED_PENALTY);
          }
        }
      }
    }
    return best + (command.mediaKind === null ? KIND_BONUS[item.kind] : 0);
  }

  /** Alle Treffer, der beste zuerst; bei Gleichstand bleibt die Reihenfolge der Suche. */
  rank<T extends RankableItem>(command: PlayCommand, items: readonly T[]): Ranked<T>[] {
    return items.map((item) => ({ item, score: this.score(command, item) })).sort((a, b) => b.score - a.score);
  }

  choose<T extends RankableItem>(command: PlayCommand, items: readonly T[]): Choice<T> | null {
    const best = this.rank(command, items)[0];
    if (best === undefined) return null;
    return { item: best.item, score: best.score, confident: best.score >= CONFIDENT_SCORE };
  }
}

export const defaultRanker = new Ranker();
