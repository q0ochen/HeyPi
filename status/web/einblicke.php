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
/** Wie die Wege ins Internet im Tagesverlauf heißen: allein und im Satz. */
const WEGE = ['kabel' => 'Kabel', 'heim' => 'WLAN', 'notweg' => 'WLAN', 'ausweich' => 'Vodafone', 'still' => 'keine Meldung', 'unbekannt' => 'unbekannt'];
const WEGE_IM_SATZ = ['kabel' => 'über Kabel', 'heim' => 'über WLAN', 'notweg' => 'über WLAN', 'ausweich' => 'über Vodafone', 'still' => 'ohne Meldung', 'unbekannt' => 'unbekannt'];
/** Der Normalfall; alles andere sticht heraus. */
const WEGE_NORMAL = ['kabel' => true, 'heim' => true];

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
 * Mit `anteil` (0 bis 1) kommt ein Balken dazu, voll heißt: an der Grenze.
 *
 * @return array{name: string, wert: string, dazu: string, auffaellig: bool, anteil: ?float}
 */
function angabe(string $name, string $wert, string $dazu = '', bool $auffaellig = false, ?float $anteil = null): array
{
    return ['name' => $name, 'wert' => $wert, 'dazu' => $dazu, 'auffaellig' => $auffaellig,
        'anteil' => $anteil === null ? null : max(0.0, min(1.0, $anteil))];
}

/**
 * Die letzte Meldung in Gruppen. Was der Pi nicht gemeldet hat, fehlt einfach.
 *
 * @param array<string, mixed> $stand
 * @return array{auslastung: list<array<string, mixed>>, internet: list<array<string, mixed>>, stabilitaet: list<array<string, mixed>>}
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
    if (isset($w['sd_frei'], $w['sd_gesamt']) && $w['sd_gesamt'] > 0) {
        $belegt = max(0, $w['sd_gesamt'] - $w['sd_frei']);
        $auslastung[] = angabe('SD-Karte', komma($belegt / 1000, 1) . ' von ' . komma($w['sd_gesamt'] / 1000, 1) . ' GB',
            '', $hinweis('sd-voll'), $belegt / $w['sd_gesamt']);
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
        $stabilitaet[] = angabe('USB-Platte', $w['fehler_platte'] > 0 ? 'Fehler' : 'keine Fehler', 'in 24 Stunden', $hinweis('platte'));
    }
    return ['auslastung' => $auslastung, 'internet' => $internet, 'stabilitaet' => $stabilitaet];
}

/**
 * Die überwachten Dienste in fester Reihenfolge. `zustand`: „gut“, „fehlt“ oder „startet“ (gleich nach dem Hochfahren, noch kein Alarm).
 *
 * @param array<string, mixed> $stand
 * @return list<array{name: string, zustand: string, text: string}>
 */
function dienste_liste(array $stand): array
{
    $w = $stand['werte'];
    $angelaufen = ($w['laeuft'] ?? PHP_INT_MAX) >= ANLAUF;
    $liste = [];
    foreach ($w['dienste'] ?? [] as $dienst => $zustand) {
        if (!isset(DIENSTE[$dienst])) {
            continue;
        }
        if (in_array($zustand, ['active', 'reloading'], true)) {
            $liste[] = ['name' => DIENSTE[$dienst], 'zustand' => 'gut', 'text' => 'läuft'];
        } elseif ($zustand !== 'failed' && !$angelaufen) {
            $liste[] = ['name' => DIENSTE[$dienst], 'zustand' => 'startet', 'text' => 'startet'];
        } else {
            $liste[] = ['name' => DIENSTE[$dienst], 'zustand' => 'fehlt', 'text' => 'läuft nicht'];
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

    // Der Weg ins Internet: zusammenhängende Abschnitte, der letzte läuft noch.
    $wege = $stand['tag']['wege'];
    if ($jetzt - (int) $stand['empfangen'] > GRENZE) {
        $wege[] = [(int) $stand['empfangen'], 'still'];
    }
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
            if ($a['sticht'] && $zeit > $a['beginn'] - FACH && $zeit < $a['ende']) {
                return false;
            }
        }
        return true;
    }));

    $temperatur = $stand['tag']['temperatur'];
    $faecher = [];
    for ($i = 0; $i < TAG / FACH; $i++) {
        $beginn = $ab + $i * FACH;
        $uhr = date('H:i', $beginn) . ' Uhr';
        $grad = $temperatur[intdiv($beginn, FACH)] ?? null;
        $netz = ['kein Wert', $uhr];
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
            if ($netz[1] === $uhr && $zeit >= $beginn && $zeit < $beginn + FACH) {
                $netz[1] = 'Störung ' . date('H:i', $zeit) . ' Uhr';
            }
        }
        $faecher[] = ['grad' => $grad, 'temperatur' => [$grad === null ? 'kein Wert' : komma((float) $grad, 1) . ' °C', $uhr], 'netz' => $netz];
    }
    $grade = array_filter(array_column($faecher, 'grad'), 'is_numeric');
    return [
        'ab' => $ab,
        'faecher' => $faecher,
        'grade' => array_values($grade),
        'stoerungen' => count($stoerungen),
        'abschnitte' => array_map(function (array $a) use ($stelle): array {
            return $a + ['links' => $stelle($a['beginn']), 'breite' => $stelle($a['ende']) - $stelle($a['beginn'])];
        }, $abschnitte),
        'punkte' => array_map($stelle, $punkte),
        'stunden' => tag_stunden($ab),
        'skala' => $grade === [] ? null : skala((float) min($grade), (float) max($grade)),
    ];
}

/** „14:37–15:02 Uhr“ oder „seit 14:37 Uhr“. */
function zeitraum(int $beginn, ?int $ende): string
{
    return $ende === null ? 'seit ' . date('H:i', $beginn) . ' Uhr' : date('H:i', $beginn) . '–' . date('H:i', $ende) . ' Uhr';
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
        $html .= '<li' . ($a['auffaellig'] ? ' class="auffaellig"' : '') . '><span class="name">' . ($a['auffaellig'] ? zeichen('fehlt') : '') . x($a['name'])
            . '</span> <span class="wert">' . x($a['wert']) . ($a['dazu'] === '' ? '' : ' <small>' . x($a['dazu']) . '</small>') . '</span>'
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
    $html = "<section class=\"karte tag\"><h2>Letzte 24 Stunden</h2>\n<ul class=\"angaben\" tabindex=\"0\" aria-label=\"Verlauf, mit den Pfeiltasten abzulesen\">\n";
    if ($t['skala'] !== null) {
        $von = komma((float) min($t['grade']));
        $bis = komma((float) max($t['grade']));
        $html .= $zeile('Temperatur', [($von === $bis ? '' : $von . ' bis ') . $bis . ' °C'], $seit((int) $stand['tag']['seit']), kurve_html($t));
    }

    $dauern = [];
    foreach ($t['abschnitte'] as $a) {
        $dauern[$a['weg']] = ($dauern[$a['weg']] ?? 0) + $a['ende'] - max($a['beginn'], $t['ab']);
    }
    // Gleich nach dem Hochfahren weiß der Wächter noch nichts, das braucht niemand zu lesen.
    $wege = array_filter($dauern, function (int $dauer, string $weg) use ($dauern): bool {
        return $weg !== 'unbekannt' || $dauer >= ANLAUF || count($dauern) === 1;
    }, ARRAY_FILTER_USE_BOTH);
    $wert = [];
    foreach (array_intersect_key(WEGE_IM_SATZ, array_diff_key($wege, WEGE_NORMAL)) as $weg => $wie) {
        $wert[] = dauer($wege[$weg]) . ' ' . $wie;
    }
    if (count($wege) === 1 || $wert === []) {
        $wert = [isset($wege['unbekannt']) ? 'unbekannt' : 'immer ' . implode(' oder ', array_intersect_key(WEGE_IM_SATZ, $wege))];
    }
    $dazu = $seit((int) $stand['tag']['wege'][0][0]);
    if (isset($stand['werte']['stoerungen_tag'])) {
        $dazu[] = $t['stoerungen'] === 0 ? 'keine Störung' : ($t['stoerungen'] === 1 ? '1 Störung' : $t['stoerungen'] . ' Störungen');
    }
    $html .= $zeile('Internet', $wert, $dazu, band_html($t)) . "</ul>\n<p class=\"uhrzeiten\" aria-hidden=\"true\">";
    foreach ($t['stunden'] as $s) {
        $html .= '<span style="left:' . prozent($s['links']) . '">' . $s['uhr'] . '</span>';
    }
    $html .= "</p>\n";

    // Was heraussticht, braucht einen Namen; ein ruhiger Tag nicht.
    if (array_diff_key($dauern, WEGE_NORMAL) !== [] || $t['punkte'] !== []) {
        $html .= '<p class="legende" aria-hidden="true">';
        foreach (array_intersect_key(WEGE, $dauern) as $weg => $name) {
            $html .= '<span><i class="' . $weg . '"></i>' . x($name) . '</span>';
        }
        $html .= ($t['punkte'] === [] ? '' : '<span><i class="stoerung"></i>Störung</span>') . "</p>\n";
    }
    $ablesen = array_map(function (array $f): array {
        return [$f['temperatur'], $f['netz']];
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
    $html .= "</div>\n<div class=\"spalte\">\n" . angaben_html('Stabilität', $e['stabilitaet']);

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
