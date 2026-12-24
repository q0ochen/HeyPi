#!/usr/bin/env python3
"""Prüft den Melder des Pi mit Attrappen: python3 status/test/test_statusmelder.py"""
import datetime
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
        m.UHR_GESTELLT, m.BLOCKGERAETE = os.path.join(self.w, "uhr-gestellt"), os.path.join(self.w, "sys/dev/block")
        # Sicherungen: alles in den Probeordner, auch /proc (für die Suche nach einem Lauf ohne systemd)
        for name, rel in (("ABBILD_KONF", "etc/pi-abbild.conf"), ("ABBILD_ZUSTAND", "var/lib/pi-abbild/zustand"), ("ABBILD_SCHRITT", "run/pi-abbild/schritt"),
                          ("KONTAKTE_KONF", "etc/kontakte-sicherung.conf"), ("KONTAKTE_STATUS", "var/log/kontakte-sicherung.status"),
                          ("EINHAENGUNGEN", "proc/self/mountinfo"), ("NACH_KENNUNG", "dev/disk/by-uuid"), ("PROZESSE", "proc")):
            setattr(m, name, os.path.join(self.w, rel))
        os.makedirs(m.NACH_KENNUNG)
        # BackupDrive: Ordner der Stände und Anmeldung im Probeordner (angelegt nur in den Tests, die sie brauchen)
        m.BACKUPDRIVE_STAENDE = os.path.join(self.w, "home/.local/share/backupdrive/Backup/Kontakte")
        m.BACKUPDRIVE_ANMELDUNG = os.path.join(self.w, "home/.config/backupdrive/refresh_token")
        # Die Websites (ab 1.6): Archive und der Vermerk von backupdrive-websites, auch im Probeordner
        m.WEBSITES_ORDNER = os.path.join(self.w, "home/.local/share/backupdrive/Backup/Websites")
        m.WEBSITES_ZUSTAND = os.path.join(self.w, "home/.local/state/backupdrive/websites.json")
        # Die Google-Kalender (ab 1.7): die Stände in BackupDrive und der Vermerk von kalender-sicherung
        m.KALENDER_ORDNER = os.path.join(self.w, "home/.local/share/backupdrive/Backup/Kalender")
        m.KALENDER_ZUSTAND = os.path.join(self.w, "var/backups/kalender/stand.json")
        datei(m.EINHAENGUNGEN, "29 1 179:2 / / rw,noatime shared:1 - ext4 /dev/mmcblk0p2 rw\n")
        datei(m.BOOT_ID, "6f1c2e0a-93d4-4b55-8c1e-2a7d5e9f0b31\n")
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
if [ "$was" = show ]; then
  [ -e "{self.w}/ohne-timestamp" ] && [[ " $* " == *" --timestamp=unix "* ]] && {{ echo "Unknown option" >&2; exit 1; }}
  erst=1
  while [ $# -gt 0 ]; do
    case "$1" in -p) shift 2; continue;; -*) shift; continue;; esac
    [ $erst = 1 ] || echo; erst=0
    if [ -e "{self.w}/show-$1" ]; then cat "{self.w}/show-$1"; else printf 'Id=%s\\nLoadState=not-found\\nActiveState=inactive\\nUnitFileState=\\n' "$1"; fi
    shift
  done
  exit 0
fi
[ "$was" = list-units ] && cat "{self.w}/ausgefallen-$ebene" 2>/dev/null; exit 0''')
        self.pfad = os.environ["PATH"]
        os.environ["PATH"] = self.bin + ":" + self.pfad

    def tearDown(self):
        os.environ["PATH"] = self.pfad
        self.tmp.cleanup()

    def befehl(self, name, text):
        datei(os.path.join(self.bin, name), "#!/bin/bash\n" + text + "\n", 0o755)

    def einheit(self, name, **eigenschaften):
        """Was „systemctl show“ über eine Einheit sagt."""
        datei(os.path.join(self.w, f"show-{name}"), "".join(f"{k}={v}\n" for k, v in {"Id": name, "LoadState": "loaded", **eigenschaften}.items()))


class Werte(Grundlage):
    def test_gesunder_pi(self):
        w = self.m.Sammler().werte(True)
        self.assertEqual((w["format"], w["start"], w["laeuft"], w["sauber"], w["temperatur"], w["drossel"]), (1, "6f1c2e0a", 3700, True, 52.1, 0))
        self.assertNotIn("aus_dauer", w)                            # nicht bekannt, wann er heruntergefahren wurde
        self.assertNotIn("platte_frei", w)                          # keine Sicherung, keine Platte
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
        # onedrive und dateifach sind das Dateifach, backupdrive steht bei den Sicherungen: Sie zählen nicht als weitere.
        datei(os.path.join(self.w, "ausgefallen-user"), "onedrive.service loaded failed failed y\ndateifach.service loaded failed failed z\n"
              "backupdrive.service loaded failed failed b\npipewire.service loaded failed failed p\n")
        self.assertEqual(self.m.ausgefallene(), ["fwupd.service", "pipewire.service"])
        w = self.m.Sammler().werte(True)
        self.assertEqual(w["ausgefallen"], 2)
        self.assertNotIn("fwupd", json.dumps(w))                    # Namen bleiben auf dem Pi

    def test_das_dateifach_sind_zwei_benutzerdienste(self):
        datei(os.path.join(self.w, "zustand-dateifach"), "failed\n")
        d = self.m.dienste(warten=0)
        self.assertEqual((d["onedrive"], d["dateifach"]), ("active", "failed"))
        aufrufe = os.path.join(self.w, "aufrufe")
        self.befehl("systemctl", f'echo "$*" >> {aufrufe}; [ "$1" = --user ] && shift; shift; for d in "$@"; do echo active; done')
        self.m.dienste(warten=0)
        self.assertIn("--user is-active heypi-squeezelite onedrive dateifach", self.m.lesen(aufrufe))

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
        self.assertEqual(self.m.kernel_fehler(), {"fehler_sd": 3, "fehler_platte": 1, "fehler_speicher": 1, "aussetzer_platte": 0})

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


class Sicherungen(Grundlage):
    """Pi-Abbild und Kontakte: nur gelesen, was auf der SD-Karte und in systemd steht."""
    KONTAKTE_GUT = ("Letzter Lauf: {lauf}\nErgebnis: in Ordnung, unveraendert seit kontakte-2026-12-20_122104.tar.gz (kein neues Archiv noetig)\n"
                    "Karten im Bestand: 870\nStaende in /var/backups/kontakte: 7\nZweites Ziel: in Ordnung: /media/q0ochen/Volume/1337-Pi-Sicherung (0 kopiert, 7 Staende dort)\n")

    def setUp(self):
        super().setUp()
        self.jetzt = int(time.time())

    def abbild(self, zustand=None, aktiv=False, uhr=("active", "enabled")):
        datei(self.m.ABBILD_KONF, "# Einstellungen für pi-abbild\nPLATTE=/media/q0ochen/Volume\nPLATTE_UUID=C04AA7BD4AA7AF1A\nORDNER=1337-Pi-Abbild\nNAME=1337-pi\n"
              "ABSTAND_TAGE=7\nVON=9\nBIS=21\n")
        if zustand is not None:
            datei(self.m.ABBILD_ZUSTAND, "".join(f"{k}={v}\n" for k, v in {"GUT_1": "", "GUT_2": "", "BEGONNEN_1": "", "BEGONNEN_2": "", "ZEIT": "", "DAUER": "",
                                                                            "ERGEBNIS": "", "MELDUNG": "", **zustand}.items()))
        self.einheit("pi-abbild.timer", ActiveState=uhr[0], UnitFileState=uhr[1], NextElapseUSecRealtime=f"@{self.jetzt + 3600}")
        self.einheit("pi-abbild@jetzt.service", ActiveState="activating" if aktiv else "inactive", UnitFileState="static", StateChangeTimestamp=f"@{self.jetzt - 900}")
        self.einheit("pi-abbild@faellig.service", ActiveState="inactive", UnitFileState="static", StateChangeTimestamp="")

    def kontakte(self, text=None, uhr=("active", "enabled"), **dienst):
        datei(self.m.KONTAKTE_KONF, "# Zweites Ziel\nZWEIT_EINHAENGEPUNKT=/media/q0ochen/Volume\nZWEIT_ORDNER=1337-Pi-Sicherung\n")
        if text is not None:
            datei(self.m.KONTAKTE_STATUS, text.format(lauf=time.strftime("%d.%m.%Y %H:%M", time.localtime(self.jetzt - 3600))))
        self.einheit("kontakte-sicherung.timer", ActiveState=uhr[0], UnitFileState=uhr[1], NextElapseUSecRealtime=f"@{self.jetzt + 7200}")
        self.einheit("kontakte-sicherung.service", **{"ActiveState": "inactive", "UnitFileState": "static", **dienst})

    def platte(self, eingehaengt=True, steckt=True):
        datei(self.m.EINHAENGUNGEN, "29 1 179:2 / / rw shared:1 - ext4 /dev/mmcblk0p2 rw\n"
              + ("85 29 8:1 / /media/q0ochen/Volume rw,nosuid shared:2 - ntfs3 /dev/sda1 rw\n" if eingehaengt else ""))
        kennung = os.path.join(self.m.NACH_KENNUNG, "C04AA7BD4AA7AF1A")
        if steckt and not os.path.lexists(kennung):
            os.symlink("../../sda1", kennung)
        elif not steckt and os.path.lexists(kennung):
            os.unlink(kennung)

    def s(self):
        return self.m.Sammler().werte(True).get("sicherungen")

    def test_nicht_eingerichtet(self):
        self.assertIsNone(self.s())

    def test_die_erste_sicherung_laeuft(self):
        self.abbild({"BEGONNEN_1": "ja", "ZEIT": self.jetzt - 1500, "ERGEBNIS": "laeuft"}, aktiv=True)
        datei(self.m.ABBILD_SCHRITT, "Schritt 2 von 5: System kopieren: 8,1 GB von etwa 15,1 GB\n")
        self.kontakte(self.KONTAKTE_GUT)
        self.platte()
        s = self.s()
        a = s["abbild"]
        self.assertEqual((a["uhr"], a["aktiv"], a["ergebnis"], a["abbilder"], a["abstand"], a["schritt"]),
                         ("an", True, "laeuft", 0, 7, "Schritt 2 von 5: System kopieren: 8,1 GB von etwa 15,1 GB"))
        self.assertAlmostEqual(a["lauf_alter"], 1500, delta=3)
        self.assertAlmostEqual(a["uhr_in"], 3600, delta=3)
        self.assertNotIn("gut_alter", a)
        self.assertNotIn("fehlgeschlagen_alter", a)
        k = s["kontakte"]
        self.assertEqual((k["uhr"], k["aktiv"], k["ergebnis"], k["karten"], k["kopie"]), ("an", False, "ok", 870, "ok"))
        self.assertTrue(3600 <= k["alter"] <= 3665, k["alter"])
        self.assertAlmostEqual(k["uhr_in"], 7200, delta=3)
        self.assertEqual(s["platte"], "da")

    def test_fertig_mit_zwei_abbildern(self):
        self.abbild({"GUT_1": self.jetzt - 8 * 86400, "GUT_2": self.jetzt - 2700, "BEGONNEN_1": "ja", "BEGONNEN_2": "ja", "ZEIT": self.jetzt - 100,
                     "DAUER": 2600, "ERGEBNIS": "ok", "MELDUNG": "ohne den neuesten Stand von 2 Datei(en), die sich ständig ändern"})
        datei(self.m.ABBILD_SCHRITT, "Schritt 5 von 5: Abbild prüfen\n")      # liegen geblieben; zählt nur, solange es läuft
        a = self.s()["abbild"]
        self.assertEqual((a["aktiv"], a["ergebnis"], a["abbilder"], a["dauer"], a["unruhig"]), (False, "ok", 2, 2600, 2))
        self.assertAlmostEqual(a["gut_alter"], 2700, delta=3)
        self.assertAlmostEqual(a["lauf_alter"], 100, delta=3)
        self.assertNotIn("schritt", a)
        self.assertNotIn("grund", a)

    def test_warum_gescheitert_nur_als_stichwort(self):
        for meldung, grund in (("Die Platte ist nicht da (/media/q0ochen/Volume ist nicht eingehängt).", "platte"),
                               ("Die Platte war mitten in der Sicherung weg (abgezogen oder ohne Strom).", "platte"),
                               ("Zu wenig Platz auf der Platte: frei 3,1 GB, nötig 24,3 GB.", "platte"),
                               ("Das Dateisystem der SD-Karte meldet 3 Fehler. Die vorhandenen Abbilder bleiben unangetastet.", "karte"),
                               ('Kopieren gescheitert (rsync 23): rsync: [sender] read errors mapping "/run/pi-abbild/quelle/home/q0ochen/Geheimes.txt"', "kopieren"),
                               ("Die Prüfung des Abbilds meldet Fehler (e2fsck: 4).", "abbild"),
                               ("Die Startpartition ließ sich nicht kopieren.", "abbild"),
                               ("Es fehlen Programme: rsync", "programme"),
                               ("abgebrochen", "abgebrochen"),
                               ("unerwarteter Abbruch (Zeile 412)", "sonst")):
            self.abbild({"GUT_1": self.jetzt - 86400, "ZEIT": self.jetzt - 60, "DAUER": 4, "ERGEBNIS": "fehler", "MELDUNG": meldung})
            w = self.m.Sammler().werte(True)
            self.assertEqual(w["sicherungen"]["abbild"]["grund"], grund, meldung)
            self.assertNotIn("Geheimes", json.dumps(w))                      # Meldungen bleiben auf dem Pi
            self.assertNotIn("q0ochen", json.dumps(w))

    def test_schritt_nur_in_der_bekannten_form(self):
        self.abbild({"ZEIT": self.jetzt - 60, "ERGEBNIS": "laeuft"}, aktiv=True)
        for text, soll in (("Schritt 1 von 5: Abbilddatei anlegen (19,3 GB)", True), ("Schritt 1 von 5: Abbilddatei anlegen: 3,2 GB von etwa 19,3 GB", True),
                           ("Schritt 3 von 5: Änderungen seither nachtragen", True), ("Schritt 4 von 5: Startpartition kopieren", True),
                           ("Vergleiche das laufende System mit 1337-pi-1.img vom 20.12.2026, 21:31 Uhr", False), ("Schritt 2 von 5: <b>", False), ("", False)):
            datei(self.m.ABBILD_SCHRITT, text + "\n")
            self.assertEqual(self.s()["abbild"].get("schritt"), text if soll else None, text)

    def test_laeuft_ohne_systemd(self):
        self.abbild({"ZEIT": self.jetzt - 700, "ERGEBNIS": "laeuft"})
        self.assertFalse(self.s()["abbild"]["aktiv"])                       # abgebrochen: Kein Dienst, kein Prozess
        datei(os.path.join(self.m.PROZESSE, "4711", "cmdline"), "/bin/bash\0/usr/local/bin/pi-abbild\0lauf\0jetzt\0")
        datei(os.path.join(self.m.PROZESSE, "4712", "cmdline"), "less\0/usr/local/bin/pi-abbild\0")
        self.assertTrue(self.s()["abbild"]["aktiv"])

    def test_die_taegliche_kontrolle_ist_kein_lauf(self):
        # Um 12:40 Uhr startet der Dienst, sieht nach, ob eine Sicherung fällig ist, und hört wieder auf; der Zustand bleibt der alte.
        self.abbild({"GUT_1": self.jetzt - 3 * 86400, "ZEIT": self.jetzt - 3 * 86400 + 1500, "DAUER": 1500, "ERGEBNIS": "ok"})
        self.einheit("pi-abbild@faellig.service", ActiveState="activating", UnitFileState="static", StateChangeTimestamp=f"@{self.jetzt - 5}")
        datei(self.m.ABBILD_SCHRITT, "Schritt 5 von 5: Abbild prüfen\n")
        a = self.s()["abbild"]
        self.assertEqual((a["aktiv"], a["ergebnis"]), (False, "ok"))
        self.assertNotIn("schritt", a)
        # Erst der Eintrag macht daraus einen Lauf.
        self.abbild({"GUT_1": self.jetzt - 3 * 86400, "BEGONNEN_2": "ja", "ZEIT": self.jetzt - 5, "ERGEBNIS": "laeuft"})
        self.einheit("pi-abbild@faellig.service", ActiveState="activating", UnitFileState="static", StateChangeTimestamp=f"@{self.jetzt - 5}")
        self.assertTrue(self.s()["abbild"]["aktiv"])

    def test_fehlschlag_in_systemd(self):
        self.abbild({"GUT_1": self.jetzt - 86400, "ZEIT": self.jetzt - 86000, "DAUER": 400, "ERGEBNIS": "ok"})
        self.einheit("pi-abbild@faellig.service", ActiveState="failed", UnitFileState="static", StateChangeTimestamp=f"@{self.jetzt - 1200}")
        self.assertAlmostEqual(self.s()["abbild"]["fehlgeschlagen_alter"], 1200, delta=3)
        # Ohne Zeitangabe (älteres systemd) lässt sich nicht sagen, ob er neuer ist als der Eintrag des Programms: dann nicht.
        datei(os.path.join(self.w, "ohne-timestamp"), "")
        self.einheit("pi-abbild@faellig.service", ActiveState="failed", UnitFileState="static", StateChangeTimestamp="Sun 2026-12-20 21:40:00 CET")
        self.einheit("pi-abbild.timer", ActiveState="active", UnitFileState="enabled", NextElapseUSecRealtime="Mon 2026-12-21 12:42:17 CET")
        a = self.s()["abbild"]
        self.assertNotIn("fehlgeschlagen_alter", a)
        self.assertEqual((a["uhr"], a["ergebnis"]), ("an", "ok"))
        self.assertNotIn("uhr_in", a)

    def test_zeitschaltung_aus(self):
        self.abbild({"GUT_1": self.jetzt - 86400, "ZEIT": self.jetzt - 86000, "DAUER": 400, "ERGEBNIS": "ok"}, uhr=("inactive", "disabled"))
        self.kontakte(self.KONTAKTE_GUT, uhr=("active", "disabled"))
        s = self.s()
        self.assertEqual((s["abbild"]["uhr"], s["kontakte"]["uhr"]), ("aus", "aus"))
        self.assertNotIn("uhr_in", s["abbild"])

    def test_kontakte(self):
        self.kontakte("Letzter Lauf: {lauf}\nErgebnis: FEHLER bei der Gegenprobe\n")
        k = self.s()["kontakte"]
        self.assertEqual((k["ergebnis"], k["kopie"]), ("fehler", "keine"))
        self.assertNotIn("karten", k)
        for ziel, kopie in (("uebersprungen: /media/q0ochen/Volume ist nicht eingehaengt", "uebersprungen"), ("FEHLER: zu wenig Platz auf /media/q0ochen/Volume", "fehler"),
                            ("nicht eingerichtet", "keine")):
            self.kontakte(self.KONTAKTE_GUT.replace("in Ordnung: /media/q0ochen/Volume/1337-Pi-Sicherung (0 kopiert, 7 Staende dort)", ziel))
            self.assertEqual(self.s()["kontakte"]["kopie"], kopie, ziel)
        self.kontakte(self.KONTAKTE_GUT, ActiveState="failed", StateChangeTimestamp=f"@{self.jetzt - 3590}")
        self.assertAlmostEqual(self.s()["kontakte"]["fehlgeschlagen_alter"], 3590, delta=3)
        os.unlink(self.m.KONTAKTE_STATUS)
        k = self.s()["kontakte"]
        self.assertEqual((k["ergebnis"], k["kopie"]), ("keins", "keine"))
        self.assertNotIn("alter", k)

    def test_platte(self):
        self.abbild({"GUT_1": self.jetzt - 86400, "ZEIT": self.jetzt - 86000, "DAUER": 400, "ERGEBNIS": "ok"})
        for eingehaengt, steckt, soll in ((True, True, "da"), (False, True, "steckt"), (False, False, "fehlt"), (True, False, "fehlt")):
            self.platte(eingehaengt, steckt)                               # eingehängt, aber abgezogen: Der Eintrag bleibt manchmal stehen
            self.assertEqual(self.s()["platte"], soll, (eingehaengt, steckt))
        # Leerzeichen im Pfad stehen im Kernel als \040.
        datei(self.m.ABBILD_KONF, "PLATTE=/media/q0ochen/Meine Platte\nPLATTE_UUID=C04AA7BD4AA7AF1A\n")
        datei(self.m.EINHAENGUNGEN, "85 29 8:1 / /media/q0ochen/Meine\\040Platte rw - ntfs3 /dev/sda1 rw\n")
        os.symlink("../../sda1", os.path.join(self.m.NACH_KENNUNG, "C04AA7BD4AA7AF1A"))
        self.assertEqual(self.s()["platte"], "da")
        # Nur die Kontakte, ohne Kennung: Was eingehängt ist, zählt.
        os.unlink(self.m.ABBILD_KONF)
        os.unlink(os.path.join(self.w, "show-pi-abbild.timer"))
        self.kontakte(self.KONTAKTE_GUT)
        datei(self.m.EINHAENGUNGEN, "")
        self.assertEqual(self.s()["platte"], "fehlt")

    def test_platz_auf_der_platte(self):
        self.abbild({"GUT_1": self.jetzt - 86400, "ZEIT": self.jetzt - 86000, "DAUER": 400, "ERGEBNIS": "ok"})
        self.befehl("stat", f'printf "%s\\n" "$@" > {self.w}/stat-aufruf; echo "4096 122096646 65131008"')
        self.platte()
        w = self.m.Sammler().werte(True)
        self.assertEqual((w["platte_gesamt"], w["platte_frei"]), (500107, 266776))
        # Nur das Dateisystem wird gefragt (statfs), an der Stelle, an der die Platte hängt.
        self.assertEqual(self.m.lesen(os.path.join(self.w, "stat-aufruf")).splitlines(), ["--file-system", "--format=%S %b %a", "--", "/media/q0ochen/Volume"])
        # Nur, wenn sie eingehängt ist.
        for eingehaengt, steckt in ((False, True), (False, False), (True, False)):
            self.platte(eingehaengt, steckt)
            self.assertNotIn("platte_frei", self.m.Sammler().werte(True), (eingehaengt, steckt))
        # Und nicht, wenn das Einrichtungsskript gemerkt hat, dass die Abfrage sie weckt.
        self.platte()
        datei(os.path.join(self.m.EINSTELLUNGEN, "ohne-platte"), "")
        self.assertNotIn("platte_frei", self.m.Sammler().werte(True))
        os.unlink(os.path.join(self.m.EINSTELLUNGEN, "ohne-platte"))
        # Unsinn oder kein Platz: kein Wert, kein Absturz.
        for antwort in ("echo kaputt", "echo '4096 0 0'", "echo '4096 -5 3'", "exit 1"):
            self.befehl("stat", antwort)
            self.assertNotIn("platte_frei", self.m.Sammler().werte(True), antwort)

    def test_platz_mit_dem_echten_stat(self):
        self.abbild({"GUT_1": self.jetzt - 86400, "ZEIT": self.jetzt - 86000, "DAUER": 400, "ERGEBNIS": "ok"})
        datei(self.m.ABBILD_KONF, f"PLATTE={self.w}\nPLATTE_UUID=C04AA7BD4AA7AF1A\n")
        datei(self.m.EINHAENGUNGEN, f"85 29 8:1 / {self.w} rw - ntfs3 /dev/sda1 rw\n")
        os.symlink("../../sda1", os.path.join(self.m.NACH_KENNUNG, "C04AA7BD4AA7AF1A"))
        s = os.statvfs(self.w)
        w = self.m.Sammler().werte(True)
        self.assertEqual(w["platte_gesamt"], s.f_blocks * s.f_frsize // 1_000_000)
        self.assertAlmostEqual(w["platte_frei"], s.f_bavail * s.f_frsize // 1_000_000, delta=50)

    def test_haengt_das_dateisystem(self):
        self.befehl("stat", "sleep 10")
        beginn = time.monotonic()
        self.assertEqual(self.m.platz_abfragen("/media/q0ochen/Volume", zeitlimit=1), {})
        self.assertLess(time.monotonic() - beginn, 5)

    def test_platte_pruefen(self):
        self.abbild({"GUT_1": self.jetzt - 86400, "ZEIT": self.jetzt - 86000, "DAUER": 400, "ERGEBNIS": "ok"})
        zaehler = os.path.join(self.m.BLOCKGERAETE, "8:1", "stat")
        datei(zaehler, "    3949     1200   250000     8000       12        3       96      40        0     9000     9000        0        0        0        0       0        0\n")
        self.befehl("stat", 'echo "4096 122096646 65131008"')
        aus, echt = [], self.m.time.sleep
        self.m.print = lambda *a: aus.append(" ".join(map(str, a)))
        self.m.time.sleep = lambda s: None
        try:
            os.remove(self.m.ABBILD_KONF)
            self.assertEqual(self.m.platte_pruefen(), 3)                      # keine Platte eingerichtet
            self.assertEqual(aus[-1], "keine Platte eingerichtet, nichts abzufragen")
            self.abbild()
            self.assertEqual(self.m.platte_pruefen(), 2)                      # eingerichtet, aber nicht eingehängt
            self.assertEqual(aus[-1], "keine eingehängte Platte, nichts zu prüfen")
            self.platte()
            self.assertEqual(self.m.platte_pruefen(), 0)
            self.assertEqual(aus[-1], "Platzabfrage lässt die Platte in Ruhe (Zähler des Geräts 8:1 unverändert)")
            # Liest stat dabei von der Platte, steigt ihr Zähler.
            self.befehl("stat", f'read a b c d e r < "{zaehler}"; echo "$((a+1)) $b $c $d $e 0 0 0 0 0 0 0 0 0 0 0 0" > "{zaehler}"; echo "4096 122096646 65131008"')
            self.assertEqual(self.m.platte_pruefen(), 1)
            self.assertEqual(aus[-1], "Platzabfrage spricht die Platte an (Aufträge gelesen 3949 → 3952, geschrieben 12 → 12)")
            # Arbeitet gerade etwas anderes auf der Platte, lässt sich nichts sagen.
            self.befehl("stat", 'echo "4096 122096646 65131008"')
            gelesen, lesen = [0], self.m.lesen
            def beschaeftigt(pfad):
                if pfad != zaehler:
                    return lesen(pfad)
                gelesen[0] += 1
                return f"{gelesen[0]} 0 0 0 5 0 0 0 0 0 0\n"
            self.m.lesen = beschaeftigt
            self.assertEqual(self.m.platte_pruefen(), 2)
            self.assertEqual(aus[-1], "die Platte arbeitet gerade, Prüfung nicht möglich")
            # Ein Auftrag bleibt hängen: kein Ergebnis.
            self.m.lesen = lambda pfad: "1 0 0 0 5 0 0 0 1 0 0\n" if pfad == zaehler else lesen(pfad)
            self.assertEqual(self.m.platte_pruefen(), 2)
            # Arbeitet sie anfangs noch, wartet die Prüfung, bis sie ruht, und fragt erst dann.
            def nach_und_nach(ab, bis):
                gelesen[0] = 0
                def zaehlen(pfad):
                    if pfad != zaehler:
                        return lesen(pfad)
                    gelesen[0] += 1
                    return f"{min(max(gelesen[0], ab), bis)} 0 0 0 5 0 0 0 0 0 0\n"
                return zaehlen
            self.m.lesen = nach_und_nach(1, 6)
            self.assertEqual(self.m.platte_pruefen(), 0)
            # Fängt sie während der Abfrage an zu arbeiten und hört nicht auf, war es nicht die Abfrage.
            self.m.lesen = nach_und_nach(4, 10 ** 6)
            self.assertEqual(self.m.platte_pruefen(), 2)
            self.assertEqual(aus[-1], "die Platte arbeitet gerade, Prüfung nicht möglich")
        finally:
            self.m.time.sleep = echt                                         # das Modul time teilen sich alle Tests

    def test_aussetzer_beim_sichern_sind_keine_fehler(self):
        beginn, ende = self.jetzt - 7200, self.jetzt - 4000
        self.abbild({"GUT_1": beginn, "ZEIT": ende, "DAUER": ende - beginn, "ERGEBNIS": "ok"})
        zeilen = [(beginn - 3600, "I/O error, dev sda, sector 274208952 op 0x0:(READ) flags 0x80700 phys_seg 32 prio class 2"),
                  (beginn + 600, "I/O error, dev sda, sector 1 op 0x0:(READ) flags 0x80700 phys_seg 32 prio class 2"),
                  (beginn + 610, "Buffer I/O error on dev sda1, logical block 9, async page read"),
                  (beginn + 1240, "I/O error, dev sda, sector 2 op 0x0:(READ) flags 0x80700 phys_seg 32 prio class 2"),
                  (ende + 200, "I/O error, dev sda, sector 3 op 0x0:(READ) flags 0x80700 phys_seg 32 prio class 2"),
                  (ende + 900, "I/O error, dev sda, sector 4 op 0x0:(READ) flags 0x80700 phys_seg 32 prio class 2"),
                  (beginn + 700, "I/O error, dev mmcblk0, sector 5 op 0x0:(READ) flags 0x80700")]
        self.befehl("journalctl", "cat <<'X'\n" + "".join(f"{z:.6f} 1337-pi kernel: {t}\n" for z, t in zeilen) + "X")
        w = self.m.Sammler().werte(True)
        # Vor und lange nach dem Lauf: Fehler. Im Lauf: drei Aussetzer (zwei Meldungen binnen einer Minute sind einer).
        self.assertEqual((w["fehler_platte"], w["aussetzer_platte"], w["fehler_sd"]), (2, 3, 1))
        # Ein abgebrochener Lauf deckt nichts: Wann er endete, weiß niemand.
        self.abbild({"GUT_1": beginn - 86400, "ZEIT": beginn, "ERGEBNIS": "laeuft"})
        self.assertEqual(self.m.Sammler().werte(True)["aussetzer_platte"], 0)

    def test_gescheiterte_sicherung_ist_kein_weiterer_dienst(self):
        datei(os.path.join(self.w, "ausgefallen-system"), "pi-abbild@faellig.service loaded failed failed Pi-Abbild\nkontakte-sicherung.service loaded failed failed K\n"
              "fwupd.service loaded failed failed x\n")
        self.assertEqual(self.m.ausgefallene(), ["fwupd.service"])

    def test_stand_nennt_die_sicherungen(self):
        self.abbild({"ZEIT": self.jetzt - 1500, "ERGEBNIS": "laeuft"}, aktiv=True)
        datei(self.m.ABBILD_SCHRITT, "Schritt 3 von 5: Änderungen seither nachtragen\n")
        self.kontakte(self.KONTAKTE_GUT)
        self.platte()
        aus = []
        self.m.print = lambda *a: aus.append(" ".join(map(str, a)))
        datei(os.path.join(self.m.EINSTELLUNGEN, "adresse"), "http://127.0.0.1:9/\n")
        self.m.einmal()
        self.m.stand()
        zeile = next(z for z in aus if "Sicherungen" in z)
        lauf = time.strftime("%d.%m. %H:%M", time.localtime(self.jetzt - 3600))
        self.assertTrue(zeile.endswith(f"Pi-Abbild läuft (Schritt 3 von 5: Änderungen seither nachtragen) · Kontakte {lauf} in Ordnung · Platte da"), zeile)
        self.assertNotIn("USB-Platte", next(z for z in aus if "Auslastung" in z))     # die Platte gibt es hier nicht wirklich
        self.befehl("stat", 'echo "4096 122096646 65131008"')
        aus.clear()
        self.m.einmal()
        self.m.stand()
        self.assertTrue(next(z for z in aus if "Auslastung" in z).endswith(", USB-Platte 266,8 GB frei"))


class BackupDrive(Grundlage):
    """BackupDrive: systemd, die Namen der Stände, ob es die Anmeldung gibt, die Kartenzahl aus dem Journal. Die Stände und die
    Anmeldung selbst öffnet der Melder nie."""
    BAU = ("kontakte-{tag}.vcf: 870 Karten, 3.2 MB aus kontakte-2026-12-07_032939.tar.gz (kontakte-sicherung vom 22.12.2026 12:25); "
           "{n} Staende am Pi")

    def setUp(self):
        super().setUp()
        self.jetzt = int(time.time())
        self.staende = self.m.BACKUPDRIVE_STAENDE
        os.makedirs(self.staende)
        datei(self.m.BACKUPDRIVE_ANMELDUNG, "M.C5_BAY.0.U.-geheim", 0o600)
        for tag, vor in (("2026-12-21", 2 * 86400), ("2026-12-22", 86400), ("2026-12-23", 3600)):
            pfad = os.path.join(self.staende, f"kontakte-{tag}.vcf")
            datei(pfad, "BEGIN:VCARD\r\nFN:Erika Mustermann\r\nEND:VCARD\r\n", 0o600)
            os.utime(pfad, (self.jetzt - vor, self.jetzt - vor))
        datei(os.path.join(self.staende, "notiz.txt"), "zählt nicht\n")                          # kein Stand
        datei(os.path.join(self.staende, "kontakte-2026-12-23.vcf.neu"), "halb\n")              # auch keiner
        # Was der Melder nie öffnen darf: die Stände (Kontakte) und die Anmeldung.
        echt = open

        def bewacht(pfad, *a, **k):
            if str(pfad).startswith((self.staende, self.m.BACKUPDRIVE_ANMELDUNG)):
                raise AssertionError(f"geöffnet: {pfad}")
            return echt(pfad, *a, **k)
        self.m.open = bewacht
        # Das Journal des Dienstes: was das Bauprogramm und das Hochladen schreiben, dazu systemd selbst.
        self.journal = os.path.join(self.w, "journal-aufrufe")
        self.befehl("journalctl", f'''[[ " $* " == *" backupdrive.service "* ]] || exit 0         # die Kernelmeldungen: keine
echo "$*" >> {self.journal}
cat <<'X'
{self.BAU.format(tag="2026-12-23", n=3)}
Uploading new file: ./Backup/Kontakte/kontakte-2026-12-23.vcf ... done
Sync with Microsoft OneDrive is complete
Finished backupdrive.service - Backup Drive: Sicherungen nach OneDrive /Backup hochladen.
X''')

    def lauf(self, ende=None, beginn=None, ergebnis="success", zustand=None, haupt=None, uhr=("active", "enabled"), hochgeladen=None):
        """Was systemd über den letzten Lauf weiß, in Sekunden vor jetzt: Beginn, Ende und wann das Hochladen begann (ExecStart).
        `hochgeladen`: wie das Hochladen endete (ExecMainCode 1 = beendet, ExecMainStatus = Rückgabewert)."""
        vor = lambda s: "" if s is None else f"@{self.jetzt - s}"                    # noqa: E731
        ende_haupt = {} if hochgeladen is None else {"ExecMainCode": "1", "ExecMainStatus": str(hochgeladen)}
        self.einheit("backupdrive.timer", ActiveState=uhr[0], UnitFileState=uhr[1], NextElapseUSecRealtime=f"@{self.jetzt + 7200}")
        self.einheit("backupdrive.service", ActiveState=zustand or ("inactive" if ergebnis == "success" else "failed"), UnitFileState="static",
                     Result=ergebnis, InactiveExitTimestamp=vor(beginn), InactiveEnterTimestamp=vor(ende), ExecMainStartTimestamp=vor(haupt),
                     **ende_haupt)

    def b(self):
        w = self.m.Sammler().werte(True)
        self.assertNotIn("kontakte-2026", json.dumps(w))                               # keine Namen, keine Kontakte
        self.assertNotIn("Mustermann", json.dumps(w))
        return (w.get("sicherungen") or {}).get("backupdrive")

    def test_nicht_eingerichtet(self):
        os.rename(self.staende, self.staende + "-weg")
        self.assertIsNone(self.m.Sammler().werte(True).get("sicherungen"))

    def test_ein_guter_lauf(self):
        self.lauf(ende=3600, beginn=3613, haupt=3604)
        b = self.b()
        self.assertEqual({k: b[k] for k in ("uhr", "aktiv", "ergebnis", "karten", "staende", "angemeldet")},
                         {"uhr": "an", "aktiv": False, "ergebnis": "ok", "karten": 870, "staende": 3, "angemeldet": True})
        for name, soll in (("lauf_alter", 3600), ("gut_alter", 3600), ("uhr_in", 7200)):
            self.assertAlmostEqual(b[name], soll, delta=3, msg=name)
        self.assertNotIn("schritt", b)
        # Im Journal nur die Zeit dieses Laufs, die Zahl daraus; gemerkt auch über einen Neustart des Pi hinweg.
        self.assertEqual(self.m.lesen(self.journal).split(),
                         ["--user", "-u", "backupdrive.service", f"--since=@{self.jetzt - 3618}", f"--until=@{self.jetzt - 3595}", "-o", "cat", "-q", "--no-pager"])
        self.assertEqual(self.m.json_lesen(os.path.join(self.m.GEDAECHTNIS, "backupdrive.json")),
                         {"ende": self.jetzt - 3600, "ergebnis": "ok", "schritt": None, "gut": self.jetzt - 3600, "karten": 870})

    def test_das_journal_einmal_je_lauf(self):
        self.lauf(ende=3600, beginn=3613, haupt=3604)
        geschrieben, echt = [], self.m.vermerken
        self.m.vermerken = lambda pfad, daten: (geschrieben.append(pfad), echt(pfad, daten))
        for _ in range(3):
            self.assertEqual(self.b()["karten"], 870)
        self.assertEqual((len(self.m.lesen(self.journal).splitlines()), len(geschrieben)), (1, 1))     # auch die SD-Karte bleibt in Ruhe
        self.lauf(ende=60, beginn=75, haupt=70)                                                      # der nächste Lauf
        self.assertAlmostEqual(self.b()["gut_alter"], 60, delta=3)
        self.assertEqual((len(self.m.lesen(self.journal).splitlines()), len(geschrieben)), (2, 2))

    def test_gescheitert_beim_bauen(self):
        self.lauf(ende=86400, beginn=86413, haupt=86404)
        self.b()
        # Scheitert schon das Bauen, startet das Hochladen nicht: Dessen Zeiten sind die vom Lauf davor.
        self.lauf(ende=60, beginn=75, ergebnis="exit-code", haupt=86404)
        b = self.b()
        self.assertEqual((b["ergebnis"], b["schritt"], b["karten"]), ("fehler", "bauen", 870))
        self.assertAlmostEqual(b["lauf_alter"], 60, delta=3)
        self.assertAlmostEqual(b["gut_alter"], 86400, delta=3)                                    # der letzte gute bleibt
        self.assertEqual(len(self.m.lesen(self.journal).splitlines()), 1)                         # ohne neuen Stand nichts zu zählen

    def test_gescheitert_beim_hochladen(self):
        self.lauf(ende=60, beginn=75, ergebnis="exit-code", haupt=70)
        b = self.b()
        self.assertEqual((b["ergebnis"], b["schritt"]), ("fehler", "hochladen"))
        self.assertAlmostEqual(b["gut_alter"], 3600, delta=3)                                     # weiß er nichts Besseres: der neueste Stand
        self.assertNotIn("karten", b)
        self.lauf(ende=60, beginn=75, ergebnis="timeout", haupt=70)                               # anderes Ergebnis, derselbe Lauf
        self.assertEqual(self.b()["ergebnis"], "fehler")
        for ergebnis, ende in (("timeout", 40), ("signal", 30), ("start-limit-hit", 20)):            # jedes andere Ergebnis ist ein Fehlschlag
            self.lauf(ende=ende, beginn=ende + 5, ergebnis=ergebnis, haupt=ende + 3)
            b = self.b()
            self.assertEqual(b["ergebnis"], "fehler", ergebnis)
            self.assertAlmostEqual(b["lauf_alter"], ende, delta=3)

    def test_nach_einem_neustart_des_pi(self):
        self.lauf(ende=86400, beginn=86413, haupt=86404)
        self.b()
        self.lauf(ende=600, beginn=615, ergebnis="exit-code", haupt=610)
        self.b()
        # Neustart: systemd weiß nichts mehr vom Lauf (Result ist dann „success“), der Melder schon.
        self.lauf(zustand="inactive")
        b = self.b()
        self.assertEqual((b["ergebnis"], b["schritt"], b["karten"]), ("fehler", "hochladen", 870))
        self.assertAlmostEqual(b["lauf_alter"], 600, delta=3)
        self.assertAlmostEqual(b["gut_alter"], 86400, delta=3)
        self.lauf(ende=30, beginn=45, haupt=40)                                                     # der Zeitplan holt ihn nach
        b = self.b()
        self.assertEqual(b["ergebnis"], "ok")
        self.assertNotIn("schritt", b)

    def test_ohne_gedaechtnis_gilt_der_neueste_stand(self):
        self.lauf(zustand="inactive")
        b = self.b()
        self.assertEqual((b["ergebnis"], b["staende"]), ("keins", 3))
        self.assertAlmostEqual(b["gut_alter"], 3600, delta=3)
        for name in ("lauf_alter", "karten", "schritt"):
            self.assertNotIn(name, b)
        self.assertFalse(os.path.exists(self.journal))                                              # das Journal braucht er dafür nicht
        for n in os.listdir(self.staende):
            os.unlink(os.path.join(self.staende, n))
        b = self.b()
        self.assertEqual(b["staende"], 0)
        self.assertNotIn("gut_alter", b)

    def test_laeuft_gerade(self):
        self.lauf(ende=86400, beginn=86413, haupt=86404)
        self.b()
        self.lauf(ende=86400, beginn=20, zustand="activating", haupt=86404)
        b = self.b()
        self.assertTrue(b["aktiv"])
        self.assertEqual(b["ergebnis"], "ok")
        self.assertAlmostEqual(b["gut_alter"], 86400, delta=3)

    def test_anmeldung_und_zeitschaltung(self):
        self.lauf(ende=3600, beginn=3613, haupt=3604, uhr=("inactive", "disabled"))
        b = self.b()
        self.assertEqual((b["uhr"], b["angemeldet"]), ("aus", True))
        self.assertNotIn("uhr_in", b)
        datei(self.m.BACKUPDRIVE_ANMELDUNG, "", 0o600)                                               # leer: abgemeldet
        self.assertIs(self.b()["angemeldet"], False)
        os.unlink(self.m.BACKUPDRIVE_ANMELDUNG)
        self.assertIs(self.b()["angemeldet"], False)
        os.unlink(os.path.join(self.w, "show-backupdrive.timer"))                                      # Zeitplan entfernt: aus
        self.assertEqual(self.b()["uhr"], "aus")

    def test_kein_journal_mehr(self):
        self.befehl("journalctl", "echo 'Uploading new file: ./Backup/Kontakte/kontakte-2026-12-23.vcf ... done'")
        self.lauf(ende=3600, beginn=3613, haupt=3604)
        b = self.b()
        self.assertEqual(b["ergebnis"], "ok")
        self.assertNotIn("karten", b)

    def test_unsinn_im_gedaechtnis(self):
        datei(os.path.join(self.m.GEDAECHTNIS, "backupdrive.json"), json.dumps({"ende": "gestern", "ergebnis": "vielleicht", "schritt": "/home/x",
                                                                                "gut": True, "karten": -3}))
        self.lauf(zustand="inactive")
        b = self.b()
        self.assertEqual(b["ergebnis"], "keins")
        self.assertNotIn("karten", b)
        datei(os.path.join(self.m.GEDAECHTNIS, "backupdrive.json"), "{halb")
        self.assertEqual(self.b()["ergebnis"], "keins")

    def test_gesperrte_sd_karte(self):
        datei(os.path.join(self.w, "merk"), "kein Ordner")                                       # Merken scheitert, melden nicht
        self.lauf(ende=3600, beginn=3613, haupt=3604)
        self.assertEqual(self.b()["ergebnis"], "ok")

    def test_stand_nennt_backupdrive(self):
        merk = os.path.join(self.m.GEDAECHTNIS, "backupdrive.json")
        for lauf, soll in (({"ende": 3600, "beginn": 3613, "haupt": 3604}, "BackupDrive {um} in Ordnung (3 Stände)"),
                           ({"ende": 60, "beginn": 75, "ergebnis": "exit-code", "haupt": 70},
                            "BackupDrive GESCHEITERT (beim Hochladen, Näheres: bash ~/Claude/30-backupdrive.sh stand)"),
                           ({"ende": 60, "beginn": 20, "zustand": "activating"}, "BackupDrive läuft"),
                           ({"ende": 3600, "beginn": 3613, "haupt": 3604, "uhr": ("inactive", "disabled")},
                            "BackupDrive {um} in Ordnung (3 Stände) · Zeitschaltung BackupDrive AUS")):
            if os.path.exists(merk):
                os.unlink(merk)                                                                    # jeder Fall für sich
            self.lauf(**lauf)
            b, zeit = self.b(), time.time()
            # Die Minute aus dem, was der Melder meldet: Lag „vor einer Stunde“ am Ende einer Minute, wäre sie sonst Glückssache.
            um = time.strftime("%d.%m. %H:%M", time.localtime(zeit - b.get("gut_alter", 0)))
            self.assertEqual(self.m.sicherungen_text({"backupdrive": b}, zeit), soll.format(um=um), lauf)
        os.unlink(self.m.BACKUPDRIVE_ANMELDUNG)
        self.assertTrue(self.m.sicherungen_text({"backupdrive": self.b()}, time.time()).endswith("BackupDrive NICHT ANGEMELDET"))


class Websites(BackupDrive):
    """Die Websites aus BackupDrive (ab 1.6): Namen und Größen der Archive und was backupdrive-websites über seinen letzten Versuch
    vermerkt. Die Archive öffnet der Melder nie; von den Texten im Vermerk (Lücken, Hinweise, Meldung) geht nichts weiter."""
    GEHEIM = ("websites-20", "DB000000001", "xy_statistik", "geheimer-ordner", "connect to host")

    def setUp(self):
        super().setUp()
        self.ordner = self.m.WEBSITES_ORDNER
        os.makedirs(self.ordner)
        self.heute = datetime.date.fromtimestamp(self.jetzt)
        self.archiv(0, 31397384)                                                  # das erste: heute, wie am 24.12.2026
        self.vermerk(0, ergebnis="vollstaendig", datei=self.name(0), bytes=31397384, dateien=2913, datenbanken=3, luecken=[],
                     hinweise=["DB000000001: Tabelle xy_statistik hat 50000 Zeilen"])
        bisher = self.m.open

        def bewacht(pfad, *a, **k):
            if str(pfad).startswith(self.ordner):
                raise AssertionError(f"geöffnet: {pfad}")
            return bisher(pfad, *a, **k)
        self.m.open = bewacht

    def name(self, tage, unvollstaendig=False):
        return f"websites-{self.heute - datetime.timedelta(tage)}{'-unvollstaendig' if unvollstaendig else ''}.zip"

    def vor(self, sekunden):
        """So alt meldet der Melder einen Zeitpunkt vor `sekunden` Sekunden: ab der Mitte seiner Minute (ab 1.7)."""
        return max(0, self.jetzt - ((self.jetzt - sekunden) // 60 * 60 + 30))

    def archiv(self, tage, groesse=1000, unvollstaendig=False, vor=None):
        """Ein Archiv vom Tag vor `tage` Tagen, so groß wie `groesse` (ohne Inhalt), geschrieben vor `vor` Sekunden."""
        pfad = os.path.join(self.ordner, self.name(tage, unvollstaendig))
        datei(pfad, "")
        os.truncate(pfad, groesse)
        zeit = self.jetzt - (tage * 86400 + 600 if vor is None else vor)
        os.utime(pfad, (zeit, zeit))
        return pfad

    def vermerk(self, vor, **felder):
        """websites.json, wie backupdrive-websites es nach einem Versuch schreibt; `versuch` in Ortszeit, vor `vor` Sekunden."""
        versuch = datetime.datetime.fromtimestamp(self.jetzt - vor).isoformat(timespec="seconds")
        datei(self.m.WEBSITES_ZUSTAND, json.dumps({"versuch": versuch, **felder}, indent=1) + "\n", 0o600)

    def ws(self):
        w = self.m.Sammler().werte(True)
        text = json.dumps(w)
        for geheim in self.GEHEIM:
            self.assertNotIn(geheim, text)                                         # keine Namen, keine Texte aus dem Vermerk
        return (w.get("sicherungen") or {}).get("websites")

    def test_das_erste_archiv(self):
        w = self.ws()
        self.assertEqual({k: w[k] for k in ("staende", "tage", "bytes", "datenbanken", "dateien", "ergebnis")},
                         {"staende": 1, "tage": 0, "bytes": 31397384, "datenbanken": 3, "dateien": 2913, "ergebnis": "vollstaendig"})
        self.assertAlmostEqual(w["alter"], self.vor(600), delta=3)
        self.assertAlmostEqual(w["versuch_alter"], self.vor(0), delta=3)
        self.assertNotIn("luecken", w)

    def test_nur_vollstaendige_zaehlen(self):
        for tage in (7, 14, 21):
            self.archiv(tage)
        self.archiv(1, unvollstaendig=True)                                         # eins, dem etwas fehlt: zählt nicht
        for name in ("websites-2026-13-45.zip", "websites-2026-12-24.zip.teil", "notiz.txt", "websites-2026-12-24-alt.zip"):
            datei(os.path.join(self.ordner, name), "")
        w = self.ws()
        self.assertEqual((w["staende"], w["tage"], w["bytes"]), (4, 0, 31397384))

    def test_unvollstaendig_nach_einer_woche(self):
        os.unlink(os.path.join(self.ordner, self.name(0)))
        self.archiv(8, 30000000)
        self.archiv(0, 20000000, unvollstaendig=True)
        self.vermerk(0, ergebnis="unvollstaendig", datei=self.name(0, True), bytes=20000000, dateien=1500, datenbanken=2,
                     luecken=["DB000000001: connect to host failed", "geheimer-ordner/data: mit 900 MB zu groß"], hinweise=[])
        w = self.ws()
        self.assertEqual((w["staende"], w["tage"], w["bytes"], w["ergebnis"], w["luecken"]), (1, 8, 30000000, "unvollstaendig", 2))
        for name in ("datenbanken", "dateien"):                                     # die gehören zum unvollständigen
            self.assertNotIn(name, w)

    def test_gescheitert(self):
        self.vermerk(60, ergebnis="gescheitert", meldung="ssh: connect to host ssh.example.org port 22: DB000000001")
        w = self.ws()
        self.assertEqual((w["staende"], w["tage"], w["ergebnis"]), (1, 0, "gescheitert"))
        self.assertAlmostEqual(w["versuch_alter"], self.vor(60), delta=3)
        for name in ("datenbanken", "dateien", "luecken"):
            self.assertNotIn(name, w)

    def test_kein_archiv(self):
        os.unlink(os.path.join(self.ordner, self.name(0)))
        self.vermerk(60, ergebnis="gescheitert", meldung="nach 10 Minuten nicht fertig")
        self.assertEqual({k: v for k, v in self.ws().items() if k != "versuch_alter"}, {"staende": 0, "ergebnis": "gescheitert"})
        os.rmdir(self.ordner)                                                       # nur noch der Vermerk
        self.assertEqual(self.ws()["staende"], 0)

    def test_nicht_eingerichtet(self):
        os.unlink(os.path.join(self.ordner, self.name(0)))
        os.rmdir(self.ordner)
        os.unlink(self.m.WEBSITES_ZUSTAND)
        self.lauf(ende=3600, beginn=3613, haupt=3604)
        w = self.m.Sammler().werte(True)
        self.assertNotIn("websites", w["sicherungen"])
        self.assertIn("backupdrive", w["sicherungen"])

    def test_die_uhrzeit_springt_nicht(self):
        # Das erste Archiv am 24.12.2026 entstand in der letzten Sekunde von 13:43 Uhr; gezeigt wurde mal 13:43, mal 13:44 Uhr.
        zeit = (self.jetzt - 3600) // 60 * 60 + 59.9
        os.utime(os.path.join(self.ordner, self.name(0)), (zeit, zeit))
        self.vermerk(self.jetzt - int(zeit), ergebnis="gescheitert", meldung="x")
        w = self.ws()
        for name in ("alter", "versuch_alter"):
            for unterwegs in (-20, 0, 2, 20):
                self.assertEqual(time.strftime("%H:%M", time.localtime(time.time() + unterwegs - w[name])), time.strftime("%H:%M", time.localtime(zeit)),
                                 (name, unterwegs))

    def test_tage_nach_dem_namen(self):
        os.unlink(os.path.join(self.ordner, self.name(0)))
        self.archiv(2, vor=30 * 3600)                                               # vorgestern gebaut, vor 30 Stunden geschrieben
        w = self.ws()
        self.assertEqual(w["tage"], 2)
        self.assertAlmostEqual(w["alter"], self.vor(30 * 3600), delta=3)
        self.archiv(-1)                                                             # eins von morgen (Uhr verstellt): nicht in der Zukunft
        self.assertEqual(self.ws()["tage"], 0)

    def test_unsinn_im_vermerk(self):
        datei(self.m.WEBSITES_ZUSTAND, json.dumps({"versuch": "gestern", "ergebnis": "toll", "datei": 5, "datenbanken": "3", "dateien": -1,
                                                     "luecken": "DB000000001"}))
        w = self.ws()
        self.assertEqual(set(w), {"staende", "tage", "alter", "bytes"})
        for unsinn in ('["a"]', "{halb", ""):
            datei(self.m.WEBSITES_ZUSTAND, unsinn)
            self.assertEqual(self.ws()["staende"], 1)
        self.vermerk(60, ergebnis="vollstaendig", datei=self.name(0), datenbanken=True, dateien=10**12)
        self.assertEqual(set(self.ws()), {"staende", "tage", "alter", "bytes", "ergebnis", "versuch_alter"})
        self.vermerk(60, ergebnis="DB000000001", datei=self.name(0), datenbanken=3)      # ein Ergebnis, das es nicht gibt, geht nicht weiter
        self.assertEqual(set(self.ws()), {"staende", "tage", "alter", "bytes", "datenbanken"})

    def test_backupdrive_scheitert_an_den_websites(self):
        # Scheitert der Bau der Websites, startet das Hochladen nicht; der Vermerk entstand in diesem Lauf.
        self.lauf(ende=86400, beginn=86413, haupt=86404, hochgeladen=0)
        self.b()
        self.vermerk(61, ergebnis="gescheitert", meldung="nach 10 Minuten nicht fertig")
        self.lauf(ende=60, beginn=675, ergebnis="exit-code", haupt=86404, hochgeladen=0)
        b = self.b()
        self.assertEqual((b["ergebnis"], b["schritt"]), ("fehler", "websites"))
        self.assertEqual(self.m.json_lesen(os.path.join(self.m.GEDAECHTNIS, "backupdrive.json"))["schritt"], "websites")
        self.lauf(zustand="inactive")                                               # gemerkt auch über einen Neustart
        self.assertEqual(self.b()["schritt"], "websites")

    def test_ein_alter_vermerk_ist_es_nicht(self):
        self.vermerk(3 * 86400, ergebnis="gescheitert", meldung="x")              # die Websites waren es vor drei Tagen
        self.lauf(ende=60, beginn=75, ergebnis="exit-code", haupt=86404, hochgeladen=0)
        self.assertEqual(self.b()["schritt"], "bauen")
        self.vermerk(70, ergebnis="vollstaendig", datei=self.name(0))              # gebaut, dann scheiterten die Kontakte? Dann nicht sie
        self.lauf(ende=50, beginn=80, ergebnis="exit-code", haupt=86404, hochgeladen=0)
        self.assertEqual(self.b()["schritt"], "bauen")

    def test_pruefung_nach_dem_hochladen(self):
        # Das Hochladen klappte, erst „backupdrive-websites pruefen“ meldete einen Fehler: Die Kontakte sind oben, BackupDrive ist gut.
        self.lauf(ende=60, beginn=75, ergebnis="exit-code", haupt=70, hochgeladen=0)
        b = self.b()
        self.assertEqual((b["ergebnis"], b["karten"]), ("ok", 870))
        self.assertNotIn("schritt", b)
        self.assertAlmostEqual(b["gut_alter"], 60, delta=3)
        self.lauf(ende=30, beginn=45, ergebnis="exit-code", haupt=40, hochgeladen=3)  # das Hochladen selbst scheiterte
        b = self.b()
        self.assertEqual((b["ergebnis"], b["schritt"]), ("fehler", "hochladen"))
        self.lauf(ende=20, beginn=25, ergebnis="timeout", haupt=23)               # abgebrochen: kein Rückgabewert, gescheitert
        self.assertEqual(self.b()["ergebnis"], "fehler")

    def test_stand_nennt_die_websites(self):
        um = time.strftime("%d.%m. %H:%M", time.localtime(self.jetzt - 600))
        text = lambda: self.m.sicherungen_text({"websites": self.ws()}, self.jetzt)          # noqa: E731
        self.assertEqual(text(), f"Websites vom {um} (1 Stand)")
        self.vermerk(60, ergebnis="gescheitert", meldung="x")
        self.assertEqual(text(), f"Websites vom {um} (1 Stand, letzter Versuch gescheitert)")
        self.archiv(7)
        self.vermerk(60, ergebnis="unvollstaendig", datei=self.name(0, True), luecken=["a", "b"])
        self.assertEqual(text(), f"Websites vom {um} (2 Stände, letzter Versuch unvollständig)")
        os.unlink(os.path.join(self.ordner, self.name(0)))
        os.unlink(os.path.join(self.ordner, self.name(7)))
        self.archiv(10)
        self.assertEqual(text(), "Websites SEIT 10 TAGEN OHNE NEUES ARCHIV (Näheres: backupdrive-websites stand)")
        os.unlink(os.path.join(self.ordner, self.name(10)))
        self.assertEqual(text(), "Websites: KEIN VOLLSTÄNDIGES ARCHIV (Näheres: backupdrive-websites stand)")
        self.vermerk(61, ergebnis="gescheitert", meldung="x")
        self.lauf(ende=60, beginn=675, ergebnis="exit-code", haupt=86404, hochgeladen=0)
        self.assertEqual(self.m.sicherungen_text({"backupdrive": self.b()}, self.jetzt),
                         "BackupDrive GESCHEITERT (beim Bauen der Websites, Näheres: backupdrive-websites stand)")


class Kalender(BackupDrive):
    """Die Google-Kalender aus BackupDrive (ab 1.7): die Ordner der Stände in BackupDrive mit Namen und Größen ihrer Dateien, der Vermerk
    von kalender-sicherung und dessen Zeitschaltung. Die Kalenderdateien öffnet der Melder nie; von den Namen und Texten im Vermerk geht
    nichts weiter. Alle Kalender hier sind erfunden, das Repo ist öffentlich."""
    KALENDER = [("Verein", "Verein.ics", 4600000, 9000), ("Garten & Co", "Garten & Co.ics", 2100000, 3800),
                ("Schule (alt)", "Schule (alt).ics", 661054, 740)]
    GEHEIM = ("Verein", "Garten", "Schule (alt)", ".ics", "LIESMICH", "0123456789abcdef", "Aufgaben", "gilt nicht mehr", "HTTP 500", "2026-12-24_2011")

    def setUp(self):
        super().setUp()
        self.heute = datetime.date.fromtimestamp(self.jetzt)
        self.stand(0)                                                             # der erste, heute (wie am 24.12.2026)
        self.vermerk(600)
        self.uhr()
        quelle = os.path.dirname(self.m.KALENDER_ZUSTAND)
        bisher = self.m.open

        def bewacht(pfad, *a, **k):
            pfad = str(pfad)
            if pfad.startswith(self.m.KALENDER_ORDNER) or pfad.startswith(quelle + os.sep) and pfad != self.m.KALENDER_ZUSTAND:
                raise AssertionError(f"geöffnet: {pfad}")
            return bisher(pfad, *a, **k)
        self.m.open = bewacht

    def stand(self, tage, kalender=None, unvollstaendig=False):
        """Ein Stand vom Tag vor `tage` Tagen im Ordner von BackupDrive, wie backupdrive-kalender ihn anlegt: je Kalender eine Datei (so
        groß wie im Vermerk, ohne Inhalt) und LIESMICH.txt."""
        ordner = os.path.join(self.m.KALENDER_ORDNER, f"{self.heute - datetime.timedelta(tage)}{'-unvollstaendig' if unvollstaendig else ''}")
        os.makedirs(ordner, exist_ok=True)
        for _, name, groesse, _ in self.KALENDER if kalender is None else kalender:
            pfad = os.path.join(ordner, name)
            datei(pfad, "")
            os.truncate(pfad, groesse)
        datei(os.path.join(ordner, "LIESMICH.txt"), "Google-Kalender, geholt am …\r\n")
        return ordner

    def vermerk(self, vor, stand=0, dateien=None, geholt_vor=None, **felder):
        """stand.json, wie kalender-sicherung es nach einem vollständigen Stand schreibt; Zeiten in Ortszeit, `vor` und `geholt_vor` in Sekunden
        vor jetzt, der Stand vom Tag vor `stand` Tagen, je Kalender (Name, Datei, Größe, Einträge) aus `dateien`. `felder` ändern und
        ergänzen."""
        zeit = lambda s: datetime.datetime.fromtimestamp(self.jetzt - s).isoformat(timespec="seconds")       # noqa: E731
        k = [{"name": n, "eintraege": e, "von": "03/2015", "bis": "12/2027", "bytes": b, "sha256": "ab" * 32, "datei": d}
             for n, d, b, e in (self.KALENDER if dateien is None else dateien)]
        z = {"versuch": zeit(vor), "ergebnis": "vollstaendig", "stand": str(self.heute - datetime.timedelta(stand)),
             "geholt": zeit(vor if geholt_vor is None else geholt_vor), "ordner": "2026-12-24_201147123456", "vollstaendig": True, "kalender": k,
             "ausgelassen": ["Aufgaben"], "luecken": [], "hinweise": [], "adressen": {"0123456789abcdef": "Verein"}, "fassung": "1.0", **felder}
        datei(self.m.KALENDER_ZUSTAND, json.dumps(z, ensure_ascii=False, indent=1) + "\n", 0o640)
        return z

    def uhr(self, zustand=("active", "enabled")):
        self.einheit("kalender-sicherung.timer", ActiveState=zustand[0], UnitFileState=zustand[1], NextElapseUSecRealtime=f"@{self.jetzt + 7200}")

    def vor(self, sekunden):
        return max(0, self.jetzt - ((self.jetzt - sekunden) // 60 * 60 + 30))

    def k(self):
        w = self.m.Sammler().werte(True)
        text = json.dumps(w, ensure_ascii=False)
        for geheim in self.GEHEIM:
            self.assertNotIn(geheim, text)                                         # keine Namen, keine Texte aus dem Vermerk
        return (w.get("sicherungen") or {}).get("kalender")

    def test_der_erste_stand(self):
        k = self.k()
        self.assertEqual({n: k[n] for n in ("uhr", "staende", "tage", "kalender", "eintraege", "ergebnis")},
                         {"uhr": "an", "staende": 1, "tage": 0, "kalender": 3, "eintraege": 13540, "ergebnis": "vollstaendig"})
        self.assertAlmostEqual(k["alter"], self.vor(600), delta=3)
        self.assertAlmostEqual(k["versuch_alter"], self.vor(600), delta=3)
        self.assertNotIn("luecken", k)

    def test_nur_vollstaendige_zaehlen(self):
        for tage in (31, 62):
            self.stand(tage)
        self.stand(1, unvollstaendig=True)                                        # einer, dem etwas fehlt: zählt nicht
        for name in ("2026-13-45", "2026-12-24.teil", "kalender.teil"):
            os.makedirs(os.path.join(self.m.KALENDER_ORDNER, name))
        datei(os.path.join(self.m.KALENDER_ORDNER, str(self.heute + datetime.timedelta(1))), "eine Datei, kein Ordner")
        os.symlink(self.stand(400), os.path.join(self.m.KALENDER_ORDNER, str(self.heute + datetime.timedelta(2))))   # ein Verweis: auch nicht
        datei(os.path.join(self.m.KALENDER_ORDNER, "notiz.txt"), "zählt nicht")
        k = self.k()
        self.assertEqual((k["staende"], k["tage"], k["eintraege"]), (4, 0, 13540))

    def test_zahlen_nur_fuer_genau_diesen_stand(self):
        anders = [self.KALENDER[0][:2] + (4600001, 9001)] + self.KALENDER[1:]
        for fall in ({"dateien": anders}, {"stand": 1}, {"vollstaendig": False}, {"dateien": self.KALENDER[:2]}):
            self.vermerk(600, **fall)
            k = self.k()
            self.assertEqual((k["staende"], k["tage"], k["ergebnis"]), (1, 0, "vollstaendig"), fall)
            for name in ("kalender", "eintraege", "alter"):
                self.assertNotIn(name, k, fall)
        self.vermerk(600)
        datei(os.path.join(self.m.KALENDER_ORDNER, str(self.heute), "Neu.ics"), "")   # eine Datei mehr im Ordner: auch nicht derselbe
        self.assertNotIn("eintraege", self.k())

    def test_unvollstaendig_im_neuen_monat(self):
        os.rename(os.path.join(self.m.KALENDER_ORDNER, str(self.heute)), os.path.join(self.m.KALENDER_ORDNER, str(self.heute - datetime.timedelta(30))))
        self.stand(0, kalender=self.KALENDER[:2], unvollstaendig=True)
        self.vermerk(60, ergebnis="unvollstaendig", vollstaendig=False, dateien=self.KALENDER[:2],
                     luecken=["„Schule (alt)“: der Server antwortet mit HTTP 500"])
        k = self.k()
        self.assertEqual((k["staende"], k["tage"], k["ergebnis"], k["luecken"]), (1, 30, "unvollstaendig", 1))
        self.assertAlmostEqual(k["versuch_alter"], self.vor(60), delta=3)
        for name in ("kalender", "eintraege", "alter"):                           # die gehören zum unvollständigen
            self.assertNotIn(name, k)
        z = json.loads(self.m.lesen(self.m.KALENDER_ZUSTAND))                     # am Tag darauf scheitert der nächste Versuch
        datei(self.m.KALENDER_ZUSTAND, json.dumps({**z, "versuch": datetime.datetime.fromtimestamp(self.jetzt - 30).isoformat(timespec="seconds"),
                                                    "ergebnis": "gescheitert", "meldung": "der Server ist nicht erreichbar"}))
        k = self.k()
        self.assertEqual((k["ergebnis"], "luecken" in k), ("gescheitert", False))   # die Lücken gehören zum Versuch davor

    def test_unvollstaendig_neben_einem_vollstaendigen(self):
        # „sudo kalender-sicherung jetzt“, und ein Kalender fehlt: Der vollständige Stand aus diesem Monat bleibt, der Vermerk auch.
        self.vermerk(60, geholt_vor=600, ergebnis="unvollstaendig",
                     meldung="Der vollständige Stand aus diesem Monat bleibt. Diesmal fehlte: „Verein“: die Adresse gilt nicht mehr (HTTP 404)")
        k = self.k()
        self.assertEqual((k["kalender"], k["eintraege"], k["ergebnis"]), (3, 13540, "unvollstaendig"))
        self.assertAlmostEqual(k["alter"], self.vor(600), delta=3)
        self.assertNotIn("luecken", k)                                            # wie viele fehlten, steht nur im Text

    def test_gescheitert(self):
        self.vermerk(60, geholt_vor=86400, ergebnis="gescheitert", meldung="kein Kalender ließ sich holen: die Adresse gilt nicht mehr (HTTP 404)")
        k = self.k()
        self.assertEqual((k["staende"], k["tage"], k["kalender"], k["ergebnis"]), (1, 0, 3, "gescheitert"))
        self.assertAlmostEqual(k["versuch_alter"], self.vor(60), delta=3)
        self.assertAlmostEqual(k["alter"], self.vor(86400), delta=3)
        self.assertNotIn("luecken", k)

    def test_noch_kein_stand(self):
        for name in os.listdir(self.m.KALENDER_ORDNER):
            subprocess.run(["rm", "-r", os.path.join(self.m.KALENDER_ORDNER, name)], check=True)
        datei(self.m.KALENDER_ZUSTAND, json.dumps({"versuch": datetime.datetime.fromtimestamp(self.jetzt - 60).isoformat(timespec="seconds"),
                                                    "ergebnis": "gescheitert", "meldung": "in HeyPi ist kein Kalender eingetragen (sudo heypi kalender)"}))
        k = self.k()
        self.assertEqual({n: v for n, v in k.items() if n != "versuch_alter"}, {"uhr": "an", "staende": 0, "ergebnis": "gescheitert"})
        os.rmdir(self.m.KALENDER_ORDNER)                                          # nur noch der Vermerk
        self.assertEqual(self.k()["staende"], 0)

    def test_nicht_eingerichtet(self):
        subprocess.run(["rm", "-r", self.m.KALENDER_ORDNER], check=True)
        os.unlink(self.m.KALENDER_ZUSTAND)
        os.unlink(os.path.join(self.w, "show-kalender-sicherung.timer"))
        self.lauf(ende=3600, beginn=3613, haupt=3604)
        w = self.m.Sammler().werte(True)
        self.assertNotIn("kalender", w["sicherungen"])
        self.assertIn("backupdrive", w["sicherungen"])
        self.uhr()                                                                # eingerichtet, aber noch nie gelaufen
        self.assertEqual(self.k(), {"uhr": "an", "staende": 0})

    def test_zeitschaltung(self):
        self.uhr(("inactive", "disabled"))
        self.assertEqual(self.k()["uhr"], "aus")
        os.unlink(os.path.join(self.w, "show-kalender-sicherung.timer"))         # zurückgenommen: die Stände bleiben, die Zeitschaltung nicht
        self.assertEqual(self.k()["uhr"], "aus")

    def test_tage_nach_dem_namen(self):
        os.rename(os.path.join(self.m.KALENDER_ORDNER, str(self.heute)), os.path.join(self.m.KALENDER_ORDNER, str(self.heute - datetime.timedelta(2))))
        self.vermerk(2 * 86400 - 3600, stand=2)                                   # vorgestern geholt, kurz vor Mitternacht
        k = self.k()
        self.assertEqual((k["tage"], k["kalender"]), (2, 3))
        self.assertAlmostEqual(k["alter"], self.vor(2 * 86400 - 3600), delta=3)
        self.stand(-1)                                                            # einer von morgen (Uhr verstellt): nicht in der Zukunft
        self.assertEqual(self.k()["tage"], 0)

    def test_unsinn_im_vermerk(self):
        for unsinn in ('["a"]', "{halb", "", json.dumps({"versuch": 5, "ergebnis": "toll", "stand": "heute", "geholt": None, "kalender": "Verein",
                                                         "vollstaendig": "ja", "luecken": "Verein"})):
            datei(self.m.KALENDER_ZUSTAND, unsinn)
            self.assertEqual(self.k(), {"uhr": "an", "staende": 1, "tage": 0}, unsinn)
        gut = [{"name": n, "eintraege": e, "bytes": b, "datei": d} for n, d, b, e in self.KALENDER]
        for feld, wert in (("datei", 5), ("datei", ["Verein.ics"]), ("bytes", -1), ("bytes", [4600000]), ("eintraege", True), ("eintraege", "9000"),
                           ("eintraege", -1)):
            self.vermerk(600, kalender=[{**gut[0], feld: wert}] + gut[1:])            # ein Kalender mit Unsinn: keine Zahlen, kein Absturz
            self.assertNotIn("eintraege", self.k(), (feld, wert))
        self.vermerk(600, kalender=["Verein.ics"] + gut[1:])
        self.assertNotIn("eintraege", self.k())
        self.vermerk(600, geholt="gestern")                     # ohne lesbare Zeit: Zahlen ja, Uhrzeit nein
        k = self.k()
        self.assertEqual((k["eintraege"], "alter" in k), (13540, False))
        self.vermerk(600, ergebnis="Verein")                                        # ein Ergebnis, das es nicht gibt, geht nicht weiter
        self.assertEqual(set(self.k()), {"uhr", "staende", "tage", "kalender", "eintraege", "alter"})
        self.vermerk(600, vollstaendig="ja")                                         # vollständig heißt true, nichts anderes
        self.assertNotIn("eintraege", self.k())

    def test_tausender(self):
        self.assertEqual([self.m.tausender(n) for n in (740, 9999, 10000, 13540, 1234567)], ["740", "9999", "10.000", "13.540", "1.234.567"])

    def test_die_uhrzeit_springt_nicht(self):
        # Geholt in der letzten Sekunde einer Minute: Die Statusseite zeigt diese Minute, auch wenn die Meldung unterwegs ist.
        geholt = (self.jetzt - 3600) // 60 * 60 + 59
        self.vermerk(self.jetzt - geholt)
        k = self.k()
        for name in ("alter", "versuch_alter"):
            for unterwegs in (-20, 0, 2, 20):
                self.assertEqual(time.strftime("%H:%M", time.localtime(time.time() + unterwegs - k[name])), time.strftime("%H:%M", time.localtime(geholt)),
                                 (name, unterwegs))

    def test_vermerk_nicht_lesbar(self):
        os.unlink(self.m.KALENDER_ZUSTAND)
        os.makedirs(self.m.KALENDER_ZUSTAND)                                        # lesen geht nicht: wie ohne Vermerk
        self.assertEqual(self.k(), {"uhr": "an", "staende": 1, "tage": 0})

    def test_ein_gescheiterter_versuch_ist_kein_ausgefallener_dienst(self):
        # Nach einem gescheiterten oder unvollständigen Versuch steht kalender-sicherung bis zum nächsten auf „failed“; kein Alarm.
        datei(os.path.join(self.w, "ausgefallen-system"), "kalender-sicherung.service loaded failed failed Google-Kalender einmal im Monat\n")
        self.assertEqual(self.m.Sammler().werte(True)["ausgefallen"], 0)
        datei(os.path.join(self.w, "ausgefallen-system"), "kalender-sicherung.service loaded failed failed x\nfremd.service loaded failed failed y\n")
        self.assertEqual(self.m.Sammler().werte(True)["ausgefallen"], 1)

    def test_stand_nennt_die_kalender(self):
        um = time.strftime("%d.%m. %H:%M", time.localtime(self.jetzt - 600))
        text = lambda: self.m.sicherungen_text({"kalender": self.k()}, self.jetzt)          # noqa: E731
        self.assertEqual(text(), f"Kalender vom {um} (3 Kalender, 13.540 Einträge, 1 Stand)")
        self.vermerk(60, geholt_vor=600, ergebnis="gescheitert", meldung="x")
        self.assertEqual(text(), f"Kalender vom {um} (3 Kalender, 13.540 Einträge, 1 Stand, letzter Versuch gescheitert)")
        self.stand(31)
        self.vermerk(60, stand=5)
        tag = (self.heute - datetime.timedelta(0)).strftime("%d.%m.")
        self.assertEqual(text(), f"Kalender vom {tag} (2 Stände)")                          # der Vermerk passt nicht: nur das Datum
        self.uhr(("inactive", "disabled"))
        self.assertEqual(text(), f"Kalender vom {tag} (2 Stände) · Zeitschaltung Kalender AUS")
        self.uhr()
        os.rename(os.path.join(self.m.KALENDER_ORDNER, str(self.heute)), os.path.join(self.m.KALENDER_ORDNER, f"{self.heute}-unvollstaendig"))
        os.rename(os.path.join(self.m.KALENDER_ORDNER, str(self.heute - datetime.timedelta(31))),
                  os.path.join(self.m.KALENDER_ORDNER, str(self.heute - datetime.timedelta(40))))
        self.vermerk(60, ergebnis="unvollstaendig", vollstaendig=False, luecken=["a"])
        self.assertEqual(text(), "Kalender SEIT 40 TAGEN OHNE NEUEN STAND (Näheres: kalender-sicherung stand)")
        subprocess.run(["rm", "-r", os.path.join(self.m.KALENDER_ORDNER, str(self.heute - datetime.timedelta(40)))], check=True)
        self.assertEqual(text(), "Kalender: KEIN VOLLSTÄNDIGER STAND (Näheres: kalender-sicherung stand)")


class Uhrzeit(Grundlage):
    """Zeitpunkte, die die Statusseite mit Uhrzeit zeigt, meldet der Melder ab der Mitte ihrer Minute (ab 1.7): Die gezeigte Minute bleibt
    dieselbe, auch wenn die Meldung unterwegs ist oder die Uhr der Statusseite etwas anders geht. Gesehen am 24.12.2026: Das Website-Archiv
    entstand in der letzten Sekunde von 13:43 Uhr, gezeigt wurde mal 13:43, mal 13:44 Uhr."""
    def test_die_minute_bleibt(self):
        archiv = time.mktime((2026, 12, 24, 13, 43, 59, 0, 0, -1)) + 0.9
        for nach in (0.2, 5, 120, 86400 + 0.7):
            jetzt = archiv + nach
            alter = self.m.vor(archiv, jetzt)
            for unterwegs in (-25, -1, 0, 0.6, 2, 25):                             # Laufzeit der Meldung, Gang der Uhr
                self.assertEqual(time.strftime("%H:%M", time.localtime(jetzt + unterwegs - alter)), "13:43", (nach, unterwegs))
            self.assertLessEqual(abs(alter - nach), 60)
        self.assertEqual(self.m.vor(archiv, archiv - 50), 0)                        # eine Uhr, die nachgeht: nie in der Zukunft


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

    def ende(self, zeit):
        echt = self.m.time.time
        self.m.time.time = lambda: zeit
        try:
            self.m.ende_merken()
        finally:
            self.m.time.time = echt

    def test_sauber_und_unsauber(self):
        self.assertEqual(self.start("a"), (None, None))         # erster Lauf: unbekannt
        self.assertEqual(self.start("a"), (None, None))         # nur der Dienst neu gestartet
        self.ende(1797800000.5)
        self.assertEqual(self.start("b"), (True, 1797800000.5)) # sauber heruntergefahren, mit Uhrzeit
        self.assertEqual(self.start("b"), (True, 1797800000.5)) # der Dienst startet neu: Es bleibt dabei
        self.assertEqual(self.start("c"), (False, None))        # ohne Ende-Vermerk: Absturz oder Strom weg
        self.ende(1797800300)
        self.assertEqual(self.start("c"), (False, None))        # Dienst angehalten und wieder gestartet, gleicher Start des Pi
        self.assertEqual(self.start("d"), (False, None))        # danach lief er wieder: Das Ende von eben gilt nicht mehr
        self.ende(1797800600)
        self.assertEqual(self.start("e"), (True, 1797800600))

    def test_alter_vermerk_ohne_uhrzeit(self):
        datei(os.path.join(self.m.GEDAECHTNIS, "start.json"), json.dumps({"boot": "alt", "sauber": True, "ende": True}))   # von Fassung 1.3
        self.assertEqual(self.start("neu"), (True, None))
        # Eine Uhrzeit ohne Ende-Vermerk (von Hand geändert, halb geschrieben) gehört zu keinem sauberen Herunterfahren.
        datei(os.path.join(self.m.GEDAECHTNIS, "start.json"), json.dumps({"boot": "neu", "ende": False, "aus": 1797800000}))
        self.assertEqual(self.start("neuer"), (False, None))

    def test_gesperrte_sd_karte(self):
        datei(os.path.join(self.w, "merk"), "kein Ordner")      # Schreiben scheitert
        self.assertEqual(self.m.start_merken(), (None, None))
        self.m.ende_merken()

    def test_wie_lange_aus(self):
        jetzt = time.time()
        aus = jetzt - 3700 - 95                                  # 95 Sekunden vor dem Start heruntergefahren
        self.assertNotIn("aus_dauer", self.m.Sammler().werte(True, aus))     # die Uhr ist noch nicht gestellt
        datei(self.m.UHR_GESTELLT, "")
        self.assertAlmostEqual(self.m.Sammler().werte(True, aus)["aus_dauer"], 95, delta=2)
        self.assertNotIn("aus_dauer", self.m.Sammler().werte(True, None))
        self.assertNotIn("aus_dauer", self.m.Sammler().werte(True, jetzt))   # nach dem Start heruntergefahren: Uhr falsch, lieber nichts
        self.assertNotIn("aus_dauer", self.m.Sammler().werte(True, jetzt - 400 * 86400))

    def test_kennung_des_starts(self):
        for inhalt, soll in (("6F1C2E0A-93D4-4b55\n", "6f1c2e0a"), ("", None), ("--\n", None)):
            datei(self.m.BOOT_ID, inhalt)
            self.assertEqual(self.m.start_kennung(), soll, inhalt)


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
for n, v in {[(n, getattr(self.m, n)) for n in ("EINSTELLUNGEN", "GEDAECHTNIS", "LAUFZEIT", "BOOT_ID", "UPTIME", "SPEICHER", "THERMOMETER", "WAECHTER_STATUS", "WAECHTER_EREIGNISSE", "HEYPI",
                                                 "ABBILD_KONF", "ABBILD_ZUSTAND", "ABBILD_SCHRITT", "KONTAKTE_KONF", "KONTAKTE_STATUS", "EINHAENGUNGEN", "NACH_KENNUNG", "PROZESSE")]!r}: setattr(m, n, v)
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
        ende = self.m.json_lesen(os.path.join(self.m.GEDAECHTNIS, "start.json"))
        self.assertIs(ende["ende"], True)
        self.assertAlmostEqual(ende["aus"], time.time(), delta=10)
        zeilen = aus.splitlines()
        self.assertEqual(zeilen[0], f"statusmelder {self.m.FASSUNG} läuft, Statusseite {self.ziel}")
        self.assertEqual(zeilen[1], "Meldung nicht angekommen: Statusseite antwortet mit 500")
        self.assertEqual(zeilen[2:], ["Meldung klappt wieder nach 1 Min.", "gruen: Alles in Ordnung", "orange: A · B", "beendet"])   # nur Änderungen

    def test_einmal_kennt_die_auszeit(self):
        """Gleich nach dem Einrichten schickt „einmal“ dasselbe wie der Dienst: auch, wie lange der Pi vor diesem Start aus war."""
        datei(self.m.UHR_GESTELLT, "")
        datei(os.path.join(self.m.GEDAECHTNIS, "start.json"), json.dumps({"boot": self.m.lesen(self.m.BOOT_ID).strip(), "sauber": True,
                                                                           "vorher_aus": time.time() - 3700 - 95, "ende": False}))
        self.assertEqual(self.m.einmal(), 0)
        w = Server.anfragen[-1][3]
        self.assertEqual(w["sauber"], True)
        self.assertAlmostEqual(w["aus_dauer"], 95, delta=2)

    def test_einmal_und_stand(self):
        aus = []
        self.m.print = lambda *a: aus.append(" ".join(map(str, a)))
        self.assertEqual(self.m.stand(), 1)
        self.assertEqual(self.m.einmal(), 0)
        self.assertEqual(self.m.stand(), 0)
        text = "\n".join(aus)
        self.assertIn("gruen – Alles in Ordnung", text)
        self.assertIn("9 von 9 laufen", text)                        # Dienste am Pi; das Dateifach sind zwei davon
        self.assertIn("noch zu: HeyPi ab 0.2.13 muss laufen", text)
        self.assertEqual(stat.S_IMODE(os.stat(self.m.LAUFZEIT).st_mode), 0o700)


if __name__ == "__main__":
    unittest.main()
