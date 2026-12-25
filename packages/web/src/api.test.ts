import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("Befehl, auf den keine Antwort kommt", () => {
  const OFFLINE = "HeyPi ist gerade nicht erreichbar. Bist du im Heimnetz oder im VPN?";
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Attrappe des Pi: Der Befehl dauert `ms` (ohne Angabe: ewig). `life` antwortet auf die Nachfrage Nummer 0, 1, …; `null`: gar nicht. */
  function pi(life: (probe: number) => Response | null | Promise<Response>, ms?: number) {
    const probes: RequestInit[] = [];
    const orders: RequestInit[] = [];
    const fetchImpl: FetchLike = (url, init) => {
      if (url === "/api/gesund") {
        probes.push(init);
        const response = life(probes.length - 1);
        return response === null ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(response);
      }
      orders.push(init);
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("abgebrochen", "AbortError")));
        if (ms !== undefined) setTimeout(() => resolve(new Response(JSON.stringify({ verstanden: true, aktion: "play", antwort: "Ich spiele Norah Jones." }))), ms);
      });
    };
    return { api: createApi("x", fetchImpl), probes, orders };
  }
  const healthy = () => new Response(JSON.stringify({ ok: true, version: "0.0.0" }));
  /** Was aus dem Befehl geworden ist, ohne darauf zu warten. */
  const outcome = (promise: Promise<{ readonly antwort: string }>) => {
    const result: { text: string | null } = { text: null };
    promise.then(
      (response) => (result.text = response.antwort),
      (error: unknown) => (result.text = error instanceof ApiError ? `${error.status}: ${error.message}` : String(error)),
    );
    return result;
  };

  it("bricht ab, sobald der Pi auch auf die Nachfrage schweigt", async () => {
    const { api, probes, orders } = pi(() => null);
    const result = outcome(api.command(["Pause"]));
    await vi.advanceTimersByTimeAsync(1_900);
    expect(probes).toHaveLength(0);
    expect(result.text).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(result.text).toBe(`0: ${OFFLINE}`);
    expect(orders[0]?.signal?.aborted).toBe(true);
    // Die Nachfrage selbst wartet auch nicht endlos.
    expect(probes[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("gilt auch für den Neustart", async () => {
    const result = outcome(pi(() => null).api.reboot());
    await vi.advanceTimersByTimeAsync(2_100);
    expect(result.text).toBe(`0: ${OFFLINE}`);
  });

  it("lässt einem langsamen Befehl Zeit, solange der Pi da ist, und hört dann auf zu fragen", async () => {
    const { api, probes } = pi(healthy, 30_000);
    const result = outcome(api.command(["spiel Norah Jones"]));
    await vi.advanceTimersByTimeAsync(29_900);
    expect(result.text).toBeNull();
    expect(probes).toHaveLength(14);
    await vi.advanceTimersByTimeAsync(200);
    expect(result.text).toBe("Ich spiele Norah Jones.");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(probes).toHaveLength(14);
  });

  it("fragt nicht weiter, wenn die Antwort kommt, während eine Nachfrage läuft", async () => {
    const { api, probes } = pi(() => new Promise((resolve) => setTimeout(() => resolve(healthy()), 500)), 2_200);
    const result = outcome(api.command(["Pause"]));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(result.text).toBe("Ich spiele Norah Jones.");
    expect(probes).toHaveLength(1);
  });

  it("merkt, wenn die Verbindung mittendrin abreißt", async () => {
    const { api, probes } = pi((probe) => (probe < 2 ? healthy() : null));
    const result = outcome(api.command(["spiel Norah Jones"]));
    await vi.advanceTimersByTimeAsync(5_900);
    expect(result.text).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(probes).toHaveLength(3);
    expect(result.text).toBe(`0: ${OFFLINE}`);
  });

  it("nimmt auch eine Fehlermeldung als Lebenszeichen", async () => {
    const { api } = pi(() => new Response("<html>502 Bad Gateway</html>", { status: 502 }), 5_000);
    const result = outcome(api.command(["Pause"]));
    await vi.advanceTimersByTimeAsync(5_100);
    expect(result.text).toBe("Ich spiele Norah Jones.");
  });

  it("fragt bei einem schnellen Befehl gar nicht nach", async () => {
    const { api, probes, orders } = pi(healthy, 300);
    const result = outcome(api.command(["Pause"]));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(result.text).toBe("Ich spiele Norah Jones.");
    expect(orders).toHaveLength(1);
    expect(probes).toHaveLength(0);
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

  it("schickt POST /api/powerline und gibt den Zeitpunkt der Anforderung weiter", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      const body = { verstanden: true, aktion: "powerline", antwort: "Der Powerline-Adapter am Pi startet neu.", angefordert: "2026-12-25T00:31:05.000Z" };
      return new Response(JSON.stringify(body), { status: 202 });
    };
    const response = await createApi("geheim-0123456789", fetchImpl).powerline();
    expect(response).toMatchObject({ aktion: "powerline", angefordert: "2026-12-25T00:31:05.000Z" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("/api/powerline");
    expect(calls[0]?.init.method).toBe("POST");
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe("Bearer geheim-0123456789");
  });

  it("gibt beim Powerline-Neustart den Satz des Pi weiter, wenn er schon läuft", async () => {
    const fetchImpl: FetchLike = async () =>
      new Response(JSON.stringify({ verstanden: false, aktion: "unknown", antwort: "Der Powerline-Adapter startet gerade schon neu." }), { status: 409 });
    await expect(createApi("geheim-0123456789", fetchImpl).powerline()).rejects.toMatchObject({
      status: 409,
      message: "Der Powerline-Adapter startet gerade schon neu.",
    });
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
