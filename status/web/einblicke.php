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

/** @param array<string, mixed> $stand */
function einblicke_html(array $stand, int $jetzt): string
{
    $e = einblicke($stand, $jetzt);
    $html = $jetzt - (int) $stand['empfangen'] > GRENZE
        ? "<p>Die letzten Werte vor dem Ausfall:</p>\n<div class=\"einblicke von-vorhin\">\n"
        : "<div class=\"einblicke\">\n";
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
