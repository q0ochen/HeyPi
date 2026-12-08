import { render } from "preact";
import { browserStore, tokenFromHash } from "../settings";
import { Monitor } from "./Monitor";
import "./monitor.css";

/** Der Monitor merkt sich seinen eigenen (Nur-Lese-)Schlüssel; sonst gilt der Schlüssel der Web-App. */
const MONITOR_KEY = "heypi.monitor";
const APP_KEY = "heypi.zugang";

const store = browserStore();

function read(key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

let token = tokenFromHash(location.hash);
if (token !== null && store !== null) {
  try {
    store.setItem(MONITOR_KEY, token);
    // Schlüssel aus der Adresse nehmen; nach einem Neuladen gilt der gespeicherte.
    history.replaceState(null, "", `${location.pathname}${location.search}`);
  } catch {
    // Ohne Speicher bleibt der Schlüssel in der Adresse.
  }
}
token ??= read(MONITOR_KEY) ?? read(APP_KEY);

const root = document.getElementById("monitor");
if (root !== null) {
  root.replaceChildren();
  render(<Monitor token={token} />, root);
}
