#!/usr/bin/env python3
"""Prüft heypi-powerline mit Attrappen für Adapter, Netz und Uhr: python3 deploy/test/test_powerline.py

Die Adressen sind erfunden; die echten stehen nur auf dem Pi (das Repo ist öffentlich).
"""
import importlib.machinery
import importlib.util
import json
import os
import stat
import sys
import tempfile
import unittest
from unittest import mock

HIER = os.path.dirname(os.path.abspath(__file__))
PROGRAMM = os.path.join(HIER, "..", "heypi-powerline")
sys.dont_write_bytecode = True


def laden():
    lader = importlib.machinery.SourceFileLoader("heypi_powerline", PROGRAMM)
    modul = importlib.util.module_from_spec(importlib.util.spec_from_loader("heypi_powerline", lader))
    lader.exec_module(modul)
    return modul


pl = laden()

ADAPTER = "02:00:5E:10:00:01"  # erfunden, steht für den 1220E am Pi
ANDERER = "02:00:5E:10:00:02"  # erfunden, der Adapter an der Fritzbox


class Adapter:
    """Der Adapter am Pi im Zeitraffer: antwortet auf den Wegen, die tragen, und startet auf Wunsch neu."""

    def __init__(self, uhr, wege=("kabel", "wlan"), weg_nach=3.0, zurueck_nach=8.0, antwort=0, startet=True, kommt_wieder=True):
        self.uhr, self.wege = uhr, set(wege)
        self.weg_nach, self.zurueck_nach = weg_nach, zurueck_nach
        self.antwort, self.startet, self.kommt_wieder = antwort, startet, kommt_wieder
        self.neustarts = []  # (Zeit, Weg)

    def da(self):
        if not self.neustarts or not self.startet or self.antwort not in (0, None):
            return True
        seit = self.uhr.t - self.neustarts[0][0]
        return seit < self.weg_nach or (self.kommt_wieder and seit >= self.zurueck_nach)

    def leitung(self):
        """Wie oft die Verbindung am Kabel gewechselt hat: Beim Neustart geht sie weg und kommt wieder."""
        if not self.neustarts or not self.startet or self.antwort not in (0, None):
            return 0
        seit = self.uhr.t - self.neustarts[0][0]
        return (seit >= self.weg_nach) + (self.kommt_wieder and seit >= self.zurueck_nach)


class Uhr:
    def __init__(self):
        self.t = 0.0

    def jetzt(self):
        return self.t

    def schlafen(self, sekunden):
        self.t += sekunden


class Weg:
    """Ein Anschluss des Pi in der Attrappe; spricht mit dem Adapter, wenn dieser Weg trägt."""

    def __init__(self, art, adapter, uhr):
        self.art, self.adapter, self.uhr = art, adapter, uhr
        self.fragen_an = []

    def version(self, ziel, versuche=3, sekunden=1.0):
        for _ in range(versuche):
            self.fragen_an.append(ziel)
            if ziel in (ADAPTER, pl.AM_KABEL) and self.art in self.adapter.wege and self.adapter.da():
                self.uhr.t += 0.003
                return (ADAPTER, b"\x00\x00\x09MAC-QCA7500-1.5.0", 3.0)
            self.uhr.t += sekunden
        return None

    def fragen(self, ziel, art, sekunden, alle=False):
        assert art == pl.NEUSTART and ziel == ADAPTER
        if self.art not in self.adapter.wege:
            self.uhr.t += sekunden
            return []
        self.adapter.neustarts.append((self.uhr.t, self.art))
        if self.adapter.antwort is None:  # bestätigt nicht (die Antwort geht verloren)
            self.uhr.t += sekunden
            return []
        self.uhr.t += 0.004
        return [(ADAPTER, bytes([self.adapter.antwort]) + b"\x00" * 39, 4.0)]


class Pi:
    """Das System des Pi in der Attrappe: Wege, Adresse am Kabel, Fritzbox, Wächter."""

    def __init__(self, adapter, uhr, verbunden=("kabel",), notweg=False, kabel_ohne_adresse=(0, 0), fritzbox=True):
        self.adapter, self.uhr = adapter, uhr
        self.verbunden = set(verbunden)
        self.notweg = notweg
        self.kabel_ohne_adresse = kabel_ohne_adresse  # (ab, bis) Sekunden nach dem Neustart, zum Beispiel NetworkManager
        self.fritzbox = fritzbox
        self.heim_um = []
        self.wege = {}

    def oeffnen(self, art):
        if art not in self.verbunden:
            return None
        self.wege[art] = self.wege.get(art) or Weg(art, self.adapter, self.uhr)
        return self.wege[art]

    def leitungswechsel(self):
        return 5 + self.adapter.leitung()

    def _nach_neustart(self):
        return self.uhr.t - self.adapter.neustarts[0][0] if self.adapter.neustarts else None

    def adresse_am_kabel(self):
        if self.notweg:
            # Der Wächter geht nach „heim“ zurück ans Kabel, wenn es trägt.
            return bool(self.heim_um) and self.uhr.t - self.heim_um[0] >= 2 and self.adapter.da()
        seit = self._nach_neustart()
        ab, bis = self.kabel_ohne_adresse
        return not (seit is not None and ab <= seit < bis)

    def fritzbox_am_kabel(self):
        return self.fritzbox and self.adresse_am_kabel() and self.adapter.da()

    def heim(self):
        self.heim_um.append(self.uhr.t)
        return True

    def jetzt(self):
        return self.uhr.t

    def schlafen(self, sekunden):
        self.uhr.t += sekunden


def lauf(**einstellungen):
    """Ein Neustart in der Attrappe: (Ausgang, Zwischenstände, Pi, Adapter)."""
    uhr = Uhr()
    adapter = Adapter(uhr, **{k: v for k, v in einstellungen.items() if k in ("wege", "weg_nach", "zurueck_nach", "antwort", "startet", "kommt_wieder")})
    pi = Pi(adapter, uhr, **{k: v for k, v in einstellungen.items() if k in ("verbunden", "notweg", "kabel_ohne_adresse", "fritzbox")})
    stände = []
    with mock.patch("sys.stdout"):
        ausgang = pl.neustart(ADAPTER, pi, lambda **felder: stände.append(felder))
    return ausgang, stände, pi, adapter


class Neustart(unittest.TestCase):
    def test_alltag_am_kabel(self):
        ausgang, stände, pi, adapter = lauf()
        self.assertEqual(ausgang, {"zustand": "geklappt", "weg": "kabel", "dauer": 8, "notweg": False, "kabel": True})
        self.assertEqual([s.get("schritt") for s in stände], ["startet", "wartet", "kabel"])
        self.assertEqual(stände[0]["weg"], "kabel")
        self.assertEqual(stände[2]["dauer"], 8)
        self.assertEqual([w for _, w in adapter.neustarts], ["kabel"])
        self.assertEqual(pi.heim_um, [])

    def test_wartet_erst_damit_heypi_noch_antworten_kann(self):
        _, _, _, adapter = lauf()
        self.assertGreaterEqual(adapter.neustarts[0][0], pl.ANTWORTZEIT)

    def test_haengt_der_adapter_am_kabel_geht_es_ueber_das_wlan_und_danach_zurueck_ans_kabel(self):
        ausgang, _, pi, adapter = lauf(wege=("wlan",), verbunden=("kabel", "wlan"), notweg=True)
        self.assertEqual(ausgang["zustand"], "geklappt")
        self.assertEqual(ausgang["weg"], "wlan")
        self.assertTrue(ausgang["notweg"])
        self.assertTrue(ausgang["kabel"])
        # „neu starten“ nur über den Weg, der geantwortet hat.
        self.assertEqual([w for _, w in adapter.neustarts], ["wlan"])
        self.assertEqual(pi.wege["kabel"].fragen_an, [ADAPTER] * 3)  # über das Kabel nur gefragt
        self.assertEqual(len(pi.heim_um), 1)
        self.assertGreater(pi.heim_um[0], adapter.neustarts[0][0] + adapter.zurueck_nach)

    def test_bittet_den_waechter_alle_45_sekunden_wenn_das_kabel_nicht_zurueckkommt(self):
        uhr = Uhr()
        adapter = Adapter(uhr, wege=("wlan",))
        pi = Pi(adapter, uhr, verbunden=("kabel", "wlan"), notweg=True)
        pi.heim = lambda: pi.heim_um.append(uhr.t) or False  # der Wächter bleibt im Notweg
        pi.adresse_am_kabel = lambda: False
        with mock.patch("sys.stdout"):
            ausgang = pl.neustart(ADAPTER, pi, lambda **_: None)
        self.assertEqual(ausgang["zustand"], "geklappt")
        self.assertFalse(ausgang["kabel"])
        self.assertTrue(ausgang["notweg"])
        abstände = [b - a for a, b in zip(pi.heim_um, pi.heim_um[1:])]
        self.assertEqual(len(pi.heim_um), 4)
        self.assertTrue(all(pl.HEIM_ALLE <= d < pl.HEIM_ALLE + 1 for d in abstände), abstände)
        self.assertLess(uhr.t - adapter.neustarts[0][0], pl.ANS_KABEL + 1)

    def test_antwortet_der_adapter_auf_keinem_weg_wird_nichts_geschickt(self):
        ausgang, stände, _, adapter = lauf(wege=(), verbunden=("kabel", "wlan"))
        self.assertEqual(ausgang, {"zustand": "keine-antwort", "notweg": False})
        self.assertEqual(adapter.neustarts, [])
        self.assertEqual(stände, [])

    def test_ohne_wlan_im_kabelbetrieb_und_taubem_adapter_nichts(self):
        ausgang, _, _, adapter = lauf(wege=())
        self.assertEqual(ausgang["zustand"], "keine-antwort")
        self.assertEqual(adapter.neustarts, [])

    def test_lehnt_der_adapter_ab_steht_es_gleich_fest(self):
        ausgang, _, _, _ = lauf(antwort=3)
        self.assertEqual(ausgang, {"zustand": "nicht-neu-gestartet", "weg": "kabel", "kennziffer": 3, "notweg": False})

    def test_startet_auch_ohne_bestaetigung_neu(self):
        ausgang, _, _, _ = lauf(antwort=None)
        self.assertEqual(ausgang["zustand"], "geklappt")

    def test_bestaetigt_aber_startet_nicht_neu(self):
        ausgang, _, pi, _ = lauf(startet=False)
        self.assertEqual(ausgang, {"zustand": "nicht-neu-gestartet", "weg": "kabel", "notweg": False})
        self.assertLess(pi.uhr.t, pl.ANTWORTZEIT + pl.NICHT_NEU + 5)

    def test_kommt_nicht_wieder(self):
        ausgang, stände, pi, _ = lauf(kommt_wieder=False)
        self.assertEqual(ausgang, {"zustand": "nicht-zurueck", "weg": "kabel", "notweg": False})
        self.assertEqual([s.get("schritt") for s in stände], ["startet", "wartet"])
        self.assertLess(pi.uhr.t, pl.ANTWORTZEIT + pl.WIEDER_DA + 5)

    def test_kurz_ohne_adresse_am_kabel_ist_noch_kein_notweg(self):
        ausgang, _, pi, _ = lauf(kabel_ohne_adresse=(8, 14))
        self.assertEqual(ausgang["zustand"], "geklappt")
        self.assertFalse(ausgang["notweg"])
        self.assertTrue(ausgang["kabel"])
        self.assertEqual(pi.heim_um, [])

    def test_bleibt_das_kabel_ohne_adresse_holt_es_den_pi_zurueck(self):
        ausgang, _, pi, adapter = lauf(kabel_ohne_adresse=(8, 40))
        self.assertTrue(ausgang["notweg"])
        self.assertTrue(ausgang["kabel"])
        self.assertEqual(len(pi.heim_um), 1)
        self.assertGreaterEqual(pi.heim_um[0] - adapter.neustarts[0][0], 8 + pl.OHNE_ADRESSE)

    def test_fritzbox_antwortet_ueber_das_kabel_nicht(self):
        ausgang, _, pi, adapter = lauf(fritzbox=False)
        self.assertEqual(ausgang, {"zustand": "geklappt", "weg": "kabel", "dauer": 8, "notweg": False, "kabel": False})
        self.assertGreaterEqual(pi.uhr.t - adapter.neustarts[0][0], pl.ANS_KABEL)


class Anstossen(unittest.TestCase):
    """„Powerline und Pi“: nur „neu starten“ schicken, gleich danach startet der Pi neu."""

    def lauf(self, **einstellungen):
        uhr = Uhr()
        adapter = Adapter(uhr, **{k: v for k, v in einstellungen.items() if k in ("wege", "antwort")})
        pi = Pi(adapter, uhr, **{k: v for k, v in einstellungen.items() if k in ("verbunden",)})
        pi.heim = mock.Mock(side_effect=AssertionError("kein heim"))
        pi.adresse_am_kabel = mock.Mock(side_effect=AssertionError("braucht es nicht"))
        with mock.patch("sys.stdout"):
            ausgang = pl.anstossen(ADAPTER, pi)
        return ausgang, adapter, uhr

    def test_schickt_und_endet_gleich_nach_der_bestaetigung(self):
        ausgang, adapter, uhr = self.lauf()
        self.assertEqual(ausgang, {"zustand": "geschickt", "weg": "kabel"})
        self.assertEqual([w for _, w in adapter.neustarts], ["kabel"])
        # Erst 1,5 s für die Antwort von HeyPi, dann kein Warten, bis der Adapter wieder da ist.
        self.assertGreaterEqual(adapter.neustarts[0][0], pl.ANTWORTZEIT)
        self.assertLess(uhr.t, pl.ANTWORTZEIT + 0.1)

    def test_haengt_das_kabel_geht_es_ueber_das_wlan(self):
        ausgang, adapter, uhr = self.lauf(wege=("wlan",), verbunden=("kabel", "wlan"))
        self.assertEqual(ausgang, {"zustand": "geschickt", "weg": "wlan"})
        self.assertEqual([w for _, w in adapter.neustarts], ["wlan"])
        self.assertLess(uhr.t, pl.ANTWORTZEIT + 2.5)

    def test_antwortet_er_nicht_wird_nichts_geschickt(self):
        ausgang, adapter, uhr = self.lauf(wege=(), verbunden=("kabel", "wlan"))
        self.assertEqual(ausgang, {"zustand": "keine-antwort"})
        self.assertEqual(adapter.neustarts, [])
        self.assertLessEqual(uhr.t, pl.ANTWORTZEIT + 4.1)

    def test_ablehnen_und_keine_bestaetigung(self):
        self.assertEqual(self.lauf(antwort=3)[0], {"zustand": "abgelehnt", "weg": "kabel", "kennziffer": 3})
        ausgang, _, uhr = self.lauf(antwort=None)
        self.assertEqual(ausgang, {"zustand": "unbestaetigt", "weg": "kabel"})
        self.assertLessEqual(uhr.t, pl.ANTWORTZEIT + 2.1)

    def test_auch_im_schlimmsten_fall_unter_der_grenze_des_dienstes(self):
        # Kabel taub, über das WLAN antwortet er, bestätigt aber nicht: 1,5 + 2 + 2 Sekunden, dazu die Antwort über WLAN.
        ausgang, _, uhr = self.lauf(wege=("wlan",), verbunden=("kabel", "wlan"), antwort=None)
        self.assertEqual(ausgang["zustand"], "unbestaetigt")
        self.assertLess(uhr.t, 8)

    def auftrag(self, system, umgebung):
        with mock.patch.dict(os.environ, umgebung, clear=True), mock.patch("sys.stdout") as aus, mock.patch("sys.stderr"), mock.patch.object(pl.signal, "signal"):
            code = pl.anstossen_auftrag(system)
        return code, "".join(c.args[0] for c in aus.write.call_args_list)

    def test_endet_immer_mit_0_und_schreibt_keine_zustandsdatei(self):
        ordner = tempfile.mkdtemp()
        stand = os.path.join(ordner, "stand.json")
        uhr = Uhr()
        for umgebung, erwartet in [
            ({"HEYPI_POWERLINE": ADAPTER}, "geschickt und bestätigt, jetzt startet der Pi neu"),
            ({}, "Kein Powerline-Adapter eingetragen"),
            ({"HEYPI_POWERLINE": "kein Adapter"}, "Kein Powerline-Adapter eingetragen"),
        ]:
            code, ausgabe = self.auftrag(Pi(Adapter(uhr), uhr), {**umgebung, "HEYPI_POWERLINE_STAND": stand, "STATE_DIRECTORY": ordner})
            self.assertEqual(code, 0)
            self.assertIn(erwartet, ausgabe)
        kaputt = mock.Mock()
        kaputt.oeffnen.side_effect = OSError("kaputt")
        code, ausgabe = self.auftrag(kaputt, {"HEYPI_POWERLINE": ADAPTER})
        self.assertEqual(code, 0)
        self.assertIn("FEHLER OSError, der Pi startet trotzdem neu", ausgabe)
        self.assertEqual(os.listdir(ordner), [])


class AnstossenAlsProzess(unittest.TestCase):
    """Das echte Programm als eigener Prozess, wie es timeout aufruft."""

    def test_endet_beim_ende_signal_von_timeout_gleich_und_mit_0(self):
        import signal
        import subprocess
        import time

        # Lange Wartezeit vor dem Fragen, damit das Ende-Signal mitten hineinfällt; Sockets braucht es so nicht.
        start = (
            "import importlib.machinery, importlib.util, sys\n"
            f"lader = importlib.machinery.SourceFileLoader('pl', {PROGRAMM!r})\n"
            "pl = importlib.util.module_from_spec(importlib.util.spec_from_loader('pl', lader))\n"
            "lader.exec_module(pl)\n"
            "pl.ANTWORTZEIT = 30\n"
            "sys.exit(pl.main(['heypi-powerline', 'anstossen']))\n"
        )
        umgebung = {"PATH": "/usr/bin:/bin", "HEYPI_POWERLINE": ADAPTER}
        p = subprocess.Popen([sys.executable, "-I", "-c", start], env=umgebung, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            time.sleep(0.8)
            beginn = time.monotonic()
            p.send_signal(signal.SIGTERM)
            ausgabe, fehler = p.communicate(timeout=5)
        finally:
            p.kill()
        self.assertEqual(p.returncode, 0, fehler)
        self.assertLess(time.monotonic() - beginn, 1)
        self.assertIn("gleich danach der Pi", ausgabe)
        self.assertIn("ERGEBNIS: Zeit abgelaufen, abgebrochen; der Pi startet trotzdem neu.", ausgabe)


class Adresse(unittest.TestCase):
    def test_nimmt_nur_einzeladressen(self):
        self.assertEqual(pl.adresse(" 02:00:5e:10:00:01 "), ADAPTER)
        for falsch in ["", "02:00:5e:10:00", "02-00-5e-10-00-01", "01:00:5E:10:00:01", "FF:FF:FF:FF:FF:FF", "00:00:00:00:00:00", "00:b0:52:00:00:01", "0g:00:5e:10:00:01", "02:00:5e:10:00:001"]:
            self.assertIsNone(pl.adresse(falsch), falsch)


class Socket:
    """Ein roher Socket als Attrappe: nimmt gesendete Rahmen und liefert vorbereitete Antworten."""

    def __init__(self, antworten):
        self.antworten, self.gesendet = list(antworten), []
        self.blockiert = True

    def setblocking(self, ja):
        self.blockiert = ja

    def settimeout(self, _sekunden):
        self.blockiert = True

    def send(self, rahmen):
        self.gesendet.append(rahmen)
        return len(rahmen)

    def recv(self, _laenge):
        if not self.blockiert:
            raise BlockingIOError()
        if not self.antworten:
            raise TimeoutError()
        return self.antworten.pop(0)


EIGENE = bytes.fromhex("020000000002")


def antwort(art, absender, inhalt, ziel=EIGENE):
    return (ziel + bytes.fromhex(absender.replace(":", "")) + b"\x88\xe1\x00" + (art + 1).to_bytes(2, "little") + pl.OUI + inhalt).ljust(60, b"\x00")


def weg(antworten):
    w = pl.Weg.__new__(pl.Weg)
    w.s, w.eigene = Socket(antworten), EIGENE
    return w


class Rahmen(unittest.TestCase):
    def test_versionsfrage_wie_plctool(self):
        w = weg([])
        self.assertIsNone(w.version(ADAPTER, 1, 0.01))
        rahmen = w.s.gesendet[0]
        self.assertEqual(len(rahmen), 60)
        self.assertEqual(rahmen[:6], bytes.fromhex("02005e100001"))
        self.assertEqual(rahmen[6:12], EIGENE)
        self.assertEqual(rahmen[12:20], b"\x88\xe1\x00\x00\xa0\x00\xb0\x52")
        self.assertEqual(rahmen[24:], b"\x00" * 36)

    def test_neustart_wie_plctool(self):
        w = weg([antwort(pl.NEUSTART, ADAPTER, b"\x00")])
        funde = w.fragen(ADAPTER, pl.NEUSTART, 0.5)
        self.assertEqual(w.s.gesendet[0][12:20], b"\x88\xe1\x00\x1c\xa0\x00\xb0\x52")
        self.assertEqual(w.s.gesendet[0][20:], b"\x00" * 40)
        self.assertEqual([(a, i[:1]) for a, i, _ in funde], [(ADAPTER, b"\x00")])

    def test_liest_die_firmware_und_uebergeht_fremdes(self):
        version = b"\x00\x00\x09MAC-1.5.0\x00\x00"
        w = weg(
            [
                antwort(pl.VERSION, ADAPTER, version, ziel=bytes.fromhex("020000000099")),  # an einen anderen
                antwort(pl.NEUSTART, ADAPTER, b"\x00"),  # falsche Art
                (EIGENE + bytes.fromhex("02005e100001") + b"\x88\xe1\x00\x01\xa0\x00\x00\x00" + version).ljust(60, b"\x00"),  # falsche Firma
                antwort(pl.VERSION, ADAPTER, version),
            ]
        )
        a = w.version(ADAPTER, 1, 0.5)
        self.assertEqual(a[0], ADAPTER)
        self.assertEqual(pl.firmware(a[1]), "MAC-1.5.0")
        self.assertEqual(pl.firmware(b"\x01\x00\x03abc"), "ohne Angabe")
        self.assertEqual(pl.firmware(b""), "ohne Angabe")

    def test_voller_sendepuffer_zaehlt_als_keine_antwort(self):
        w = weg([])
        w.s.send = mock.Mock(side_effect=OSError(105, "No buffer space available"))
        self.assertIsNone(w.version(ADAPTER, 2, 0.01))

    def test_sammelt_auf_wunsch_alle_antworten(self):
        w = weg([antwort(pl.VERSION, ADAPTER, b"\x00"), antwort(pl.VERSION, ANDERER, b"\x00")])
        self.assertEqual([a for a, _, _ in w.fragen(pl.ALLE, pl.VERSION, 0.5, alle=True)], [ADAPTER, ANDERER])


class Auftrag(unittest.TestCase):
    def setUp(self):
        self.ordner = tempfile.mkdtemp()
        self.datei = os.path.join(self.ordner, "stand.json")
        self.umgebung = mock.patch.dict(os.environ, {"HEYPI_POWERLINE_STAND": self.datei, "HEYPI_POWERLINE": ADAPTER.lower()})
        self.umgebung.start()
        self.addCleanup(self.umgebung.stop)

    def stand(self):
        with open(self.datei, encoding="utf-8") as f:
            return json.load(f)

    def ausfuehren(self, system):
        with mock.patch("sys.stdout"), mock.patch("sys.stderr"):
            return pl.auftrag(system)

    def test_schreibt_den_ausgang_ohne_die_adresse_und_lesbar_fuer_heypi(self):
        uhr = Uhr()
        pi = Pi(Adapter(uhr), uhr)
        self.assertEqual(self.ausfuehren(pi), 0)
        stand = self.stand()
        self.assertEqual({k: stand[k] for k in ("zustand", "weg", "dauer", "notweg", "kabel")}, {"zustand": "geklappt", "weg": "kabel", "dauer": 8, "notweg": False, "kabel": True})
        self.assertEqual(stand["fassung"], pl.FASSUNG)
        self.assertNotIn("schritt", stand)
        self.assertRegex(stand["beginn"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
        self.assertLessEqual(stand["beginn"], stand["ende"])
        with open(self.datei, encoding="utf-8") as f:
            self.assertNotIn(ADAPTER.lower()[3:], f.read().lower())
        self.assertEqual(stat.S_IMODE(os.stat(self.datei).st_mode), 0o644)
        self.assertEqual(os.listdir(self.ordner), ["stand.json"])

    def test_zeigt_unterwegs_den_schritt(self):
        uhr = Uhr()
        pi = Pi(Adapter(uhr), uhr)
        gesehen = []
        original = pi.schlafen

        def schlafen(sekunden):
            gesehen.append((self.stand().get("zustand"), self.stand().get("schritt")))
            original(sekunden)

        pi.schlafen = schlafen
        # Am Ende fragt es nur noch nach der Fritzbox, ohne zu schlafen.
        fritzbox = pi.fritzbox_am_kabel
        pi.fritzbox_am_kabel = lambda: gesehen.append((self.stand().get("zustand"), self.stand().get("schritt"))) or fritzbox()
        self.ausfuehren(pi)
        self.assertEqual(gesehen[0], ("laeuft", "fragt"))
        self.assertIn(("laeuft", "wartet"), gesehen)
        self.assertIn(("laeuft", "kabel"), gesehen)

    def test_ohne_gueltige_adresse_nichts_geschickt(self):
        uhr = Uhr()
        adapter = Adapter(uhr)
        for wert in ["", "01:00:5e:10:00:01", "kein Adapter"]:
            with mock.patch.dict(os.environ, {"HEYPI_POWERLINE": wert}):
                self.assertEqual(self.ausfuehren(Pi(adapter, uhr)), 0)
            self.assertEqual(self.stand()["zustand"], "nicht-eingerichtet")
        self.assertEqual(adapter.neustarts, [])

    def test_ein_fehler_kommt_als_fehler_an_und_der_dienst_scheitert_nicht(self):
        pi = mock.Mock()
        pi.schlafen.side_effect = RuntimeError("kaputt")
        self.assertEqual(self.ausfuehren(pi), 0)
        self.assertEqual(self.stand()["zustand"], "fehler")
        self.assertIn("ende", self.stand())

    def test_abgebrochen(self):
        pi = mock.Mock()
        pi.schlafen.side_effect = pl.Abbruch()
        self.assertEqual(self.ausfuehren(pi), 0)
        self.assertEqual(self.stand()["zustand"], "abgebrochen")

    def test_nimmt_ohne_angabe_den_zustandsordner_von_systemd(self):
        with mock.patch.dict(os.environ, {"STATE_DIRECTORY": self.ordner}):
            del os.environ["HEYPI_POWERLINE_STAND"]
            self.assertEqual(pl.stand_pfad(), os.path.join(self.ordner, "stand.json"))
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(pl.stand_pfad(), "/var/lib/heypi-powerline/stand.json")


class ProbeUndSuchen(unittest.TestCase):
    def setUp(self):
        self.uhr = Uhr()

    def ausfuehren(self, was, system, umgebung):
        with mock.patch.dict(os.environ, umgebung, clear=True), mock.patch("sys.stdout") as aus, mock.patch("sys.stderr"):
            code = was(system)
        return code, "".join(c.args[0] for c in aus.write.call_args_list)

    def test_suchen_nennt_die_adresse_am_kabel(self):
        code, ausgabe = self.ausfuehren(pl.suchen, Pi(Adapter(self.uhr), self.uhr), {})
        self.assertEqual((code, ausgabe), (0, ADAPTER + "\n"))
        self.assertEqual(self.ausfuehren(pl.suchen, Pi(Adapter(self.uhr, wege=()), self.uhr), {})[0], 1)
        self.assertEqual(self.ausfuehren(pl.suchen, Pi(Adapter(self.uhr), self.uhr, verbunden=()), {})[0], 1)

    def test_probe_fragt_nur_und_startet_nichts(self):
        adapter = Adapter(self.uhr)
        code, ausgabe = self.ausfuehren(pl.probe, Pi(adapter, self.uhr, verbunden=("kabel",)), {"HEYPI_POWERLINE": ADAPTER})
        self.assertEqual(code, 0)
        self.assertIn("antwortet nach 3 ms", ausgabe)
        self.assertIn("das WLAN ist nur im Notweg an", ausgabe)
        self.assertEqual(adapter.neustarts, [])
        self.assertEqual(self.ausfuehren(pl.probe, Pi(Adapter(self.uhr, wege=()), self.uhr), {"HEYPI_POWERLINE": ADAPTER})[0], 1)
        self.assertEqual(self.ausfuehren(pl.probe, Pi(adapter, self.uhr), {})[0], 2)

    def test_probe_sagt_wenn_am_kabel_ein_anderer_adapter_haengt(self):
        code, ausgabe = self.ausfuehren(pl.probe, Pi(Adapter(self.uhr), self.uhr), {"HEYPI_POWERLINE": ANDERER})
        self.assertEqual(code, 1)
        self.assertIn(f"Am Kabel hängt der Adapter {ADAPTER} – nicht der eingetragene", ausgabe)
        code, ausgabe = self.ausfuehren(pl.probe, Pi(Adapter(self.uhr), self.uhr), {})
        self.assertIn(f"Am Kabel hängt der Adapter {ADAPTER}", ausgabe)


class Ergebnis(unittest.TestCase):
    def test_saetze_fuers_journal(self):
        self.assertEqual(pl.ergebnis({"zustand": "geklappt", "dauer": 8, "notweg": False, "kabel": True}), "geklappt, der Adapter war nach 8 Sekunden wieder da.")
        self.assertEqual(
            pl.ergebnis({"zustand": "geklappt", "dauer": 9, "notweg": True, "kabel": True}), "geklappt, der Adapter war nach 9 Sekunden wieder da, der Pi ist zurück am Kabel."
        )
        self.assertIn("zurück am Kabel ist der Pi aber noch nicht", pl.ergebnis({"zustand": "geklappt", "dauer": 9, "notweg": True, "kabel": False}))
        self.assertIn("erreicht der Pi die Fritzbox aber noch nicht", pl.ergebnis({"zustand": "geklappt", "dauer": 9, "notweg": False, "kabel": False}))
        self.assertEqual(pl.ergebnis({"zustand": "nicht-neu-gestartet", "kennziffer": 3}), "Der Adapter hat sich nicht neu gestartet (abgelehnt, Kennziffer 3).")
        self.assertEqual(pl.ergebnis({"zustand": "nicht-neu-gestartet"}), "Der Adapter hat sich nicht neu gestartet.")
        for zustand in ["nicht-zurueck", "keine-antwort", "nicht-eingerichtet", "abgebrochen", "fehler"]:
            self.assertTrue(pl.ergebnis({"zustand": zustand}).endswith("."), zustand)

    def test_jeder_ausgang_ist_einer_den_heypi_kennt(self):
        # packages/core/src/powerline.ts: POWERLINE_OUTCOMES
        with open(os.path.join(HIER, "..", "..", "packages", "core", "src", "powerline.ts"), encoding="utf-8") as datei:
            kern = datei.read()
        bekannt = kern.split("POWERLINE_OUTCOMES = [", 1)[1].split("]", 1)[0]
        for zustand in ["geklappt", "nicht-zurueck", "nicht-neu-gestartet", "keine-antwort", "fehler", "nicht-eingerichtet", "abgebrochen"]:
            self.assertIn(f'"{zustand}"', bekannt)
        schritte = kern.split("POWERLINE_STEPS = [", 1)[1].split("]", 1)[0]
        with open(PROGRAMM, encoding="utf-8") as datei:
            programm = datei.read()
        for schritt in ["fragt", "startet", "wartet", "kabel"]:
            self.assertIn(f'"{schritt}"', schritte)
            self.assertIn(f'schritt="{schritt}"', programm)


class Kindprozesse(unittest.TestCase):
    def test_bekommen_keine_einstellungen_von_heypi(self):
        aufrufe = []

        def run(befehl, **optionen):
            aufrufe.append((befehl, optionen.get("env")))
            return mock.Mock(returncode=0, stdout='[{"addr_info":[{"local":"192.0.2.42"}]}]')

        with mock.patch.dict(os.environ, {"HEYPI_TOKEN": "geheim-0123456789"}), mock.patch.object(pl.subprocess, "run", run):
            system = pl.System()
            self.assertTrue(system.adresse_am_kabel())
            system.heim()
        self.assertEqual([b[0] for b, _ in aufrufe], ["ip", "internetstabilitaet"])
        for _, umgebung in aufrufe:
            self.assertEqual(umgebung, pl.SAUBER)
            self.assertNotIn("HEYPI_TOKEN", umgebung)

    def test_liest_adresse_und_route_aus_der_ausgabe_von_ip(self):
        ausgaben = {
            "addr": ['[{"ifname":"eth0","addr_info":[]}]', "", "kaputt", '[{"addr_info":[{"local":"192.0.2.42"}]}]'],
            "route": ['[{"dst":"default","gateway":"192.0.2.1"}]'],
        }
        pings = []

        def run(befehl, **_optionen):
            if befehl[0] == "ping":
                pings.append(befehl[-1])
                return mock.Mock(returncode=0)
            return mock.Mock(returncode=0, stdout=ausgaben[befehl[3]].pop(0))

        with mock.patch.object(pl.subprocess, "run", run):
            system = pl.System()
            self.assertEqual([system.adresse_am_kabel() for _ in range(4)], [False, False, False, True])
            self.assertTrue(system.fritzbox_am_kabel())
        self.assertEqual(pings, ["192.0.2.1"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
