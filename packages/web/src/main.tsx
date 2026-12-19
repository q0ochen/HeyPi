import { render } from "preact";
import { App } from "./app";
import { createSpeechRecognizer } from "./platform/recognition";
import { createBrowserSpeaker } from "./platform/speech";
import { browserStore, Settings, tokenFromHash } from "./settings";
import "./styles.css";

const settings = new Settings(browserStore());

// https://hey.pi.e-ip.eu/#token=… speichert den Schlüssel und nimmt ihn wieder aus der Adresse.
const fromHash = tokenFromHash(location.hash);
if (fromHash !== null) {
  settings.token = fromHash;
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}

// Merkt sich die Oberfläche (public/sw.js): HeyPi geht dann auch auf, wenn der Pi weg ist, und zeigt die Statuszeile.
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);

const root = document.getElementById("app");
if (root !== null) {
  root.replaceChildren();
  render(<App settings={settings} recognizer={createSpeechRecognizer()} speaker={createBrowserSpeaker()} />, root);
}
