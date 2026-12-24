<?php
/*
 * Statusmonitor für den 1337-Pi – der Kern: Werte deuten, Verlauf führen, Ausgaben bauen.
 *
 * Der Pi meldet sich alle 2 Minuten bei melden.php. Umgekehrt geht es nicht: Der Webspace kommt nicht ins Heimnetz.
 * index.php macht daraus eine Zeile in Grün, Orange oder Rot, dazu JSON für HeyPi (?json) und einen RSS-Feed (?feed).
 * Die Werte dahinter (einblicke.php) zeigt sie nur, wenn man aus HeyPi kommt.
 *   grün    alles in Ordnung
 *   orange  der Pi meldet sich, aber etwas stimmt nicht (deuten() sagt, was)
 *   rot     seit GRENZE Sekunden keine Meldung
 *
 * Läuft ab PHP 7.4. Quelle: https://github.com/q0ochen/HeyPi, Ordner status/ (CC0).
 */
declare(strict_types=1);

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath((string) $_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    http_response_code(404);
    exit;
}

const FASSUNG = '1.7';
const PI_NAME = '1337-Pi';
/** So alt darf die letzte Meldung sein (Sekunden). Der Pi meldet sich alle 120 s; ein Neustart oder der Wechsel ins WLAN passt hinein. */
const GRENZE = 360;
const VERLAUF_LAENGE = 40;
/** Der Tagesverlauf reicht 24 Stunden zurück, in Fächern zu 10 Minuten. */
const TAG = 86400;
const FACH = 600;
/** Der Melder fasst Störungen zusammen, die näher als 300 s beieinander liegen. Hier etwas weniger, die Zeiten schwanken um Sekunden. */
const STOERUNG_ABSTAND = 240;

// Ab hier wird es orange
const HEISS = 80.0;              // °C, drei Meldungen hintereinander; dort nimmt der Pi den Takt zurück
const LAST_VOLL = 1.0;           // Last (15 Minuten) je Prozessorkern
const RAM_KNAPP = 0.08;          // Anteil des freien Arbeitsspeichers
const SD_KNAPP_MB = 1500;        // freier Platz auf der SD-Karte
const PLATTE_KNAPP_MB = 25000;   // freier Platz auf der USB-Platte; ein Pi-Abbild braucht rund 20 GB (Florian, 20.12.2026: „passt“)
const STOERUNGEN_VIELE = 3;      // Netzstörungen in den letzten 6 Stunden
const NEUSTART_MELDEN = 43200;   // unerwarteten Neustart 12 Stunden lang zeigen
const ANLAUF = 600;              // so lange nach dem Start dürfen Dienste noch fehlen
const ABBILD_SPIELRAUM = 172800; // so lange darf das Pi-Abbild über seinen Abstand (meist 7 Tage) hinaus sein: 2 Tage
const KONTAKTE_ALT = 176400;     // die Kontakte werden täglich gesichert; ein Lauf darf ausfallen, zwei nicht (2 Tage und 1 Stunde)
const BACKUPDRIVE_ALT = 176400;  // BackupDrive lädt sie täglich nach OneDrive: dasselbe
const WEBSITES_ABSTAND = 7;      // Tage: so oft kommt ein neues Archiv der Websites (backupdrive-websites, Fassung 1.0)
const WEBSITES_ALT = 10;         // Tage: ab so alt ist das neueste vollständige Archiv zu alt; ein einzelner gescheiterter Versuch davor nicht
const KALENDER_ALT = 40;         // Tage: ab so alt ist der neueste vollständige Stand der Kalender zu alt (backupdrive-kalender, Fassung 1.0)
const LAUF_STILL = 600;          // so lange darf eine Sicherung in ihrem Zustand „laufen“, ohne dass sie zu sehen ist (sie startet gerade)
const FEHLSCHLAG_ABSTAND = 300;  // ein Fehlschlag in systemd bis so lange nach dem letzten Eintrag des Programms gehört zu diesem
const JAHR = 31536000;

/** Warum ein Lauf von pi-abbild gescheitert ist. Der Pi schickt nur das Stichwort, seine Meldung kann Pfade enthalten. */
const ABBILD_GRUENDE = [
    'platte' => 'Platte nicht da, voll oder schreibgeschützt',
    'karte' => 'SD-Karte meldet Fehler',
    'kopieren' => 'Kopieren gescheitert',
    'abbild' => 'Abbild ließ sich nicht schreiben oder prüfen',
    'programme' => 'Programme fehlen',
    'abgebrochen' => 'angehalten, etwa durch einen Neustart',
    'sonst' => 'unerwarteter Fehler',
];
/** Was pi-abbild gerade tut, so wie es das schreibt (siehe statusmelder). */
const SCHRITT = '/^Schritt [1-5] von 5: [A-Za-zÄÖÜäöüß ]{3,40}?(?: \(\d{1,4},\d GB\)|: (\d{1,4},\d) GB von etwa (\d{1,4},\d) GB)?$/u';

/** Überwachte Dienste und wie sie in der Zeile heißen. Nur was dauernd läuft; was ab und zu läuft, steht bei den Sicherungen. */
const DIENSTE = [
    'heypi' => 'HeyPi',
    'music-assistant' => 'Music Assistant',
    'heypi-squeezelite' => 'Lautsprecher',
    'cups' => 'Druckserver',
    'nginx' => 'Webserver',
    'radicale' => 'Kontakte-Server',
    'gmx2gmail' => 'Mail-Abgleich',
    'dateifach' => 'Dateifach',
];
/**
 * Einträge aus mehreren Diensten am Pi, mit dem, was jeder tut. So ein Eintrag läuft nur, wenn alle laufen. Das Dateifach (Florian,
 * 23.12.2026) ist der Abgleich mit OneDrive und der Upload nach datein.e-ip.eu und druck.e-ip.eu: Stünde nur der Upload, fiele es sonst
 * erst in der Schule auf.
 */
const TEILE = ['dateifach' => ['onedrive' => 'OneDrive-Abgleich', 'dateifach' => 'Upload ins Netz']];

const PUNKT = ['gruen' => '🟢', 'orange' => '🟠', 'rot' => '🔴'];

date_default_timezone_set('Europe/Berlin');

/** Ordner für den Stand; in den Tests ein anderer. */
function daten_ordner(): string
{
    $test = getenv('STATUS_DATEN');
    return is_string($test) && $test !== '' && PHP_SAPI === 'cli' ? $test : __DIR__ . '/daten';
}

// ---------------------------------------------------------------------------------------------------------------
// Texte

function komma(float $zahl, int $stellen = 0): string
{
    return number_format($zahl, $stellen, ',', '.');
}

/** „17:05 Uhr“, „gestern, 17:05 Uhr“ oder „18.12.2026, 17:05 Uhr“; ohne $jetzt immer mit Datum. */
function zeitpunkt(int $zeit, ?int $jetzt = null): string
{
    $uhr = date('H:i', $zeit) . ' Uhr';
    if ($jetzt !== null && date('Y-m-d', $zeit) === date('Y-m-d', $jetzt)) {
        return $uhr;
    }
    if ($jetzt !== null && date('Y-m-d', $zeit) === date('Y-m-d', (int) strtotime('yesterday noon', $jetzt))) {
        return 'gestern, ' . $uhr;
    }
    return date('d.m.Y', $zeit) . ', ' . $uhr;
}

/** Nachkommastellen für einen Speicher dieser Größe (MB): eine große Platte in ganzen GB. */
function stellen(int $gesamt): int
{
    return $gesamt >= 100000 ? 0 : 1;
}

/**
 * Megabyte als Gigabyte mit `$stellen` Nachkommastellen. Was frei ist, wird abgerundet: „25 GB frei“ soll nie heißen, dass es
 * schon knapp ist.
 */
function gb(int $mb, int $stellen, bool $abrunden = false): string
{
    $faktor = 10 ** $stellen;
    $wert = $abrunden ? floor($mb / 1000 * $faktor) / $faktor : $mb / 1000;
    return komma((float) $wert, $stellen) . ' GB';
}

function dauer(int $sekunden): string
{
    $minuten = (int) round($sekunden / 60);
    if ($minuten < 120) {
        return max(1, $minuten) . ' Min.';
    }
    $stunden = intdiv($minuten, 60);
    if ($stunden < 48) {
        return $stunden . ' Std.' . ($minuten % 60 > 0 ? ' ' . $minuten % 60 . ' Min.' : '');
    }
    return intdiv($stunden, 24) . ' Tage';
}

// ---------------------------------------------------------------------------------------------------------------
// Deuten

/**
 * Die Dienste am Pi, deren Zustand der Melder schickt, in der Reihenfolge der Einträge.
 *
 * @return list<string>
 */
function dienst_namen(): array
{
    $namen = [];
    foreach (DIENSTE as $eintrag => $_) {
        foreach (array_keys(TEILE[$eintrag] ?? [$eintrag => '']) as $name) {
            $namen[] = $name;
        }
    }
    return $namen;
}

/**
 * Die Einträge unter „Dienste“ in fester Reihenfolge, je mit dem Zustand aus systemd. Besteht einer aus mehreren Diensten (TEILE), zählt
 * der schlechteste: „failed“ vor allem anderen, sonst der erste, der nicht läuft; `stehen` nennt dann, was davon nicht läuft. Fehlt ein
 * Teil in der Meldung (Melder bis Fassung 1.4), fehlt der Eintrag.
 *
 * @param array<string, string> $dienste
 * @return array<string, array{zustand: string, stehen: list<string>}>
 */
function eintraege(array $dienste): array
{
    $liste = [];
    foreach (DIENSTE as $eintrag => $_) {
        $teile = TEILE[$eintrag] ?? [$eintrag => DIENSTE[$eintrag]];
        $zustaende = array_intersect_key($dienste, $teile);
        if (count($zustaende) < count($teile)) {
            continue;
        }
        $stehen = array_filter($zustaende, function (string $zustand): bool {
            return !in_array($zustand, ['active', 'reloading'], true);
        });
        $zustand = $stehen === [] ? reset($zustaende) : (in_array('failed', $stehen, true) ? 'failed' : reset($stehen));
        $liste[$eintrag] = ['zustand' => $zustand, 'stehen' => array_values(array_intersect_key($teile, $stehen))];
    }
    return $liste;
}

/**
 * Was bei einem Eintrag nicht läuft: bei einem aus mehreren Diensten der Teil, wenn es nur einer ist („Upload ins Netz läuft nicht“).
 *
 * @param list<string> $stehen
 */
function steht(string $eintrag, array $stehen): string
{
    return (count(TEILE[$eintrag] ?? []) > 1 && count($stehen) === 1 ? $stehen[0] . ' ' : '') . 'läuft nicht';
}

/**
 * Nimmt nur bekannte Felder in der erwarteten Form; alles andere fällt weg.
 *
 * @param array<mixed> $roh
 * @return array<string, mixed>
 */
function werte_saeubern(array $roh): array
{
    $werte = [];
    foreach (['laeuft', 'last', 'kerne', 'temperatur', 'temperatur_dauer', 'drossel', 'ram_gesamt', 'ram_frei', 'sd_gesamt',
        'sd_frei', 'platte_gesamt', 'platte_frei', 'fehler_sd', 'fehler_platte', 'aussetzer_platte', 'fehler_speicher', 'netz_alter',
        'netz_dauer', 'stoerungen', 'stoerung_alter', 'ausgefallen'] as $name) {
        if (isset($roh[$name]) && (is_int($roh[$name]) || is_float($roh[$name])) && is_finite((float) $roh[$name])) {
            $werte[$name] = $roh[$name];
        }
    }
    // Seit Fassung 1.4: woran die Seite einen Start erkennt und wie lange der Pi davor aus war.
    if (isset($roh['start']) && is_string($roh['start']) && preg_match('/^[0-9a-f]{8}$/D', $roh['start']) === 1) {
        $werte['start'] = $roh['start'];
    }
    if (isset($roh['aus_dauer']) && is_int($roh['aus_dauer']) && $roh['aus_dauer'] >= 0 && $roh['aus_dauer'] <= JAHR) {
        $werte['aus_dauer'] = $roh['aus_dauer'];
    }
    foreach (['sauber', 'sd_schreibbar'] as $name) {
        if (isset($roh[$name]) && is_bool($roh[$name])) {
            $werte[$name] = $roh[$name];
        }
    }
    if (isset($roh['netz']) && in_array($roh['netz'], ['kabel', 'heim', 'notweg', 'ausweich', 'fehlt'], true)) {
        $werte['netz'] = $roh['netz'];
    }
    if (isset($roh['stoerungen_tag']) && is_array($roh['stoerungen_tag'])) {
        $werte['stoerungen_tag'] = array_slice(array_values(array_filter($roh['stoerungen_tag'], function ($s): bool {
            return is_array($s) && array_keys($s) === [0, 1] && is_int($s[0]) && is_int($s[1]) && $s[0] >= $s[1] && $s[1] >= 0 && $s[0] <= 2 * TAG;
        })), -100);
    }
    $werte['dienste'] = [];
    foreach (dienst_namen() as $dienst) {
        $zustand = $roh['dienste'][$dienst] ?? null;
        if (is_string($zustand) && preg_match('/^[a-z-]{1,20}$/', $zustand) === 1) {
            $werte['dienste'][$dienst] = $zustand;
        }
    }
    $sicherungen = sicherungen_saeubern($roh['sicherungen'] ?? null);
    if ($sicherungen !== []) {
        $werte['sicherungen'] = $sicherungen;
    }
    return $werte;
}

/**
 * Die Sicherungen in fester Form: das Pi-Abbild (`abbild`), die Kontakte (`kontakte`), BackupDrive (`backupdrive`, die Kontakte in
 * OneDrive), die Websites (`websites`, einmal pro Woche als Archiv in BackupDrive), die Google-Kalender (`kalender`, einmal im Monat in
 * BackupDrive) und die USB-Platte, auf die die ersten beiden schreiben.
 * Zeiten kommen als Alter in Sekunden, wie alles vom Pi: Seine Uhr und die des Webspace müssen nicht übereinstimmen.
 *
 * @param mixed $roh
 * @return array<string, mixed>
 */
function sicherungen_saeubern($roh): array
{
    if (!is_array($roh)) {
        return [];
    }
    $zahl = function ($wert, int $hoechstens = 315360000): ?int {
        return is_int($wert) && $wert >= 0 && $wert <= $hoechstens ? $wert : null;
    };
    $wahl = function ($wert, array $erlaubt): ?string {
        return is_string($wert) && in_array($wert, $erlaubt, true) ? $wert : null;
    };
    $vorhanden = function (?array $teile): array {
        return array_filter($teile ?? [], function ($wert): bool {
            return $wert !== null;
        });
    };
    $s = [];
    if (is_array($roh['abbild'] ?? null)) {
        $a = $roh['abbild'];
        $s['abbild'] = $vorhanden([
            'uhr' => $wahl($a['uhr'] ?? null, ['an', 'aus']) ?? 'aus',
            'aktiv' => ($a['aktiv'] ?? false) === true,
            'ergebnis' => $wahl($a['ergebnis'] ?? null, ['ok', 'fehler', 'laeuft']) ?? 'keins',
            'grund' => $wahl($a['grund'] ?? null, array_keys(ABBILD_GRUENDE)),
            'gut_alter' => $zahl($a['gut_alter'] ?? null),
            'lauf_alter' => $zahl($a['lauf_alter'] ?? null),
            'dauer' => $zahl($a['dauer'] ?? null, 86400),
            'abbilder' => $zahl($a['abbilder'] ?? null, 2),
            'unruhig' => $zahl($a['unruhig'] ?? null, 1000000),
            'abstand' => $zahl($a['abstand'] ?? null, 365) ?: null,
            'uhr_in' => $zahl($a['uhr_in'] ?? null),
            'fehlgeschlagen_alter' => $zahl($a['fehlgeschlagen_alter'] ?? null),
            'schritt' => is_string($a['schritt'] ?? null) && preg_match(SCHRITT, $a['schritt']) === 1 ? $a['schritt'] : null,
        ]);
    }
    if (is_array($roh['kontakte'] ?? null)) {
        $k = $roh['kontakte'];
        $s['kontakte'] = $vorhanden([
            'uhr' => $wahl($k['uhr'] ?? null, ['an', 'aus']) ?? 'aus',
            'aktiv' => ($k['aktiv'] ?? false) === true,
            'ergebnis' => $wahl($k['ergebnis'] ?? null, ['ok', 'fehler']) ?? 'keins',
            'alter' => $zahl($k['alter'] ?? null),
            'karten' => $zahl($k['karten'] ?? null, 1000000),
            'kopie' => $wahl($k['kopie'] ?? null, ['ok', 'uebersprungen', 'fehler', 'keine']) ?? 'keine',
            'uhr_in' => $zahl($k['uhr_in'] ?? null),
            'fehlgeschlagen_alter' => $zahl($k['fehlgeschlagen_alter'] ?? null),
        ]);
    }
    // Seit Fassung 1.5: BackupDrive, täglich die Kontakte als vCard-Datei nach OneDrive.
    if (is_array($roh['backupdrive'] ?? null)) {
        $b = $roh['backupdrive'];
        $s['backupdrive'] = $vorhanden([
            'uhr' => $wahl($b['uhr'] ?? null, ['an', 'aus']) ?? 'aus',
            'aktiv' => ($b['aktiv'] ?? false) === true,
            'ergebnis' => $wahl($b['ergebnis'] ?? null, ['ok', 'fehler']) ?? 'keins',
            'schritt' => $wahl($b['schritt'] ?? null, ['bauen', 'websites', 'hochladen']),
            'lauf_alter' => $zahl($b['lauf_alter'] ?? null),
            'gut_alter' => $zahl($b['gut_alter'] ?? null),
            'karten' => $zahl($b['karten'] ?? null, 1000000),
            'staende' => $zahl($b['staende'] ?? null, 100000),
            'angemeldet' => is_bool($b['angemeldet'] ?? null) ? $b['angemeldet'] : null,
            'uhr_in' => $zahl($b['uhr_in'] ?? null),
        ]);
    }
    // Seit Fassung 1.6: die Websites bei lima-city. Vom Pi kommen nur Zahlen und das Ergebnis des letzten Versuchs, keine Namen.
    if (is_array($roh['websites'] ?? null)) {
        $x = $roh['websites'];
        $tage = $zahl($x['tage'] ?? null, 36500);
        $ergebnis = $wahl($x['ergebnis'] ?? null, ['vollstaendig', 'unvollstaendig', 'gescheitert']);
        $versuch = $zahl($x['versuch_alter'] ?? null);
        $s['websites'] = $vorhanden([
            'staende' => $zahl($x['staende'] ?? null, 1000) ?? 0,
            'tage' => $tage,
            'alter' => $tage === null ? null : $zahl($x['alter'] ?? null),
            'bytes' => $tage === null ? null : $zahl($x['bytes'] ?? null, 2000000000),
            'datenbanken' => $tage === null ? null : $zahl($x['datenbanken'] ?? null, 10000),
            'dateien' => $tage === null ? null : $zahl($x['dateien'] ?? null, 100000000),
            'ergebnis' => $versuch === null ? null : $ergebnis,
            'versuch_alter' => $ergebnis === null ? null : $versuch,
            'luecken' => $ergebnis === 'unvollstaendig' && $versuch !== null ? $zahl($x['luecken'] ?? null, 100000) : null,
        ]);
    }
    // Seit Fassung 1.7: die Google-Kalender. Vom Pi kommen nur Zahlen, Zeiten und das Ergebnis des letzten Versuchs, keine Namen.
    if (is_array($roh['kalender'] ?? null)) {
        $x = $roh['kalender'];
        $tage = $zahl($x['tage'] ?? null, 36500);
        $ergebnis = $wahl($x['ergebnis'] ?? null, ['vollstaendig', 'unvollstaendig', 'gescheitert']);
        $versuch = $zahl($x['versuch_alter'] ?? null);
        $s['kalender'] = $vorhanden([
            'uhr' => $wahl($x['uhr'] ?? null, ['an', 'aus']),
            'staende' => $zahl($x['staende'] ?? null, 1000) ?? 0,
            'tage' => $tage,
            'alter' => $tage === null ? null : $zahl($x['alter'] ?? null),
            'kalender' => $tage === null ? null : $zahl($x['kalender'] ?? null, 1000),
            'eintraege' => $tage === null ? null : $zahl($x['eintraege'] ?? null, 100000000),
            'ergebnis' => $versuch === null ? null : $ergebnis,
            'versuch_alter' => $ergebnis === null ? null : $versuch,
            'luecken' => $ergebnis === 'unvollstaendig' && $versuch !== null ? $zahl($x['luecken'] ?? null, 1000) : null,
        ]);
    }
    $platte = $wahl($roh['platte'] ?? null, ['da', 'steckt', 'fehlt']);
    if ($platte !== null && $s !== []) {
        $s['platte'] = $platte;
    }
    return $s;
}

/**
 * Wie es um das Pi-Abbild steht: „aktiv“ (läuft gerade), „fehler“, „abgebrochen“, „keins“ (noch kein gutes), „alt“ (überfällig) oder „gut“.
 * `$laeuft`: Sekunden seit dem Start des Pi. Eine Sicherung, die vor dem Start begann und nicht fertig wurde, ist abgebrochen.
 *
 * @param array<string, mixed> $a
 */
function abbild_lage(array $a, int $laeuft): string
{
    $lauf = $a['lauf_alter'] ?? null;
    if ($a['aktiv'] || ($a['ergebnis'] === 'laeuft' && $lauf !== null && $lauf <= LAUF_STILL && $lauf <= $laeuft)) {
        return 'aktiv';
    }
    // Scheitert der Dienst, bevor das Programm etwas eintragen kann, weiß es nur systemd.
    $fehlschlag = $a['fehlgeschlagen_alter'] ?? null;
    if ($a['ergebnis'] === 'fehler' || ($fehlschlag !== null && ($lauf === null || $fehlschlag < $lauf - FEHLSCHLAG_ABSTAND))) {
        return ($a['grund'] ?? '') === 'abgebrochen' ? 'abgebrochen' : 'fehler';
    }
    if ($a['ergebnis'] === 'laeuft') {
        return 'abgebrochen';
    }
    if (!isset($a['gut_alter'])) {
        return 'keins';
    }
    return $a['gut_alter'] > ($a['abstand'] ?? 7) * 86400 + ABBILD_SPIELRAUM ? 'alt' : 'gut';
}

/**
 * Wie es um die Sicherung der Kontakte steht: „aktiv“, „fehler“, „keins“, „alt“, „kopie“ (die Kopie auf die Platte ist gescheitert) oder „gut“.
 *
 * @param array<string, mixed> $k
 */
function kontakte_lage(array $k): string
{
    if ($k['aktiv']) {
        return 'aktiv';
    }
    $alter = $k['alter'] ?? null;
    $fehlschlag = $k['fehlgeschlagen_alter'] ?? null;
    if ($k['ergebnis'] === 'fehler' || ($fehlschlag !== null && ($alter === null || $fehlschlag < $alter - FEHLSCHLAG_ABSTAND))) {
        return 'fehler';
    }
    if ($alter === null || $k['ergebnis'] === 'keins') {
        return 'keins';
    }
    if ($alter > KONTAKTE_ALT) {
        return 'alt';
    }
    return $k['kopie'] === 'fehler' ? 'kopie' : 'gut';
}

/**
 * Wie es um BackupDrive steht: „aktiv“, „fehler“ (der letzte Lauf ist gescheitert; das bleibt, bis einer gelingt), „keins“ (kein guter
 * Lauf und kein Stand bekannt), „alt“ (seit 49 Stunden keiner) oder „gut“. Ob die Zeitschaltung an ist und die Anmeldung da, kommt dazu.
 *
 * @param array<string, mixed> $b
 */
function backupdrive_lage(array $b): string
{
    if ($b['aktiv']) {
        return 'aktiv';
    }
    if ($b['ergebnis'] === 'fehler') {
        return 'fehler';
    }
    if (!isset($b['gut_alter'])) {
        return 'keins';
    }
    return $b['gut_alter'] > BACKUPDRIVE_ALT ? 'alt' : 'gut';
}

/**
 * Wie es um die Websites steht: „keins“ (kein vollständiges Archiv), „alt“ (das neueste ist zehn Tage alt oder älter) oder „gut“. Ein
 * gescheiterter oder unvollständiger Versuch ändert daran nichts: Am nächsten Tag kommt der nächste.
 *
 * @param array<string, mixed> $x
 */
function websites_lage(array $x): string
{
    if (!isset($x['tage'])) {
        return 'keins';
    }
    return $x['tage'] >= WEBSITES_ALT ? 'alt' : 'gut';
}

/**
 * Wie es um die Google-Kalender steht: „keins“ (kein vollständiger Stand), „alt“ (der neueste ist 40 Tage alt oder älter) oder „gut“.
 * Ein gescheiterter oder unvollständiger Versuch ändert daran nichts, am nächsten Tag kommt der nächste (Florian, 24.12.2026).
 *
 * @param array<string, mixed> $x
 */
function kalender_lage(array $x): string
{
    if (!isset($x['tage'])) {
        return 'keins';
    }
    return $x['tage'] >= KALENDER_ALT ? 'alt' : 'gut';
}

/**
 * Was nicht stimmt, das Wichtigste zuerst; leer heißt: alles in Ordnung.
 * `id` bleibt gleich, solange es derselbe Hinweis ist, auch wenn sich eine Zahl im Text ändert.
 *
 * @param array<string, mixed> $w
 * @return list<array{id: string, text: string}>
 */
function deuten(array $w, int $jetzt): array
{
    $hinweise = [];
    $neu = function (string $id, string $text) use (&$hinweise): void {
        $hinweise[] = ['id' => $id, 'text' => $text];
    };
    $laeuft = isset($w['laeuft']) ? (int) $w['laeuft'] : PHP_INT_MAX;
    $angelaufen = $laeuft >= ANLAUF;
    $drossel = (int) ($w['drossel'] ?? 0);

    // Stabilität: SD-Karte und Strom gehen vor, daran hängt alles andere.
    if (($w['sd_schreibbar'] ?? true) === false) {
        $neu('sd-gesperrt', 'SD-Karte lässt sich nicht mehr beschreiben');
    } elseif (($w['fehler_sd'] ?? 0) > 0) {
        $neu('sd-fehler', 'SD-Karte meldet Fehler');
    }
    if (($drossel & 0x1) !== 0) {
        $neu('unterspannung', 'Unterspannung, Netzteil prüfen');
    } elseif (($drossel & 0x10000) !== 0) {
        $neu('unterspannung', 'Unterspannung aufgetreten, Netzteil prüfen');
    }

    // Internetstabilität: sagt der Wächter „internetstabilitaet“.
    $netz = $w['netz'] ?? null;
    if ($netz === 'fehlt' || ($w['netz_alter'] ?? 0) > 300) {
        if ($angelaufen) {
            $neu('waechter', 'Internet-Wächter läuft nicht');
        }
    } elseif ($netz === 'ausweich') {
        $neu('vodafone', 'Internet gestört, läuft über Vodafone');
    } elseif ($netz === 'notweg') {
        $neu('notweg', 'Kabel gestört, läuft über WLAN');
    } elseif (($w['stoerungen'] ?? 0) >= STOERUNGEN_VIELE) {
        $neu('netz-wackelt', 'Netz wackelt: ' . (int) $w['stoerungen'] . ' Störungen in 6 Stunden');
    }

    // Dienste. Steht von einem Eintrag aus mehreren nur einer, sagt die Zeile, welcher („Dateifach: Upload ins Netz läuft nicht“).
    $fehlen = [];
    foreach (eintraege($w['dienste'] ?? []) as $eintrag => $e) {
        if (!in_array($e['zustand'], ['active', 'reloading'], true) && ($angelaufen || $e['zustand'] === 'failed')) {
            $fehlen[$eintrag] = $e['stehen'];
        }
    }
    if (count($fehlen) === 1) {
        $eintrag = (string) key($fehlen);
        $stehen = current($fehlen);
        $text = steht($eintrag, $stehen);
        $teil = $text === 'läuft nicht' ? '' : (string) array_search($stehen[0], TEILE[$eintrag], true);
        $neu('dienst-' . $eintrag . ($teil === '' ? '' : '-' . $teil), DIENSTE[$eintrag] . ($teil === '' ? ' ' : ': ') . $text);
    } elseif (count($fehlen) > 1) {
        $neu('dienste-' . implode('-', array_keys($fehlen)), count($fehlen) . ' Dienste laufen nicht: ' . implode(', ', array_intersect_key(DIENSTE, $fehlen)));
    }
    $weitere = (int) ($w['ausgefallen'] ?? 0);
    if ($weitere > 0) {
        $neu('dienst-andere', $weitere === 1 ? 'Ein Hintergrunddienst ist ausgefallen' : $weitere . ' Hintergrunddienste sind ausgefallen');
    }
    if (($w['sauber'] ?? true) === false && $laeuft < NEUSTART_MELDEN) {
        $neu('absturz', 'Unerwarteter Neustart: ' . zeitpunkt($jetzt - $laeuft, $jetzt));
    }
    if (($w['fehler_platte'] ?? 0) > 0) {
        $neu('platte', 'USB-Platte meldet Fehler');
    }

    // Auslastung
    $heiss = $w['temperatur_dauer'] ?? null;
    if ($heiss !== null && $heiss >= HEISS) {
        $neu('heiss', 'Zu heiß: ' . komma((float) ($w['temperatur'] ?? $heiss)) . ' °C');
    }
    $last = isset($w['last'], $w['kerne']) && $w['kerne'] > 0 ? (float) $w['last'] / (float) $w['kerne'] : 0.0;
    if ($last >= LAST_VOLL) {
        $neu('last', 'Stark ausgelastet: ' . komma($last * 100) . ' %');
    }
    if (isset($w['ram_frei'], $w['ram_gesamt']) && $w['ram_gesamt'] > 0 && $w['ram_frei'] / $w['ram_gesamt'] < RAM_KNAPP) {
        $neu('ram', 'Arbeitsspeicher knapp: ' . komma((float) $w['ram_frei']) . ' MB frei');
    } elseif (($w['fehler_speicher'] ?? 0) > 0) {
        $neu('ram-voll', 'Speicher war voll, Programm beendet');
    }
    if (isset($w['sd_frei']) && $w['sd_frei'] < SD_KNAPP_MB) {
        $neu('sd-voll', 'SD-Karte fast voll: ' . gb((int) $w['sd_frei'], stellen((int) ($w['sd_gesamt'] ?? 0)), true) . ' frei');
    }
    if (isset($w['platte_frei']) && $w['platte_frei'] < PLATTE_KNAPP_MB) {
        $neu('platte-voll', 'USB-Platte fast voll: ' . gb((int) $w['platte_frei'], stellen((int) ($w['platte_gesamt'] ?? 0)), true) . ' frei');
    }

    // Sicherungen laufen nur ab und zu. Es zählt, ob sie gelingen und wie alt die letzte ist.
    $s = $w['sicherungen'] ?? [];
    $platte = $s['platte'] ?? 'da';
    if ($platte !== 'da' && $angelaufen) {
        $neu('platte-' . $platte, $platte === 'fehlt' ? 'Platte für Sicherungen fehlt' : 'Platte für Sicherungen nicht eingehängt');
    }
    if (isset($s['abbild'])) {
        $a = $s['abbild'];
        $lage = abbild_lage($a, $laeuft);
        $texte = ['fehler' => 'Sicherung des Pi gescheitert', 'abgebrochen' => 'Sicherung des Pi abgebrochen', 'keins' => 'Noch keine Sicherung des Pi'];
        if (isset($texte[$lage])) {
            $neu('abbild-' . $lage, $texte[$lage]);
        } elseif ($lage === 'alt') {
            $neu('abbild-alt', 'Letzte Sicherung des Pi vor ' . intdiv((int) $a['gut_alter'], 86400) . ' Tagen');
        }
        if ($a['uhr'] !== 'an') {
            $neu('abbild-uhr', 'Pi-Sicherung: Zeitschaltung aus');
        }
    }
    if (isset($s['kontakte'])) {
        $k = $s['kontakte'];
        $lage = kontakte_lage($k);
        $texte = ['fehler' => 'Sicherung der Kontakte gescheitert', 'keins' => 'Noch keine Sicherung der Kontakte', 'kopie' => 'Kopie der Kontakte gescheitert'];
        if (isset($texte[$lage])) {
            $neu('kontakte-' . $lage, $texte[$lage]);
        } elseif ($lage === 'alt') {
            $neu('kontakte-alt', 'Kontakte seit ' . intdiv((int) $k['alter'], 86400) . ' Tagen nicht gesichert');
        }
        if ($k['uhr'] !== 'an') {
            $neu('kontakte-uhr', 'Kontakte-Sicherung: Zeitschaltung aus');
        }
    }
    if (isset($s['backupdrive'])) {
        $b = $s['backupdrive'];
        $lage = backupdrive_lage($b);
        $texte = ['fehler' => 'BackupDrive gescheitert', 'keins' => 'BackupDrive: noch kein Stand'];
        if (isset($texte[$lage])) {
            $neu('backupdrive-' . $lage, $texte[$lage]);
        } elseif ($lage === 'alt') {
            $neu('backupdrive-alt', 'BackupDrive seit ' . intdiv((int) $b['gut_alter'], 86400) . ' Tagen ohne neuen Stand');
        }
        if ($b['uhr'] !== 'an') {
            $neu('backupdrive-uhr', 'BackupDrive: Zeitschaltung aus');
        }
        if (($b['angemeldet'] ?? true) === false) {
            $neu('backupdrive-anmeldung', 'BackupDrive: nicht mehr angemeldet');
        }
    }
    if (isset($s['websites'])) {
        $x = $s['websites'];
        $lage = websites_lage($x);
        if ($lage === 'keins') {
            $neu('websites-keins', 'Websites: noch kein vollständiges Archiv');
        } elseif ($lage === 'alt') {
            $neu('websites-alt', 'Websites seit ' . $x['tage'] . ' Tagen ohne neues Archiv');
        }
    }
    if (isset($s['kalender'])) {
        $x = $s['kalender'];
        $lage = kalender_lage($x);
        if ($lage === 'keins') {
            $neu('kalender-keins', 'Kalender: noch kein vollständiger Stand');
        } elseif ($lage === 'alt') {
            $neu('kalender-alt', 'Kalender seit ' . $x['tage'] . ' Tagen ohne neuen Stand');
        }
    }
    return $hinweise;
}

/** @param list<array{id: string, text: string}> $hinweise */
function zeile(array $hinweise): string
{
    if ($hinweise === []) {
        return 'Alles in Ordnung';
    }
    $weitere = count($hinweise) - 1;
    return $hinweise[0]['text'] . ($weitere > 0 ? ' (+' . $weitere . ')' : '');
}

// ---------------------------------------------------------------------------------------------------------------
// Stand und Verlauf

/**
 * Neuer Stand nach einer Meldung. Im Verlauf steht ein Eintrag, sobald sich Stufe oder Hinweise ändern;
 * war der Pi länger als GRENZE still, kommt der Ausfall nachträglich dazu.
 *
 * @param array<string, mixed>|null $alt
 * @param array<string, mixed> $werte
 * @param ?string $einblicke Fingerabdruck des Schlüssels für die Einblicke; `null`: nicht mitgeschickt, der bisherige gilt weiter
 * @return array<string, mixed>
 */
function aufnehmen(?array $alt, array $werte, int $jetzt, ?string $einblicke = null): array
{
    $hinweise = deuten($werte, $jetzt);
    $stufe = $hinweise === [] ? 'gruen' : 'orange';
    $kennung = $stufe . ':' . implode(',', array_column($hinweise, 'id'));
    $verlauf = $alt['verlauf'] ?? [];
    $still = $alt === null ? 0 : $jetzt - (int) $alt['empfangen'];
    $ausfall = $still > GRENZE;
    if ($ausfall) {
        $verlauf[] = ausfall_eintrag((int) $alt['empfangen']);
    }
    $wechsel = $alt === null || $ausfall || $alt['kennung'] !== $kennung;
    if ($wechsel) {
        $verlauf[] = ['zeit' => $jetzt, 'stufe' => $stufe, 'text' => zeile($hinweise), 'alle' => array_column($hinweise, 'text')];
    }
    return [
        'empfangen' => $jetzt,
        'stufe' => $stufe,
        'kennung' => $kennung,
        'text' => zeile($hinweise),
        'alle' => array_column($hinweise, 'text'),
        'seit' => $wechsel ? $jetzt : (int) $alt['seit'],
        'verlauf' => array_slice($verlauf, -VERLAUF_LAENGE),
        'tag' => tag_fortschreiben($alt, $werte, $jetzt),
        'werte' => $werte,
        'einblicke' => $einblicke ?? $alt['einblicke'] ?? null,
    ];
}

/** @return array<string, mixed> */
function ausfall_eintrag(int $zuletzt): array
{
    // `ab`: Der Ausfall begann nach der letzten Meldung, rot wurde es erst GRENZE später.
    return ['zeit' => $zuletzt + GRENZE, 'ab' => $zuletzt, 'stufe' => 'rot', 'text' => 'Nicht erreichbar seit ' . zeitpunkt($zuletzt), 'alle' => []];
}

/** Wo der Tagesverlauf links anfängt: 144 Fächer, das letzte läuft gerade. */
function tag_beginn(int $jetzt): int
{
    return (intdiv($jetzt, FACH) + 1) * FACH - TAG;
}

/**
 * Der Weg ins Internet, wie ihn der Wächter sieht: „kabel“, „heim“ (WLAN, so gewollt), „notweg“ (WLAN statt Kabel), „ausweich“ (Vodafone)
 * oder „unbekannt“.
 *
 * @param array<string, mixed> $w
 */
function weg(array $w): string
{
    $netz = $w['netz'] ?? 'fehlt';
    return $netz === 'fehlt' || ($w['netz_alter'] ?? 0) > 300 ? 'unbekannt' : $netz;
}

/**
 * Schreibt den Tagesverlauf für die Einblicke fort: je Fach die höchste Temperatur, der Weg ins Internet mit jedem Wechsel (er gilt
 * bis zum nächsten; „still“ heißt: keine Meldung), Beginn und Ende jeder Störung und die Neustarts.
 *
 * @param array<string, mixed>|null $alt
 * @param array<string, mixed> $werte
 * @return array<string, mixed> mit `seit`, `temperatur`, `wege`, `stoerungen`, `sicherungen` (siehe laeufe_fortschreiben) und
 *     `neustarts` (siehe neustarts_fortschreiben)
 */
function tag_fortschreiben(?array $alt, array $werte, int $jetzt): array
{
    $weg = weg($werte);
    $tag = $alt['tag'] ?? ['seit' => $jetzt, 'temperatur' => [], 'wege' => wege_aus_verlauf($alt['verlauf'] ?? [], $weg), 'stoerungen' => []];
    $ab = tag_beginn($jetzt);

    if (isset($werte['temperatur'])) {
        $fach = intdiv($jetzt, FACH);
        $tag['temperatur'][$fach] = max($werte['temperatur'], $tag['temperatur'][$fach] ?? $werte['temperatur']);
    }
    $tag['temperatur'] = array_filter($tag['temperatur'], function (int $fach) use ($ab): bool {
        return $fach * FACH >= $ab;
    }, ARRAY_FILTER_USE_KEY);

    $zuletzt = $alt === null ? $jetzt : (int) $alt['empfangen'];
    $still = $jetzt - $zuletzt > GRENZE;
    // Der Pi meldet, woran man einen Start erkennt. Ändert es sich, war dazwischen ein Neustart.
    $start = $werte['start'] ?? null;
    $vorher = $alt['werte']['start'] ?? null;
    $an = $start !== null && $vorher !== null && $start !== $vorher && isset($werte['laeuft']) ? $jetzt - (int) $werte['laeuft'] : null;
    $tag['neustarts'] = neustarts_fortschreiben($tag['neustarts'] ?? [], $werte, $jetzt, $an === null ? null : $zuletzt, $ab);
    if ($still) {
        $tag['wege'][] = [$zuletzt, 'still'];
    }
    if ($tag['wege'] === [] || end($tag['wege'])[1] !== $weg || ($an !== null && $weg !== 'unbekannt')) {
        // Die Meldungen kommen alle 2 Minuten, der Wächter weiß es genauer: seit wann der neue Weg läuft. Nach einem Neustart steht
        // der Weg auch dann noch einmal da, wenn es derselbe ist: Ab da weiß der Wächter ihn wieder.
        $beginn = $jetzt - (int) ($werte['netz_dauer'] ?? 0);
        if ($an !== null) {
            $tag['wege'][] = [$jetzt - $an <= GRENZE && $weg !== 'unbekannt' ? max($an, $beginn) : $jetzt, $weg];
        } else {
            $tag['wege'][] = [!$still && $beginn > $zuletzt ? $beginn : $jetzt, $weg];
        }
    }
    while (count($tag['wege']) > 1 && $tag['wege'][1][0] <= $ab) {
        array_shift($tag['wege']);
    }

    foreach ($werte['stoerungen_tag'] ?? [] as [$vor, $bis]) {
        $neu = [$jetzt - $vor, $jetzt - $bis];
        foreach ($tag['stoerungen'] as $i => $alt) {
            // Jede Störung kommt einen Tag lang mit jeder Meldung wieder. Dauert sie an, wächst sie; in der kurzen Liste des
            // Wächters kann ihr Anfang schon fehlen.
            if ($neu[0] < $alt[1] + STOERUNG_ABSTAND && $neu[1] > $alt[0] - STOERUNG_ABSTAND) {
                $tag['stoerungen'][$i] = [min($alt[0], $neu[0]), max($alt[1], $neu[1])];
                continue 2;
            }
        }
        $tag['stoerungen'][] = $neu;
    }
    $tag['stoerungen'] = array_values(array_filter($tag['stoerungen'], function (array $s) use ($ab): bool {
        return $s[1] >= $ab;
    }));
    $tag['sicherungen'] = laeufe_fortschreiben($tag['sicherungen'] ?? [], $werte, $jetzt, $zuletzt, $ab);
    return $tag;
}

/**
 * Die Neustarts für den Tagesverlauf, je [Start, Sekunden aus, sauber, letzte Meldung davor, Kennung des Starts]. Wann der Pi
 * startete, sagt seine Laufzeit; die Meldung, die am schnellsten ankam, verrät es am genauesten. Wie lange er davor aus war, weiß er
 * nur, wenn er sauber heruntergefahren wurde, und erst, wenn seine Uhr wieder gestellt ist: Das kann ein paar Meldungen später kommen.
 *
 * @param list<array{0: int, 1: ?int, 2: ?bool, 3: int, 4: string}> $liste
 * @param array<string, mixed> $werte
 * @param ?int $zuletzt die letzte Meldung vor diesem Start, wenn diese Meldung die erste danach ist; sonst `null`
 * @return list<array{0: int, 1: ?int, 2: ?bool, 3: int, 4: string}>
 */
function neustarts_fortschreiben(array $liste, array $werte, int $jetzt, ?int $zuletzt, int $ab): array
{
    $start = $werte['start'] ?? null;
    if ($start !== null && isset($werte['laeuft'])) {
        $an = $jetzt - (int) $werte['laeuft'];
        if ($zuletzt !== null) {
            $liste[] = [$an, null, $werte['sauber'] ?? null, $zuletzt, $start];
        }
        // Auch der neue Eintrag: nie vor der letzten Meldung davor (die kann lange unterwegs gewesen sein).
        foreach ($liste as $i => [$frueher, $aus, $sauber, $vorher, $kennung]) {
            if ($kennung === $start) {
                $sauber = $werte['sauber'] ?? $sauber;
                $liste[$i] = [max(min($frueher, $an), $vorher + 1), $aus ?? ($sauber === true ? $werte['aus_dauer'] ?? null : null), $sauber, $vorher, $kennung];
            }
        }
    }
    return array_slice(array_values(array_filter($liste, function (array $n) use ($ab): bool {
        return $n[0] + ANLAUF >= $ab;
    })), -20);
}

/**
 * Die Läufe des Pi-Abbilds für den Tagesverlauf: [Beginn, Ende, Ergebnis], Ende `null`, solange er läuft.
 * Gemeldet wird alle 2 Minuten, das Programm weiß es auf die Sekunde: Beginn und Ende kommen aus seinem Zustand.
 *
 * @param list<array{0: int, 1: ?int, 2: string}> $liste
 * @param array<string, mixed> $werte
 * @return list<array{0: int, 1: ?int, 2: string}>
 */
function laeufe_fortschreiben(array $liste, array $werte, int $jetzt, int $zuletzt, int $ab): array
{
    $a = $werte['sicherungen']['abbild'] ?? null;
    $lauf = null;
    if ($a !== null && isset($a['lauf_alter'])) {
        if (in_array($a['ergebnis'], ['ok', 'fehler'], true) && isset($a['dauer'])) {
            $ende = $jetzt - $a['lauf_alter'];
            $lauf = [$ende - $a['dauer'], $ende, $a['ergebnis']];
        } elseif ($a['ergebnis'] === 'laeuft' && ($a['aktiv'] || $a['lauf_alter'] <= LAUF_STILL)) {
            $lauf = [$jetzt - $a['lauf_alter'], null, 'laeuft'];
        }
    }
    $neu = $lauf !== null;
    foreach ($liste as $i => $l) {
        if ($lauf !== null && abs($l[0] - $lauf[0]) <= 120) {
            $liste[$i] = $lauf;
            $neu = false;
        } elseif ($l[1] === null) {
            // Er läuft nicht mehr und hat kein Ende eingetragen (Strom weg, hart beendet): bis zur letzten Meldung, die ihn noch sah.
            $liste[$i] = [$l[0], max($l[0], $zuletzt), 'abgebrochen'];
        }
    }
    if ($neu && ($lauf[1] ?? $jetzt) >= $ab) {
        $liste[] = $lauf;
    }
    $liste = array_values(array_filter($liste, function (array $l) use ($ab): bool {
        return $l[1] === null || $l[1] >= $ab;
    }));
    usort($liste, function (array $x, array $y): int {
        return $x[0] <=> $y[0];
    });
    return array_slice($liste, -20);
}

/**
 * Bis Fassung 1.1 gab es keinen Tagesverlauf. Den Weg ins Internet kennt aber auch der Verlauf der Zeile: Damit ist er gleich da.
 *
 * @param list<array<string, mixed>> $verlauf
 * @return list<array{0: int, 1: string}>
 */
function wege_aus_verlauf(array $verlauf, string $jetziger): array
{
    $anders = ['Kabel gestört, läuft über WLAN' => 'notweg', 'Internet gestört, läuft über Vodafone' => 'ausweich', 'Internet-Wächter läuft nicht' => 'unbekannt'];
    $wege = [];
    foreach ($verlauf as $e) {
        $weg = $jetziger === 'heim' ? 'heim' : 'kabel';
        foreach (array_intersect_key($anders, array_flip($e['alle'])) as $gemeldet) {
            $weg = $gemeldet;
        }
        $weg = $e['stufe'] === 'rot' ? 'still' : $weg;
        if ($wege === [] || end($wege)[1] !== $weg) {
            $wege[] = [(int) ($e['ab'] ?? $e['zeit']), $weg];
        }
    }
    return $wege;
}

/**
 * Der Status in diesem Moment: die letzte Meldung oder Rot, wenn sie zu alt ist.
 *
 * @param array<string, mixed>|null $stand
 * @return array{stufe: string, text: string, alle: list<string>, seit: ?int, stand: ?int}
 */
function status_jetzt(?array $stand, int $jetzt): array
{
    if ($stand === null) {
        return ['stufe' => 'rot', 'text' => 'Noch keine Meldung vom Pi', 'alle' => [], 'seit' => null, 'stand' => null];
    }
    $zuletzt = (int) $stand['empfangen'];
    if ($jetzt - $zuletzt > GRENZE) {
        return ['stufe' => 'rot', 'text' => 'Nicht erreichbar seit ' . zeitpunkt($zuletzt, $jetzt), 'alle' => [], 'seit' => $zuletzt, 'stand' => $zuletzt];
    }
    return ['stufe' => $stand['stufe'], 'text' => $stand['text'], 'alle' => $stand['alle'], 'seit' => (int) $stand['seit'], 'stand' => $zuletzt];
}

/** @return array<string, mixed>|null */
function stand_lesen(): ?array
{
    $text = @file_get_contents(daten_ordner() . '/stand.json');
    $stand = is_string($text) ? json_decode($text, true) : null;
    return is_array($stand) && isset($stand['empfangen'], $stand['stufe'], $stand['verlauf']) ? $stand : null;
}

/**
 * Nimmt eine Meldung auf und speichert sie (gesperrt und in einem Zug ersetzt, damit nie eine halbe Datei zu lesen ist).
 *
 * @param array<string, mixed> $werte
 * @return array<string, mixed>
 */
function meldung_speichern(array $werte, int $jetzt, ?string $einblicke = null): array
{
    $ordner = daten_ordner();
    $sperre = @fopen($ordner . '/sperre', 'c');
    if ($sperre === false || !flock($sperre, LOCK_EX)) {
        throw new RuntimeException('Der Ordner daten/ ist nicht beschreibbar.');
    }
    try {
        $stand = aufnehmen(stand_lesen(), $werte, $jetzt, $einblicke);
        $text = json_encode($stand, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $neu = $ordner . '/stand.neu';
        if (@file_put_contents($neu, $text) !== strlen($text) || !@rename($neu, $ordner . '/stand.json')) {
            throw new RuntimeException('Der Stand ließ sich nicht speichern.');
        }
        return $stand;
    } finally {
        flock($sperre, LOCK_UN);
        fclose($sperre);
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Ausgaben

/** Adresse dieser Seite, mit Schrägstrich am Ende. */
function seiten_adresse(): string
{
    $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
    if (preg_match('/^[a-z0-9.-]+(:\d+)?$/i', $host) !== 1) {
        $host = 'status.pi.e-ip.eu';
    }
    $sicher = ($_SERVER['HTTPS'] ?? '') !== '' && strtolower((string) $_SERVER['HTTPS']) !== 'off';
    $lokal = preg_match('/^(127\.0\.0\.1|localhost)(:|$)/', $host) === 1;
    $pfad = rtrim(str_replace('\\', '/', dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/'))), '/');
    return ($sicher || !$lokal ? 'https://' : 'http://') . $host . $pfad . '/';
}

/**
 * @param array<string, mixed>|null $stand
 * @return array<string, mixed>
 */
function als_json(?array $stand, int $jetzt): array
{
    $s = status_jetzt($stand, $jetzt);
    return [
        'name' => PI_NAME,
        'stufe' => $s['stufe'],
        'text' => $s['text'],
        'alle' => $s['alle'],
        'seit' => $s['seit'] === null ? null : date(DATE_ATOM, $s['seit']),
        'stand' => $s['stand'] === null ? null : date(DATE_ATOM, $s['stand']),
        'fassung' => FASSUNG,
    ];
}

function x(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE, 'UTF-8');
}

/**
 * RSS 2.0: ein Eintrag je Änderung, der neueste zuerst. Ein laufender Ausfall steht schon oben,
 * obwohl der Pi ihn nicht melden kann.
 *
 * @param array<string, mixed>|null $stand
 */
function als_feed(?array $stand, int $jetzt, string $adresse): string
{
    $verlauf = $stand['verlauf'] ?? [];
    if ($stand !== null && $jetzt - (int) $stand['empfangen'] > GRENZE) {
        $verlauf[] = ausfall_eintrag((int) $stand['empfangen']);
    }
    $eintraege = [];
    foreach ($verlauf as $i => $e) {
        $saetze = count($e['alle']) > 1 ? $e['alle'] : [$e['text']];
        if ($i > 0) {
            $vorher = $verlauf[$i - 1];
            $saetze[] = 'Vorher ' . dauer((int) $e['zeit'] - (int) ($vorher['ab'] ?? $vorher['zeit'])) . ': ' . $vorher['text'];
        }
        $eintraege[] = '<item><title>' . x(PUNKT[$e['stufe']] . ' ' . PI_NAME . ': ' . $e['text']) . '</title>'
            . '<link>' . x($adresse) . '</link>'
            . '<guid isPermaLink="false">' . x(PI_NAME . '-' . $e['stufe'] . '-' . $e['zeit']) . '</guid>'
            . '<pubDate>' . date(DATE_RSS, (int) $e['zeit']) . '</pubDate>'
            . '<description>' . x(implode('. ', $saetze) . '.') . '</description></item>';
    }
    $stand_zeit = $verlauf === [] ? $jetzt : (int) end($verlauf)['zeit'];
    return '<?xml version="1.0" encoding="UTF-8"?>' . "\n"
        . '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
        . '<title>' . x(PI_NAME . ': Status') . '</title>'
        . '<link>' . x($adresse) . '</link>'
        . '<atom:link href="' . x($adresse . '?feed') . '" rel="self" type="application/rss+xml"/>'
        . '<description>' . x('Wie es dem Raspberry Pi geht: ein Eintrag, sobald sich der Status ändert.') . '</description>'
        . '<language>de-de</language>'
        . '<lastBuildDate>' . date(DATE_RSS, $stand_zeit) . '</lastBuildDate>'
        . '<ttl>5</ttl>' . "\n"
        . implode("\n", array_reverse($eintraege)) . "\n"
        . '</channel></rss>' . "\n";
}
