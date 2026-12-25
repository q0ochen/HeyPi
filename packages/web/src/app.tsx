import { COMMAND_GUIDE, insightKey, isPowerlineBusy, type CountdownSetting } from "@heypi/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  ApiError,
  authorizationValue,
  createApi,
  describeMusic,
  UnauthorizedError,
  type CountdownRequest,
  type HeyPiApi,
  type MusicLines,
} from "./api";
import { controls, type Control } from "./controls";
import { Countdown } from "./countdown";
import { AT_DRAFT, newer, older, remember, type Recall } from "./history";
import { ControlIcon, StarIcon } from "./icons";
import { describePi, loadPiReport, statusPageLink, type PiReport } from "./pistatus";
import { copyText } from "./platform/clipboard";
import type { SpeechRecognizer } from "./platform/recognition";
import type { Speaker } from "./platform/speech";
import {
  lastPowerlineLine,
  OLD_RESTARTS,
  POWERLINE_LINE,
  POWERLINE_WAIT_MS,
  powerlineProgress,
  type PendingPowerline,
  type PowerlineProgress,
  type Restarts,
} from "./restart";
import type { Settings } from "./settings";
import { deviceZone, readTimerFields, timerFields, type TimerFields } from "./timer";

interface Entry {
  readonly id: number;
  readonly said: string;
  readonly answer: string;
  readonly understood: boolean;
}

export interface AppProps {
  readonly settings: Settings;
  readonly recognizer: SpeechRecognizer | null;
  readonly speaker: Speaker;
  readonly createApi?: (token: string) => HeyPiApi;
  /** Zwischenablage; liefert false, wenn Kopieren nicht ging. */
  readonly copy?: (text: string) => Promise<boolean>;
}

/** Kopieren für den Siri-Kurzbefehl: nichts zu zeigen, erledigt, oder Feld zum Abschreiben. */
type SiriCopy = "idle" | "copied" | "manual";

/** So stehen die Neustarts unter den Antworten. */
const POWERLINE_SAID = "Powerline neu starten";
const BOTH_SAID = "Powerline und Pi neu starten";
const PI_SAID = "Pi neu starten";

/** Der Satz hinter dem Titel-Link: macht aus dem laufenden Lied einen Sender. */
const STATION_COMMAND = "Sender aus diesem Lied";
/** Der Satz hinter dem Stern: das laufende Lied zu den Favoriten (Music Assistant gibt es an Apple Music weiter). */
const FAVORITE_COMMAND = "Lied als Favorit merken";

/** Was der Stern neben dem Titel sagt; abwählen gibt es nicht (Music Assistant meldete Apple sonst „Weniger vorschlagen“). */
const STAR_LABELS = {
  on: { label: "Schon ein Favorit", hint: "Schon ein Favorit – entfernen geht in Apple Music" },
  off: { label: "Als Favorit merken", hint: "Als Favorit merken – Apple Music erfährt es" },
  unknown: { label: "Favorit", hint: "Favoriten gehen nur mit Liedern, nicht mit Radiosendern" },
} as const;

/** Eine Meldung statt des Titels; die Lautstärke ist dann unbekannt. */
function messageLines(message: string): MusicLines {
  return { lead: message, title: null, station: false, star: null, volume: "Lautstärke unbekannt" };
}

/** Ein Zeichen, das ins Textfeld gehört (kein Leerzeichen, keine Taste wie Tab oder Pfeil). */
function isTypedCharacter(event: KeyboardEvent): boolean {
  return Array.from(event.key).length === 1 && event.key !== " ";
}

/** Rechner mit Maus oder Touchpad: Dort darf das Textfeld gleich den Fokus haben (am iPhone ginge sonst die Tastatur auf). */
function hasFinePointer(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;
}

const STATUS_INTERVAL_MS = 5_000;
/** Der Pi meldet sich alle 2 Minuten bei der Statusseite; öfter nachzusehen brächte nichts. */
const PI_INTERVAL_MS = 60_000;
const MAX_ENTRIES = 6;
const MIN_TOKEN_LENGTH = 16;
const COPIED_NOTE_MS = 8_000;
/** Datum und Uhrzeit des Countdowns meinen die Uhr an der Wand dieses Geräts. */
const ZONE = deviceZone();

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="mic-icon">
      <rect x="9" y="2.5" width="6" height="11.5" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21.5M8.5 21.5h7" />
    </svg>
  );
}

export function App({ settings, recognizer, speaker, createApi: makeApi = createApi, copy = copyText }: AppProps) {
  const [token, setToken] = useState<string | null>(settings.token);
  const [speak, setSpeak] = useState(settings.speak);
  /** Für den Ausgang des Powerline-Neustarts, der später mit dem Status kommt. */
  const speakRef = useRef(settings.speak);
  speakRef.current = speak;
  const [entries, setEntries] = useState<readonly Entry[]>([]);
  const [music, setMusic] = useState<MusicLines>(() => describeMusic(null));
  /** Die Steuerleiste; Pause/Weiter, Wiederholen und Zufall richten sich nach dem Status. */
  const [controlRow, setControlRow] = useState<readonly Control[]>(() => controls(null));
  const [version, setVersion] = useState<string | null>(null);
  /** Statusseite des Pi (`null`: keine, dann gibt es keine Statuszeile) und was sie zuletzt gesagt hat. */
  const [statusPage, setStatusPage] = useState<string | null>(settings.statusPage);
  const [piReport, setPiReport] = useState<PiReport | null | undefined>(undefined);
  /** Schlüssel, mit dem die Statusseite auch die Werte hinter der Zeile zeigt; `null`: noch keiner, dann öffnet der Link nur die Zeile. */
  const [insights, setInsights] = useState<string | null>(null);
  /** Erreicht dieses Gerät den Pi gerade selbst? */
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [siriCopy, setSiriCopy] = useState<SiriCopy>("idle");
  /** „Neustart“ angetippt: Die Auswahl (Powerline oder Pi) ist die Rückfrage, vorher passiert nichts. */
  const [restartPanel, setRestartPanel] = useState(false);
  /** Was sich neu starten lässt und wie der letzte Powerline-Neustart steht, wie der Pi es zuletzt gemeldet hat. */
  const [restarts, setRestarts] = useState<Restarts>(OLD_RESTARTS);
  /** Ein Powerline-Neustart von dieser Seite, bis sein Ausgang da ist. */
  const pendingPowerline = useRef<PendingPowerline | null>(null);
  /** „Schlüssel“ angetippt: Kopieren für Siri und Ändern zeigen. */
  const [keyPanel, setKeyPanel] = useState(false);
  /** Der Countdown oben, wie ihn der Pi zuletzt gemeldet hat (gemerkt: so steht er auch unterwegs ohne Pi da). */
  const [countdown, setCountdown] = useState<CountdownSetting | null>(() => settings.countdown);
  /** Mit dem Pfeil zugeklappt; das merkt sich jedes Gerät selbst. */
  const [folded, setFolded] = useState(() => settings.countdownFolded);
  /** „Timer“ angetippt: das Formular zum Stellen, sein Inhalt, eine Meldung dazu und ob gerade gespeichert wird. */
  const [timerPanel, setTimerPanel] = useState(false);
  const [timer, setTimer] = useState<TimerFields>({ date: "", time: "", title: "" });
  const [timerError, setTimerError] = useState<string | null>(null);
  const [timerBusy, setTimerBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const siriFieldRef = useRef<HTMLInputElement>(null);
  const guideRef = useRef<HTMLDialogElement>(null);
  /** Ein Beispiel aus der Übersicht gewählt: nach dem Schließen ins Textfeld. */
  const focusAfterGuide = useRef(false);
  /** Frühere Eingaben (älteste zuerst) und wo man mit ↑/↓ gerade steht. */
  const historyRef = useRef<readonly string[]>(settings.history);
  const recallRef = useRef<Recall>(AT_DRAFT);
  const nextId = useRef(1);
  const aborted = useRef(false);
  const api = useMemo(() => (token === null ? null : makeApi(token)), [token, makeApi]);

  const logout = useCallback(
    (message: string) => {
      settings.token = null;
      setToken(null);
      setSiriCopy("idle");
      setKeyPanel(false);
      setNotice(message);
      setMusic(describeMusic(null));
      setControlRow(controls(null));
    },
    [settings],
  );

  /** Ausgang eines eigenen Powerline-Neustarts: in seinen Eintrag unter den Antworten (ganz nach oben) und vorlesen. */
  const settlePowerline = useCallback(
    (progress: PowerlineProgress): boolean => {
      if (progress.kind !== "done") return progress.kind === "running";
      const entry = pendingPowerline.current?.entry ?? nextId.current++;
      pendingPowerline.current = null;
      const settled = { id: entry, said: POWERLINE_SAID, answer: progress.text, understood: progress.ok };
      setEntries((previous) => [settled, ...previous.filter((item) => item.id !== entry)].slice(0, MAX_ENTRIES));
      if (speakRef.current) speaker.speak(progress.text);
      return false;
    },
    [speaker],
  );

  const refresh = useCallback(async () => {
    if (api === null) return;
    try {
      const status = await api.status();
      const neustart = status.neustart ?? OLD_RESTARTS;
      setRestarts(neustart);
      // Solange der Adapter neu startet, steht das oben statt des Liedes, auch wenn ein anderes Gerät ihn angestoßen hat.
      if (settlePowerline(powerlineProgress(pendingPowerline.current, neustart.powerline, Date.now()))) {
        // Die Lautstärke bleibt stehen, wenn der Pi sie gerade gemeldet hat.
        setMusic({ ...messageLines(POWERLINE_LINE), volume: describeMusic(status).volume });
        setControlRow(controls(null));
      } else {
        setMusic(describeMusic(status));
        setControlRow(controls(status));
      }
      setVersion(status.version);
      setReachable(true);
      // Ältere Fassungen von HeyPi nennen keine Statusseite.
      settings.statusPage = status.statusseite ?? null;
      setStatusPage(status.statusseite ?? null);
      // Ältere Fassungen kennen keinen Countdown; dann bleibt der gemerkte.
      if (status.countdown !== undefined) {
        settings.countdown = status.countdown;
        setCountdown(status.countdown);
      }
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        logout(error.message);
      } else {
        // Auch eine Fehlermeldung (etwa 502 von nginx) kommt vom Pi; keine Antwort oder eine fremde Seite nicht.
        setReachable(error instanceof ApiError && error.status >= 400);
        // Während des eigenen Powerline-Neustarts ist der Pi kurz weg: Das ist dann kein Fehler.
        const restarting = settlePowerline(powerlineProgress(pendingPowerline.current, undefined, Date.now()));
        setMusic(messageLines(restarting ? POWERLINE_LINE : error instanceof ApiError ? error.message : "Status unbekannt."));
        setControlRow(controls(null));
      }
    }
  }, [api, logout, settings, settlePowerline]);

  // Aus dem Zugangsschlüssel abgeleitet, nicht vom Pi geholt: So geht der Link auch, wenn der Pi weg ist.
  useEffect(() => {
    let current = true;
    setInsights(null);
    if (token !== null) {
      insightKey(token).then(
        (key) => {
          if (current) setInsights(key);
        },
        () => undefined,
      );
    }
    return () => {
      current = false;
    };
  }, [token]);

  // Die Statuszeile: gleich, dann jede Minute – und sofort, wenn der Pi auftaucht oder verschwindet.
  useEffect(() => {
    if (token === null || statusPage === null) return undefined;
    let current = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const report = await loadPiReport(statusPage);
      if (current) setPiReport(report);
    };
    void load();
    const timer = setInterval(() => void load(), PI_INTERVAL_MS);
    const whenVisible = () => void load();
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [token, statusPage, reachable]);

  useEffect(() => {
    if (api === null) return;
    void refresh();
    const whenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(whenVisible, STATUS_INTERVAL_MS);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [api, refresh]);

  // Wie ein Terminal: am Rechner gleich ins Textfeld; Lostippen landet dort, auch ohne Klick ins Feld.
  useEffect(() => {
    if (token === null) return undefined;
    if (hasFinePointer()) inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (guideRef.current?.open === true) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select") !== null)) return;
      const input = inputRef.current;
      if (input === null) return;
      if (event.key === "/") {
        event.preventDefault();
        input.focus();
      } else if (isTypedCharacter(event)) {
        input.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [token]);

  useEffect(() => {
    if (siriCopy === "copied") {
      const timer = setTimeout(() => setSiriCopy("idle"), COPIED_NOTE_MS);
      return () => clearTimeout(timer);
    }
    if (siriCopy === "manual") {
      const field = siriFieldRef.current;
      field?.focus();
      field?.setSelectionRange(0, field.value.length);
    }
    return undefined;
  }, [siriCopy]);

  const addEntry = (said: string, answer: string, understood: boolean): number => {
    const entry = { id: nextId.current++, said, answer, understood };
    setEntries((previous) => [entry, ...previous].slice(0, MAX_ENTRIES));
    return entry.id;
  };

  const say = (answer: string) => {
    if (speak) speaker.speak(answer);
  };

  /** Direkt im Tipp aufrufen: Danach darf das iPhone die spätere Antwort vorlesen. */
  const prepareSpeech = () => {
    if (speak) speaker.prime();
  };

  const send = async (candidates: readonly string[]) => {
    if (api === null || candidates.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await api.command(candidates);
      addEntry(response.erkannt || candidates[0], response.antwort, response.verstanden);
      say(response.antwort);
      void refresh();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        logout(error.message);
        return;
      }
      const message = error instanceof ApiError ? error.message : "Das hat nicht geklappt.";
      addEntry(candidates[0], message, false);
      say(message);
    } finally {
      setBusy(false);
    }
  };

  const onMic = async () => {
    prepareSpeech();
    if (recognizer === null) {
      setNotice("Dieser Browser kann nicht zuhören. Tippe deinen Wunsch ein oder nutze das Diktat der Tastatur.");
      inputRef.current?.focus();
      return;
    }
    if (listening) {
      aborted.current = true;
      recognizer.abort();
      setListening(false);
      return;
    }
    speaker.cancel();
    aborted.current = false;
    setNotice(null);
    setListening(true);
    try {
      const candidates = await recognizer.listen();
      setListening(false);
      if (aborted.current) return;
      if (candidates.length === 0) {
        setNotice("Ich habe nichts gehört. Tippe noch einmal und sprich gleich los.");
        return;
      }
      await send(candidates);
    } catch (error) {
      setListening(false);
      setNotice(error instanceof Error ? error.message : "Die Spracherkennung hat nicht geklappt.");
    }
  };

  const onSubmit = (event: Event) => {
    event.preventDefault();
    prepareSpeech();
    const value = text.trim();
    if (value.length === 0) return;
    historyRef.current = remember(historyRef.current, value);
    settings.history = historyRef.current;
    recallRef.current = AT_DRAFT;
    setText("");
    void send([value]);
  };

  const onTyped = (value: string) => {
    recallRef.current = AT_DRAFT;
    setText(value);
  };

  /** ↑/↓ holen frühere Eingaben, Esc leert das Feld – wie im Terminal. */
  const onInputKey = (event: KeyboardEvent) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const step = event.key === "ArrowUp" ? older(historyRef.current, recallRef.current, text) : newer(historyRef.current, recallRef.current);
      if (step === null) return;
      recallRef.current = step.recall;
      setText(step.text);
    } else if (event.key === "Escape" && text.length > 0) {
      event.preventDefault();
      onTyped("");
    }
  };

  const onStation = () => {
    prepareSpeech();
    void send([STATION_COMMAND]);
  };

  const onStar = () => {
    prepareSpeech();
    void send([FAVORITE_COMMAND]);
  };

  const openGuide = () => {
    setKeyPanel(false);
    setRestartPanel(false);
    setTimerPanel(false);
    guideRef.current?.showModal();
  };

  /** Der Pfeil am Countdown: gleich merken, damit es auch nach dem Schließen der App so bleibt. */
  const toggleCountdown = () => {
    const next = !folded;
    settings.countdownFolded = next;
    setFolded(next);
  };

  const toggleTimer = () => {
    setKeyPanel(false);
    setRestartPanel(false);
    if (!timerPanel) {
      setTimer(timerFields(countdown, Date.now(), ZONE));
      setTimerError(null);
    }
    setTimerPanel(!timerPanel);
  };

  /** Countdown stellen und einblenden (mit Ende) oder ausblenden; die Antwort des Pi kommt wie bei einem Befehl darunter. */
  const saveCountdown = async (show: boolean) => {
    if (api === null) return;
    let request: CountdownRequest = { an: false };
    if (show) {
      const checked = readTimerFields(timer, Date.now(), ZONE);
      if ("error" in checked) {
        setTimerError(checked.error);
        return;
      }
      request = { an: true, ende: new Date(checked.end).toISOString(), titel: timer.title.trim() || null };
    }
    setTimerBusy(true);
    setTimerError(null);
    try {
      const response = await api.countdown(request);
      settings.countdown = response.countdown;
      setCountdown(response.countdown);
      if (show) {
        settings.countdownFolded = false;
        setFolded(false);
      }
      setTimerPanel(false);
      addEntry("Timer", response.antwort, true);
      say(response.antwort);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        logout(error.message);
        return;
      }
      setTimerError(error instanceof ApiError ? error.message : "Das hat nicht geklappt.");
    } finally {
      setTimerBusy(false);
    }
  };

  const onTimerSubmit = (event: Event) => {
    event.preventDefault();
    prepareSpeech();
    void saveCountdown(true);
  };

  const editTimer = (change: Partial<TimerFields>) => {
    setTimerError(null);
    setTimer((previous) => ({ ...previous, ...change }));
  };

  const closeGuide = () => guideRef.current?.close();

  /** Ein Satz aus der Übersicht kommt ins Textfeld: ändern oder gleich abschicken. */
  const chooseExample = (example: string) => {
    onTyped(example);
    focusAfterGuide.current = true;
    closeGuide();
  };

  const onGuideClose = () => {
    if (!focusAfterGuide.current) return;
    focusAfterGuide.current = false;
    inputRef.current?.focus();
  };

  const onToken = (event: Event) => {
    event.preventDefault();
    const value = tokenInput.trim();
    if (value.length < MIN_TOKEN_LENGTH) {
      setNotice(`Der Zugangsschlüssel hat mindestens ${MIN_TOKEN_LENGTH} Zeichen.`);
      return;
    }
    settings.token = value;
    setTokenInput("");
    setNotice(null);
    setToken(value);
  };

  /** Kopiert „Bearer …“ für den Header des Siri-Kurzbefehls; geht das nicht, zum Abschreiben zeigen. */
  const onCopyForSiri = async () => {
    if (token === null) return;
    setSiriCopy((await copy(authorizationValue(token))) ? "copied" : "manual");
  };

  /** Pi neu starten; mit eingetragenem Adapter startet der Pi ihn gleich mit neu (Knopf „Powerline und Pi“). */
  const onReboot = async () => {
    setRestartPanel(false);
    if (api === null) return;
    const said = restarts.powerline !== null ? BOTH_SAID : PI_SAID;
    try {
      const response = await api.reboot();
      addEntry(said, response.antwort, true);
      say(response.antwort);
      setMusic(messageLines(restarts.powerline !== null ? "Powerline und Pi starten neu …" : "Der Pi startet neu …"));
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        logout(error.message);
        return;
      }
      const message = error instanceof ApiError ? error.message : "Das hat nicht geklappt.";
      addEntry(said, message, false);
      say(message);
    }
  };

  /** Powerline-Adapter am Pi neu starten; der Ausgang kommt später mit dem Status in denselben Eintrag. */
  const onPowerline = async () => {
    setRestartPanel(false);
    if (api === null) return;
    try {
      const response = await api.powerline();
      const entry = addEntry(POWERLINE_SAID, response.antwort, true);
      say(response.antwort);
      const since = Date.parse(response.angefordert);
      pendingPowerline.current = { since: Number.isFinite(since) ? since : Date.now(), until: Date.now() + POWERLINE_WAIT_MS, entry };
      setMusic(messageLines(POWERLINE_LINE));
      setControlRow(controls(null));
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        logout(error.message);
        return;
      }
      const message = error instanceof ApiError ? error.message : "Das hat nicht geklappt.";
      addEntry(POWERLINE_SAID, message, false);
      say(message);
    }
  };

  const onSpeakChange = (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement).checked;
    settings.speak = value;
    setSpeak(value);
    if (!value) speaker.cancel();
  };

  if (token === null) {
    return (
      <main class="app">
        <header class="top">
          <h1>HeyPi</h1>
        </header>
        <form class="token" onSubmit={onToken}>
          <label for="token">Zugangsschlüssel</label>
          <input
            id="token"
            type="password"
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            value={tokenInput}
            onInput={(event) => setTokenInput(event.currentTarget.value)}
          />
          <button type="submit">Speichern</button>
          <p class="help">
            Der Schlüssel steht auf dem Pi in <code>/etc/heypi/heypi.env</code> (HEYPI_TOKEN). Dieses Gerät merkt ihn sich.
          </p>
          {notice !== null && (
            <p class="notice" role="alert">
              {notice}
            </p>
          )}
        </form>
      </main>
    );
  }

  const [latest, ...earlier] = entries;
  /** Unter „Powerline neu starten“: wie es letztes Mal ausging. */
  const powerlineLast = lastPowerlineLine(restarts.powerline, Date.now(), ZONE);
  const pi = statusPage === null ? null : describePi(piReport, reachable);
  // Ist der Pi weg, wäre die Frage nach Heimnetz und VPN eine falsche Fährte.
  const lead = reachable === false && pi?.level === "rot" ? "HeyPi ist gerade nicht erreichbar." : music.lead;
  const hint = listening ? "Ich höre zu …" : busy ? "Einen Moment …" : recognizer !== null ? "Tippen und sprechen" : "Tippe unten deinen Wunsch ein";

  return (
    <main class="app">
      <header class="top">
        <h1>HeyPi</h1>
        {countdown !== null && countdown.an && <Countdown setting={countdown} folded={folded} onToggle={toggleCountdown} zone={ZONE} />}
        <p class="now" aria-live="polite">
          {music.title === null ? (
            <span class="message">{lead}</span>
          ) : (
            <>
              <span class="lead">{lead}</span>
              {music.station ? (
                <button type="button" class="link title" title="Sender aus diesem Lied erstellen" disabled={busy} onClick={onStation}>
                  {music.title}
                </button>
              ) : (
                <span class="title">{music.title}</span>
              )}
              {music.star !== null && (
                <button
                  type="button"
                  class={`star ${music.star}`}
                  aria-label={STAR_LABELS[music.star].label}
                  title={STAR_LABELS[music.star].hint}
                  disabled={busy}
                  onClick={onStar}
                >
                  <StarIcon filled={music.star === "on"} />
                </button>
              )}
            </>
          )}
        </p>
        <p class="volume">{music.volume}</p>
        {pi !== null && statusPage !== null && (
          <p class="pi">
            <a
              class={pi.level}
              href={statusPageLink(statusPage, insights)}
              target="_blank"
              rel="noopener noreferrer"
              title={`Pi: ${pi.text} – Statusseite öffnen`}
            >
              Pi: {pi.text}
            </a>
          </p>
        )}
      </header>

      <section class="talk">
        <button
          type="button"
          class={`mic${listening ? " listening" : ""}`}
          aria-label={listening ? "Zuhören beenden" : "Sprechen"}
          aria-pressed={listening}
          disabled={busy && !listening}
          onClick={() => void onMic()}
        >
          <MicIcon />
        </button>
        <p class="hint">{hint}</p>
        {notice !== null && (
          <p class="notice" role="alert">
            {notice}
          </p>
        )}
      </section>

      <form class="ask" onSubmit={onSubmit}>
        <input
          ref={inputRef}
          type="text"
          enterkeyhint="send"
          autocomplete="off"
          aria-label="Befehl"
          placeholder="z. B. Spiel Norah Jones"
          value={text}
          onInput={(event) => onTyped(event.currentTarget.value)}
          onKeyDown={onInputKey}
        />
        <button type="submit" disabled={busy || text.trim().length === 0}>
          Senden
        </button>
      </form>

      <section class="quick" aria-label="Steuerung">
        {controlRow.map((control) => (
          <button
            type="button"
            key={control.id}
            class={[control.unknown === true ? "unknown" : "", control.active === true ? "on" : ""].join(" ").trim() || undefined}
            aria-label={control.label}
            aria-pressed={control.pressed}
            title={control.hint}
            disabled={busy}
            onClick={() => {
              prepareSpeech();
              void send([control.text]);
            }}
          >
            <ControlIcon name={control.icon} />
          </button>
        ))}
      </section>

      <section class="answers" aria-live="polite" aria-label="Antworten">
        {latest !== undefined && (
          <div class={`answer latest${latest.understood ? "" : " not-understood"}`}>
            <p class="said">„{latest.said}“</p>
            <p class="reply">{latest.answer}</p>
          </div>
        )}
        {earlier.length > 0 && (
          <ol class="log">
            {earlier.map((entry) => (
              <li key={entry.id} class={entry.understood ? "" : "not-understood"}>
                <span class="said">„{entry.said}“</span> <span class="reply">{entry.answer}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <footer class="bottom">
        <div class="bottom-row">
          <label class="toggle">
            <input type="checkbox" checked={speak} onChange={onSpeakChange} />
            Antworten vorlesen
          </label>
          {version !== null && (
            <>
              <span class="sep" aria-hidden="true">
                ·
              </span>
              <span class="version">Version {version}</span>
            </>
          )}
        </div>
        <nav class="bottom-row" aria-label="Mehr">
          <button type="button" class="link" aria-haspopup="dialog" onClick={openGuide}>
            Befehle
          </button>
          <span class="sep" aria-hidden="true">
            ·
          </span>
          <button type="button" class="link" aria-expanded={timerPanel} onClick={toggleTimer}>
            Timer
          </button>
          <span class="sep" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            class="link"
            aria-expanded={keyPanel}
            onClick={() => {
              setRestartPanel(false);
              setTimerPanel(false);
              setKeyPanel(!keyPanel);
            }}
          >
            Schlüssel
          </button>
          <span class="sep" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            class="link"
            aria-expanded={restartPanel}
            onClick={() => {
              setKeyPanel(false);
              setTimerPanel(false);
              setRestartPanel(!restartPanel);
            }}
          >
            Neustart
          </button>
        </nav>
        {timerPanel && (
          <form class="timer" aria-label="Countdown stellen" onSubmit={onTimerSubmit}>
            <div class="timer-when">
              <label>
                Ende
                <input type="date" required value={timer.date} onInput={(event) => editTimer({ date: event.currentTarget.value })} />
              </label>
              <label>
                Uhrzeit
                <input type="time" required value={timer.time} onInput={(event) => editTimer({ time: event.currentTarget.value })} />
              </label>
            </div>
            <label class="timer-title">
              Titel (optional)
              <input
                type="text"
                maxLength={40}
                autocomplete="off"
                placeholder="z. B. Ferien"
                value={timer.title}
                onInput={(event) => editTimer({ title: event.currentTarget.value })}
              />
            </label>
            {timerError !== null && (
              <p class="timer-error" role="alert">
                {timerError}
              </p>
            )}
            <div class="timer-buttons">
              <button type="submit" class="primary" disabled={timerBusy}>
                Einblenden
              </button>
              {countdown !== null && countdown.an && (
                <button
                  type="button"
                  disabled={timerBusy}
                  onClick={() => {
                    prepareSpeech();
                    void saveCountdown(false);
                  }}
                >
                  Ausblenden
                </button>
              )}
            </div>
          </form>
        )}
        {keyPanel && (
          <div class="panel" role="group" aria-label="Zugangsschlüssel">
            <button type="button" onClick={() => void onCopyForSiri()}>
              Schlüssel für Siri kopieren
            </button>
            <button type="button" onClick={() => logout("Bitte gib den Zugangsschlüssel ein.")}>
              Schlüssel ändern
            </button>
          </div>
        )}
        {siriCopy === "copied" && (
          <p class="siri-copy" role="status">
            Kopiert. Im Siri-Kurzbefehl als Wert des Headers „Authorization“ einfügen.
          </p>
        )}
        {restartPanel && (
          <div class="restart" role="group" aria-label="Neustart">
            <p class="restart-question">Was soll neu starten?</p>
            {restarts.powerline !== null && (
              <div class="restart-choice">
                <button
                  type="button"
                  disabled={isPowerlineBusy(restarts.powerline)}
                  onClick={() => {
                    prepareSpeech();
                    void onPowerline();
                  }}
                >
                  Nur Powerline
                </button>
                <p>
                  {isPowerlineBusy(restarts.powerline)
                    ? "Der Adapter startet gerade neu."
                    : "Der Adapter am Pi: etwa 10 Sekunden kein Netz, so lange ist HeyPi weg."}
                </p>
                {powerlineLast !== null && <p class="restart-last">{powerlineLast}</p>}
              </div>
            )}
            {restarts.pi && (
              <div class="restart-choice">
                <button
                  type="button"
                  class="danger"
                  onClick={() => {
                    prepareSpeech();
                    void onReboot();
                  }}
                >
                  {restarts.powerline !== null ? "Powerline und Pi" : "Pi neu starten"}
                </button>
                <p>
                  {restarts.powerline !== null
                    ? "Erst der Adapter, gleich danach der Pi. Die Musik hört auf, und HeyPi ist etwa eine Minute weg."
                    : "Die Musik hört auf, und HeyPi ist etwa eine Minute weg."}
                </p>
              </div>
            )}
            {!restarts.pi && restarts.powerline === null && <p>Auf diesem Pi ist kein Neustart eingerichtet.</p>}
            <button type="button" onClick={() => setRestartPanel(false)}>
              Abbrechen
            </button>
          </div>
        )}
        {siriCopy === "manual" && (
          <div class="siri-copy">
            <label for="siri-header">Kopieren ging nicht. Hier markieren und kopieren:</label>
            <input
              id="siri-header"
              ref={siriFieldRef}
              type="text"
              readOnly
              autocomplete="off"
              autocapitalize="off"
              spellcheck={false}
              value={authorizationValue(token)}
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
        )}
      </footer>

      <dialog
        ref={guideRef}
        class="guide"
        aria-labelledby="guide-title"
        onClose={onGuideClose}
        onClick={(event) => {
          // Klick neben die Übersicht (auf den abgedunkelten Hintergrund) schließt sie.
          if (event.target === event.currentTarget) closeGuide();
        }}
      >
        <div class="guide-head">
          <h2 id="guide-title">Befehle</h2>
          <button type="button" class="close" aria-label="Schließen" title="Schließen (Esc)" onClick={closeGuide}>
            ×
          </button>
        </div>
        <div class="guide-body">
          <p class="guide-note">Sagen oder tippen. Ein Klick auf einen Satz legt ihn ins Eingabefeld.</p>
          {COMMAND_GUIDE.map((section) => (
            <section key={section.title} class="guide-section">
              <h3>{section.title}</h3>
              <ul class="examples">
                {section.examples.map((example) => (
                  <li key={example.text}>
                    <button type="button" class="example" onClick={() => chooseExample(example.text)}>
                      {example.text}
                    </button>
                  </li>
                ))}
              </ul>
              {section.note !== undefined && <p class="guide-note">{section.note}</p>}
            </section>
          ))}
          <section class="guide-section">
            <h3>Tastatur</h3>
            <p class="guide-note">
              Enter schickt ab, ↑ und ↓ holen frühere Eingaben zurück, Esc leert das Feld. Am Rechner einfach lostippen, die Eingabe landet im Feld.
            </p>
          </section>
        </div>
      </dialog>
    </main>
  );
}
