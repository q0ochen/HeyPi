import type { Command, MediaKind, PlayCommand, Reading } from "./commands";
import { normalizeGerman } from "./text/normalize";
import { findNumber, parseNumberWord } from "./text/numbers";

/** Ein Wort, wie es erkannt wurde (`raw`), und vereinheitlicht ohne Leerzeichen (`norm`). */
interface Word {
  readonly raw: string;
  readonly norm: string;
}

const EDGE_PUNCTUATION = /^[\s"'„“”‚‘’«»()[\]{}.,;:!?¿¡…–—-]+|[\s"'„“”‚‘’«»()[\]{}.,;:!?¿¡…–—-]+$/gu;

const GREETINGS = new Set(["hey", "hei", "hai", "hi", "hallo", "ok", "okay", "he", "ey", "eh"]);
const WAKE_NAMES = new Set(["pi", "pie", "py", "pei", "bi", "p", "pih", "peh"]);
const JOINED_WAKE = new Set(["heypi", "heipi", "haipi", "hipi", "hallopi", "okpi", "heypie", "heipie", "heypei", "heybi", "hp", "hpi"]);

const LEADING_FILLERS = new Set(["bitte", "mal", "doch", "jetzt", "einfach", "so", "na", "also", "und", "dann", "nun", "eben", "kurz"]);
const TRAILING_FILLERS = new Set(["bitte", "mal", "doch", "jetzt", "danke", "einfach", "gerade", "schnell", "kurz"]);

const PLAY_VERBS = new Set(["spiel", "spiele", "spielt", "spielen", "spielst", "abspielen", "play"]);
const AFTER_VERB_FILLERS = new Set(["mal", "bitte", "uns", "mir", "doch", "jetzt", "einfach", "eben", "kurz"]);
const PLAY_TRAILERS = new Set(["ab", "an", "auf", "vor", "bitte", "mal", "laut", "danke"]);
/** Unbestimmtes am Anfang: „spiel etwas Jazz“, „spiel ein bisschen Queen“. */
const VAGUE_START = new Set(["etwas", "irgendwas", "irgendetwas", "bisschen", "wenig"]);
const MODALS = new Set(["kannst", "koenntest", "wuerdest", "magst", "willst"]);
const WISH_VERBS = new Set(["will", "moechte", "moecht", "wuerde", "haette", "mag", "wuerd"]);
const END_PLAY_VERBS = new Set(["spielen", "abspielen", "auflegen", "anspielen"]);

/** „ein bisschen lauter“ ist keine Eins. */
const INDEFINITE = new Set(["ein", "eine", "einen", "einem", "einer"]);
const ARTICLES = new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einen"]);
/** Wörter vor „von“, die „Musik von …“ meinen. */
const ARTIST_INTRO = new Set([
  "musik", "lieder", "songs", "song", "titel", "sachen", "was", "etwas", "zeug", "mehr", "hits", "stuecke",
  "die", "den", "ein", "paar", "alle", "beste", "besten", "neue", "neuen", "neueste", "neuesten", "aktuelle",
  "alte", "alten", "bekannteste", "bekanntesten", "lieblingslieder", "irgendwas", "irgendetwas", "noch",
]);
const MUSIC_ONLY = new Set(["", "musik", "die musik", "etwas musik", "was", "etwas", "irgendwas", "irgendetwas", "musik ab", "weiter", "los"]);

/** „Sender aus diesem Lied“, „erstelle einen Sender“, „spiel was Ähnliches“: ein Sender aus dem laufenden Titel. */
const STATION_NOUNS = new Set(["sender", "radio", "radiosender", "station", "mix"]);
const STATION_VERBS = new Set([
  "erstell", "erstelle", "erstellen", "erstellst", "mach", "mache", "machen", "machst", "starte", "starten", "start",
  "erzeug", "erzeuge", "erzeugen", "bau", "baue", "bauen", "generiere", "generieren", "anlegen",
]);
/** Was nach dem Sender auf den laufenden Titel zeigt: „aus diesem Lied“, „zu dem Song“. */
const STATION_LINKS = new Set(["aus", "zu", "zum", "von", "vom", "mit", "nach", "basierend", "auf", "fuer"]);
const TRACK_NOUNS = new Set(["lied", "liedes", "song", "songs", "titel", "titels", "stueck", "stuecks", "track"]);
const STATION_TAIL = new Set(["daraus", "draus", "davon", "dazu", "hieraus", "hiervon"]);
/** Neben „ähnlich…“ erlaubt: „spiel was Ähnliches“, „ähnliche Musik“, „spiel mir mehr Ähnliches“. */
const SIMILAR_FRAME = new Set([
  "spiel", "spiele", "was", "etwas", "mehr", "noch", "musik", "lieder", "songs", "titel", "sachen", "zeug", "mir", "uns", "so",
  "dazu", "davon",
]);

/** Ein Sender aus dem laufenden Titel? Ein Sender mit Namen („Radio Bayern 3“) ist es nicht. */
function isStation(t: readonly string[]): boolean {
  if (t.some((word) => word.startsWith("aehnlich"))) return t.every((word) => word.startsWith("aehnlich") || SIMILAR_FRAME.has(word));
  const at = t.findIndex((word) => STATION_NOUNS.has(word));
  if (at < 0) return false;
  const after = t.slice(at + 1);
  if (after.length > 0 && STATION_LINKS.has(after[0]) && after.some((word) => TRACK_NOUNS.has(word))) return true;
  return t.some((word) => STATION_VERBS.has(word)) && after.every((word) => STATION_VERBS.has(word) || STATION_TAIL.has(word));
}

/** Schalter in „Wiederholung an“, „schalte die Zufallswiedergabe ein“. */
const SWITCH_ON = new Set(["an", "ein", "einschalten", "anschalten", "anmachen", "aktivieren", "aktiviere", "starten", "starte"]);
/** „… aus“, „nicht mehr …“, „keine …“: ausschalten. */
const SWITCH_OFF = new Set([
  "aus", "ausschalten", "abschalten", "ausmachen", "deaktivieren", "deaktiviere", "beenden", "beende", "stoppen", "stoppe", "stopp",
  "stop", "aufhoeren", "weg", "nicht", "kein", "keine", "keinen", "ohne",
]);
/** Was um einen Schalter herum stehen darf: „schalte die … ein“, „hör auf zu …“, „kannst du … “. */
const SWITCH_FRAME = new Set([
  "schalte", "schalt", "schalten", "mach", "mache", "machen", "stell", "stelle", "stellen", "setz", "setze", "kannst", "du", "bitte", "mal",
  "mehr", "wieder", "jetzt", "doch", "der", "die", "das", "den", "dem", "modus", "hoer", "hoere", "auf", "zu", "ab",
]);
/** „Lied wiederholen“, „Dauerschleife“, „Repeat“. */
const REPEAT_WORDS = new Set([
  "wiederholen", "wiederhole", "wiederhol", "wiederholung", "wiederholungs", "wiederholungsmodus", "dauerschleife", "endlosschleife",
  "schleife", "repeat", "loop",
]);
const REPEAT_FRAME = new Set([
  "lied", "song", "titel", "stueck", "track", "dieses", "diesen", "dieser", "aktuelle", "aktuellen", "es", "in", "immer", "lass", "lasse",
  "laufen", "spielen",
  // „Endlos Schleife“: So trennt die Spracherkennung „Endlosschleife“ manchmal.
  "endlos",
]);
/** „Endlos weiterspielen“, „unendliche Wiedergabe“, „Autoplay“: Nach dem letzten Lied geht es weiter. */
const ENDLESS_WORDS = new Set([
  "endlos", "endloswiedergabe", "endlosmodus", "endlosmusik", "unendlich", "unendliche", "unendlichen", "unendlicher", "autoplay",
]);
const ENDLESS_FRAME = new Set(["weiterspielen", "weiter", "spielen", "wiedergabe", "modus", "musik", "laufen", "lass", "lasse", "es"]);
/** „Don't stop the music“ wie in Music Assistant (normalisiert „don t stop the music“). */
const DONT_STOP = /^(?:don t|dont|do not) stop(?: the)? music(?: (an|ein|aus))?$/;
/** „Zufallswiedergabe“, „mischen“, „Shuffle“. */
const SHUFFLE_WORDS = new Set([
  "zufallswiedergabe", "zufallsmodus", "zufallsreihenfolge", "zufalls", "zufall", "zufaellig", "zufaellige", "zufaelliger",
  "zufaelligen", "shuffle", "shuffel", "mischen", "misch", "mische", "gemischt", "durchmischen", "durchmischt", "durcheinander",
]);
/** Nach „spiel“ nur diese: „spiel zufällig“ mischt, „spiel Shuffle“ sucht ein Lied. */
const SHUFFLE_ADVERBS = new Set(["zufaellig", "zufaellige", "zufaelliger", "zufaelligen", "gemischt", "durcheinander", "durchmischt"]);
/** „in der normalen Reihenfolge“: Zufallswiedergabe aus. */
const ORDER_WORDS = new Set([
  "normale", "normaler", "normalen", "richtige", "richtiger", "richtigen", "urspruengliche", "urspruenglicher", "urspruenglichen",
  "originale", "originalen", "gewohnten",
]);
const SHUFFLE_FRAME = new Set([
  "wiedergabe", "abspielen", "spielen", "in", "im", "mit", "reihenfolge", "reihe", "nach", "lieder", "songs", "titel", "stuecke",
  "playlist", "wiedergabeliste", "album", "warteschlange", "alles", "alle", "es", "sie", "durch", ...ORDER_WORDS,
]);

type QueueModeCommand = Extract<Command, { kind: "repeat" | "shuffle" | "endless" }>;

// Favorit: „Lied als Favorit merken“, „zu meinen Favoriten hinzufügen“, „das Lied gefällt mir“, „merk dir das Lied“.
// Nur Sätze ohne Spiel-Verb: „spiel meine Favoriten“ bleibt ein Musikwunsch.
const FAVORITE_WORDS = new Set(["favorit", "favoriten", "favorite", "favorites", "lieblingslied", "lieblingslieder", "lieblingssong", "lieblingssongs"]);
const FAVORITE_FRAME = new Set([
  "als", "zu", "zum", "zur", "in", "ist", "den", "die", "das", "dem", "der", "meinen", "meine", "meinem", "meiner", "mein", "ein", "einen", "neuer", "neues",
  "hinzufuegen", "hinzu", "fuege", "fueg", "markieren", "markiere", "markier", "merken", "merke", "merk", "speichern", "speichere", "speicher",
  "machen", "mach", "mache", "setzen", "setze", "setz", "nehmen", "nimm", "aufnehmen", "packen", "pack", "packe", "add", "to",
  "lied", "song", "titel", "stueck", "track", "dieses", "diesen", "dies", "es", "aktuelle", "aktuellen", "laufende", "laufenden", "hier", "dir", "mir",
]);
const LIKE = [
  /^(?:(?:das|dieses|der|dieser|den|diesen) (?:lied|song|titel|stueck) |das )?gefaellt mir(?: gut| sehr| sehr gut| richtig gut| total)?$/,
  /^(?:(?:das|dieses) (?:lied|song|titel|stueck) |das )?mag ich(?: sehr)?$/,
  /^ich mag (?:das|dieses|den|diesen) (?:lied|song|titel|stueck)(?: sehr)?$/,
  /^merke? (?:dir )?(?:das|dieses|den|diesen) (?:lied|song|titel|stueck)$/,
  /^(?:like|daumen hoch|stern|sternchen)$/,
];

function isFavorite(t: readonly string[]): boolean {
  // „Ist das ein Favorit?“ fragt nur.
  if (t[0] === "ist") return false;
  if (t.some((word) => FAVORITE_WORDS.has(word)) && t.every((word) => FAVORITE_WORDS.has(word) || FAVORITE_FRAME.has(word))) return true;
  const joined = t.join(" ");
  return LIKE.some((pattern) => pattern.test(joined));
}

// Countdown oben in HeyPi: „Wie lange noch?“, „Countdown aus“, „zeig den Countdown“, „blende den Timer ein“.
/** „Countdown“ und „Timer“; die Spracherkennung schreibt auch „Count down“ (wird vorher zusammengezogen). */
const COUNTDOWN_WORDS = new Set(["countdown", "countdowns", "timer", "countdowntimer", "restzeit"]);
const SHOW_WORDS = new Set([...SWITCH_ON, "einblenden", "einblende", "zeig", "zeige", "zeigen", "anzeigen", "sichtbar"]);
const HIDE_WORDS = new Set([...SWITCH_OFF, "ausblenden", "ausblende", "verstecken", "verstecke", "versteck", "verbergen", "unsichtbar"]);
const COUNTDOWN_FRAME = new Set([
  ...SWITCH_FRAME, "blende", "blend", "blenden", "mir", "uns", "oben", "mein", "meine", "meinen", "unser", "unseren",
  "wie", "lange", "noch", "steht", "sagt", "zeigt", "viel", "viele", "zeit", "uebrig", "dauert", "laeuft", "es", "ist", "bis", "zum", "ende", "was",
]);
/** „Wie lange läuft das Lied noch?“ fragt nach der Musik, nicht nach dem Countdown. */
const MUSIC_NOUNS = new Set([...TRACK_NOUNS, "musik", "album", "playlist", "sender", "radio", "warteschlange"]);
const HOW_MUCH_UNITS = new Set(["zeit", "stunden", "stunde", "tage", "tag", "minuten", "sekunden"]);

/** „Wie lange noch?“, „Wie viele Stunden noch?“, „Wie viel Zeit ist noch?“ – auch ohne das Wort Countdown. */
function asksHowLong(t: readonly string[]): boolean {
  if (!t.includes("noch") || t.some((word) => MUSIC_NOUNS.has(word))) return false;
  if (t[0] === "wie" && t.includes("lange")) return true;
  const howMuch = t[0] === "wieviel" || t[0] === "wieviele" || (t[0] === "wie" && (t[1] === "viel" || t[1] === "viele"));
  return howMuch && t.some((word) => HOW_MUCH_UNITS.has(word));
}

function countdownCommand(words: readonly string[]): Command | null {
  const t = words.join(" ").replace(/\bcount down\b/g, "countdown").split(" ");
  if (t.some((word) => COUNTDOWN_WORDS.has(word))) {
    const fits = t.every((word) => COUNTDOWN_WORDS.has(word) || COUNTDOWN_FRAME.has(word) || SHOW_WORDS.has(word) || HIDE_WORDS.has(word));
    if (!fits) return null;
    // „nicht mehr anzeigen“: Ausblenden geht vor.
    if (t.some((word) => HIDE_WORDS.has(word))) return { kind: "countdown", action: "hide" };
    if (t.some((word) => SHOW_WORDS.has(word))) return { kind: "countdown", action: "show" };
    return { kind: "countdown", action: "ask" };
  }
  return asksHowLong(t) ? { kind: "countdown", action: "ask" } : null;
}

/**
 * Wiederholen, endlos weiterspielen oder Zufallswiedergabe? „Lied wiederholen“, „Wiederholung aus“, „Endlos weiterspielen“,
 * „Zufallswiedergabe an“, „der Reihe nach“. Steht nichts anderes im Satz, ist es ein Schalter; „spiel Endlosschleife“,
 * „spiel Endlos“ und „spiel Shuffle“ suchen dagegen ein Lied.
 */
function queueMode(t: readonly string[]): QueueModeCommand | null {
  if (t.length === 0) return null;
  const has = (word: string) => t.includes(word);
  const hasAny = (words: ReadonlySet<string>) => t.some((word) => words.has(word));
  const playFirst = PLAY_VERBS.has(t[0]);
  const rest = playFirst ? t.slice(1) : t;
  const fits = (...frames: readonly ReadonlySet<string>[]) =>
    rest.every((word) => SWITCH_FRAME.has(word) || SWITCH_ON.has(word) || SWITCH_OFF.has(word) || frames.some((frame) => frame.has(word)));
  const off =
    hasAny(SWITCH_OFF) ||
    ((has("hoer") || has("hoere")) && has("auf")) ||
    (has("ab") && ["stell", "stelle", "schalt", "schalte"].some(has));

  const again = has("immer") && has("wieder");
  if ((hasAny(REPEAT_WORDS) || again) && fits(REPEAT_WORDS, REPEAT_FRAME)) {
    // „spiel das Lied in Dauerschleife“ wiederholt; „spiel Endlosschleife“ sucht ein Lied dieses Namens.
    if (!playFirst || has("in") || has("auf") || again) return { kind: "repeat", on: !off };
  }

  const dontStop = DONT_STOP.exec(t.join(" "));
  if (dontStop !== null) return { kind: "endless", on: dontStop[1] !== "aus" };
  if (hasAny(ENDLESS_WORDS) && fits(ENDLESS_WORDS, ENDLESS_FRAME)) {
    // „spiel endlos weiter“ schaltet; „spiel Endlos“ sucht ein Lied dieses Namens.
    if (!playFirst || has("weiter") || has("weiterspielen")) return { kind: "endless", on: !off };
  }

  const inOrder = (has("reihe") && has("nach")) || (has("reihenfolge") && hasAny(ORDER_WORDS));
  const shuffled = hasAny(SHUFFLE_WORDS);
  if ((shuffled || inOrder) && fits(SHUFFLE_WORDS, SHUFFLE_FRAME)) {
    if (!playFirst || inOrder || hasAny(SHUFFLE_ADVERBS)) return { kind: "shuffle", on: shuffled && !inOrder && !off };
  }
  return null;
}

const RESUME: Command = { kind: "resume" };
const NEXT: Command = { kind: "next" };
const PREVIOUS: Command = { kind: "previous" };

/** Was nach „spiel …“ keine Musik meint, sondern eine Steuerung. */
const PLAY_CONTROL: ReadonlyMap<string, Command> = new Map<string, Command>([
  ...[...MUSIC_ONLY].map((key): [string, Command] => [key, RESUME]),
  ...["das naechste lied", "naechstes lied", "den naechsten song", "das naechste", "naechstes", "den naechsten",
    "den naechsten titel", "naechsten titel", "ein anderes lied", "was anderes", "etwas anderes", "das naechste stueck"]
    .map((key): [string, Command] => [key, NEXT]),
  ...["das vorherige lied", "das letzte lied", "vorheriges lied", "das vorige lied", "nochmal", "noch mal",
    "das lied nochmal", "das nochmal"].map((key): [string, Command] => [key, PREVIOUS]),
  ["lauter", { kind: "volumeUp" }],
  ["leiser", { kind: "volumeDown" }],
]);

interface KindIntro {
  readonly words: readonly string[];
  readonly kind: MediaKind;
}

/** Einleitungen für eine bestimmte Art, längste zuerst. */
const KIND_INTROS: readonly KindIntro[] = [
  ...[["meine", "playlist"], ["die", "playlist"], ["meine", "wiedergabeliste"], ["die", "wiedergabeliste"], ["playlist"], ["wiedergabeliste"]]
    .map((words) => ({ words, kind: "playlist" as const })),
  ...[["das", "album"], ["die", "platte"], ["die", "cd"], ["album"], ["platte"], ["cd"]].map((words) => ({ words, kind: "album" as const })),
  ...[["den", "radiosender"], ["den", "sender"], ["das", "radio"], ["radiosender"], ["internetradio"], ["radio"], ["sender"]]
    .map((words) => ({ words, kind: "radio" as const })),
  ...[["das", "lied"], ["den", "song"], ["den", "titel"], ["das", "stueck"], ["lied"], ["song"], ["titel"], ["stueck"]]
    .map((words) => ({ words, kind: "track" as const })),
];

/** Zerlegt Text in Wörter; Satzzeichen am Rand fallen weg. */
function toWords(text: string): Word[] {
  const words: Word[] = [];
  for (const piece of text.split(/\s+/)) {
    const raw = piece.replace(EDGE_PUNCTUATION, "");
    if (raw.length === 0) continue;
    const norm = normalizeGerman(raw).replace(/ /g, "");
    if (norm.length === 0) continue;
    words.push({ raw, norm });
  }
  return words;
}

/** Entfernt „Hey Pi“, „Hallo Pi“, „Pi“ am Anfang. */
function stripWakeWord(words: readonly Word[]): Word[] {
  if (words.length > 0 && JOINED_WAKE.has(words[0].norm)) return words.slice(1);
  let index = 0;
  while (index < words.length && GREETINGS.has(words[index].norm)) index++;
  if (index < words.length && WAKE_NAMES.has(words[index].norm) && (index > 0 || words.length > 1)) return words.slice(index + 1);
  return words.slice(index);
}

function trimFillers(words: readonly Word[], leading: ReadonlySet<string>, trailing: ReadonlySet<string>): Word[] {
  let start = 0;
  let end = words.length;
  while (start < end && leading.has(words[start].norm)) start++;
  while (end > start && trailing.has(words[end - 1].norm)) end--;
  return words.slice(start, end);
}

function norms(words: readonly Word[]): string[] {
  return words.map((word) => word.norm);
}

function rawText(words: readonly Word[]): string {
  return words.map((word) => word.raw).join(" ");
}

function startsWith(words: readonly Word[], prefix: readonly string[]): boolean {
  return prefix.length <= words.length && prefix.every((norm, index) => words[index].norm === norm);
}

/** Lesarten für „Titel von Künstler“: ungeteilt und an jedem „von“ geteilt. */
function readingsOf(words: readonly Word[]): Reading[] {
  const readings: Reading[] = [{ title: rawText(words), artist: null }];
  words.forEach((word, index) => {
    if (word.norm !== "von" || index === 0 || index === words.length - 1) return;
    let artistWords = words.slice(index + 1);
    while (artistWords.length > 1 && ARTICLES.has(artistWords[0].norm)) artistWords = artistWords.slice(1);
    readings.push({ title: rawText(words.slice(0, index)), artist: rawText(artistWords) });
  });
  return readings;
}

/** „Bayern drei“ → „Bayern 3“: Sender und Titel schreiben Zahlen meist als Ziffern. Artikel („ein“, „eine“) bleiben. */
function withDigits(words: readonly Word[]): Word[] {
  return words.map((word) => {
    if (INDEFINITE.has(word.norm) || /^\d+$/.test(word.norm)) return word;
    const value = parseNumberWord(word.norm);
    return value === null ? word : { raw: String(value), norm: String(value) };
  });
}

/** „Yesterday von den Beatles“ → „Yesterday Beatles“: so findet die Suche Titel und Künstler zusammen. */
function withoutVon(words: readonly Word[]): Word[] {
  return words.filter((word, index) => word.norm !== "von" && !(ARTICLES.has(word.norm) && words[index - 1]?.norm === "von"));
}

const HAS_LETTER = /\p{L}/u;

function play(mediaKind: MediaKind | null, words: readonly Word[]): PlayCommand {
  const query = rawText(words);
  const digits = rawText(withDigits(words));
  const readings = readingsOf(words);
  if (digits !== query) readings.push({ title: digits, artist: null });
  // Reihenfolge = Reihenfolge der Suche; nach einem sicheren Treffer wird nicht weitergesucht.
  let searches: string[];
  if (mediaKind === "radio") {
    // „Radio Bamberg“ und „Radio Eins“ heißen wirklich so; eine nackte Zahl findet nichts Brauchbares.
    const named = query.length > 0 ? [`Radio ${digits}`, `Radio ${query}`] : [];
    searches = [HAS_LETTER.test(digits) ? digits : "", query, ...named];
    readings.push(...[...new Set(named)].map((title) => ({ title, artist: null })));
  } else {
    // „Hallelujah von Leonard Cohen“: die Dienste finden „Hallelujah Leonard Cohen“ am besten, die eigene
    // Bibliothek nur den Titel allein; die Bewertung prüft danach, ob der Künstler passt.
    const von = words.findIndex((word, index) => word.norm === "von" && index > 0 && index < words.length - 1);
    searches = von > 0 ? [rawText(withoutVon(words)), rawText(words.slice(0, von)), query, digits] : [query, digits];
  }
  return { kind: "play", mediaKind, query, searches: [...new Set(searches)].filter((text) => text.length > 0), readings };
}

/** Wertet aus, was nach „spiel“ kommt. */
function parsePlayRest(input: readonly Word[]): Command {
  const words = trimFillers(input, AFTER_VERB_FILLERS, PLAY_TRAILERS);
  const control = PLAY_CONTROL.get(norms(words).join(" "));
  if (control !== undefined) return control;
  let start = 0;
  while (
    start < words.length &&
    (VAGUE_START.has(words[start].norm) || (words[start].norm === "ein" && VAGUE_START.has(words[start + 1]?.norm ?? "")))
  ) {
    start++;
  }
  if (start > 0) return start === words.length ? RESUME : parsePlayRest(words.slice(start));

  // „Musik von …“, „was von …“, „von …“: ein Künstler.
  const von = words.findIndex((word) => word.norm === "von");
  if (von >= 0 && von < words.length - 1 && words.slice(0, von).every((word) => ARTIST_INTRO.has(word.norm))) {
    const spoken = words.slice(von + 1);
    let artist = spoken;
    while (artist.length > 1 && ARTICLES.has(artist[0].norm)) artist = artist.slice(1);
    // „von den Toten Hosen“: gesucht wird „Toten Hosen“, bewertet wird auch mit Artikel.
    const names = [...new Set([rawText(artist), rawText(spoken)])];
    return {
      kind: "play",
      mediaKind: "artist",
      query: names[0],
      searches: names,
      readings: names.map((title) => ({ title, artist: null })),
    };
  }

  for (const intro of KIND_INTROS) {
    if (!startsWith(words, intro.words)) continue;
    const rest = words.slice(intro.words.length);
    return play(intro.kind, rest);
  }
  return play(null, words);
}

function isNowPlaying(t: readonly string[]): boolean {
  const has = (word: string) => t.includes(word);
  const hasAny = (...words: string[]) => words.some(has);
  if (has("was") && hasAny("laeuft", "spielt", "spielst", "hoere", "hoeren", "ist", "fuer") && !has("kannst")) return true;
  if (hasAny("welches", "welcher", "welche") && hasAny("lied", "song", "titel", "stueck", "sender", "album")) return true;
  if (has("wer") && hasAny("singt", "ist", "spielt", "interpret")) return true;
  return has("wie") && has("heisst");
}

/** Steuerbefehle ohne „spiel“ am Anfang. */
function controlCommand(t: readonly string[]): Command | null {
  const has = (word: string) => t.includes(word);
  const hasAny = (...words: string[]) => words.some(has);
  if (t.length === 0) return null;
  if (hasAny("hilfe", "hilf") || (has("was") && has("kannst") && has("du"))) return { kind: "help" };
  if (isNowPlaying(t)) return { kind: "nowPlaying" };
  if (hasAny("lautstaerke", "volume", "prozent")) {
    const percent = findNumber(t.filter((word) => !INDEFINITE.has(word)));
    if (percent !== null) return { kind: "volumeSet", percent };
    if (hasAny("hoch", "rauf", "hoeher", "lauter", "erhoehen", "mehr")) return { kind: "volumeUp" };
    if (hasAny("runter", "niedriger", "leiser", "senken", "weniger")) return { kind: "volumeDown" };
  }
  if (has("lauter")) return { kind: "volumeUp" };
  if (has("leiser")) return { kind: "volumeDown" };
  if (hasAny("naechstes", "naechster", "naechste", "naechsten", "ueberspringen", "ueberspring", "ueberspringe", "skip")) return NEXT;
  if (hasAny("vorheriges", "vorheriger", "vorherige", "vorherigen", "voriges", "vorige", "vorigen", "zurueck")) return PREVIOUS;
  if (t.length <= 3 && hasAny("nochmal")) return PREVIOUS;
  if (hasAny("pause", "pausiere", "pausieren", "pausier", "anhalten", "stumm", "stummschalten")) return { kind: "pause" };
  if (t.length === 1 && hasAny("halt", "moment", "warte")) return { kind: "pause" };
  if (t[0] === "halt" && t[t.length - 1] === "an") return { kind: "pause" };
  if (hasAny("stopp", "stop", "stoppe", "stoppen", "aufhoeren", "schluss", "ruhe", "beenden", "beende")) return { kind: "stop" };
  if ((has("hoer") && has("auf")) || (has("aus") && t.length <= 4)) return { kind: "stop" };
  if (hasAny("weiter", "weiterspielen", "fortsetzen", "fortfahren", "weitermachen", "los", "resume")) return RESUME;
  if (t.length <= 3 && has("musik") && hasAny("an", "ab")) return RESUME;
  if (t.length === 1 && t[0] === "musik") return RESUME;
  return null;
}

/** Wandelt „kannst du … spielen“, „ich will … hören“, „mach … an“, „leg … auf“ in „spiel …“ um. */
function rephrased(words: readonly Word[]): Word[] | null {
  const t = norms(words);
  const last = t[t.length - 1];
  const verb: Word = { raw: "spiel", norm: "spiel" };
  if (t.length >= 3 && MODALS.has(t[0]) && t[1] === "du") {
    const middle = trimFillers(words.slice(2, -1), LEADING_FILLERS, TRAILING_FILLERS);
    if (END_PLAY_VERBS.has(last)) return [verb, ...middle];
    if (last === "anmachen") return [verb, ...middle];
    if (t.length >= 4 && last === "lassen" && t[t.length - 2] === "laufen") return [verb, ...words.slice(2, -2)];
    return null;
  }
  if (t.length >= 3 && t[0] === "ich" && WISH_VERBS.has(t[1]) && last === "hoeren") {
    const middle = words.slice(2, -1).filter((word) => !["gern", "gerne", "jetzt", "mal", "bitte", "noch"].includes(word.norm));
    return [verb, ...middle];
  }
  if (t.length >= 2 && (t[0] === "mach" || t[0] === "mache") && last === "an") return [verb, ...words.slice(1, -1)];
  if (t.length >= 3 && (t[0] === "leg" || t[0] === "lege") && last === "auf") return [verb, ...words.slice(1, -1)];
  if (t.length >= 3 && (t[0] === "lass" || t[0] === "lasse") && (last === "laufen" || last === "spielen")) return [verb, ...words.slice(1, -1)];
  return null;
}

/** Versteht einen gesprochenen oder getippten Satz. */
export function parseCommand(text: string): Command {
  const words = trimFillers(stripWakeWord(toWords(text)), LEADING_FILLERS, TRAILING_FILLERS);
  if (words.length === 0) return { kind: "unknown", text: "" };
  // Vor dem Umformulieren: „mach die Wiederholung an“ hieße sonst „spiel die Wiederholung“.
  const mode = queueMode(norms(words));
  if (mode !== null) return mode;
  // Vor „… aus“ als Stopp und vor dem Umformulieren („mach den Countdown an“ hieße sonst „spiel den Countdown“).
  const countdown = countdownCommand(norms(words));
  if (countdown !== null) return countdown;
  if (isFavorite(norms(words))) return { kind: "favorite" };
  const phrased = rephrased(words) ?? words;
  const phrasedMode = phrased === words ? null : queueMode(norms(phrased));
  if (phrasedMode !== null) return phrasedMode;
  if (isStation(norms(phrased))) return { kind: "station" };
  if (PLAY_VERBS.has(phrased[0].norm)) return parsePlayRest(phrased.slice(1));
  const control = controlCommand(norms(phrased));
  if (control !== null) return control;
  if (phrased.length >= 2 && ARTIST_INTRO.has(phrased[0].norm) && phrased.some((word) => word.norm === "von")) {
    return parsePlayRest(phrased);
  }
  if (KIND_INTROS.some((intro) => intro.kind === "radio" && startsWith(phrased, intro.words))) return parsePlayRest(phrased);
  return { kind: "unknown", text: rawText(words) };
}

/** Ein verstandener Befehl und der Satz, aus dem er stammt. */
export interface Understood {
  readonly command: Command;
  readonly text: string;
}

/** Wertet mehrere Erkennungsergebnisse aus (das wahrscheinlichste zuerst); der erste verstandene Satz gilt. */
export function understand(candidates: readonly string[]): Understood {
  let first: Understood | null = null;
  for (const text of candidates) {
    const command = parseCommand(text);
    if (command.kind !== "unknown") return { command, text };
    first ??= { command, text };
  }
  return first ?? { command: { kind: "unknown", text: "" }, text: "" };
}

/** Wie {@link understand}, nur der Befehl. */
export function parseCandidates(candidates: readonly string[]): Command {
  return understand(candidates).command;
}
