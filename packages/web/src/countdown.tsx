import { countdownCaption, countdownLeft, countdownLine, hoursWord, type CountdownSetting } from "@heypi/core";
import { useEffect, useState } from "preact/hooks";
import { ChevronIcon } from "./icons";

export interface CountdownProps {
  readonly setting: CountdownSetting;
  /** Mit dem Pfeil zugeklappt: dann steht nur die Zeile mit dem Ende da. */
  readonly folded: boolean;
  readonly onToggle: () => void;
  readonly zone: string;
  /** Uhr (Tests); feste Funktion, kein neuer Pfeil bei jedem Zeichnen. */
  readonly clock?: () => number;
}

const systemClock = (): number => Date.now();

/** Die nächste volle Sekunde des Countdowns – dann ändert sich die Anzeige. */
function untilNextSecond(endMs: number, nowMs: number): number {
  const rest = (endMs - nowMs) % 1000;
  return (rest > 0 ? rest : 1000) + 5;
}

/**
 * Der Countdown oben in HeyPi, ohne Kasten: eine kleine Zeile mit dem Ende und dem Pfeil, darunter Tage, Stunden, Minuten
 * und Sekunden, darunter groß die Stunden insgesamt. Er zählt nur, solange er aufgeklappt und die Seite zu sehen ist.
 */
export function Countdown({ setting, folded, onToggle, zone, clock = systemClock }: CountdownProps) {
  const end = Date.parse(setting.ende);
  const [now, setNow] = useState(clock);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(timer);
      const current = clock();
      setNow(current);
      if (folded || current >= end || document.visibilityState !== "visible") return;
      timer = setTimeout(tick, untilNextSecond(end, current));
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [end, folded, clock]);

  const left = countdownLeft(end, now);
  return (
    <section class="countdown" aria-label="Countdown">
      <button
        type="button"
        class="countdown-head"
        aria-expanded={!folded}
        aria-controls="countdown-zahlen"
        title={folded ? "Countdown aufklappen" : "Countdown zuklappen"}
        onClick={onToggle}
      >
        <span class="countdown-caption">{countdownCaption(setting.titel, end, now, zone)}</span>
        <ChevronIcon up={!folded} />
      </button>
      {!folded && (
        <div id="countdown-zahlen">
          <p class="countdown-line">{countdownLine(left)}</p>
          <p class="countdown-hours">
            {left.over ? (
              <strong class="over">Abgelaufen</strong>
            ) : (
              <>
                <strong>{left.totalHours}</strong> {hoursWord(left.totalHours)}
              </>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
