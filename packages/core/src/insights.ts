/**
 * Der Schlüssel für die Einblicke auf der Statusseite (Ordner status/).
 *
 * Die Statusseite liegt öffentlich beim Webhoster. Die Werte hinter der Zeile zeigt sie nur, wenn man aus HeyPi kommt: Der Link
 * dorthin bringt einen eigenen Schlüssel mit. HeyPi leitet ihn aus dem Zugangsschlüssel ab (HMAC-SHA-256), denn der soll selbst
 * nie beim Webhoster landen; zurückrechnen lässt er sich nicht. Die Statusseite kennt vom abgeleiteten Schlüssel nur den
 * Fingerabdruck (SHA-256), der Pi schickt ihn mit jeder Meldung. Ein neuer Zugangsschlüssel macht alte Links also wertlos.
 *
 * Web Crypto arbeitet im Browser (nur über https oder auf demselben Rechner) und in Node gleich.
 */
const PURPOSE = "heypi statusseite einblicke";

const bytes = (text: string) => new TextEncoder().encode(text);

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Der abgeleitete Schlüssel: 64 Zeichen hexadezimal. */
export async function insightKey(token: string): Promise<string> {
  const secret = await crypto.subtle.importKey("raw", bytes(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", secret, bytes(PURPOSE)));
}

/** Sein Fingerabdruck, mit dem die Statusseite ihn prüft: 64 Zeichen hexadezimal. */
export async function insightFingerprint(token: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", bytes(await insightKey(token))));
}
