import type { ControlIconName } from "./controls";

/** Lautsprecher für leiser und lauter. */
function Speaker() {
  return <path class="solid" d="M3.8 9.4h3.3l4.4-3.6v12.4l-4.4-3.6H3.8z" />;
}

function shapes(name: ControlIconName) {
  switch (name) {
    case "previous":
      return (
        <>
          <rect class="solid" x="5" y="5.8" width="2.2" height="12.4" rx="0.5" />
          <path class="solid" d="M19 6.2v11.6L10.2 12z" />
        </>
      );
    case "play":
      return <path class="solid" d="M8.6 5.6v12.8L18.8 12z" />;
    case "pause":
      return (
        <>
          <rect class="solid" x="6.6" y="5.8" width="3.4" height="12.4" rx="0.7" />
          <rect class="solid" x="14" y="5.8" width="3.4" height="12.4" rx="0.7" />
        </>
      );
    case "next":
      return (
        <>
          <rect class="solid" x="16.8" y="5.8" width="2.2" height="12.4" rx="0.5" />
          <path class="solid" d="M5 6.2v11.6L13.8 12z" />
        </>
      );
    case "repeat":
      return (
        <>
          <path class="line" d="M4.6 12.2V9.6a3 3 0 0 1 3-3h9" />
          <path class="solid" d="M16.4 4.2l3.3 2.4-3.3 2.4z" />
          <path class="line" d="M19.4 11.8v2.6a3 3 0 0 1-3 3h-9" />
          <path class="solid" d="M7.6 15l-3.3 2.4 3.3 2.4z" />
          <path class="line thin" d="M10.9 10.6l1.6-1.2v5.2" />
        </>
      );
    case "endless":
      return (
        <path
          class="line"
          d="M12 12c-1.9-2.5-3.5-3.8-5.2-3.8a3.8 3.8 0 0 0 0 7.6c1.7 0 3.3-1.3 5.2-3.8zm0 0c1.9 2.5 3.5 3.8 5.2 3.8a3.8 3.8 0 0 0 0-7.6c-1.7 0-3.3 1.3-5.2 3.8z"
        />
      );
    case "shuffle":
      return (
        <>
          <path class="line" d="M3.8 7.2h2.4c1.5 0 2.4.6 3.2 1.8l4.4 6.2c.8 1.2 1.7 1.8 3.2 1.8h1.4" />
          <path class="line" d="M3.8 16.8h2.4c1.5 0 2.4-.6 3.2-1.8l4.4-6.2c.8-1.2 1.7-1.8 3.2-1.8h1.4" />
          <path class="solid" d="M17.4 4.6l3.2 2.6-3.2 2.6z" />
          <path class="solid" d="M17.4 14.2l3.2 2.6-3.2 2.6z" />
        </>
      );
    case "quieter":
      return (
        <>
          <Speaker />
          <path class="line" d="M14.6 12h5.6" />
        </>
      );
    case "louder":
      return (
        <>
          <Speaker />
          <path class="line" d="M14.6 12h5.6M17.4 9.2v5.6" />
        </>
      );
  }
}

/** Eigene Symbole der Steuerleiste (keine fremden Zeichensätze oder Bilder: so bleiben Lizenz und CSP einfach). */
export function ControlIcon({ name }: { readonly name: ControlIconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="control-icon">
      {shapes(name)}
    </svg>
  );
}

const STAR = "M12 3.4l2.65 5.37 5.93.86-4.29 4.18 1.01 5.9L12 16.92l-5.3 2.79 1.01-5.9L3.42 9.63l5.93-.86z";

/** Pfeil am Countdown wie am Menüband von Word: nach oben klappt zu, nach unten auf. */
export function ChevronIcon({ up }: { readonly up: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="control-icon chevron-icon">
      <path class="line" d={up ? "M6.5 14.5l5.5-5.5 5.5 5.5" : "M6.5 9.5l5.5 5.5 5.5-5.5"} />
    </svg>
  );
}

/** Stern neben dem Titel: hohl, solange das Lied kein Favorit ist; gefüllt, wenn es einer ist. */
export function StarIcon({ filled }: { readonly filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="control-icon star-icon">
      <path class={filled ? "solid" : "line thin"} d={STAR} />
    </svg>
  );
}
