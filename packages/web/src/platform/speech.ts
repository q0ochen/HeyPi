// Übernommen aus Drink With Me (github.com/q0ochen/DrinkWithMe, CC0-1.0), ergänzt um prime().
/** Vorlesen über die Sprachausgabe des Browsers (`speechSynthesis`, de-DE). */
export interface Speaker {
  /** Der Browser kann vorlesen. */
  readonly available: boolean;
  /** Eine deutsche Stimme ist installiert (wartet kurz, bis der Browser die Stimmen kennt). */
  hasGermanVoice(): Promise<boolean>;
  /** Spricht sofort (muss auf iPhone direkt aus einem Tipp heraus aufgerufen werden). */
  speak(text: string): boolean;
  /**
   * Schaltet die Sprachausgabe frei: direkt aus einem Tipp heraus aufrufen. Danach darf das iPhone auch
   * eine Antwort vorlesen, die erst nach der Anfrage an den Pi eintrifft.
   */
  prime(): void;
  cancel(): void;
}

interface SynthesisLike {
  getVoices(): SpeechSynthesisVoice[];
  speak(utterance: SpeechSynthesisUtterance): void;
  cancel(): void;
  addEventListener?(type: "voiceschanged", listener: () => void): void;
}

/** Bevorzugt de-DE, sonst jede deutsche Stimme (de-AT, de-CH …). */
export function pickGermanVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const german = voices.filter((voice) => voice.lang.toLowerCase().replace("_", "-").startsWith("de"));
  return german.find((voice) => voice.lang.toLowerCase().replace("_", "-") === "de-de" && voice.localService) ??
    german.find((voice) => voice.lang.toLowerCase().replace("_", "-") === "de-de") ??
    german[0] ??
    null;
}

export function createBrowserSpeaker(
  synthesis: SynthesisLike | undefined = typeof speechSynthesis === "undefined" ? undefined : speechSynthesis,
  Utterance: typeof SpeechSynthesisUtterance | undefined = typeof SpeechSynthesisUtterance === "undefined" ? undefined : SpeechSynthesisUtterance,
): Speaker {
  if (!synthesis || !Utterance) {
    return { available: false, hasGermanVoice: async () => false, speak: () => false, prime: () => {}, cancel: () => {} };
  }
  let voice: SpeechSynthesisVoice | null = pickGermanVoice(synthesis.getVoices());
  const voicesReady = new Promise<void>((resolve) => {
    if (synthesis.getVoices().length > 0) {
      resolve();
      return;
    }
    synthesis.addEventListener?.("voiceschanged", () => resolve());
    setTimeout(resolve, 1500);
  }).then(() => {
    voice = pickGermanVoice(synthesis.getVoices());
  });
  let primed = false;
  return {
    available: true,
    async hasGermanVoice() {
      await voicesReady;
      return voice !== null;
    },
    speak(text: string) {
      const trimmed = text.trim();
      if (!trimmed) return false;
      synthesis.cancel();
      const utterance = new Utterance(trimmed);
      utterance.lang = "de-DE";
      if (voice) utterance.voice = voice;
      utterance.rate = 0.95;
      synthesis.speak(utterance);
      return true;
    },
    prime() {
      if (primed) return;
      primed = true;
      const silence = new Utterance(" ");
      silence.volume = 0;
      synthesis.speak(silence);
    },
    cancel() {
      synthesis.cancel();
    },
  };
}
