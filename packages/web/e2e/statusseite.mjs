// Attrappe der Statusseite (Ordner status/) für die Browsertests: GET /?json liefert die Zeile,
// POST /stellen setzt sie ({ "stufe", "text" }); { "aus": true } lässt sie mit 503 antworten.
import { createServer } from "node:http";

let state = { stufe: "gruen", text: "Alles in Ordnung" };
createServer((request, response) => {
  if (request.method === "POST") {
    let body = "";
    request.on("data", (chunk) => (body += chunk)).on("end", () => {
      state = JSON.parse(body);
      response.end("ok");
    });
    return;
  }
  response.writeHead(state.aus === true ? 503 : 200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  response.end(JSON.stringify({ name: "1337-Pi", alle: [], fassung: "1.0", ...state }));
}).listen(Number(process.env.PORT), "127.0.0.1");
