import { describe, expect, it } from "vitest";
import { ApiError, authorizationValue, createApi, describeMusic, UnauthorizedError, type FetchLike, type StatusResponse } from "./api";

function respond(status: number, body: unknown): FetchLike {
  return async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("Schnittstelle zum Pi", () => {
  it("schickt alle Kandidaten mit dem Zugangsschlüssel", async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const fetch: FetchLike = async (url, init) => {
      sent.push({ url, init });
      return new Response(JSON.stringify({ verstanden: true, aktion: "pause", antwort: "Pause.", erkannt: "Pause" }));
    };
    const response = await createApi("geheim-0123456789", fetch).command(["Pause", "Pausen"]);
    expect(response.antwort).toBe("Pause.");
    expect(sent[0].url).toBe("/api/befehl");
    expect(sent[0].init.method).toBe("POST");
    expect(sent[0].init.headers).toEqual({ "Content-Type": "application/json", Authorization: "Bearer geheim-0123456789" });
    expect(JSON.parse(String(sent[0].init.body))).toEqual({ kandidaten: ["Pause", "Pausen"] });
  });

  it("erkennt einen abgelehnten Schlüssel", async () => {
    await expect(createApi("x", respond(401, { antwort: "nein" })).status()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("gibt die vorlesbare Antwort des Pi bei Fehlern weiter", async () => {
    await expect(createApi("x", respond(400, { antwort: "Das konnte ich nicht lesen." })).command(["?"])).rejects.toMatchObject({
      status: 400,
      message: "Das konnte ich nicht lesen.",
    });
  });

  it("meldet, wenn der Pi nicht erreichbar ist", async () => {
    const offline: FetchLike = async () => {
      throw new TypeError("Failed to fetch");
    };
    const error = await createApi("x", offline).status().catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe("HeyPi ist gerade nicht erreichbar. Bist du im Heimnetz oder im VPN?");
  });

  it("wartet beim Status nicht endlos (ohne VPN käme nie eine Antwort)", async () => {
    let signal: AbortSignal | null | undefined;
    await createApi("x", async (_url, init) => {
      signal = init.signal;
      return new Response("{}");
    }).status();
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("behandelt eine Antwort ohne JSON wie Nichterreichbarkeit", async () => {
    await expect(createApi("x", respond(200, "<html>Fritzbox</html>")).status()).rejects.toMatchObject({ status: 200 });
  });
});

describe("Neustart", () => {
  it("schickt POST /api/neustart mit dem Schlüssel und gibt die Antwort weiter", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ verstanden: true, aktion: "reboot", antwort: "Der Pi startet neu." }), { status: 202 });
    };
    const response = await createApi("geheim-0123456789", fetchImpl).reboot();
    expect(response.antwort).toBe("Der Pi startet neu.");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("/api/neustart");
    expect(calls[0]?.init.method).toBe("POST");
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe("Bearer geheim-0123456789");
  });
});

describe("Kopfzeilen über die Musik", () => {
  const status = (musik: Partial<StatusResponse["musik"]>): StatusResponse => ({
    version: "0.1.0",
    musik: { erreichbar: true, zustand: "idle", titel: null, kuenstler: null, art: null, lautstaerke: 30, ...musik },
  });
  type Star = "on" | "off" | "unknown" | null;
  const lines = (lead: string, title: string | null, station: boolean, star: Star = null, volume = "Lautstärke 30 %") => ({ lead, title, station, star, volume });

  it.each([
    [null, lines("Verbinde …", null, false, null, "Lautstärke …")],
    [status({}), lines("Keine Musik", null, false)],
    [status({ zustand: "playing", titel: "Hallelujah", kuenstler: "Jeff Buckley", art: "track", favorit: false }), lines("▶", "Hallelujah – Jeff Buckley", true, "off")],
    [status({ zustand: "playing", titel: "Hallelujah", kuenstler: "Jeff Buckley", art: "track", favorit: true }), lines("▶", "Hallelujah – Jeff Buckley", true, "on")],
    [status({ zustand: "playing", titel: "BAYERN 3", art: "radio", lautstaerke: null, favorit: null }), lines("▶", "BAYERN 3", false, "unknown", "Lautstärke unbekannt")],
    [status({ zustand: "paused", titel: "Hallelujah", kuenstler: "Jeff Buckley", art: "track", favorit: false }), lines("Pause:", "Hallelujah – Jeff Buckley", true, "off")],
    // Ältere Fassungen von HeyPi schicken art und favorit nicht.
    [status({ zustand: "playing", titel: "Hallelujah", art: undefined }), lines("▶", "Hallelujah", false, "unknown")],
    [
      status({ erreichbar: false, lautstaerke: null, fehler: "Music Assistant antwortet gerade nicht." }),
      lines("Music Assistant antwortet gerade nicht.", null, false, null, "Lautstärke unbekannt"),
    ],
  ])("%#: %o", (input, expected) => {
    expect(describeMusic(input)).toEqual(expected);
  });
});

describe("Header für den Siri-Kurzbefehl", () => {
  it("ist „Bearer“, ein Leerzeichen und der Schlüssel", () => {
    expect(authorizationValue("geheim-0123456789")).toBe("Bearer geheim-0123456789");
  });
});
