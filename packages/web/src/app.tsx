import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ApiError, createApi, describeStatus, UnauthorizedError, type HeyPiApi } from "./api";
import type { SpeechRecognizer } from "./platform/recognition";
import type { Speaker } from "./platform/speech";
import type { Settings } from "./settings";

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
}

/** Schnellwahl: schickt dieselben Sätze, die man auch sagen könnte. */
const QUICK_COMMANDS: readonly { readonly label: string; readonly text: string }[] = [
  { label: "Pause", text: "Pause" },
  { label: "Weiter", text: "weiter" },
  { label: "Nächstes", text: "nächstes Lied" },
  { label: "Leiser", text: "leiser" },
  { label: "Lauter", text: "lauter" },
];

const STATUS_INTERVAL_MS = 5_000;
const MAX_ENTRIES = 6;
const MIN_TOKEN_LENGTH = 16;

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="mic-icon">
      <rect x="9" y="2.5" width="6" height="11.5" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21.5M8.5 21.5h7" />
    </svg>
  );
}

export function App({ settings, recognizer, speaker, createApi: makeApi = createApi }: AppProps) {
  const [token, setToken] = useState<string | null>(settings.token);
  const [speak, setSpeak] = useState(settings.speak);
  const [entries, setEntries] = useState<readonly Entry[]>([]);
  const [statusLine, setStatusLine] = useState("Verbinde …");
  const [version, setVersion] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const aborted = useRef(false);
  const api = useMemo(() => (token === null ? null : makeApi(token)), [token, makeApi]);

  const logout = useCallback(
    (message: string) => {
      settings.token = null;
      setToken(null);
      setNotice(message);
      setStatusLine("Verbinde …");
    },
    [settings],
  );

  const refresh = useCallback(async () => {
    if (api === null) return;
    try {
      const status = await api.status();
      setStatusLine(describeStatus(status));
      setVersion(status.version);
    } catch (error) {
      if (error instanceof UnauthorizedError) logout(error.message);
      else setStatusLine(error instanceof ApiError ? error.message : "Status unbekannt.");
    }
  }, [api, logout]);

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

  const addEntry = (said: string, answer: string, understood: boolean) => {
    const entry = { id: nextId.current++, said, answer, understood };
    setEntries((previous) => [entry, ...previous].slice(0, MAX_ENTRIES));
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
    setText("");
    void send([value]);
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

  const [latest, ...older] = entries;
  const hint = listening ? "Ich höre zu …" : busy ? "Einen Moment …" : recognizer !== null ? "Tippen und sprechen" : "Tippe unten deinen Wunsch ein";

  return (
    <main class="app">
      <header class="top">
        <h1>HeyPi</h1>
        <p class="status" aria-live="polite">
          {statusLine}
        </p>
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
          onInput={(event) => setText(event.currentTarget.value)}
        />
        <button type="submit" disabled={busy || text.trim().length === 0}>
          Senden
        </button>
      </form>

      <section class="quick" aria-label="Schnellwahl">
        {QUICK_COMMANDS.map((quick) => (
          <button
            type="button"
            key={quick.text}
            disabled={busy}
            onClick={() => {
              prepareSpeech();
              void send([quick.text]);
            }}
          >
            {quick.label}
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
        {older.length > 0 && (
          <ol class="log">
            {older.map((entry) => (
              <li key={entry.id} class={entry.understood ? "" : "not-understood"}>
                <span class="said">„{entry.said}“</span> <span class="reply">{entry.answer}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <footer class="bottom">
        <label class="toggle">
          <input type="checkbox" checked={speak} onChange={onSpeakChange} />
          Antworten vorlesen
        </label>
        <button type="button" class="link" onClick={() => logout("Bitte gib den Zugangsschlüssel ein.")}>
          Schlüssel ändern
        </button>
        {version !== null && <span class="version">Version {version}</span>}
      </footer>
    </main>
  );
}
