/*
 * Hält die Statusseite frisch und holt die Einblicke dazu, wenn man aus HeyPi kommt.
 *
 * Der Link aus HeyPi bringt den Schlüssel im #-Teil der Adresse mit. Den schickt kein Browser von sich aus an den Server; von
 * hier geht er nur im Kopf der Anfrage mit. Dieser Browser merkt ihn sich, und aus der Adresszeile verschwindet er.
 * Alles andere macht PHP: Hier wird nur die neue Fassung der Seite geholt und eingesetzt.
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

  let laeuft = false;
  const erneuern = async () => {
    if (laeuft || document.visibilityState !== "visible") return;
    laeuft = true;
    try {
      const antwort = await fetch(seite, {
        cache: "no-store",
        credentials: "omit",
        headers: schluessel === null ? {} : { "X-Einblicke-Schluessel": schluessel },
      });
      const neu = new DOMParser().parseFromString(await antwort.text(), "text/html");
      if (!antwort.ok || neu.querySelector("main h1") === null) throw new Error("keine Statusseite");
      for (const teil of ["title", 'link[rel="icon"]', "main"]) document.querySelector(teil).replaceWith(neu.querySelector(teil));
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
