#!/usr/bin/env python3
"""Prüft den Melder des Pi mit Attrappen: python3 status/test/test_statusmelder.py"""
import http.server
import importlib.machinery
import importlib.util
import json
import os
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest

HIER = os.path.dirname(os.path.abspath(__file__))
PROGRAMM = os.path.join(HIER, "..", "pi", "statusmelder")
sys.dont_write_bytecode = True


def laden():
    lader = importlib.machinery.SourceFileLoader("statusmelder", PROGRAMM)
    modul = importlib.util.module_from_spec(importlib.util.spec_from_loader("statusmelder", lader))
    lader.exec_module(modul)
    return modul


def datei(pfad, inhalt, modus=0o644):
    os.makedirs(os.path.dirname(pfad), exist_ok=True)
    with open(pfad, "w", encoding="utf-8") as f:
        f.write(inhalt)
    os.chmod(pfad, modus)


class Server(http.server.BaseHTTPRequestHandler):
    """Attrappe der Statusseite."""
    code, inhalt, anfragen = 200, '{"ok":true,"stufe":"gruen","text":"Alles in Ordnung","alle":[]}', []
    heypi = "{}"

    def do_GET(self):
        """HeyPi auf demselben Rechner: /api/statusseite."""
        self.send_response(200 if self.path == "/api/statusseite" else 404)
        self.end_headers()
        self.wfile.write(Server.heypi.encode())

    def do_POST(self):
        text = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        Server.anfragen.append((self.path, self.headers.get("X-Statusmelder-Schluessel"), self.headers.get("Content-Type"), json.loads(text)))
        self.send_response(Server.code)
        self.end_headers()
        self.wfile.write(Server.inhalt.encode())

    def log_message(self, *_):
        pass


class Grundlage(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.w = self.tmp.name
        m = self.m = laden()
        m.EINSTELLUNGEN, m.GEDAECHTNIS, m.LAUFZEIT = (os.path.join(self.w, n) for n in ("konfig", "merk", "lauf"))
        m.BOOT_ID, m.UPTIME, m.SPEICHER, m.THERMOMETER = (os.path.join(self.w, n) for n in ("boot_id", "uptime", "meminfo", "temp"))
        m.WAECHTER_STATUS, m.WAECHTER_EREIGNISSE = os.path.join(self.w, "status.json"), os.path.join(self.w, "ereignisse.json")
        m.HEYPI = "http://127.0.0.1:9/api/statusseite"           # dort antwortet niemand
        datei(m.BOOT_ID, "boot-1\n")
        datei(m.UPTIME, "3700.12 14000.00\n")
        datei(m.SPEICHER, "MemTotal:        8005820 kB\nMemFree:         5000000 kB\nMemAvailable:    6246400 kB\n")
        datei(m.THERMOMETER, "52095\n")
        datei(m.WAECHTER_STATUS, json.dumps({"modus": "kabel", "stand": time.time() - 8, "kabel_gut": True, "kabel_gut_seit": time.time() - 900}))
        datei(m.WAECHTER_EREIGNISSE, json.dumps({"ereignisse": []}))
        self.bin = os.path.join(self.w, "bin")
        self.befehl("vcgencmd", 'echo "throttled=0x0"')
        self.befehl("journalctl", "true")
        # Attrappe für systemctl: Zustände aus Dateien, sonst active
        self.befehl("systemctl", f'''ebene=system; [ "$1" = --user ] && {{ ebene=user; shift; }}
was="$1"; shift
if [ "$was" = is-active ]; then for d in "$@"; do cat "{self.w}/zustand-$d" 2>/dev/null || echo active; done; exit 3; fi
[ "$was" = list-units ] && cat "{self.w}/ausgefallen-$ebene" 2>/dev/null; exit 0''')
        self.pfad = os.environ["PATH"]
        os.environ["PATH"] = self.bin + ":" + self.pfad

    def tearDown(self):
        os.environ["PATH"] = self.pfad
        self.tmp.cleanup()

    def befehl(self, name, text):
        datei(os.path.join(self.bin, name), "#!/bin/bash\n" + text + "\n", 0o755)


class Werte(Grundlage):
    def test_gesunder_pi(self):
        w = self.m.Sammler().werte(True)
        self.assertEqual((w["format"], w["laeuft"], w["sauber"], w["temperatur"], w["drossel"]), (1, 3700, True, 52.1, 0))
        self.assertEqual((w["ram_gesamt"], w["ram_frei"]), (7818, 6100))
        self.assertEqual((w["netz"], w["stoerungen"], w["ausgefallen"]), ("kabel", 0, 0))
        self.assertLessEqual(w["netz_alter"], 10)
        self.assertAlmostEqual(w["netz_dauer"], 900, delta=3)
        self.assertNotIn("stoerung_alter", w)                       # der Wächter kennt keine
        self.assertNotIn("einblicke", w)                            # HeyPi antwortet nicht
        self.assertEqual(set(w["dienste"]), set(self.m.SYSTEMDIENSTE + self.m.BENUTZERDIENSTE))
        self.assertEqual(set(w["dienste"].values()), {"active"})
        self.assertTrue(w["sd_schreibbar"])
        self.assertNotIn("temperatur_dauer", w)
        self.assertEqual((w["fehler_sd"], w["fehler_platte"], w["fehler_speicher"]), (0, 0, 0))

    def test_temperatur_erst_nach_drei_messungen(self):
        s = self.m.Sammler()
        for grad, soll in ((84, None), (70, None), (85, 70), (86, 70), (83, 83)):
            datei(self.m.THERMOMETER, f"{grad}000\n")
            self.assertEqual(s.werte(True).get("temperatur_dauer"), soll)

    def test_fehlende_befehle_sind_kein_absturz(self):
        os.environ["PATH"] = os.path.join(self.w, "leer")
        for n in ("status.json", "temp", "meminfo", "uptime"):
            os.unlink(os.path.join(self.w, n))
        w = self.m.Sammler().werte(None)
        self.assertEqual((w["netz"], w["dienste"]), ("fehlt", {}))
        for n in ("drossel", "temperatur", "ram_frei", "laeuft", "sauber", "fehler_sd"):
            self.assertNotIn(n, w)

    def test_dienst_der_gerade_neu_startet_bekommt_zeit(self):
        datei(os.path.join(self.w, "zustand-heypi"), "activating\n")
        self.m.time.sleep, alt = (lambda _: os.unlink(os.path.join(self.w, "zustand-heypi"))), self.m.time.sleep
        try:
            self.assertEqual(self.m.dienste()["heypi"], "active")
        finally:
            self.m.time.sleep = alt
        datei(os.path.join(self.w, "zustand-cups"), "failed\n")
        self.assertEqual(self.m.dienste()["cups"], "failed")        # ohne Warten

    def test_druckserver_auf_abruf(self):
        datei(os.path.join(self.w, "zustand-cups"), "inactive\n")
        self.assertEqual(self.m.dienste(warten=0)["cups"], "active")          # die Steckdose lauscht
        datei(os.path.join(self.w, "zustand-cups.socket"), "inactive\n")
        self.assertEqual(self.m.dienste(warten=0)["cups"], "inactive")

    def test_ausgefallene_ohne_die_ueberwachten(self):
        datei(os.path.join(self.w, "ausgefallen-system"), "cups.service loaded failed failed CUPS\nfwupd.service loaded failed failed x\n")
        datei(os.path.join(self.w, "ausgefallen-user"), "onedrive.service loaded failed failed y\n")
        self.assertEqual(self.m.ausgefallene(), ["fwupd.service", "onedrive.service"])
        w = self.m.Sammler().werte(True)
        self.assertEqual(w["ausgefallen"], 2)
        self.assertNotIn("fwupd", json.dumps(w))                    # Namen bleiben auf dem Pi

    def test_kernelmeldungen(self):
        self.befehl("journalctl", r'''cat <<'X'
mmc1: error -110 whilst initialising SDIO card
brcmfmac: brcmf_p2p_send_action_frame: Unknown Frame: category 0xa, action 0x8
sd 0:0:0:0: [sda] No Caching mode page found
sd 0:0:0:0: [sda] Assuming drive cache: write through
I/O error, dev mmcblk0, sector 123456 op 0x0:(READ) flags 0x80700
mmc0: Timeout waiting for hardware interrupt.
EXT4-fs error (device mmcblk0p2): ext4_find_entry:1611: inode #2: comm ls: reading directory lblock 0
Buffer I/O error on dev sda1, logical block 0, async page read
Out of memory: Killed process 4242 (chromium) total-vm:1234kB
X''')
        self.assertEqual(self.m.kernel_fehler(), {"fehler_sd": 3, "fehler_platte": 1, "fehler_speicher": 1})

    def test_kernelmeldungen_nur_alle_zehn_minuten(self):
        zaehler = os.path.join(self.w, "zaehler")
        self.befehl("journalctl", f"echo x >> {zaehler}")
        s = self.m.Sammler()
        for _ in range(3):
            s.werte(True)
        self.assertEqual(self.m.lesen(zaehler).count("x"), 1)


    def test_seit_wann_der_weg_laeuft(self):
        jetzt = time.time()
        stand = {"stand": jetzt, "kabel_gut_seit": jetzt - 100, "notweg_seit": jetzt - 200, "ausweich_seit": jetzt - 300}
        for modus, soll in (("kabel", 100), ("notweg", 200), ("ausweich", 300), ("heim", None)):
            datei(self.m.WAECHTER_STATUS, json.dumps({**stand, "modus": modus}))
            w = self.m.Sammler().werte(True)
            self.assertEqual(w["netz"], modus)
            self.assertAlmostEqual(w.get("netz_dauer", -1), soll if soll else -1, delta=3)
        for unsinn in ("neu", ["kabel"], None):
            datei(self.m.WAECHTER_STATUS, json.dumps({**stand, "modus": unsinn}))
            w = self.m.Sammler().werte(True)
            self.assertNotIn("netz", w)
            self.assertNotIn("netz_dauer", w)


class Stoerungen(Grundlage):
    def zaehle(self, *ereignisse, start=900_000):
        """Anzahl der Störungen in 6 Stunden. Vor wie vielen Minuten die letzte war, steht danach in self.letzte; die der letzten
        24 Stunden mit Beginn und Ende in self.tag."""
        jetzt = 1_000_000
        datei(self.m.WAECHTER_EREIGNISSE, json.dumps({"ereignisse": [{"zeit": jetzt - minuten * 60, "text": t} for minuten, t in ereignisse]}))
        w = self.m.netz(jetzt, start)
        self.letzte = None if w["stoerung_alter"] is None else round(w["stoerung_alter"] / 60)
        self.tag = [(round(beginn / 60), round(ende / 60)) for beginn, ende in w["stoerungen_tag"]]
        return w["stoerungen"]

    def test_der_19_dezember(self):
        # Nach dem Messprotokoll: 13:26, 13:43, 13:58 mit langem Ausfall ab 14:01, 14:25 dreimal, 15:07, 15:35 (gesehen um 17:25)
        k = "Kabel gestoert: Fritzbox (192.168.137.1) ueber das Kabel nicht erreichbar."
        ok = "Kabel wieder in Ordnung (war 15 s gestoert)."
        self.assertEqual(self.zaehle((510, k), (380, k), (239, k), (238, ok), (222, k), (207, k), (204, k), (203, "Funk an (Kabel gestoert)."),
                                     (202, "Notweg ueber das Heim-WLAN (Kabel seit 45 s gestoert)."), (186, "Zurueck am Kabel (…)."),
                                     (180, k), (179.6, k), (178, k), (138, k), (110, k)), 6)
        self.assertEqual(self.letzte, 110)
        # Der Tagesverlauf reicht weiter zurück.
        self.assertEqual(self.tag, [(510, 510), (380, 380), (239, 239), (222, 222), (207, 204), (180, 178), (138, 138), (110, 110)])

    def test_die_letzte_darf_laenger_her_sein(self):
        k = "Kabel gestoert: Fritzbox (192.168.137.1) ueber das Kabel nicht erreichbar."
        self.assertEqual((self.zaehle((900, k), (700, k)), self.letzte, self.tag), (0, 700, [(900, 900), (700, 700)]))
        self.assertEqual((self.zaehle((1500, k), (1441, k), (1439, k)), self.letzte, self.tag), (0, 1439, [(1441, 1439)]))
        self.assertEqual((self.zaehle((364, k), (361, k), (358, k)), self.tag), (1, [(364, 358)]))      # sie dauerte bis in die 6 Stunden hinein
        self.assertEqual((self.zaehle((900, "Kabel wieder in Ordnung (war 15 s gestoert).")), self.letzte, self.tag), (0, None, []))

    def test_hochfahren_ist_keine_stoerung(self):
        k = "Kabel gestoert: keine Adresse am Kabel."
        s = "Funk an (nach dem Start, bis das Kabel 5 Minuten am Stueck traegt)."
        self.assertEqual(self.zaehle((60, s), (59.9, k)), 0)
        self.assertIsNone(self.letzte)
        self.assertEqual(self.zaehle((60, k), start=3630), 0)
        self.assertEqual(self.zaehle((60, s), (50, k)), 1)

    def test_internetausfall_zaehlt_mit(self):
        self.assertEqual(self.zaehle((100, "Kein Internet ueber das Kabel (Fritzbox erreichbar, aber kein Internet (IPv4))."),
                                     (90, "Internet ueber das Kabel wieder da (Ausfall 600 s).")), 1)

    def test_unsinn(self):
        for x in (None, {}, [None, 3, {"zeit": "x", "text": "Kabel gestoert: x"}, {"zeit": 1}]):
            self.assertEqual(self.m.stoerungen(x, 0), [])


class Neustart(Grundlage):
    def start(self, boot):
        datei(self.m.BOOT_ID, boot + "\n")
        return self.m.start_merken()

    def test_sauber_und_unsauber(self):
        self.assertIsNone(self.start("a"))          # erster Lauf: unbekannt
        self.assertIsNone(self.start("a"))          # nur der Dienst neu gestartet
        self.m.ende_merken()
        self.assertIs(self.start("b"), True)        # sauber heruntergefahren
        self.assertIs(self.start("b"), True)
        self.assertIs(self.start("c"), False)       # ohne Ende-Vermerk: Absturz oder Strom weg
        self.m.ende_merken()
        self.assertIs(self.start("c"), False)       # Dienst angehalten und wieder gestartet, gleicher Start des Pi
        self.assertIs(self.start("d"), False)
        self.m.ende_merken()
        self.assertIs(self.start("e"), True)

    def test_gesperrte_sd_karte(self):
        datei(os.path.join(self.w, "merk"), "kein Ordner")      # Schreiben scheitert
        self.assertIsNone(self.m.start_merken())
        self.m.ende_merken()


class Melden(Grundlage):
    def setUp(self):
        super().setUp()
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Server)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        Server.code, Server.anfragen = 200, []
        Server.inhalt, Server.heypi = '{"ok":true,"stufe":"gruen","text":"Alles in Ordnung","alle":[]}', "{}"
        self.ziel = f"http://127.0.0.1:{self.server.server_port}/"
        datei(os.path.join(self.m.EINSTELLUNGEN, "adresse"), self.ziel + "\n")
        datei(os.path.join(self.m.EINSTELLUNGEN, "kopf"), "X-Statusmelder-Schluessel: ganz-geheim\n", 0o600)
        for n in ("http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"):
            os.environ.pop(n, None)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        super().tearDown()

    def test_meldung(self):
        antwort, grund = self.m.melden({"format": 1, "last": 0.3})
        self.assertEqual((antwort["stufe"], grund), ("gruen", ""))
        self.assertEqual(Server.anfragen, [("/melden.php", "ganz-geheim", "application/json", {"format": 1, "last": 0.3})])

    def test_einblicke_fingerabdruck_von_heypi(self):
        self.m.HEYPI = self.ziel + "api/statusseite"
        abdruck = "0123456789abcdef" * 4
        Server.heypi = json.dumps({"einblicke": abdruck})
        self.assertEqual(self.m.einblicke(), abdruck)
        self.assertEqual(self.m.Sammler().werte(True)["einblicke"], abdruck)
        # HeyPi vor 0.2.13 kennt die Adresse nicht, und Unsinn geht nicht weiter.
        for antwort in ('{"verstanden":false,"fehler":"Nicht gefunden."}', "<html>", "[]", '{"einblicke":null}', '{"einblicke":"kurz"}', json.dumps({"einblicke": abdruck + "\n"})):
            Server.heypi = antwort
            self.assertIsNone(self.m.einblicke(), antwort)

    def test_schluessel_nicht_in_der_prozessliste(self):
        echt = subprocess.run(["bash", "-c", "command -v curl"], capture_output=True, text=True, env={"PATH": self.pfad}).stdout.strip()
        self.befehl("curl", f'printf "%s\\n" "$@" > {self.w}/aufruf; exec {echt} "$@"')
        self.assertTrue(self.m.melden({"format": 1})[0])
        aufruf = self.m.lesen(os.path.join(self.w, "aufruf"))
        self.assertIn("melden.php", aufruf)
        self.assertNotIn("geheim", aufruf)
        self.assertNotIn("format", aufruf)

    def test_stoerungen(self):
        Server.code, Server.inhalt = 403, '{"ok":false,"fehler":"Der Schlüssel stimmt nicht."}'
        self.assertEqual(self.m.melden({}), (None, "Statusseite antwortet mit 403: Der Schlüssel stimmt nicht."))
        Server.code, Server.inhalt = 200, "<html>Wartungsarbeiten</html>"       # 200, aber nicht unsere Seite
        self.assertEqual(self.m.melden({}), (None, "Statusseite antwortet mit 200"))
        Server.inhalt = '{"stufe":"gruen","text":"Alles in Ordnung"}'            # lesbar, aber nicht angenommen
        self.assertEqual(self.m.melden({}), (None, "Statusseite antwortet mit 200"))
        datei(os.path.join(self.m.EINSTELLUNGEN, "adresse"), "http://127.0.0.1:9/\n")
        self.assertEqual(self.m.melden({}), (None, "Statusseite nicht erreichbar"))
        os.unlink(os.path.join(self.m.EINSTELLUNGEN, "adresse"))
        self.assertEqual(self.m.melden({}), (None, "keine Statusseite eingetragen"))

    def test_dienst_von_anfang_bis_ende(self):
        """Echter Prozess: meldet, übersteht einen Ausfall, vermerkt beim Beenden ein sauberes Ende."""
        Server.code = 500
        skript = f"""
import sys; sys.dont_write_bytecode = True; sys.path.insert(0, {HIER!r})
from test_statusmelder import laden
m = laden()
for n, v in {[(n, getattr(self.m, n)) for n in ("EINSTELLUNGEN", "GEDAECHTNIS", "LAUFZEIT", "BOOT_ID", "UPTIME", "SPEICHER", "THERMOMETER", "WAECHTER_STATUS", "WAECHTER_EREIGNISSE", "HEYPI")]!r}: setattr(m, n, v)
echt = m.time.sleep
m.time.sleep = lambda s: echt(0.3)
m.dienst()
"""
        p = subprocess.Popen([sys.executable, "-c", skript], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        warten = lambda f: next((True for _ in range(100) if f() or time.sleep(0.1)), False)
        self.assertTrue(warten(lambda: len(Server.anfragen) >= 2))
        Server.code = 200
        n = len(Server.anfragen)
        self.assertTrue(warten(lambda: len(Server.anfragen) >= n + 2))
        Server.inhalt = '{"ok":true,"stufe":"orange","text":"A (+1)","alle":["A","B"]}'
        self.assertTrue(warten(lambda: len(Server.anfragen) >= n + 4))
        self.assertIs(self.m.json_lesen(os.path.join(self.m.GEDAECHTNIS, "start.json"))["ende"], False)
        p.send_signal(signal.SIGTERM)
        aus = p.communicate(timeout=10)[0]
        self.assertEqual(p.returncode, 0, aus)
        self.assertIs(self.m.json_lesen(os.path.join(self.m.GEDAECHTNIS, "start.json"))["ende"], True)
        zeilen = aus.splitlines()
        self.assertEqual(zeilen[0], f"statusmelder {self.m.FASSUNG} läuft, Statusseite {self.ziel}")
        self.assertEqual(zeilen[1], "Meldung nicht angekommen: Statusseite antwortet mit 500")
        self.assertEqual(zeilen[2:], ["Meldung klappt wieder nach 1 Min.", "gruen: Alles in Ordnung", "orange: A · B", "beendet"])   # nur Änderungen

    def test_einmal_und_stand(self):
        aus = []
        self.m.print = lambda *a: aus.append(" ".join(map(str, a)))
        self.assertEqual(self.m.stand(), 1)
        self.assertEqual(self.m.einmal(), 0)
        self.assertEqual(self.m.stand(), 0)
        text = "\n".join(aus)
        self.assertIn("gruen – Alles in Ordnung", text)
        self.assertIn("7 von 7 laufen", text)
        self.assertIn("noch zu: HeyPi ab 0.2.13 muss laufen", text)
        self.assertEqual(stat.S_IMODE(os.stat(self.m.LAUFZEIT).st_mode), 0o700)


if __name__ == "__main__":
    unittest.main()
