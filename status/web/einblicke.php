<?php
/*
 * Einblicke: die Werte hinter der Zeile, für die Statusseite aufbereitet.
 *
 * Die Zeile ist öffentlich, die Werte sind es nicht. Zu sehen sind sie nur, wenn man aus HeyPi kommt: Der Link dort bringt
 * einen Schlüssel mit, einblicke.js schickt ihn im Kopf X-Einblicke-Schluessel. Hier liegt nur sein SHA-256-Wert. Der Pi
 * schickt ihn mit jeder Meldung; bekommt HeyPi einen neuen Zugangsschlüssel, gilt also nach 2 Minuten der neue.
 *
 * Quelle: https://github.com/q0ochen/HeyPi, Ordner status/ (CC0).
 */
declare(strict_types=1);

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath((string) $_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    http_response_code(404);
    exit;
}

/** So viele frühere Auffälligkeiten zeigt die Seite; der Feed hat mehr. */
const FRUEHER_ZEIGEN = 6;
/** Wie die Wege ins Internet im Tagesverlauf heißen: allein und im Satz. Ein Neustart steht im selben Band, ist aber kein Weg. */
const WEGE = ['kabel' => 'Kabel', 'heim' => 'WLAN', 'notweg' => 'WLAN', 'ausweich' => 'Vodafone', 'still' => 'keine Meldung', 'unbekannt' => 'unbekannt',
    'neustart' => 'Neustart', 'unerwartet' => 'unerwarteter Neustart'];
const WEGE_IM_SATZ = ['kabel' => 'über Kabel', 'heim' => 'über WLAN', 'notweg' => 'über WLAN', 'ausweich' => 'über Vodafone', 'still' => 'ohne Meldung', 'unbekannt' => 'unbekannt'];
/** Der Normalfall; alles andere sticht heraus. */
const WEGE_NORMAL = ['kabel' => true, 'heim' => true];
const NEUSTARTS = ['neustart' => true, 'unerwartet' => true];

/**
 * Darf diese Anfrage die Werte sehen? „ohne“: kein Schlüssel dabei; „offen“: der Pi hat noch keinen Fingerabdruck geschickt;
 * sonst „ja“ oder „nein“.
 *
 * @param array<string, mixed>|null $stand
 */
function zugang(?array $stand, string $schluessel): string
{
    if ($schluessel === '') {
        return 'ohne';
    }
    $soll = $stand['einblicke'] ?? null;
    if (!is_string($soll)) {
        return 'offen';
    }
    return hash_equals($soll, hash('sha256', $schluessel)) ? 'ja' : 'nein';
}

/**
 * Eine Angabe: Name, Wert und was blass dahinter steht. `auffaellig` heißt: über der Grenze. Ist die Zeile oben grün, ist es keine.
 * Mit `anteil` (0 bis 1) kommt ein Balken dazu, voll heißt: an der Grenze. `naeheres`: wo man nachsieht, als eigene Zeile darunter.
 *
 * @return array{name: string, wert: string, dazu: string, auffaellig: bool, anteil: ?float, naeheres: string}
 */
function angabe(string $name, string $wert, string $dazu = '', bool $auffaellig = false, ?float $anteil = null, string $naeheres = ''): array
{
    return ['name' => $name, 'wert' => $wert, 'dazu' => $dazu, 'auffaellig' => $auffaellig,
        'anteil' => $anteil === null ? null : max(0.0, min(1.0, $anteil)), 'naeheres' => $naeheres];
}

/**
 * Die letzte Meldung in Gruppen. Was der Pi nicht gemeldet hat, fehlt einfach.
 *
 * @param array<string, mixed> $stand
 * @return array{auslastung: list<array<string, mixed>>, internet: list<array<string, mixed>>, stabilitaet: list<array<string, mixed>>, sicherungen: list<array<string, mixed>>}
 */
function einblicke(array $stand, int $jetzt): array
{
    $w = $stand['werte'];
    $gemeldet = (int) $stand['empfangen'];
    $ids = array_column(deuten($w, $gemeldet), 'id');
    $hinweis = function (string ...$welche) use ($ids): bool {
        return array_intersect($welche, $ids) !== [];
    };

    $auslastung = [];
    if (isset($w['temperatur'])) {
        $auslastung[] = angabe('Temperatur', komma((float) $w['temperatur']) . ' °C', 'Grenze ' . komma(HEISS) . ' °C', $hinweis('heiss'), $w['temperatur'] / HEISS);
    }
    if (isset($w['last'], $w['kerne']) && $w['kerne'] > 0) {
        $last = $w['last'] / $w['kerne'];
        $auslastung[] = angabe('Prozessor', komma($last * 100) . ' %', 'letzte 15 Minuten', $hinweis('last'), $last);
    }
    if (isset($w['ram_frei'], $w['ram_gesamt']) && $w['ram_gesamt'] > 0) {
        $belegt = max(0, $w['ram_gesamt'] - $w['ram_frei']);
        $auslastung[] = angabe('Arbeitsspeicher', komma($belegt / 1024, 1) . ' von ' . komma($w['ram_gesamt'] / 1024, 1) . ' GB',
            '', $hinweis('ram', 'ram-voll'), $belegt / $w['ram_gesamt']);
    }
    // Speicher: belegt von gesamt, darunter frei; eine große Platte in ganzen GB.
    $speicher = function (string $name, $gesamt, $frei, bool $markiert): array {
        $stellen = stellen((int) $gesamt);
        $belegt = max(0, $gesamt - $frei);
        return angabe($name, komma($belegt / 1000, $stellen) . ' von ' . komma($gesamt / 1000, $stellen) . ' GB',
            gb((int) $frei, $stellen, true) . ' frei', $markiert, $belegt / $gesamt);
    };
    if (isset($w['sd_frei'], $w['sd_gesamt']) && $w['sd_gesamt'] > 0) {
        $auslastung[] = $speicher('SD-Karte', $w['sd_gesamt'], $w['sd_frei'], $hinweis('sd-voll'));
    }
    if (isset($w['platte_frei'], $w['platte_gesamt']) && $w['platte_gesamt'] > 0) {
        $auslastung[] = $speicher('USB-Platte', $w['platte_gesamt'], $w['platte_frei'], $hinweis('platte-voll'));
    }

    $internet = [];
    $seit = isset($w['netz_dauer']) ? 'seit ' . zeitpunkt($gemeldet - (int) $w['netz_dauer'], $jetzt) : '';
    $wege = ['kabel' => 'Kabel', 'heim' => 'WLAN', 'notweg' => 'WLAN, Kabel gestört', 'ausweich' => 'Vodafone, Internet gestört'];
    if (($w['netz'] ?? null) === 'fehlt' || ($w['netz_alter'] ?? 0) > 300) {
        $internet[] = angabe('Verbindung', 'unbekannt', 'Wächter läuft nicht', $hinweis('waechter'));
    } elseif (isset($w['netz'])) {
        $internet[] = angabe('Verbindung', $wege[$w['netz']], $seit, $hinweis('notweg', 'vodafone'));
    }
    if (isset($w['stoerungen'])) {
        $zuletzt = isset($w['stoerung_alter']) ? 'zuletzt ' . zeitpunkt($gemeldet - (int) $w['stoerung_alter'], $jetzt) : '';
        $internet[] = angabe('Störungen', ($w['stoerungen'] > 0 ? (int) $w['stoerungen'] : 'keine') . ' in 6 Stunden', $zuletzt,
            $w['stoerungen'] >= STOERUNGEN_VIELE && $hinweis('netz-wackelt', 'notweg', 'vodafone', 'waechter'));
    }

    $stabilitaet = [];
    if (isset($w['laeuft'])) {
        $stabilitaet[] = angabe('Läuft seit', zeitpunkt($gemeldet - (int) $w['laeuft'], $jetzt),
            $hinweis('absturz') ? 'unerwarteter Neustart' : dauer((int) $w['laeuft']), $hinweis('absturz'));
    }
    if (isset($w['drossel'])) {
        $knapp = $hinweis('unterspannung');
        $stabilitaet[] = angabe('Strom', $knapp ? 'Unterspannung' : 'in Ordnung', '', $knapp);
    }
    if (($w['sd_schreibbar'] ?? true) === false) {
        $stabilitaet[] = angabe('SD-Karte', 'lässt sich nicht beschreiben', '', true);
    } elseif (isset($w['fehler_sd'])) {
        $stabilitaet[] = angabe('SD-Karte', $w['fehler_sd'] > 0 ? 'Fehler' : 'keine Fehler', 'in 24 Stunden', $hinweis('sd-fehler'));
    }
    if (isset($w['fehler_platte'])) {
        // Unter Dauerlast schläft die Platte nach 10 Minuten ein und wird zurückgesetzt; während einer Sicherung ist das zu erwarten.
        $aussetzer = (int) ($w['aussetzer_platte'] ?? 0);
        $stabilitaet[] = angabe('USB-Platte', $w['fehler_platte'] > 0 ? 'Fehler' : 'keine Fehler',
            'in 24 Stunden' . ($aussetzer > 0 ? ', ' . ($aussetzer === 1 ? '1 Aussetzer' : $aussetzer . ' Aussetzer') . ' beim Sichern' : ''), $hinweis('platte'));
    }
    return ['auslastung' => $auslastung, 'internet' => $internet, 'stabilitaet' => $stabilitaet,
        'sicherungen' => sicherungen_angaben($w['sicherungen'] ?? [], $gemeldet, $jetzt, (int) ($w['laeuft'] ?? PHP_INT_MAX), $hinweis)];
}

/** „heute, 12:42 Uhr“, „morgen, 12:42 Uhr“ oder „27.12., 12:42 Uhr“: für Zeiten, die noch kommen. */
function demnaechst(int $zeit, int $jetzt): string
{
    $uhr = date('H:i', $zeit) . ' Uhr';
    if (date('Y-m-d', $zeit) === date('Y-m-d', $jetzt)) {
        return 'heute, ' . $uhr;
    }
    if (date('Y-m-d', $zeit) === date('Y-m-d', (int) strtotime('tomorrow noon', $jetzt))) {
        return 'morgen, ' . $uhr;
    }
    return date('d.m.', $zeit) . ', ' . $uhr;
}

/**
 * Wann das Pi-Abbild wieder gesichert wird. Die Zeitschaltung sieht täglich nach; fällig ist es, wenn das neueste gute
 * `abstand` Kalendertage alt ist.
 *
 * @param array<string, mixed> $a
 */
function naechstes_abbild(array $a, int $gemeldet, int $jetzt): string
{
    if ($a['uhr'] !== 'an') {
        return 'Zeitschaltung ist aus';
    }
    $versuch = isset($a['uhr_in']) ? $gemeldet + (int) $a['uhr_in'] : null;
    if (isset($a['gut_alter'])) {
        $faellig = (int) strtotime(date('Y-m-d', $gemeldet - (int) $a['gut_alter']) . ' 12:00 +' . ($a['abstand'] ?? 7) . ' days');
        if (date('Y-m-d', $faellig) > date('Y-m-d', $jetzt) && ($versuch === null || date('Y-m-d', $faellig) > date('Y-m-d', $versuch))) {
            return 'nächste am ' . date('d.m.', $faellig);
        }
    }
    return $versuch === null ? '' : 'nächste ' . demnaechst($versuch, $jetzt);
}

/**
 * Wann das nächste Archiv der Websites kommt. Gebaut wird es im Lauf von BackupDrive, sobald das neueste vollständige sieben Tage alt
 * ist; vorher sagt die Zeitschaltung von BackupDrive, wann der Lauf ist, der es baut.
 *
 * @param array<string, mixed> $x
 * @param array<string, mixed>|null $b
 */
function naechstes_websites(array $x, ?array $b, int $gemeldet, int $jetzt): string
{
    if ($b !== null && $b['uhr'] !== 'an') {
        return '';                                       // ohne Zeitschaltung kommt keins; das sagt der Eintrag „BackupDrive“
    }
    $lauf = isset($b['uhr_in']) ? $gemeldet + (int) $b['uhr_in'] : null;
    if (isset($x['tage'])) {
        $faellig = (int) strtotime(date('Y-m-d', $gemeldet) . ' 12:00 +' . max(0, WEBSITES_ABSTAND - (int) $x['tage']) . ' days');
        if (date('Y-m-d', $faellig) > date('Y-m-d', $jetzt) && ($lauf === null || date('Y-m-d', $faellig) > date('Y-m-d', $lauf))) {
            return 'nächstes am ' . date('d.m.', $faellig);
        }
    }
    return $lauf === null ? '' : 'nächstes ' . demnaechst($lauf, $jetzt);
}

/**
 * Wann der nächste Stand der Google-Kalender kommt: kalender-sicherung holt ihn ab dem Ersten des Monats nach dem neuesten vollständigen,
 * in OneDrive ist er nach dem nächsten Lauf von BackupDrive. Ist er schon fällig, sagt dessen Zeitschaltung, wann.
 *
 * @param array<string, mixed> $x
 * @param array<string, mixed>|null $b
 */
function naechster_kalender(array $x, ?array $b, int $gemeldet, int $jetzt): string
{
    if (($x['uhr'] ?? 'an') !== 'an' || ($b !== null && $b['uhr'] !== 'an')) {
        return '';                                       // ohne Zeitschaltung kommt keiner; das sagt der Eintrag selbst bzw. „BackupDrive“
    }
    $lauf = isset($b['uhr_in']) ? $gemeldet + (int) $b['uhr_in'] : null;
    if (isset($x['tage'])) {
        $neuester = (int) strtotime(date('Y-m-d', $gemeldet) . ' 12:00 -' . (int) $x['tage'] . ' days');
        $faellig = (int) strtotime(date('Y-m-01', $neuester) . ' 12:00 +1 month');
        if (date('Y-m-d', $faellig) > date('Y-m-d', $jetzt) && ($lauf === null || date('Y-m-d', $faellig) > date('Y-m-d', $lauf))) {
            return 'nächster ab ' . date('d.m.', $faellig);
        }
    }
    return $lauf === null ? '' : 'nächster ' . demnaechst($lauf, $jetzt);
}

/** Byte wie bei backupdrive-websites: „31,4 MB“. */
function megabyte(int $bytes): string
{
    return komma($bytes / 1e6, 1) . ' MB';
}

/** Ab fünf Stellen mit Punkten wie in „kalender-sicherung stand“: „13.540“; kürzere wie bisher: „2913“. */
function tausender(int $zahl): string
{
    return $zahl >= 10000 ? number_format($zahl, 0, ',', '.') : (string) $zahl;
}

/**
 * Die Sicherungen: wann zuletzt, was als Nächstes kommt, was gerade läuft. Markiert ist, was auch die Zeile sagt.
 *
 * @param array<string, mixed> $s
 * @param callable(string...): bool $hinweis
 * @return list<array<string, mixed>>
 */
function sicherungen_angaben(array $s, int $gemeldet, int $jetzt, int $laeuft, callable $hinweis): array
{
    $angaben = [];
    $wann = function (int $alter) use ($gemeldet, $jetzt): string {
        return zeitpunkt($gemeldet - $alter, $jetzt);
    };
    $dazu = function (array $teile): string {
        return implode(' · ', array_filter($teile, 'strlen'));
    };
    // Am Handy bricht „12:35 Uhr“ sonst mitten in der Uhrzeit um („gestern, 12:35“ / „Uhr“).
    $zusammen = function (string $text): string {
        return str_replace(' Uhr', "\u{a0}Uhr", $text);
    };
    if (isset($s['abbild'])) {
        $a = $s['abbild'];
        $lage = abbild_lage($a, $laeuft);
        $markiert = $hinweis('abbild-fehler', 'abbild-abgebrochen', 'abbild-keins', 'abbild-alt', 'abbild-uhr');
        $letzte = isset($a['gut_alter']) ? 'letzte gute ' . $wann((int) $a['gut_alter']) : '';
        $naechste = naechstes_abbild($a, $gemeldet, $jetzt);
        if ($lage === 'aktiv') {
            $anteil = null;
            $schritt = (string) ($a['schritt'] ?? '');
            if (preg_match(SCHRITT, $schritt, $t) === 1 && isset($t[2])) {
                $anteil = (float) str_replace(',', '.', $t[1]) / max(0.1, (float) str_replace(',', '.', $t[2]));
                $schritt = preg_replace('/: (\S+) GB von etwa (\S+) GB$/', ', $1 von $2 GB', $schritt);
            }
            $angaben[] = angabe('Pi-Abbild', 'läuft seit ' . $wann((int) ($a['lauf_alter'] ?? 0)), $schritt, $markiert, $anteil);
        } elseif ($lage === 'fehler' || $lage === 'abgebrochen') {
            // Wer zuletzt etwas wusste: systemd (das Programm kam nicht mehr dazu) oder das Programm selbst.
            $fehlschlag = $a['fehlgeschlagen_alter'] ?? null;
            if ($fehlschlag !== null && (!isset($a['lauf_alter']) || $fehlschlag < $a['lauf_alter'] - FEHLSCHLAG_ABSTAND)) {
                $was = $wann((int) $fehlschlag) . ': Dienst gescheitert';
            } elseif ($a['ergebnis'] === 'fehler') {
                $was = (isset($a['lauf_alter']) ? $wann((int) $a['lauf_alter']) . ': ' : '') . ABBILD_GRUENDE[$a['grund'] ?? 'sonst'];
            } else {
                $was = 'begonnen ' . $wann((int) ($a['lauf_alter'] ?? 0)) . ', nicht fertig geworden';
            }
            $angaben[] = angabe('Pi-Abbild', $lage === 'fehler' ? 'gescheitert' : 'abgebrochen', $dazu([$was, $letzte]), $markiert, null, 'Näheres: pi-abbild stand');
        } elseif ($lage === 'keins') {
            $angaben[] = angabe('Pi-Abbild', 'noch keins', $naechste, $markiert);
        } else {
            $eben = $a['ergebnis'] === 'ok' && isset($a['dauer'], $a['lauf_alter']) && abs($a['lauf_alter'] + $a['dauer'] - $a['gut_alter']) < 120;
            $unruhig = (int) ($a['unruhig'] ?? 0);
            $angaben[] = angabe('Pi-Abbild', $wann((int) $a['gut_alter']), $dazu([
                $eben ? 'Dauer ' . dauer((int) $a['dauer']) : '',
                $eben && $unruhig > 0 ? 'ohne ' . ($unruhig === 1 ? '1 Datei' : $unruhig . ' Dateien') . ', die sich ständig ändern' : '',
                $naechste,
            ]), $markiert);
        }
    }
    if (isset($s['kontakte'])) {
        $k = $s['kontakte'];
        $lage = kontakte_lage($k);
        $markiert = $hinweis('kontakte-fehler', 'kontakte-keins', 'kontakte-alt', 'kontakte-kopie', 'kontakte-uhr');
        $uhr = $k['uhr'] === 'an' ? '' : 'Zeitschaltung ist aus';
        if ($lage === 'aktiv') {
            $angaben[] = angabe('Kontakte', 'läuft gerade', $uhr, $markiert);
        } elseif ($lage === 'fehler') {
            $fehlschlag = $k['fehlgeschlagen_alter'] ?? null;
            $zuletzt = $fehlschlag !== null && (!isset($k['alter']) || $fehlschlag < $k['alter'] - FEHLSCHLAG_ABSTAND) ? $fehlschlag : ($k['alter'] ?? null);
            $angaben[] = angabe('Kontakte', 'gescheitert', $dazu([$zuletzt === null ? '' : $wann((int) $zuletzt), $uhr]), $markiert, null,
                'Näheres: kontakte-sicherung --status');
        } elseif ($lage === 'keins') {
            $angaben[] = angabe('Kontakte', 'noch keine', $uhr, $markiert);
        } else {
            $kopie = ['ok' => 'auch auf der Platte', 'uebersprungen' => 'nur auf der SD-Karte, Platte war nicht eingehängt',
                'fehler' => 'Kopie auf die Platte gescheitert', 'keine' => 'nur auf der SD-Karte'][$k['kopie']];
            $karten = isset($k['karten']) ? ($k['karten'] === 1 ? '1 Karte' : $k['karten'] . ' Karten') : '';
            $angaben[] = angabe('Kontakte', $wann((int) $k['alter']), $dazu([$karten, $kopie, $uhr]), $markiert);
        }
    }
    if (isset($s['backupdrive'])) {
        // Florian (23.12.2026): als eigener Eintrag unter den Kontakten, „BackupDrive“ zusammengeschrieben.
        $b = $s['backupdrive'];
        $lage = backupdrive_lage($b);
        $markiert = $hinweis('backupdrive-fehler', 'backupdrive-keins', 'backupdrive-alt', 'backupdrive-uhr', 'backupdrive-anmeldung');
        $hinten = [$b['uhr'] === 'an' ? '' : 'Zeitschaltung ist aus', ($b['angemeldet'] ?? true) ? '' : 'nicht mehr angemeldet'];
        if ($lage === 'aktiv') {
            $angaben[] = angabe('BackupDrive', 'läuft gerade', $dazu($hinten), $markiert);
        } elseif ($lage === 'fehler') {
            $wo = ['bauen' => 'beim Bauen der Datei', 'websites' => 'beim Bauen der Websites', 'hochladen' => 'beim Hochladen'][$b['schritt'] ?? ''] ?? '';
            $angaben[] = angabe('BackupDrive', 'gescheitert', $zusammen($dazu(array_merge([
                trim((isset($b['lauf_alter']) ? $wann((int) $b['lauf_alter']) : '') . ' ' . $wo),
                isset($b['gut_alter']) ? 'letzte gute ' . $wann((int) $b['gut_alter']) : '',
            ], $hinten))), $markiert, null,
                'Näheres: ' . (($b['schritt'] ?? '') === 'websites' ? 'backupdrive-websites stand' : 'bash ~/Claude/30-backupdrive.sh stand'));
        } elseif ($lage === 'keins') {
            $angaben[] = angabe('BackupDrive', 'noch kein Stand', $dazu($hinten), $markiert);
        } else {
            $was = isset($b['karten']) ? ($b['karten'] === 1 ? '1 Karte' : $b['karten'] . ' Karten') . ' in OneDrive' : 'Kontakte in OneDrive';
            $staende = isset($b['staende']) ? ($b['staende'] === 1 ? '1 Stand' : $b['staende'] . ' Stände') : '';
            $angaben[] = angabe('BackupDrive', $wann((int) $b['gut_alter']), $dazu(array_merge([$was, $staende], $hinten)), $markiert);
        }
    }
    if (isset($s['websites'])) {
        // Florian (24.12.2026): die Websites aus BackupDrive, einmal pro Woche, im Kasten „Sicherungen“.
        $x = $s['websites'];
        $lage = websites_lage($x);
        $markiert = $hinweis('websites-keins', 'websites-alt');
        $ergebnis = $x['ergebnis'] ?? 'vollstaendig';
        $versuch = '';
        if ($ergebnis !== 'vollstaendig') {
            $fehlt = isset($x['luecken']) && $x['luecken'] > 0 ? ', ' . ($x['luecken'] === 1 ? "1\u{a0}Teil\u{a0}fehlt" : $x['luecken'] . "\u{a0}Teile\u{a0}fehlen") : '';
            $versuch = 'letzter Versuch ' . ($ergebnis === 'gescheitert' ? 'gescheitert' : 'unvollständig')
                . ' (' . $zusammen($wann((int) $x['versuch_alter'])) . $fehlt . ')';
        }
        $inhalt = implode(', ', array_filter([
            isset($x['datenbanken']) ? ($x['datenbanken'] === 1 ? '1 Datenbank' : $x['datenbanken'] . ' Datenbanken') : '',
            isset($x['dateien']) ? ($x['dateien'] === 1 ? '1 Datei' : $x['dateien'] . ' Dateien') : '',
        ], 'strlen'));
        $naechstes = $zusammen(naechstes_websites($x, $s['backupdrive'] ?? null, $gemeldet, $jetzt));
        $naeheres = $markiert || $versuch !== '' ? 'Näheres: backupdrive-websites stand' : '';
        if ($lage === 'keins') {
            $angaben[] = angabe('Websites', 'noch keins', $dazu([$versuch, $naechstes]), $markiert, null, $naeheres);
        } else {
            $wert = isset($x['alter']) ? $wann((int) $x['alter'])
                : date('d.m.Y', (int) strtotime(date('Y-m-d', $gemeldet) . ' 12:00 -' . (int) $x['tage'] . ' days'));
            $angaben[] = angabe('Websites', $wert, $dazu([
                isset($x['bytes']) ? megabyte((int) $x['bytes']) : '',
                $inhalt,
                $x['staende'] === 1 ? '1 Stand' : $x['staende'] . ' Stände',
                $versuch,
                $naechstes,
            ]), $markiert, null, $naeheres);
        }
    }
    if (isset($s['kalender'])) {
        // Florian (24.12.2026): die Google-Kalender aus BackupDrive, einmal im Monat, direkt unter den Websites. Orange erst, wenn der
        // neueste vollständige Stand 40 Tage alt ist oder es keinen gibt; ein gescheiterter Versuch steht nur da.
        $x = $s['kalender'];
        $lage = kalender_lage($x);
        $markiert = $hinweis('kalender-keins', 'kalender-alt');
        $ergebnis = $x['ergebnis'] ?? 'vollstaendig';
        $versuch = '';
        if ($ergebnis !== 'vollstaendig') {
            $fehlt = isset($x['luecken']) && $x['luecken'] > 0
                ? ', ' . ($x['luecken'] === 1 ? "1\u{a0}Kalender\u{a0}fehlt" : $x['luecken'] . "\u{a0}Kalender\u{a0}fehlen") : '';
            $versuch = 'letzter Versuch ' . ($ergebnis === 'gescheitert' ? 'gescheitert' : 'unvollständig')
                . ' (' . $zusammen($wann((int) $x['versuch_alter'])) . $fehlt . ')';
        }
        $inhalt = implode(', ', array_filter([
            isset($x['kalender']) ? $x['kalender'] . ' Kalender' : '',
            isset($x['eintraege']) ? ($x['eintraege'] === 1 ? '1 Eintrag' : tausender((int) $x['eintraege']) . ' Einträge') : '',
        ], 'strlen'));
        $uhr = ($x['uhr'] ?? 'an') === 'an' ? '' : 'Zeitschaltung ist aus';
        $naechster = $zusammen(naechster_kalender($x, $s['backupdrive'] ?? null, $gemeldet, $jetzt));
        $naeheres = $markiert || $versuch !== '' ? 'Näheres: kalender-sicherung stand' : '';
        if ($lage === 'keins') {
            $angaben[] = angabe('Kalender', 'noch kein Stand', $dazu([$versuch, $uhr, $naechster]), $markiert, null, $naeheres);
        } else {
            $wert = isset($x['alter']) ? $wann((int) $x['alter'])
                : date('d.m.Y', (int) strtotime(date('Y-m-d', $gemeldet) . ' 12:00 -' . (int) $x['tage'] . ' days'));
            $angaben[] = angabe('Kalender', $wert, $dazu([
                $inhalt,
                $x['staende'] === 1 ? '1 Stand' : $x['staende'] . ' Stände',
                $versuch,
                $uhr,
                $naechster,
            ]), $markiert, null, $naeheres);
        }
    }
    if (isset($s['platte'])) {
        $angaben[] = angabe('USB-Platte', ['da' => 'angeschlossen', 'steckt' => 'nicht eingehängt', 'fehlt' => 'nicht angeschlossen'][$s['platte']],
            '', $hinweis('platte-steckt', 'platte-fehlt'));
    }
    return $angaben;
}

/**
 * Die überwachten Dienste in fester Reihenfolge. `zustand`: „gut“, „fehlt“ oder „startet“ (gleich nach dem Hochfahren, noch kein Alarm).
 * Bei einem Eintrag aus mehreren Diensten sagt `text`, welcher davon nicht läuft.
 *
 * @param array<string, mixed> $stand
 * @return list<array{name: string, zustand: string, text: string}>
 */
function dienste_liste(array $stand): array
{
    $w = $stand['werte'];
    $angelaufen = ($w['laeuft'] ?? PHP_INT_MAX) >= ANLAUF;
    $liste = [];
    foreach (eintraege($w['dienste'] ?? []) as $eintrag => ['zustand' => $zustand, 'stehen' => $stehen]) {
        if (in_array($zustand, ['active', 'reloading'], true)) {
            $liste[] = ['name' => DIENSTE[$eintrag], 'zustand' => 'gut', 'text' => 'läuft'];
        } elseif ($zustand !== 'failed' && !$angelaufen) {
            $liste[] = ['name' => DIENSTE[$eintrag], 'zustand' => 'startet', 'text' => 'startet'];
        } else {
            $liste[] = ['name' => DIENSTE[$eintrag], 'zustand' => 'fehlt', 'text' => steht($eintrag, $stehen)];
        }
    }
    return $liste;
}

/**
 * Was vor dem jetzigen Zustand auffällig war, das Jüngste zuerst; die ruhigen Zeiten dazwischen stehen nicht dabei.
 *
 * @param array<string, mixed> $stand
 * @return list<array{stufe: string, text: string, zeit: string}>
 */
function frueher(array $stand, int $jetzt): array
{
    $verlauf = array_values($stand['verlauf']);
    if ($jetzt - (int) $stand['empfangen'] > GRENZE) {
        // Der laufende Ausfall steht oben in der Zeile, sein Beginn beendet den letzten gemeldeten Zustand.
        $verlauf[] = ausfall_eintrag((int) $stand['empfangen']);
    }
    $liste = [];
    for ($i = count($verlauf) - 2; $i >= 0 && count($liste) < FRUEHER_ZEIGEN; $i--) {
        if ($verlauf[$i]['stufe'] === 'gruen') {
            continue;
        }
        $beginn = (int) ($verlauf[$i]['ab'] ?? $verlauf[$i]['zeit']);
        $ende = (int) ($verlauf[$i + 1]['ab'] ?? $verlauf[$i + 1]['zeit']);
        $liste[] = [
            'stufe' => $verlauf[$i]['stufe'],
            'text' => $verlauf[$i]['stufe'] === 'rot' ? 'Nicht erreichbar' : $verlauf[$i]['text'],
            'zeit' => zeitpunkt($beginn, $jetzt) . ', ' . dauer($ende - $beginn) . ' lang',
        ];
    }
    return $liste;
}

/**
 * Die letzten 24 Stunden, fertig zum Zeichnen. Stellen sind Anteile der Breite oder Höhe (0 bis 1), von links und von oben.
 * `faecher`: 144 Fächer zu 10 Minuten, je Fach die Angaben beim Ablesen (Wert und was blass dahinter steht). `null`: noch nichts da.
 *
 * @param array<string, mixed> $stand
 * @return ?array<string, mixed>
 */
function tagesverlauf(array $stand, int $jetzt): ?array
{
    if (!isset($stand['tag'])) {
        return null;
    }
    $ab = tag_beginn($jetzt);
    $stelle = function (int $zeit) use ($ab): float {
        return max(0, $zeit - $ab) / TAG;
    };

    // Der Weg ins Internet: zusammenhängende Abschnitte, der letzte läuft noch. Die Neustarts stehen mit darin.
    $wege = $stand['tag']['wege'];
    if ($jetzt - (int) $stand['empfangen'] > GRENZE) {
        $wege[] = [(int) $stand['empfangen'], 'still'];
    }
    $neustarts = $stand['tag']['neustarts'] ?? [];
    $wege = wege_mit_neustarts($wege, $neustarts, $jetzt);
    $abschnitte = [];
    foreach ($wege as $i => [$beginn, $weg]) {
        $ende = $wege[$i + 1][0] ?? $jetzt;
        if ($ende > $ab && $ende > $beginn) {
            $abschnitte[] = ['weg' => $weg, 'beginn' => $beginn, 'ende' => $ende, 'laeuft' => !isset($wege[$i + 1]), 'sticht' => !isset(WEGE_NORMAL[$weg])];
        }
    }
    // Eine Störung, nach der es über WLAN oder Vodafone weiterging, ist dort schon zu sehen; Punkte bekommen nur die anderen.
    $stoerungen = array_column(array_filter($stand['tag']['stoerungen'], function (array $s) use ($ab): bool {
        return $s[1] >= $ab;
    }), 0);
    $punkte = array_values(array_filter($stoerungen, function (int $zeit) use ($abschnitte): bool {
        foreach ($abschnitte as $a) {
            if ($a['sticht'] && !isset(NEUSTARTS[$a['weg']]) && $zeit > $a['beginn'] - FACH && $zeit < $a['ende']) {
                return false;
            }
        }
        return true;
    }));

    // Die Läufe des Pi-Abbilds. Ist der Pi weg, endet ein offener Lauf vorerst mit der letzten Meldung.
    $ende_offen = $jetzt - (int) $stand['empfangen'] > GRENZE ? (int) $stand['empfangen'] : $jetzt;
    $laeufe = [];
    foreach ($stand['tag']['sicherungen'] ?? [] as [$beginn, $ende, $ergebnis]) {
        $bis = $ende ?? $ende_offen;
        if ($bis >= $ab) {
            $laeufe[] = ['beginn' => $beginn, 'ende' => $ende, 'bis' => max($bis, $beginn), 'ergebnis' => $ergebnis];
        }
    }

    $temperatur = $stand['tag']['temperatur'];
    $faecher = [];
    // Beim Ablesen steht das Fenster des Fachs einmal oben; in den Zeilen stehen Uhrzeiten nur bei dem, was in dem Fenster geschah.
    for ($i = 0; $i < TAG / FACH; $i++) {
        $beginn = $ab + $i * FACH;
        $grad = $temperatur[intdiv($beginn, FACH)] ?? null;
        $netz = ['kein Wert', ''];
        foreach ($abschnitte as $a) {
            if ($a['ende'] > $beginn && $a['beginn'] < $beginn + FACH) {
                $netz[0] = WEGE[$a['weg']];
                if ($a['sticht']) {
                    $netz[1] = zeitraum($a['beginn'], $a['laeuft'] ? null : $a['ende']);
                    break;
                }
            }
        }
        foreach ($punkte as $zeit) {
            if ($netz[1] === '' && $zeit >= $beginn && $zeit < $beginn + FACH) {
                $netz[1] = 'Störung ' . date('H:i', $zeit) . ' Uhr';
            }
        }
        $sicherung = ['keine', ''];
        foreach ($laeufe as $l) {
            if ($l['bis'] >= $beginn && $l['beginn'] < $beginn + FACH) {
                $sicherung = lauf_text($l);
            }
        }
        $faecher[] = ['grad' => $grad, 'zeit' => fach_zeit($beginn, $jetzt), 'temperatur' => [$grad === null ? 'kein Wert' : 'höchstens ' . komma((float) $grad, 1) . ' °C', ''],
            'netz' => $netz, 'sicherung' => $sicherung];
    }
    $grade = array_filter(array_column($faecher, 'grad'), 'is_numeric');
    return [
        'ab' => $ab,
        'faecher' => $faecher,
        'grade' => array_values($grade),
        'stoerungen' => count($stoerungen),
        'neustarts' => count(array_filter($neustarts, function (array $n) use ($ab): bool {
            return $n[0] >= $ab;
        })),
        'abschnitte' => array_map(function (array $a) use ($stelle): array {
            return $a + ['links' => $stelle($a['beginn']), 'breite' => $stelle($a['ende']) - $stelle($a['beginn'])];
        }, $abschnitte),
        'punkte' => array_map($stelle, $punkte),
        'laeufe' => array_map(function (array $l) use ($stelle): array {
            return $l + ['links' => $stelle($l['beginn']), 'breite' => $stelle($l['bis']) - $stelle($l['beginn'])];
        }, $laeufe),
        'stunden' => tag_stunden($ab),
        'skala' => $grade === [] ? null : skala((float) min($grade), (float) max($grade)),
    ];
}

/**
 * Ein Lauf des Pi-Abbilds in zwei Teilen: was (fett) und wann (blass).
 *
 * @param array<string, mixed> $l
 * @return array{0: string, 1: string}
 */
function lauf_text(array $l): array
{
    $was = ['ok' => 'Pi-Abbild', 'laeuft' => 'läuft', 'fehler' => 'gescheitert', 'abgebrochen' => 'abgebrochen'][$l['ergebnis']] ?? 'Pi-Abbild';
    return [$was, zeitraum((int) $l['beginn'], $l['ende'] === null ? null : (int) $l['ende'])];
}

/** Das Fenster eines Fachs, beim Ablesen die Überschrift: „Heute, 12:00–12:10 Uhr“ oder „Gestern, 21:20–21:30 Uhr“. */
function fach_zeit(int $beginn, int $jetzt): string
{
    return (date('Y-m-d', $beginn) === date('Y-m-d', $jetzt) ? 'Heute, ' : 'Gestern, ') . date('H:i', $beginn) . '–' . date('H:i', $beginn + FACH) . ' Uhr';
}

/**
 * Setzt die Neustarts in den Weg ins Internet ein. Vom Herunterfahren (weiß der Pi es nicht: vom Start) bis der Wächter den Weg wieder
 * kennt, steht „neustart“, nach einem unerwarteten Ende „unerwartet“. Was der Wächter in der Zeit nicht wusste, gehört dazu, aber
 * höchstens ANLAUF nach dem Start. Vor einem sauberen Herunterfahren lief alles wie vorher, auch wenn bis zur nächsten Meldung mehr
 * als GRENZE verging; nach einem unerwarteten Ende weiß niemand, wann der Pi ausging: Die Stille bleibt.
 *
 * @param list<array{0: int, 1: string}> $wege
 * @param list<array{0: int, 1: ?int, 2: ?bool, 3: int, 4: string}> $neustarts aus neustarts_fortschreiben()
 * @return list<array{0: int, 1: string}>
 */
function wege_mit_neustarts(array $wege, array $neustarts, int $jetzt): array
{
    $unklar = ['unbekannt' => true, 'still' => true];
    foreach ($neustarts as [$an, $aus, $sauber, $vorher]) {
        $von = $aus === null ? $an : max($vorher, $an - $aus);
        $bis = $an + ANLAUF;
        $davor = null;
        foreach ($wege as [$beginn, $weg]) {
            if ($beginn >= $an && !isset($unklar[$weg])) {
                $bis = min($bis, $beginn);
                break;
            }
            if ($beginn <= $vorher && $weg !== 'still') {
                $davor = $weg;
            }
        }
        if ($aus !== null && $davor !== null) {
            $wege = malen($wege, $vorher, $von, $davor);
        }
        $wege = malen($wege, $von, $bis < $jetzt ? max($bis, $von + 1) : null, $sauber === false ? 'unerwartet' : 'neustart');
    }
    // Was gleich ist und aneinanderstößt, ist ein Abschnitt.
    $zusammen = [];
    foreach ($wege as $e) {
        if ($zusammen === [] || end($zusammen)[1] !== $e[1]) {
            $zusammen[] = $e;
        }
    }
    return $zusammen;
}

/**
 * Setzt von `$von` bis `$bis` (`null`: bis heute) `$was` ein; danach gilt, was vorher dort galt.
 *
 * @param list<array{0: int, 1: string}> $wege
 * @return list<array{0: int, 1: string}>
 */
function malen(array $wege, int $von, ?int $bis, string $was): array
{
    $danach = null;
    $neu = [];
    foreach ($wege as [$beginn, $weg]) {
        if ($bis !== null && $beginn <= $bis) {
            $danach = $weg;
        }
        if ($beginn < $von) {
            $neu[] = [$beginn, $weg];
        }
    }
    $neu[] = [$von, $was];
    if ($bis !== null && $danach !== null) {
        $neu[] = [$bis, $danach];
        foreach ($wege as [$beginn, $weg]) {
            if ($beginn > $bis) {
                $neu[] = [$beginn, $weg];
            }
        }
    }
    return $neu;
}

/** „14:37–15:02 Uhr“, „seit 14:37 Uhr“ oder, wenn es nicht einmal eine Minute dauerte, „14:37 Uhr“. */
function zeitraum(int $beginn, ?int $ende): string
{
    if ($ende === null) {
        return 'seit ' . date('H:i', $beginn) . ' Uhr';
    }
    return date('H:i', $beginn) . (date('H:i', $beginn) === date('H:i', $ende) ? '' : '–' . date('H:i', $ende)) . ' Uhr';
}

/**
 * Wo im Tagesverlauf 0, 6, 12 und 18 Uhr liegen. Gesucht wird von Stunde zu Stunde: So stimmt es auch, wenn die Uhr umgestellt wird.
 *
 * @return list<array{uhr: string, links: float}>
 */
function tag_stunden(int $ab): array
{
    $stunden = [];
    for ($zeit = (int) ceil($ab / 3600) * 3600; $zeit < $ab + TAG; $zeit += 3600) {
        if ((int) date('G', $zeit) % 6 === 0) {
            $stunden[] = ['uhr' => date('G', $zeit) . ' Uhr', 'links' => ($zeit - $ab) / TAG];
        }
    }
    return $stunden;
}

/**
 * Runde Grenzen für die Temperatur, mindestens 10 Grad auseinander: Ein ruhiger Tag soll auch ruhig aussehen.
 *
 * @return array{unten: int, oben: int, linien: list<int>}
 */
function skala(float $min, float $max): array
{
    $unten = (int) floor(($min - 1) / 5) * 5;
    $oben = (int) ceil(($max + 1) / 5) * 5;
    if ($oben - $unten < 10) {
        // Dorthin erweitern, wo die Kurve näher am Rand ist.
        if ($min - $unten < $oben - $max) {
            $unten -= 5;
        } else {
            $oben += 5;
        }
    }
    if ($oben >= HEISS) {
        // Über der Grenze muss noch Platz für ihren Namen sein.
        $oben = max($oben, (int) HEISS + 10);
    }
    $schritt = $oben - $unten > 40 ? 20 : ($oben - $unten > 15 ? 10 : 5);
    return ['unten' => $unten, 'oben' => $oben, 'linien' => range((int) ceil($unten / $schritt) * $schritt, $oben, $schritt)];
}

// ---------------------------------------------------------------------------------------------------------------
// Ausgabe

/** Kleines Zeichen vor einem Eintrag: Form und Farbe sagen dasselbe, damit es auch ohne Farbe klar ist. */
function zeichen(string $art): string
{
    $pfade = [
        'gut' => '<circle cx="8" cy="8" r="7"/><path d="M4.8 8.3l2.2 2.2 4.2-4.6"/>',
        'fehlt' => '<path d="M8 1.4L15.2 14.4H.8z"/><path d="M8 6v4M8 12v.4"/>',
        'startet' => '<circle cx="8" cy="8" r="7"/><path d="M5 8h.1M8 8h.1M11 8h.1"/>',
        'rot' => '<circle cx="8" cy="8" r="7"/><path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2"/>',
    ];
    return '<svg class="zeichen ' . $art . '" viewBox="0 0 16 16" aria-hidden="true">' . $pfade[$art] . '</svg>';
}

/** @param list<array<string, mixed>> $angaben */
function angaben_html(string $titel, array $angaben): string
{
    if ($angaben === []) {
        return '';
    }
    $html = '<section class="karte"><h2>' . x($titel) . "</h2>\n<ul class=\"angaben\">\n";
    foreach ($angaben as $a) {
        // Was blass dahinter steht, bricht zwischen den Angaben um und nicht mittendrin („870 Karten in OneDrive ·“ / „2 Stände“).
        $dazu = '<span>' . implode(' ·</span> <span>', array_map('x', explode(' · ', $a['dazu']))) . '</span>';
        // Wo man nachsieht, steht über die ganze Breite und bricht nur zwischen Wörtern um: Befehle bleiben ganz.
        $naeheres = '<span>' . implode('</span> <span>', array_map('x', explode(' ', $a['naeheres']))) . '</span>';
        $html .= '<li' . ($a['auffaellig'] ? ' class="auffaellig"' : '') . '><span class="name">' . ($a['auffaellig'] ? zeichen('fehlt') : '') . x($a['name'])
            . '</span> <span class="wert">' . x($a['wert']) . ($a['dazu'] === '' ? '' : ' <small>' . $dazu . '</small>') . '</span>'
            . ($a['naeheres'] === '' ? '' : '<small class="naeheres">' . $naeheres . '</small>')
            . ($a['anteil'] === null ? '' : '<span class="balken"><span style="width:' . number_format($a['anteil'] * 100, 1, '.', '') . '%"></span></span>') . "</li>\n";
    }
    return $html . "</ul></section>\n";
}

function prozent(float $anteil): string
{
    return number_format($anteil * 100, 2, '.', '') . '%';
}

/** @param array<string, mixed> $t aus tagesverlauf() */
function kurve_html(array $t): string
{
    ['unten' => $unten, 'oben' => $oben, 'linien' => $linien] = $t['skala'];
    $hoehe = function (float $grad) use ($unten, $oben): float {
        return ($oben - $grad) / ($oben - $unten);
    };
    $html = '<div class="bild kurve" aria-hidden="true">';
    foreach ($linien as $grad) {
        $html .= $grad == HEISS
            ? '<span class="grenze" style="top:' . prozent($hoehe($grad)) . '"><small>Grenze ' . $grad . ' °C</small></span>'
            : '<span class="linie" style="top:' . prozent($hoehe($grad)) . '"><small>' . $grad . ' °C</small></span>';
    }
    foreach ($t['stunden'] as $s) {
        $html .= '<span class="stunde" style="left:' . prozent($s['links']) . '"></span>';
    }
    $pfad = '';
    $vorher = null;
    $punkt = [0.0, 0.0];
    foreach ($t['faecher'] as $i => $f) {
        if ($f['grad'] !== null) {
            $punkt = [($i + 0.5) / count($t['faecher']), $hoehe((float) $f['grad'])];
            $stelle = round($punkt[0] * 1440, 1) . ' ' . round($punkt[1] * 100, 1);
            // Nach einer Lücke setzt die Kurve neu an; der winzige Strich macht auch einen einzelnen Wert sichtbar.
            $pfad .= $vorher === null ? 'M' . $stelle . 'h.1' : 'L' . $stelle;
        }
        $vorher = $f['grad'];
    }
    return $html . '<svg viewBox="0 0 1440 100" preserveAspectRatio="none"><path d="' . $pfad . '"/></svg>'
        . '<span class="punkt" style="left:' . prozent($punkt[0]) . ';top:' . prozent($punkt[1]) . '"></span><span class="zeiger"></span></div>';
}

/** @param array<string, mixed> $t aus tagesverlauf() */
function band_html(array $t): string
{
    $html = '<div class="bild band" aria-hidden="true">';
    foreach ($t['abschnitte'] as $a) {
        $html .= '<span class="' . $a['weg'] . '" style="left:' . prozent($a['links']) . ';width:' . prozent($a['breite']) . '"></span>';
    }
    foreach ($t['punkte'] as $links) {
        $html .= '<span class="stoerung" style="left:' . prozent($links) . '"></span>';
    }
    return $html . '<span class="zeiger"></span></div>';
}

/** @param array<string, mixed> $t aus tagesverlauf() */
function spur_html(array $t): string
{
    $html = '<div class="bild spur" aria-hidden="true">';
    foreach ($t['laeufe'] as $l) {
        $html .= '<span class="lauf ' . $l['ergebnis'] . '" style="left:' . prozent($l['links']) . ';width:' . prozent($l['breite']) . '"></span>';
    }
    return $html . '<span class="zeiger"></span></div>';
}

/**
 * Der Tagesverlauf: Temperatur als Kurve, darunter der Weg ins Internet als Band, beide auf derselben Zeitachse.
 * Ablesen (Finger, Maus, Pfeiltasten) macht einblicke.js mit den Angaben je Fach.
 *
 * @param array<string, mixed> $stand
 */
function tag_html(array $stand, int $jetzt): string
{
    $t = tagesverlauf($stand, $jetzt);
    if ($t === null) {
        return '';
    }
    // Am ersten Tag reicht die Aufzeichnung noch nicht so weit zurück.
    $seit = function (int $beginn) use ($t, $jetzt): array {
        return $beginn > $t['ab'] ? ['seit ' . zeitpunkt($beginn, $jetzt)] : [];
    };
    $zeile = function (string $name, array $werte, array $dazu, string $bild): string {
        // Wird es lang, bricht die Zeile zwischen den Angaben um und nicht mittendrin.
        $text = '<span>' . implode(',</span> <span>', array_map('x', $werte)) . '</span>'
            . ($dazu === [] ? '' : ' <small>' . implode(' ·</small> <small>', array_map('x', $dazu)) . '</small>');
        return '<li><span class="name">' . x($name) . '</span> <span class="wert">' . $text . '</span><span class="wert dann"></span>' . "\n" . $bild . "</li>\n";
    };
    // Beim Ablesen steht statt „Letzte 24 Stunden“ das Fenster, auf das man zeigt: in derselben Zeile, damit nichts verrutscht.
    $html = "<section class=\"karte tag\"><h2><span class=\"titel\">Letzte 24 Stunden</span><span class=\"fenster\" hidden=\"hidden\"></span></h2>\n<ul class=\"angaben\" tabindex=\"0\" aria-label=\"Verlauf, mit den Pfeiltasten abzulesen\">\n";
    if ($t['skala'] !== null) {
        $von = komma((float) min($t['grade']));
        $bis = komma((float) max($t['grade']));
        $html .= $zeile('Temperatur', [($von === $bis ? '' : $von . ' bis ') . $bis . ' °C'], $seit((int) $stand['tag']['seit']), kurve_html($t));
    }

    $dauern = [];
    foreach ($t['abschnitte'] as $a) {
        $dauern[$a['weg']] = ($dauern[$a['weg']] ?? 0) + $a['ende'] - max($a['beginn'], $t['ab']);
    }
    // Ein Neustart ist kein Weg ins Internet. Gleich nach dem Hochfahren weiß der Wächter noch nichts, das braucht niemand zu lesen.
    $nur_wege = array_diff_key($dauern, NEUSTARTS);
    $wege = array_filter($nur_wege, function (int $dauer, string $weg) use ($nur_wege): bool {
        return $weg !== 'unbekannt' || $dauer >= ANLAUF || count($nur_wege) === 1;
    }, ARRAY_FILTER_USE_BOTH);
    $wert = [];
    foreach (array_intersect_key(WEGE_IM_SATZ, array_diff_key($wege, WEGE_NORMAL)) as $weg => $wie) {
        $wert[] = dauer($wege[$weg]) . ' ' . $wie;
    }
    if (count($wege) === 1 || $wert === []) {
        $wert = [isset($wege['unbekannt']) ? 'unbekannt' : 'immer ' . implode(' oder ', array_intersect_key(WEGE_IM_SATZ, $wege))];
    }
    $dazu = $seit((int) $stand['tag']['wege'][0][0]);
    if ($t['neustarts'] > 0) {
        $dazu[] = $t['neustarts'] === 1 ? '1 Neustart' : $t['neustarts'] . ' Neustarts';
    }
    if (isset($stand['werte']['stoerungen_tag'])) {
        $dazu[] = $t['stoerungen'] === 0 ? 'keine Störung' : ($t['stoerungen'] === 1 ? '1 Störung' : $t['stoerungen'] . ' Störungen');
    }
    $html .= $zeile('Internet', $wert, $dazu, band_html($t));
    // Gesichert wird nur ab und zu: Die Spur steht nur da, wenn in diesen 24 Stunden etwas lief.
    if ($t['laeufe'] !== []) {
        $html .= $zeile('Sicherung', array_map(function (array $l): string {
            return implode(' ', lauf_text($l));
        }, array_slice($t['laeufe'], -2)), [], spur_html($t));
    }
    $html .= "</ul>\n<p class=\"uhrzeiten\" aria-hidden=\"true\">";
    foreach ($t['stunden'] as $s) {
        $html .= '<span style="left:' . prozent($s['links']) . '">' . $s['uhr'] . '</span>';
    }
    $html .= "</p>\n";

    // Alles, was zu sehen ist, braucht einen Namen; ein ruhiger Tag mit nichts als der Linie für das Kabel nicht. Was im Band nicht zu
    // sehen ist, auch nicht: ein „unbekannt“ unter 10 Minuten, wie in der Zeile darüber (Florian, 22.12.2026).
    $sichtbar = $wege + array_intersect_key($dauern, NEUSTARTS);
    if (array_diff_key($sichtbar, WEGE_NORMAL) !== [] || $t['punkte'] !== [] || $t['laeufe'] !== []) {
        $html .= '<p class="legende" aria-hidden="true">';
        foreach (array_intersect_key(WEGE, $sichtbar) as $weg => $name) {
            $html .= '<span><i class="' . $weg . '"></i>' . x($name) . '</span>';
        }
        $html .= $t['punkte'] === [] ? '' : '<span><i class="stoerung"></i>Störung</span>';
        $ergebnisse = array_column($t['laeufe'], 'ergebnis');
        if (array_intersect(['ok', 'laeuft'], $ergebnisse) !== []) {
            $html .= '<span><i class="lauf ok"></i>Pi-Abbild</span>';
        }
        $schlecht = array_values(array_intersect(['fehler', 'abgebrochen'], $ergebnisse));
        if ($schlecht !== []) {
            $html .= '<span><i class="lauf fehler"></i>Pi-Abbild ' . (count($schlecht) === 2 ? 'nicht fertig' : ['fehler' => 'gescheitert', 'abgebrochen' => 'abgebrochen'][$schlecht[0]]) . '</span>';
        }
        $html .= "</p>\n";
    }
    $ablesen = array_map(function (array $f) use ($t): array {
        return ['zeit' => $f['zeit'], 'zeilen' => $t['laeufe'] === [] ? [$f['temperatur'], $f['netz']] : [$f['temperatur'], $f['netz'], $f['sicherung']]];
    }, $t['faecher']);
    return $html . '<script type="application/json">' . json_encode($ablesen, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) . "</script>\n</section>\n";
}

/** @param array<string, mixed> $stand */
function einblicke_html(array $stand, int $jetzt): string
{
    $e = einblicke($stand, $jetzt);
    $html = tag_html($stand, $jetzt) . ($jetzt - (int) $stand['empfangen'] > GRENZE
        ? "<p>Die letzten Werte vor dem Ausfall:</p>\n<div class=\"einblicke von-vorhin\">\n"
        : "<div class=\"einblicke\">\n");
    $html .= "<div class=\"spalte\">\n" . angaben_html('Auslastung', $e['auslastung']) . angaben_html('Internet', $e['internet']);

    $dienste = dienste_liste($stand);
    if ($dienste !== []) {
        $gut = count(array_keys(array_column($dienste, 'zustand'), 'gut', true));
        $html .= '<section class="karte"><h2>Dienste <small>' . $gut . ' von ' . count($dienste) . " laufen</small></h2>\n<ul class=\"dienste\">\n";
        foreach ($dienste as $d) {
            $html .= '<li>' . zeichen($d['zustand']) . '<span>' . x($d['name']) . ($d['zustand'] === 'gut' ? '<span class="nurvorlesen"> läuft</span>' : ' <small>' . x($d['text']) . '</small>') . "</span></li>\n";
        }
        $weitere = (int) ($stand['werte']['ausgefallen'] ?? 0);
        if ($weitere > 0) {
            $html .= '<li class="breit">' . zeichen('fehlt') . '<span>' . ($weitere === 1 ? 'Ein weiterer Dienst ist ausgefallen' : $weitere . ' weitere Dienste sind ausgefallen') . "</span></li>\n";
        }
        $html .= "</ul></section>\n";
    }
    $html .= "</div>\n<div class=\"spalte\">\n" . angaben_html('Stabilität', $e['stabilitaet']) . angaben_html('Sicherungen', $e['sicherungen']);

    $html .= "<section class=\"karte\"><h2>Frühere Auffälligkeiten</h2>\n<ul class=\"frueher\">\n";
    $frueher = frueher($stand, $jetzt);
    foreach ($frueher as $f) {
        $html .= '<li>' . zeichen($f['stufe'] === 'rot' ? 'rot' : 'fehlt') . '<span>' . x($f['text']) . ' <small>' . x($f['zeit']) . "</small></span></li>\n";
    }
    if ($frueher === []) {
        $html .= '<li>' . zeichen('gut') . '<span>keine seit ' . x(zeitpunkt((int) $stand['verlauf'][0]['zeit'], $jetzt)) . "</span></li>\n";
    }
    return $html . "</ul></section>\n</div>\n</div>\n";
}
