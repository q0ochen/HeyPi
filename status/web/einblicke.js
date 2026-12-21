/*
 * Hält die Statusseite frisch und holt die Einblicke dazu, wenn man aus HeyPi kommt.
 *
 * Der Link aus HeyPi bringt den Schlüssel im #-Teil der Adresse mit. Den schickt kein Browser von sich aus an den Server; von
 * hier geht er nur im Kopf der Anfrage mit. Dieser Browser merkt ihn sich, und aus der Adresszeile verschwindet er.
 * Alles andere macht PHP: Hier wird nur die neue Fassung der Seite geholt und eingesetzt und im Tagesverlauf abgelesen.
 */
(() => {
  "use strict";
  const FACH = "einblicke";
  const TAKT = 60_000;
  const seite = location.pathname + location.search;

  /** Der Speicher kann gesperrt sein (privates Surfen); dann gilt der Schlüssel nur, solange die Seite offen ist. */
  const speicher = (tun) => {
    try {
      return tun(localStorage) ?? null;
    } catch {
      return null;
    }
  };

  let schluessel = /^#einblicke=([0-9a-f]{64})$/.exec(location.hash)?.[1] ?? null;
  if (schluessel !== null) {
    speicher((fach) => fach.setItem(FACH, schluessel));
    if (speicher((fach) => fach.getItem(FACH)) === schluessel) history.replaceState(null, "", seite);
  } else {
    schluessel = speicher((fach) => fach.getItem(FACH));
  }
  // Schon vor dem ersten Bild: Mit Einblicken steht die Zeile oben, sonst in der Mitte.
  document.documentElement.classList.toggle("mit-einblicken", schluessel !== null);

  /**
   * Im Tagesverlauf ablesen: Statt der Zusammenfassung stehen dort die Angaben zu einem der Fächer, statt der Überschrift sein
   * Zeitfenster, und ein Strich zeigt, wo es liegt.
   */
  const VERLAUF = ".tag .angaben";
  const ueberschrift = (verlauf, zeit) => {
    const titel = verlauf.parentElement.querySelector("h2 .titel");
    const fenster = verlauf.parentElement.querySelector("h2 .fenster");
    if (titel === null || fenster === null) return;
    titel.hidden = zeit !== null;
    fenster.hidden = zeit === null;
    fenster.textContent = zeit ?? "";
  };
  const ablesen = (verlauf, stelle) => {
    const faecher = JSON.parse(verlauf.parentElement.querySelector("script").textContent);
    const fach = Math.max(0, Math.min(faecher.length - 1, stelle));
    verlauf.dataset.fach = fach;
    verlauf.classList.add("liest");
    const zeilen = verlauf.querySelectorAll(".dann");
    // Ohne Temperatur fehlt die obere Zeile.
    faecher[fach].zeilen.slice(-zeilen.length).forEach(([wert, dazu], zeile) => {
      const klein = document.createElement("small");
      klein.textContent = dazu;
      zeilen[zeile].replaceChildren(...(dazu === "" ? [wert] : [`${wert} `, klein]));
    });
    ueberschrift(verlauf, faecher[fach].zeit);
    for (const zeiger of verlauf.querySelectorAll(".zeiger")) zeiger.style.left = `${((fach + 0.5) / faecher.length) * 100}%`;
  };
  const weglegen = () => {
    const verlauf = document.querySelector(".liest");
    if (verlauf === null) return;
    verlauf.classList.remove("liest");
    ueberschrift(verlauf, null);
  };

  let gehalten = false;
  const zeigen = (ereignis) => {
    const verlauf = ereignis.target.closest?.(VERLAUF) ?? null;
    if (verlauf === null) return weglegen();
    gehalten = ereignis.pointerType !== "mouse";
    const { left, width } = verlauf.querySelector(".bild").getBoundingClientRect();
    ablesen(verlauf, Math.floor(((ereignis.clientX - left) / width) * 144));
  };
  document.addEventListener("pointerdown", zeigen);
  document.addEventListener("pointermove", zeigen);
  document.addEventListener("pointerup", () => void (gehalten = false));
  // Aus der Berührung wurde ein Schieben der Seite.
  document.addEventListener("pointercancel", () => {
    gehalten = false;
    weglegen();
  });
  document.addEventListener("keydown", (ereignis) => {
    const verlauf = ereignis.target.closest?.(VERLAUF) ?? null;
    const schritt = { ArrowLeft: -1, ArrowRight: 1 }[ereignis.key];
    if (verlauf === null || schritt === undefined) return;
    ereignis.preventDefault();
    ablesen(verlauf, Number(verlauf.dataset.fach ?? 144) + schritt);
  });

  let laeuft = false;
  const erneuern = async () => {
    if (laeuft || gehalten || document.visibilityState !== "visible") return;
    laeuft = true;
    try {
      const antwort = await fetch(seite, {
        cache: "no-store",
        credentials: "omit",
        headers: schluessel === null ? {} : { "X-Einblicke-Schluessel": schluessel },
      });
      const neu = new DOMParser().parseFromString(await antwort.text(), "text/html");
      if (!antwort.ok || neu.querySelector("main h1") === null) throw new Error("keine Statusseite");
      const offen = document.querySelector(".liest")?.dataset.fach;
      const tastatur = document.activeElement?.matches(VERLAUF) ?? false;
      for (const teil of ["title", 'link[rel="icon"]', "main"]) document.querySelector(teil).replaceWith(neu.querySelector(teil));
      const verlauf = document.querySelector(VERLAUF);
      if (offen !== undefined && verlauf !== null) ablesen(verlauf, Number(offen));
      if (tastatur) verlauf?.focus({ preventScroll: true });
      const zugang = antwort.headers.get("X-Einblicke");
      document.documentElement.classList.toggle("mit-einblicken", zugang === "ja");
      // Ein abgelehnter Schlüssel hilft auch beim nächsten Mal nicht.
      if (zugang === "nein") speicher((fach) => fach.removeItem(FACH));
    } catch {
      document.querySelector(".getrennt").hidden = false;
    } finally {
      laeuft = false;
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    if (schluessel !== null) void erneuern();
    setInterval(erneuern, TAKT);
    document.addEventListener("visibilitychange", erneuern);
  });
})();
