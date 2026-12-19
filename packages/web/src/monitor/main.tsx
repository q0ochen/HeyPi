import { render } from "preact";
import { browserStore, screenToken } from "../settings";
import { Monitor } from "./Monitor";
import "./monitor.css";

const token = screenToken(browserStore());

const root = document.getElementById("monitor");
if (root !== null) {
  root.replaceChildren();
  render(<Monitor token={token} />, root);
}
