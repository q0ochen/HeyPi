import { render } from "preact";
import { browserStore, reloadOnNewToken, screenToken } from "../settings";
import { Monitor } from "./Monitor";
import "./monitor.css";

const token = screenToken(browserStore());
reloadOnNewToken();

const root = document.getElementById("monitor");
if (root !== null) {
  root.replaceChildren();
  render(<Monitor token={token} />, root);
}
