<?php
// Prüft Deutung, Verlauf, Einblicke und Ausgaben der Statusseite: php status/test/kern.test.php
declare(strict_types=1);
$ordner = sys_get_temp_dir() . '/status-test-' . getmypid();
mkdir($ordner);
putenv('STATUS_DATEN=' . $ordner);
require __DIR__ . '/../web/kern.php';
require __DIR__ . '/../web/einblicke.php';

$zahl = 0;
$fehler = 0;
function gleich($ist, $soll, string $was): void
{
    global $zahl, $fehler;
    $zahl++;
    if ($ist === $soll) return;
    $fehler++;
    echo "FEHLER  $was\n  soll: ", json_encode($soll, JSON_UNESCAPED_UNICODE), "\n  ist:  ", json_encode($ist, JSON_UNESCAPED_UNICODE), "\n";
}

$jetzt = strtotime('2026-12-19 17:25:00');
// So sah der Pi am 19.12.2026 nachmittags aus.
$gut = ['format' => 1, 'laeuft' => 3700, 'sauber' => true, 'last' => 0.35, 'kerne' => 4, 'temperatur' => 52.1, 'temperatur_dauer' => 51.1,
    'drossel' => 0, 'ram_gesamt' => 7818, 'ram_frei' => 6100, 'sd_gesamt' => 29000, 'sd_frei' => 14600, 'sd_schreibbar' => true,
    'fehler_sd' => 0, 'fehler_platte' => 0, 'fehler_speicher' => 0, 'netz' => 'kabel', 'netz_alter' => 8, 'netz_dauer' => 3000, 'stoerungen' => 0,
    'dienste' => array_fill_keys(array_keys(DIENSTE), 'active'), 'ausgefallen' => 0];
$mit = function (array $anders) use ($gut): array { return werte_saeubern(array_replace_recursive($gut, $anders)); };
// Die Sicherungen, wenn alles gut ist: das Pi-Abbild von gestern (40 Minuten), die Kontakte von heute Mittag.
$sg = ['abbild' => ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'ok', 'abbilder' => 1, 'gut_alter' => 86400, 'lauf_alter' => 84000, 'dauer' => 2400, 'abstand' => 7, 'uhr_in' => 69300],
    'kontakte' => ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'ok', 'kopie' => 'ok', 'alter' => 18000, 'karten' => 870, 'uhr_in' => 68700], 'platte' => 'da'];
$sich = function (array $anders) use ($sg): array { return ['sicherungen' => array_replace_recursive($sg, $anders)]; };
$zeile = function (array $anders) use ($mit, $jetzt): string { return zeile(deuten($mit($anders), $jetzt)); };

// --- Deuten -----------------------------------------------------------------------------------------------------
gleich($zeile([]), 'Alles in Ordnung', 'gesunder Pi');
$faelle = [
    [['temperatur' => 82.6, 'temperatur_dauer' => 80.0], 'Zu heiß: 83 °C'],
    [['temperatur' => 84.0, 'temperatur_dauer' => 76.0], 'Alles in Ordnung'],              // nur eine Spitze
    [['last' => 5.2], 'Stark ausgelastet: 130 %'],
    [['last' => 3.9], 'Alles in Ordnung'],
    [['ram_frei' => 410], 'Arbeitsspeicher knapp: 410 MB frei'],
    [['sd_frei' => 1240], 'SD-Karte fast voll: 1,2 GB frei'],
    [['sd_schreibbar' => false, 'fehler_sd' => 4], 'SD-Karte lässt sich nicht mehr beschreiben'],
    [['fehler_sd' => 1], 'SD-Karte meldet Fehler'],
    [['fehler_platte' => 2], 'USB-Platte meldet Fehler'],
    [['fehler_speicher' => 1], 'Speicher war voll, Programm beendet'],
    [['drossel' => 0x50005], 'Unterspannung, Netzteil prüfen'],
    [['drossel' => 0x50000], 'Unterspannung aufgetreten, Netzteil prüfen'],
    [['drossel' => 0x80000], 'Alles in Ordnung'],                                          // Temperaturgrenze seit dem Start: harmlos
    [['netz' => 'notweg'], 'Kabel gestört, läuft über WLAN'],
    [['netz' => 'ausweich'], 'Internet gestört, läuft über Vodafone'],
    [['netz' => 'fehlt'], 'Internet-Wächter läuft nicht'],
    [['netz_alter' => 900], 'Internet-Wächter läuft nicht'],
    [['netz' => 'fehlt', 'laeuft' => 60], 'Alles in Ordnung'],                             // gleich nach dem Start
    [['netz_alter' => 900, 'laeuft' => 60, 'stoerungen' => 4], 'Alles in Ordnung'],        // der Wächter startet noch, sein alter Stand zählt nicht
    [['stoerungen' => 2], 'Alles in Ordnung'],
    [['stoerungen' => 3], 'Netz wackelt: 3 Störungen in 6 Stunden'],
    [['dienste' => ['heypi' => 'failed']], 'HeyPi läuft nicht'],
    [['dienste' => ['cups' => 'inactive', 'heypi' => 'activating']], '2 Dienste laufen nicht: HeyPi, Druckserver'],
    [['dienste' => ['music-assistant' => 'activating'], 'laeuft' => 120], 'Alles in Ordnung'],
    [['dienste' => ['music-assistant' => 'failed'], 'laeuft' => 120], 'Music Assistant läuft nicht'],
    [['ausgefallen' => 1], 'Ein Hintergrunddienst ist ausgefallen'],
    [['ausgefallen' => 3], '3 Hintergrunddienste sind ausgefallen'],
    [['sauber' => false], 'Unerwarteter Neustart: 16:23 Uhr'],
    [['sauber' => false, 'laeuft' => 43100], 'Unerwarteter Neustart: 05:26 Uhr'],
    [['sauber' => false, 'laeuft' => 43300], 'Alles in Ordnung'],                          // nach 12 Stunden vergessen
    [['netz' => 'notweg', 'dienste' => ['cups' => 'failed'], 'last' => 9], 'Kabel gestört, läuft über WLAN (+2)'],
];
// Sicherungen: Es zählt, ob sie gelingen und wie alt die letzte ist; dass sie gerade nicht laufen, ist normal.
$faelle = array_merge($faelle, [
    [$sich([]), 'Alles in Ordnung'],
    [$sich(['abbild' => ['aktiv' => true, 'ergebnis' => 'laeuft', 'lauf_alter' => 1500, 'schritt' => 'Schritt 2 von 5: System kopieren: 8,1 GB von etwa 15,1 GB']]), 'Alles in Ordnung'],
    [$sich(['abbild' => ['gut_alter' => 9 * 86400]]), 'Alles in Ordnung'],                                       // 7 Tage und 2 Tage Spielraum
    [$sich(['abbild' => ['gut_alter' => 9 * 86400 + 1]]), 'Letzte Sicherung des Pi vor 9 Tagen'],
    [$sich(['abbild' => ['gut_alter' => 12 * 86400, 'abstand' => 14]]), 'Alles in Ordnung'],
    [$sich(['abbild' => ['ergebnis' => 'fehler', 'grund' => 'platte', 'lauf_alter' => 600, 'dauer' => 4]]), 'Sicherung des Pi gescheitert'],
    [$sich(['abbild' => ['ergebnis' => 'fehler', 'grund' => 'abgebrochen', 'lauf_alter' => 600]]), 'Sicherung des Pi abgebrochen'],
    [$sich(['abbild' => ['ergebnis' => 'laeuft', 'lauf_alter' => 300, 'gut_alter' => null]]), 'Alles in Ordnung'],      // startet gerade
    [$sich(['abbild' => ['ergebnis' => 'laeuft', 'lauf_alter' => 900]]), 'Sicherung des Pi abgebrochen'],
    [$sich(['abbild' => ['ergebnis' => 'laeuft', 'lauf_alter' => 300]]) + ['laeuft' => 200], 'Sicherung des Pi abgebrochen'],  // begann vor dem Neustart
    [$sich(['abbild' => ['ergebnis' => 'keins', 'gut_alter' => null, 'lauf_alter' => null, 'dauer' => null, 'abbilder' => 0]]), 'Noch keine Sicherung des Pi'],
    [$sich(['abbild' => ['uhr' => 'aus']]), 'Pi-Sicherung: Zeitschaltung aus'],
    [$sich(['abbild' => ['fehlgeschlagen_alter' => 3600]]), 'Sicherung des Pi gescheitert'],          // das Programm kam nicht mehr dazu, etwas einzutragen
    [$sich(['abbild' => ['fehlgeschlagen_alter' => 83900]]), 'Alles in Ordnung'],                     // gehört zum letzten Eintrag
    [$sich(['abbild' => ['fehlgeschlagen_alter' => 90000]]), 'Alles in Ordnung'],                     // älter, danach lief es gut
    [$sich(['kontakte' => ['alter' => 2 * 86400 + 3601]]), 'Kontakte seit 2 Tagen nicht gesichert'],
    [$sich(['kontakte' => ['alter' => 2 * 86400]]), 'Alles in Ordnung'],                              // ein Lauf darf ausfallen
    [$sich(['kontakte' => ['ergebnis' => 'fehler']]), 'Sicherung der Kontakte gescheitert'],
    [$sich(['kontakte' => ['kopie' => 'fehler', 'fehlgeschlagen_alter' => 17990]]), 'Kopie der Kontakte gescheitert'],  // dafür scheitert auch der Dienst
    [$sich(['kontakte' => ['fehlgeschlagen_alter' => 600]]), 'Sicherung der Kontakte gescheitert'],    // abgestürzt, bevor die Statusdatei neu war
    [$sich(['kontakte' => ['kopie' => 'uebersprungen']]), 'Alles in Ordnung'],                        // wird nachgeholt
    [$sich(['kontakte' => ['uhr' => 'aus']]), 'Kontakte-Sicherung: Zeitschaltung aus'],
    [$sich(['kontakte' => ['aktiv' => true, 'ergebnis' => 'fehler']]), 'Alles in Ordnung'],          // der nächste Versuch läuft gerade
    [$sich(['kontakte' => ['ergebnis' => 'keins', 'alter' => null]]), 'Noch keine Sicherung der Kontakte'],
    [$sich(['platte' => 'fehlt']), 'Platte für Sicherungen fehlt'],
    [$sich(['platte' => 'steckt']), 'Platte für Sicherungen nicht eingehängt'],
    [$sich(['platte' => 'fehlt']) + ['laeuft' => 120], 'Alles in Ordnung'],                         // gleich nach dem Start hängt sie noch nicht
    [['aussetzer_platte' => 3], 'Alles in Ordnung'],                                                  // beim Sichern zu erwarten
    [['aussetzer_platte' => 3, 'fehler_platte' => 1], 'USB-Platte meldet Fehler'],
    [$sich(['platte' => 'fehlt', 'abbild' => ['ergebnis' => 'fehler', 'grund' => 'platte', 'lauf_alter' => 300]]), 'Platte für Sicherungen fehlt (+1)'],
]);
foreach ($faelle as $i => [$anders, $soll]) gleich($zeile($anders), $soll, "Fall $i " . json_encode($anders));
gleich(zeile(deuten($mit(['sauber' => false, 'laeuft' => 7200]), strtotime('2026-12-20 01:00'))), 'Unerwarteter Neustart: gestern, 23:00 Uhr', 'Neustart gestern');

// Fehlt ein Wert (z. B. vcgencmd antwortet nicht), ist das kein Alarm; Unsinn fällt weg.
gleich(deuten(werte_saeubern(['format' => 1]), $jetzt), [], 'leere Meldung ist kein Alarm');
gleich(werte_saeubern(['last' => '9', 'kerne' => [], 'sauber' => 'nein', 'netz' => '<b>', 'temperatur' => INF,
    'dienste' => ['heypi' => "<script>", 'fremd' => 'failed', 'cups' => 'active']]), ['dienste' => ['cups' => 'active']], 'Unsinn fällt weg');
gleich(werte_saeubern(['dienste' => 'x']), ['dienste' => []], 'Dienste in falscher Form');
gleich(werte_saeubern(['sicherungen' => 'x']), ['dienste' => []], 'Sicherungen in falscher Form');
gleich(werte_saeubern(['sicherungen' => ['platte' => 'da']]), ['dienste' => []], 'eine Platte ohne Sicherung zählt nicht');
gleich(werte_saeubern(['sicherungen' => ['abbild' => ['uhr' => 'vielleicht', 'aktiv' => 'ja', 'ergebnis' => '<b>', 'grund' => 'Pfad /home/x', 'gut_alter' => -5,
    'lauf_alter' => '9', 'dauer' => 999999, 'abbilder' => 3, 'abstand' => 0, 'uhr_in' => 1.5, 'schritt' => 'Schritt 2 von 5: <script>', 'fremd' => 1],
    'kontakte' => ['karten' => 1.5, 'kopie' => 'ja', 'alter' => PHP_INT_MAX], 'platte' => 'irgendwo', 'noch' => []]])['sicherungen'],
    ['abbild' => ['uhr' => 'aus', 'aktiv' => false, 'ergebnis' => 'keins'], 'kontakte' => ['uhr' => 'aus', 'aktiv' => false, 'ergebnis' => 'keins', 'kopie' => 'keine']],
    'Unsinn bei den Sicherungen fällt weg');
$sortiert = function (array $a) use (&$sortiert): array { ksort($a); return array_map(function ($w) use ($sortiert) { return is_array($w) ? $sortiert($w) : $w; }, $a); };
gleich($sortiert(werte_saeubern(['sicherungen' => $sg])['sicherungen']), $sortiert($sg), 'was der Melder schickt, kommt durch');

// --- Stand und Verlauf -------------------------------------------------------------------------------------------
gleich(status_jetzt(null, $jetzt)['text'], 'Noch keine Meldung vom Pi', 'vor der ersten Meldung');
$s = aufnehmen(null, $mit([]), $jetzt);
gleich([$s['stufe'], count($s['verlauf'])], ['gruen', 1], 'erste Meldung');
$s = aufnehmen($s, $mit([]), $jetzt + 120);
gleich([$s['seit'], $s['empfangen'], count($s['verlauf'])], [$jetzt, $jetzt + 120, 1], 'gleicher Zustand: kein neuer Eintrag');
$s = aufnehmen($s, $mit(['stoerungen' => 3]), $jetzt + 240);
$s = aufnehmen($s, $mit(['stoerungen' => 5]), $jetzt + 360);
gleich([$s['stufe'], $s['text'], $s['seit'], count($s['verlauf'])], ['orange', 'Netz wackelt: 5 Störungen in 6 Stunden', $jetzt + 240, 2], 'nur die Zahl ändert sich: kein neuer Eintrag');
gleich(status_jetzt($s, $jetzt + 360 + GRENZE)['stufe'], 'orange', 'genau an der Grenze noch nicht rot');
$rot = status_jetzt($s, $jetzt + 360 + GRENZE + 1);
gleich([$rot['stufe'], $rot['text'], $rot['alle']], ['rot', 'Nicht erreichbar seit 17:31 Uhr', []], 'danach rot');
gleich(status_jetzt($s, $jetzt + 86400)['text'], 'Nicht erreichbar seit gestern, 17:31 Uhr', 'rot seit gestern');
gleich(status_jetzt($s, $jetzt + 5 * 86400)['text'], 'Nicht erreichbar seit 19.12.2026, 17:31 Uhr', 'rot seit Tagen');

// Rot im Feed, während der Pi weg ist, und derselbe Eintrag, nachdem er wieder da ist.
$ids = function (string $feed): array {
    $x = simplexml_load_string($feed);
    $liste = [];
    foreach ($x->channel->item as $e) $liste[] = (string) $e->guid;
    return $liste;
};
$waehrend = als_feed($s, $jetzt + 5000, 'https://status.pi.e-ip.eu/');
$t = aufnehmen($s, $mit([]), $jetzt + 9000);
$danach = als_feed($t, $jetzt + 9000, 'https://status.pi.e-ip.eu/');
gleich($ids($waehrend)[0], $ids($danach)[1], 'Ausfall behält seine Kennung im Feed');
gleich($ids($waehrend)[0], '1337-Pi-rot-' . ($jetzt + 360 + GRENZE), 'Ausfall steht ab dem Moment im Feed, in dem es rot wurde');
gleich(array_column($t['verlauf'], 'stufe'), ['gruen', 'orange', 'rot', 'gruen'], 'Ausfall steht nachträglich im Verlauf');
gleich(count(array_unique($ids($danach))), 4, 'Kennungen im Feed sind eindeutig');
$x = simplexml_load_string($danach);
gleich((string) $x->channel->item[0]->title, '🟢 1337-Pi: Alles in Ordnung', 'neuester Eintrag oben');
gleich((string) $x->channel->item[0]->description, 'Alles in Ordnung. Vorher 2 Std. 24 Min.: Nicht erreichbar seit 19.12.2026, 17:31 Uhr.', 'Beschreibung nennt das Vorher');
gleich((string) $x->channel->item[1]->title, '🔴 1337-Pi: Nicht erreichbar seit 19.12.2026, 17:31 Uhr', 'Ausfall im Feed mit Datum');
gleich((string) $x->channel->item[3]->pubDate, 'Sat, 19 Dec 2026 17:25:00 +0100', 'Zeit im Feed');
gleich(simplexml_load_string(als_feed(null, $jetzt, 'https://a/'))->channel->item->count(), 0, 'leerer Feed ist gültig');

// Der Verlauf wächst nicht endlos.
$v = null;
for ($i = 0; $i < 100; $i++) $v = aufnehmen($v, $mit(['netz' => $i % 2 ? 'notweg' : 'kabel']), $jetzt + $i * 120);
gleich(count($v['verlauf']), VERLAUF_LAENGE, 'Verlauf begrenzt');

// --- JSON für HeyPi ----------------------------------------------------------------------------------------------
gleich(als_json($s, $jetzt + 360), ['name' => '1337-Pi', 'stufe' => 'orange', 'text' => 'Netz wackelt: 5 Störungen in 6 Stunden',
    'alle' => ['Netz wackelt: 5 Störungen in 6 Stunden'], 'seit' => '2026-12-19T17:29:00+01:00', 'stand' => '2026-12-19T17:31:00+01:00', 'fassung' => FASSUNG], 'JSON');

// --- Einblicke ---------------------------------------------------------------------------------------------------
$schluessel = str_repeat('5a', 32);
$abdruck = hash('sha256', $schluessel);
gleich(zugang(null, ''), 'ohne', 'kein Schlüssel');
gleich(zugang($s, ''), 'ohne', 'kein Schlüssel, Stand ohne Fingerabdruck');
gleich(zugang($s, $schluessel), 'offen', 'der Pi hat noch keinen Fingerabdruck geschickt');
gleich(zugang(null, $schluessel), 'offen', 'noch keine Meldung');
$z = aufnehmen($s, $mit([]), $jetzt + 480, $abdruck);
gleich([zugang($z, $schluessel), zugang($z, $abdruck), zugang($z, ''), zugang($z, 'x')], ['ja', 'nein', 'ohne', 'nein'], 'nur der Schlüssel selbst öffnet, nicht sein Fingerabdruck');
$z = aufnehmen($z, $mit([]), $jetzt + 600);
gleich(zugang($z, $schluessel), 'ja', 'ohne neuen Fingerabdruck gilt der alte weiter (HeyPi antwortet gerade nicht)');
$z = aufnehmen($z, $mit([]), $jetzt + 720, hash('sha256', 'neu'));
gleich([zugang($z, $schluessel), zugang($z, 'neu')], ['nein', 'ja'], 'neuer Zugangsschlüssel in HeyPi: der alte Link gilt nicht mehr');
gleich(strpos(json_encode(als_json($z, $jetzt + 720)) . als_feed($z, $jetzt + 720, 'https://a/'), hash('sha256', 'neu')), false, 'der Fingerabdruck steht in keiner öffentlichen Ausgabe');

/** „Name: Wert (Zusatz)“, auffällige mit „!“ davor. */
$lesen = function (array $angaben): array {
    return array_map(function ($a) { return ($a['auffaellig'] ? '!' : '') . $a['name'] . ': ' . $a['wert'] . ($a['dazu'] === '' ? '' : ' (' . $a['dazu'] . ')'); }, $angaben);
};
$stand = function (array $anders = []) use ($mit, $jetzt): array { return aufnehmen(null, $mit($anders), $jetzt); };
$e = einblicke($stand(), $jetzt);
gleich($lesen($e['auslastung']), ['Temperatur: 52 °C (Grenze 80 °C)', 'Prozessor: 9 % (letzte 15 Minuten)', 'Arbeitsspeicher: 1,7 von 7,6 GB', 'SD-Karte: 14,4 von 29,0 GB'], 'Auslastung');
gleich(array_map(function ($a) { return round($a['anteil'], 2); }, $e['auslastung']), [0.65, 0.09, 0.22, 0.5], 'Balken');
gleich($lesen($e['internet']), ['Verbindung: Kabel (seit 16:35 Uhr)', 'Störungen: keine in 6 Stunden'], 'Internet');
gleich($lesen($e['stabilitaet']), ['Läuft seit: 16:23 Uhr (62 Min.)', 'Strom: in Ordnung', 'SD-Karte: keine Fehler (in 24 Stunden)', 'USB-Platte: keine Fehler (in 24 Stunden)'], 'Stabilität');
gleich(array_unique(array_column(dienste_liste($stand()), 'zustand')), ['gut'], 'alle Dienste laufen');
gleich($lesen(einblicke($stand(['netz' => 'notweg', 'netz_dauer' => 600, 'stoerungen' => 2, 'stoerung_alter' => 700]), $jetzt)['internet']),
    ['!Verbindung: WLAN, Kabel gestört (seit 17:15 Uhr)', 'Störungen: 2 in 6 Stunden (zuletzt 17:13 Uhr)'], 'Notweg');
gleich($lesen(einblicke($stand(['netz' => 'ausweich', 'stoerung_alter' => 90000]), $jetzt)['internet']),
    ['!Verbindung: Vodafone, Internet gestört (seit 16:35 Uhr)', 'Störungen: keine in 6 Stunden (zuletzt gestern, 16:25 Uhr)'], 'Ausweichnetz');
gleich($lesen(einblicke($stand(['netz_alter' => 900]), $jetzt)['internet'])[0], '!Verbindung: unbekannt (Wächter läuft nicht)', 'Wächter steht still');
$e = einblicke($stand(['temperatur' => 91.0, 'temperatur_dauer' => 88.0, 'last' => 6.0]), $jetzt);
gleich([array_column($e['auslastung'], 'anteil')[0], array_column($e['auslastung'], 'anteil')[1]], [1.0, 1.0], 'Balken enden an der Grenze');
gleich(array_filter(einblicke(aufnehmen(null, werte_saeubern(['format' => 1]), $jetzt), $jetzt)), [], 'was der Pi nicht meldet, fehlt');
gleich(dienste_liste($stand(['laeuft' => 120, 'dienste' => ['cups' => 'inactive', 'nginx' => 'failed']]))[3], ['name' => 'Druckserver', 'zustand' => 'startet', 'text' => 'startet'], 'gleich nach dem Start ist das kein Alarm');
gleich(array_column(dienste_liste($stand(['laeuft' => 120, 'dienste' => ['nginx' => 'failed']])), 'zustand')[4], 'fehlt', 'ausgefallen gilt auch dann');

// Sicherungen: wann zuletzt, wann als Nächstes, was gerade läuft.
$karte_s = function (array $anders, array $sonst = []) use ($stand, $jetzt, $lesen, $sich): array { return $lesen(einblicke($stand($sich($anders) + $sonst), $jetzt)['sicherungen']); };
gleich($karte_s([]), ['Pi-Abbild: gestern, 17:25 Uhr (Dauer 40 Min. · nächste am 25.12.)', 'Kontakte: 12:25 Uhr (870 Karten · auch auf der Platte)', 'USB-Platte: angeschlossen'], 'Sicherungen, alles gut');
$e = einblicke($stand($sich(['abbild' => ['aktiv' => true, 'ergebnis' => 'laeuft', 'lauf_alter' => 1500, 'gut_alter' => null, 'abbilder' => 0,
    'schritt' => 'Schritt 2 von 5: System kopieren: 8,1 GB von etwa 15,1 GB']])), $jetzt)['sicherungen'][0];
gleich([$lesen([$e])[0], round($e['anteil'], 2)], ['Pi-Abbild: läuft seit 17:00 Uhr (Schritt 2 von 5: System kopieren, 8,1 von 15,1 GB)', 0.54], 'die erste Sicherung läuft, mit Balken');
gleich($karte_s(['abbild' => ['aktiv' => true, 'ergebnis' => 'laeuft', 'lauf_alter' => 60, 'schritt' => 'Schritt 1 von 5: Abbilddatei anlegen (19,3 GB)']])[0],
    'Pi-Abbild: läuft seit 17:24 Uhr (Schritt 1 von 5: Abbilddatei anlegen (19,3 GB))', 'ohne Fortschritt kein Balken');
gleich($karte_s(['abbild' => ['ergebnis' => 'fehler', 'grund' => 'platte', 'lauf_alter' => 600, 'dauer' => 4, 'gut_alter' => 8 * 86400], 'platte' => 'fehlt']),
    ['!Pi-Abbild: gescheitert (17:15 Uhr: Platte nicht da, voll oder schreibgeschützt · letzte gute 11.12.2026, 17:25 Uhr · Näheres: pi-abbild stand)',
        'Kontakte: 12:25 Uhr (870 Karten · auch auf der Platte)', '!USB-Platte: nicht angeschlossen'], 'gescheitert, die Platte fehlt');
gleich($karte_s(['abbild' => ['ergebnis' => 'laeuft', 'lauf_alter' => 900]])[0],
    '!Pi-Abbild: abgebrochen (begonnen 17:10 Uhr, nicht fertig geworden · letzte gute gestern, 17:25 Uhr · Näheres: pi-abbild stand)', 'abgebrochen');
gleich($karte_s(['abbild' => ['fehlgeschlagen_alter' => 3600]])[0],
    '!Pi-Abbild: gescheitert (16:25 Uhr: Dienst gescheitert · letzte gute gestern, 17:25 Uhr · Näheres: pi-abbild stand)', 'nur systemd weiß davon');
gleich($karte_s(['abbild' => ['ergebnis' => 'keins', 'gut_alter' => null, 'lauf_alter' => null, 'dauer' => null, 'abbilder' => 0]])[0], '!Pi-Abbild: noch keins (nächste morgen, 12:40 Uhr)', 'noch keins');
gleich($karte_s(['abbild' => ['uhr' => 'aus']])[0], '!Pi-Abbild: gestern, 17:25 Uhr (Dauer 40 Min. · Zeitschaltung ist aus)', 'Zeitschaltung aus');
gleich($karte_s(['abbild' => ['gut_alter' => 10 * 86400, 'lauf_alter' => 10 * 86400 - 2400]])[0], '!Pi-Abbild: 09.12.2026, 17:25 Uhr (Dauer 40 Min. · nächste morgen, 12:40 Uhr)', 'überfällig');
gleich($karte_s(['abbild' => ['unruhig' => 3]])[0], 'Pi-Abbild: gestern, 17:25 Uhr (Dauer 40 Min. · ohne 3 Dateien, die sich ständig ändern · nächste am 25.12.)', 'unruhige Dateien');
gleich($karte_s(['abbild' => ['ergebnis' => 'fehler', 'grund' => 'karte', 'lauf_alter' => 3600, 'dauer' => 9, 'gut_alter' => 86400 * 3]])[0],
    '!Pi-Abbild: gescheitert (16:25 Uhr: SD-Karte meldet Fehler · letzte gute 16.12.2026, 17:25 Uhr · Näheres: pi-abbild stand)', 'die letzte gute Sicherung bleibt sichtbar');
gleich(array_slice($karte_s(['kontakte' => ['kopie' => 'uebersprungen']]), 1, 1), ['Kontakte: 12:25 Uhr (870 Karten · nur auf der SD-Karte, Platte war nicht eingehängt)'], 'Kopie übersprungen');
gleich(array_slice($karte_s(['kontakte' => ['kopie' => 'fehler']]), 1, 1), ['!Kontakte: 12:25 Uhr (870 Karten · Kopie auf die Platte gescheitert)'], 'Kopie gescheitert');
gleich(array_slice($karte_s(['kontakte' => ['ergebnis' => 'fehler', 'karten' => null]]), 1, 1), ['!Kontakte: gescheitert (12:25 Uhr · Näheres: kontakte-sicherung --status)'], 'Kontakte gescheitert');
gleich(array_slice($karte_s(['kontakte' => ['alter' => 3 * 86400 + 60]]), 1, 1), ['!Kontakte: 16.12.2026, 17:24 Uhr (870 Karten · auch auf der Platte)'], 'Kontakte überfällig');
gleich(array_slice($karte_s(['kontakte' => ['uhr' => 'aus']]), 1, 1), ['!Kontakte: 12:25 Uhr (870 Karten · auch auf der Platte · Zeitschaltung ist aus)'], 'Kontakte ohne Zeitschaltung');
gleich(array_slice($karte_s(['kontakte' => ['aktiv' => true]]), 1, 1), ['Kontakte: läuft gerade'], 'Kontakte laufen gerade');
gleich($karte_s(['platte' => 'fehlt'], ['laeuft' => 120])[2], 'USB-Platte: nicht angeschlossen', 'gleich nach dem Start: nicht markiert, wie die Zeile');
gleich([$lesen(einblicke($stand(['aussetzer_platte' => 3]), $jetzt)['stabilitaet'])[3], $lesen(einblicke($stand(['aussetzer_platte' => 1, 'fehler_platte' => 2]), $jetzt)['stabilitaet'])[3]],
    ['USB-Platte: keine Fehler (in 24 Stunden, 3 Aussetzer beim Sichern)', '!USB-Platte: Fehler (in 24 Stunden, 1 Aussetzer beim Sichern)'], 'Aussetzer beim Sichern');
gleich(einblicke($stand(), $jetzt)['sicherungen'], [], 'ohne Sicherungen kein Abschnitt');
gleich(strpos(einblicke_html($stand(), $jetzt), 'Sicherungen'), false, 'ohne Sicherungen keine Karte');
gleich(strpos(einblicke_html($stand($sich([])), $jetzt), '<h2>Sicherungen</h2>') !== false, true, 'mit Sicherungen eine Karte');

// Wann die nächste kommt: Die Zeitschaltung sieht täglich nach, fällig ist sie nach dem Abstand in Kalendertagen.
$naechste = function (array $anders) use ($sg, $jetzt): string { return naechstes_abbild(array_replace($sg['abbild'], $anders), $jetzt, $jetzt); };
gleich([$naechste([]), $naechste(['gut_alter' => 7 * 86400 - 1, 'uhr_in' => 3600]), $naechste(['gut_alter' => 7 * 86400 - 1, 'uhr_in' => 20 * 3600]),
    $naechste(['gut_alter' => 6 * 86400, 'uhr_in' => 20 * 3600]), $naechste(['uhr_in' => null, 'gut_alter' => 20 * 86400]), $naechste(['uhr' => 'aus'])],
    ['nächste am 25.12.', 'nächste heute, 18:25 Uhr', 'nächste morgen, 13:25 Uhr', 'nächste morgen, 13:25 Uhr', '', 'Zeitschaltung ist aus'], 'nächste Sicherung');
gleich([$naechste(['abstand' => 3]), $naechste(['abstand' => 3, 'gut_alter' => 2 * 86400])], ['nächste am 21.12.', 'nächste morgen, 12:40 Uhr'], 'mit anderem Abstand');
gleich([demnaechst($jetzt + 60, $jetzt), demnaechst($jetzt + 86400, $jetzt), demnaechst($jetzt + 2 * 86400, $jetzt)], ['heute, 17:26 Uhr', 'morgen, 17:25 Uhr', '21.12., 17:25 Uhr'], 'Zeiten, die kommen');

// Zeile und Einblicke widersprechen sich nie: Ist die Zeile orange, ist unten etwas markiert, sonst nichts.
foreach ($faelle as $i => [$anders]) {
    $w = $mit($anders);
    $eins = aufnehmen(null, $w, $jetzt);
    $markiert = in_array(true, array_column(array_merge(...array_values(einblicke($eins, $jetzt))), 'auffaellig'), true)
        || in_array('fehlt', array_column(dienste_liste($eins), 'zustand'), true) || $w['ausgefallen'] > 0;
    gleich($markiert, deuten($w, $jetzt) !== [], "Fall $i: Zeile und Einblicke passen zusammen " . json_encode($anders));
    libxml_use_internal_errors(true);
    gleich(simplexml_load_string('<r>' . einblicke_html($eins, $jetzt) . '</r>') !== false, true, "Fall $i: sauberes HTML");
}

// Frühere Auffälligkeiten: ohne die ruhigen Zeiten und ohne den jetzigen Zustand, das Jüngste zuerst.
$v = null;
foreach ([[0, 2, []], [2, 32, ['netz' => 'notweg']], [32, 34, []], [34, 64, ['stoerungen' => 3]], [64, 90, []]] as [$ab, $bis, $anders]) {
    for ($m = $ab; $m < $bis; $m += 2) $v = aufnehmen($v, $mit($anders), $jetzt + $m * 60);
}
$nun = (int) $v['empfangen'] + 60;
gleich(frueher($v, $nun), [['stufe' => 'orange', 'text' => 'Netz wackelt: 3 Störungen in 6 Stunden', 'zeit' => '17:59 Uhr, 30 Min. lang'],
    ['stufe' => 'orange', 'text' => 'Kabel gestört, läuft über WLAN', 'zeit' => '17:27 Uhr, 30 Min. lang']], 'frühere Auffälligkeiten');
gleich(frueher($stand(), $jetzt), [], 'noch nichts gewesen');
gleich(strpos(einblicke_html($stand(), $jetzt), '<span>keine seit 17:25 Uhr</span>') !== false, true, 'dann steht da, seit wann');
$u = aufnehmen($v, $mit([]), (int) $v['empfangen'] + 7200);
gleich(frueher($u, $nun + 7200)[0], ['stufe' => 'rot', 'text' => 'Nicht erreichbar', 'zeit' => '18:53 Uhr, 2 Std. lang'], 'ein Ausfall beginnt mit der letzten Meldung');
$u = aufnehmen(null, $mit(['netz' => 'notweg']), $jetzt);
gleich(frueher($u, $jetzt + 3600), [['stufe' => 'orange', 'text' => 'Kabel gestört, läuft über WLAN', 'zeit' => '17:25 Uhr, 1 Min. lang']], 'während eines Ausfalls zählt der letzte gemeldete Zustand zu den früheren');
gleich([strpos(einblicke_html($u, $jetzt + 3600), 'Die letzten Werte vor dem Ausfall') !== false, strpos(einblicke_html($u, $jetzt + 60), 'vor dem Ausfall')], [true, false], 'alte Werte sind als alt zu erkennen');
$v = null;
for ($i = 0; $i < 60; $i++) $v = aufnehmen($v, $mit(['netz' => $i % 2 ? 'notweg' : 'kabel']), $jetzt + $i * 120);
gleich(count(frueher($v, $jetzt + 60 * 120)), FRUEHER_ZEIGEN, 'höchstens so viele');

// --- Tagesverlauf ------------------------------------------------------------------------------------------------
// Meldungen von $ab bis $bis (Minuten nach $jetzt), alle 2 Minuten.
$laufen = function (?array $s, int $ab, int $bis, array $anders = []) use ($mit, $jetzt): array {
    for ($m = $ab; $m < $bis; $m += 2) {
        $s = aufnehmen($s, $mit(is_callable($anders['je'] ?? null) ? $anders['je']($m) : $anders), $jetzt + $m * 60);
    }
    return $s;
};
$uhren = function (array $wege): array { return array_map(function ($w) { return date('H:i:s', $w[0]) . ' ' . $w[1]; }, $wege); };

$s = $laufen(null, 0, 2);
gleich($s['tag'], ['seit' => $jetzt, 'temperatur' => [intdiv($jetzt, 600) => 52.1], 'wege' => [[$jetzt, 'kabel']], 'stoerungen' => [], 'sicherungen' => []], 'die erste Meldung');
$s = $laufen($s, 2, 10, ['temperatur' => 55.4]);
$s = $laufen($s, 10, 12, ['temperatur' => 50]);
gleich($s['tag']['temperatur'], [intdiv($jetzt, 600) => 55.4, intdiv($jetzt, 600) + 1 => 55.4], 'je 10 Minuten zählt die höchste Temperatur');
$s = $laufen(null, 0, 26 * 60);
gleich([count($s['tag']['temperatur']), array_key_first($s['tag']['temperatur']) * 600, $s['tag']['wege']], [144, tag_beginn((int) $s['empfangen']), [[$jetzt, 'kabel']]], 'nach einem Tag fällt das Älteste weg');
gleich(json_decode(json_encode($s), true)['tag'], $s['tag'], 'übersteht das Speichern');

// 17:25 Kabel, ab 17:35:45 Notweg (der Wächter weiß es auf die Sekunde), ab 17:57 wieder am Kabel, das schon seit 17:50 gut ist.
$s = $laufen(null, 0, 12);
$s = $laufen($s, 12, 32, ['je' => function (int $m): array { return ['netz' => 'notweg', 'netz_dauer' => $m * 60 - 645]; }]);
$s = $laufen($s, 32, 40, ['je' => function (int $m): array { return ['netz_dauer' => ($m - 25) * 60]; }]);
gleich($uhren($s['tag']['wege']), ['17:25:00 kabel', '17:35:45 notweg', '17:57:00 kabel'], 'wann der Weg gewechselt hat');
$s = $laufen($s, 100, 110, ['je' => function (int $m): array { return ['netz' => 'ausweich', 'netz_dauer' => ($m - 70) * 60]; }]);
gleich(array_slice($uhren($s['tag']['wege']), 2), ['17:57:00 kabel', '18:03:00 still', '19:05:00 ausweich'], 'ein Ausfall dauert bis zur ersten Meldung danach');
$s = $laufen($s, 110, 112, ['netz' => 'fehlt']);
gleich(end($s['tag']['wege'])[1], 'unbekannt', 'ohne Wächter ist der Weg unbekannt');
gleich(preg_replace('/[\d. ]+/', '', explode('"', explode('<path d="', tag_html($s, (int) $s['empfangen']))[1])[0]), 'MhLLLLMhL', 'wo Werte fehlen, reißt die Kurve ab');
$s = $laufen($s, 112, 27 * 60);
gleich($uhren($s['tag']['wege']), ['19:17:00 kabel'], 'was länger als einen Tag vorbei ist, fällt weg');

// Störungen kommen einen Tag lang mit jeder Meldung wieder: Sekunden Unterschied, wachsend, später ohne ihren Anfang.
$s = $laufen(null, 0, 4, ['stoerungen_tag' => [[3000, 3000]]]);
$s = $laufen($s, 4, 6, ['stoerungen_tag' => [[3243, 3236], [100, 100]]]);
gleich($s['tag']['stoerungen'], [[$jetzt - 3003, $jetzt - 2880], [$jetzt + 140, $jetzt + 140]], 'zwei Störungen, die erste einmal gezählt');
$s = $laufen($s, 10, 12, ['stoerungen_tag' => [[290, 20]]]);
gleich(end($s['tag']['stoerungen']), [$jetzt + 140, $jetzt + 580], 'sie dauert an, ihr Anfang fehlt in der Liste schon');
$s = $laufen($s, 23 * 60 + 20, 23 * 60 + 22);
gleich(count($s['tag']['stoerungen']), 1, 'nach einem Tag vergessen');
gleich($mit(['stoerungen_tag' => [[5, 3], [3, 5], 7, 'x', [1], [-1, -2], [1.5, 1], [99999999, 1], [5, 3, 1], ['a' => 1]]])['stoerungen_tag'], [[5, 3]], 'Unsinn fällt weg');

// Bis Fassung 1.1 gab es keinen Tagesverlauf: Der Weg kommt beim ersten Mal aus dem Verlauf der Zeile.
$s = $laufen(null, 0, 10, ['stoerungen' => 3]);
$s = $laufen($s, 10, 30, ['netz' => 'notweg', 'ausgefallen' => 1]);
$s = $laufen($s, 30, 40, ['netz' => 'notweg']);
$s = $laufen($s, 40, 50);
$s = $laufen($s, 90, 100, ['netz' => 'ausweich']);
unset($s['tag']);
$s = $laufen($s, 100, 102);
gleich($uhren($s['tag']['wege']), ['17:25:00 kabel', '17:35:00 notweg', '18:05:00 kabel', '18:13:00 still', '18:55:00 ausweich', '19:05:00 kabel'], 'Übergang von Fassung 1.1');
gleich($s['tag']['seit'], $jetzt + 6000, 'Temperaturen gibt es erst ab jetzt');

// Aufbereitet: 144 Fächer, das letzte läuft gerade (19:00 bis 19:10 Uhr).
$nun = (int) $s['empfangen'] + 60;
$t = tagesverlauf($s, $nun);
$ablesen = function (array $t, string $uhr): string {
    foreach ($t['faecher'] as $f) if ($f['temperatur'][1] === $uhr . ' Uhr') return implode(', ', $f['temperatur']) . '; ' . implode(', ', $f['netz']);
    return '';
};
gleich([count($t['faecher']), $t['faecher'][0]['temperatur'][1], $t['faecher'][143]['temperatur'][1]], [144, '19:10 Uhr', '19:00 Uhr'], '24 Stunden in Fächern');
gleich(array_map(function ($u) use ($t, $ablesen) { return $ablesen($t, $u); }, ['17:10', '17:20', '17:30', '18:00', '18:50', '19:00']),
    ['kein Wert, 17:10 Uhr; kein Wert, 17:10 Uhr', 'kein Wert, 17:20 Uhr; Kabel, 17:20 Uhr', 'kein Wert, 17:30 Uhr; WLAN, 17:35–18:05 Uhr', 'kein Wert, 18:00 Uhr; WLAN, 17:35–18:05 Uhr',
        'kein Wert, 18:50 Uhr; keine Meldung, 18:13–18:55 Uhr', '52,1 °C, 19:00 Uhr; Vodafone, 18:55–19:05 Uhr'], 'Ablesen: Was heraussticht, geht vor');
gleich(array_map(function ($a) { return [$a['weg'], round($a['links'] * 1440, 1), round($a['breite'] * 1440, 1)]; }, array_slice($t['abschnitte'], 0, 3)),
    [['kabel', 1335.0, 10.0], ['notweg', 1345.0, 30.0], ['kabel', 1375.0, 8.0]], 'Stellen im Band, in Minuten');
$u = $laufen(null, 0, 10, ['netz' => 'notweg']);
gleich($ablesen(tagesverlauf($u, $jetzt + 600), '17:30'), '52,1 °C, 17:30 Uhr; WLAN, seit 17:25 Uhr', 'was noch läuft, hat kein Ende');
gleich($ablesen(tagesverlauf($u, $jetzt + 3600), '18:10'), 'kein Wert, 18:10 Uhr; keine Meldung, seit 17:33 Uhr', 'der Pi ist weg');
$u = $laufen(null, 0, 120, ['je' => function (int $m): array { return ['netz' => $m >= 60 && $m < 80 ? 'notweg' : 'kabel', 'netz_dauer' => $m >= 60 && $m < 80 ? ($m - 60) * 60 : 0,
    'stoerungen_tag' => array_merge($m >= 20 ? [[($m - 20) * 60, ($m - 20) * 60]] : [], $m >= 60 ? [[($m - 59) * 60, ($m - 59) * 60]] : [])]; }]);
$t = tagesverlauf($u, $jetzt + 119 * 60);
gleich([$t['stoerungen'], count($t['punkte']), $ablesen($t, '17:40')], [2, 1, '52,1 °C, 17:40 Uhr; Kabel, Störung 17:45 Uhr'], 'eine Störung mit Notweg danach braucht keinen Punkt');
gleich(tagesverlauf(array_diff_key($u, ['tag' => 1]), $jetzt), null, 'vor der ersten Meldung der neuen Fassung');

// Die Uhrzeiten unter dem Verlauf, auch wenn die Uhr umgestellt wird.
$achse = function (string $zeit): array { return array_map(function ($s) { return $s['uhr'] . ' ' . round($s['links'] * 24, 2); }, tag_stunden(tag_beginn((int) strtotime($zeit)))); };
gleich($achse('2026-12-20 15:05:00'), ['18 Uhr 2.83', '0 Uhr 8.83', '6 Uhr 14.83', '12 Uhr 20.83'], 'Winter');
gleich($achse('2027-03-28 15:00:00'), ['18 Uhr 3.83', '0 Uhr 9.83', '6 Uhr 14.83', '12 Uhr 20.83'], 'Beginn der Sommerzeit: nachts fehlt eine Stunde');
gleich($achse('2026-10-25 15:00:00'), ['18 Uhr 1.83', '0 Uhr 7.83', '6 Uhr 14.83', '12 Uhr 20.83'], 'Ende der Sommerzeit: nachts eine mehr');

gleich([skala(51.6, 51.6), skala(54, 54.2), skala(48.4, 62.9), skala(50.9, 58), skala(45, 84)],
    [['unten' => 45, 'oben' => 55, 'linien' => [45, 50, 55]], ['unten' => 50, 'oben' => 60, 'linien' => [50, 55, 60]], ['unten' => 45, 'oben' => 65, 'linien' => [50, 60]],
        ['unten' => 45, 'oben' => 60, 'linien' => [45, 50, 55, 60]], ['unten' => 40, 'oben' => 90, 'linien' => [40, 60, 80]]], 'runde Skala');

/** Was in den beiden Zeilen steht und ob es eine Legende gibt; geprüft wird auch, dass das HTML sauber ist. */
$karte = function (array $stand, int $zeit): array {
    $x = simplexml_load_string(tag_html($stand, $zeit));
    if ($x === false) return ['kaputtes HTML'];
    $zeilen = [];
    foreach ($x->ul->li as $li) $zeilen[] = trim(preg_replace('/\s+/', ' ', strip_tags($li->span[1]->asXML())));
    $zeilen[] = implode(' ', array_map(function ($s) { return strip_tags($s->asXML()); }, $x->xpath('p[@class="legende"]/span') ?: []));
    gleich(count(json_decode((string) $x->script, true)), 144, 'Angaben zum Ablesen');
    return $zeilen;
};
$tagelang = ['stoerungen_tag' => []];
$u = $laufen(null, 0, 25 * 60, $tagelang);
gleich($karte($u, (int) $u['empfangen']), ['52 °C', 'immer über Kabel keine Störung', ''], 'ein ruhiger Tag braucht keine Legende');
$u = $laufen($u, 25 * 60, 25 * 60 + 22, ['netz' => 'notweg', 'temperatur' => 61.7, 'stoerungen_tag' => [[30, 30]]]);
$u = $laufen($u, 25 * 60 + 22, 25 * 60 + 60, $tagelang);
gleich($karte($u, (int) $u['empfangen']), ['52 bis 62 °C', '22 Min. über WLAN 1 Störung', 'Kabel WLAN'], 'ein Notweg');
gleich($karte($u, (int) $u['empfangen'] + 3600), ['52 bis 62 °C', '22 Min. über WLAN, 60 Min. ohne Meldung 1 Störung', 'Kabel WLAN keine Meldung'], 'und ein Ausfall');
gleich($karte($laufen(null, 0, 60), $jetzt + 3500), ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr', ''], 'am ersten Tag steht dabei, seit wann; ein alter Melder zählt keine Störungen');
gleich($karte($laufen(null, 0, 60, ['netz' => 'heim']), $jetzt + 3500)[1], 'immer über WLAN seit 17:25 Uhr', 'WLAN ohne Kabel ist der Normalfall');
gleich($karte($laufen(null, 0, 4, ['netz' => 'fehlt']), $jetzt + 130)[1], 'unbekannt seit 17:25 Uhr', 'der Wächter läuft noch nicht');
gleich($karte($laufen(null, 0, 60, ['temperatur' => 'x']), $jetzt + 3500), ['immer über Kabel seit 17:25 Uhr', ''], 'ohne Temperatur fehlt nur die Kurve');
gleich($karte($laufen($laufen(null, 0, 60), 60, 64, ['netz' => 'fehlt', 'laeuft' => 30]), $jetzt + 3800)[1], 'immer über Kabel seit 17:25 Uhr', 'ein paar Minuten nach dem Hochfahren zählen nicht');
gleich($karte($laufen($laufen(null, 0, 60), 60, 120, ['netz' => 'heim']), $jetzt + 7200)[1], 'immer über Kabel oder über WLAN seit 17:25 Uhr', 'beide Normalfälle');
gleich([substr_count(tag_html($u, (int) $u['empfangen']), 'Grenze'), substr_count(tag_html($laufen(null, 0, 60, ['temperatur' => 79.5]), $jetzt + 3500), 'Grenze 80 °C')], [0, 1], 'die Grenze steht nur da, wenn sie nahe ist');
gleich($karte($u, (int) $u['empfangen'] + 30 * 3600), ['immer ohne Meldung keine Störung', 'keine Meldung'], 'länger als einen Tag weg: keine Kurve mehr');

// Sicherungen im Tagesverlauf: Beginn und Ende auf die Sekunde, aus dem Zustand des Programms.
$beginn = $jetzt + 370;              // 17:31:10
$ende = $jetzt + 37 * 60 + 40;       // 18:02:40
$je = function (int $m) use ($jetzt, $beginn, $ende): array {
    $t = $jetzt + $m * 60;
    if ($t < $beginn) {
        $a = ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'keins', 'abbilder' => 0];
    } elseif ($t < $ende) {
        $a = ['uhr' => 'an', 'aktiv' => true, 'ergebnis' => 'laeuft', 'abbilder' => 0, 'lauf_alter' => $t - $beginn];
    } else {
        $a = ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'ok', 'abbilder' => 1, 'gut_alter' => $t - $beginn, 'lauf_alter' => $t - $ende, 'dauer' => $ende - $beginn];
    }
    return ['sicherungen' => ['abbild' => $a]];
};
$s = $laufen(null, 0, 20, ['je' => $je]);
gleich($s['tag']['sicherungen'], [[$beginn, null, 'laeuft']], 'eine Sicherung beginnt');
gleich($karte($s, $jetzt + 19 * 60), ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr', 'läuft seit 17:31 Uhr', ''], 'sie läuft');
$s = $laufen($s, 20, 60, ['je' => $je]);
gleich($s['tag']['sicherungen'], [[$beginn, $ende, 'ok']], 'und endet, auf die Sekunde');
$nun = $jetzt + 59 * 60;
gleich($karte($s, $nun), ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr', 'Pi-Abbild 17:31–18:02 Uhr', ''], 'die Spur unter dem Band');
$x = simplexml_load_string(tag_html($s, $nun));
$ablesen_s = function (string $uhr) use ($x): string {
    foreach (json_decode((string) $x->script, true) as $f) if ($f[0][1] === $uhr . ' Uhr') return implode(' ', $f[2]);
    return '';
};
gleich([$ablesen_s('17:20'), $ablesen_s('17:30'), $ablesen_s('18:00'), $ablesen_s('18:10')], ['keine 17:20 Uhr', 'Pi-Abbild 17:31–18:02 Uhr', 'Pi-Abbild 17:31–18:02 Uhr', 'keine 18:10 Uhr'], 'Ablesen der Spur');
gleich([count($x->xpath('//span[@class="lauf ok"]')), count($x->xpath('//div[@class="bild spur"]/span[@class="zeiger"]'))], [1, 1], 'ein Lauf, ein Zeiger');
gleich(strpos(tag_html($s, $nun + 25 * 3600), 'Sicherung'), false, 'nach einem Tag keine Spur mehr');
gleich(aufnehmen($s, $mit([]), $nun + 25 * 3600)['tag']['sicherungen'], [], 'und auch nicht mehr im Gedächtnis der Seite');
// Strom weg mitten im Lauf: Die Statusseite hört nichts mehr; danach steht im Zustand weiter „laeuft“, aber nichts läuft.
$s = $laufen(null, 0, 10, ['je' => $je]);
$s = $laufen($s, 30, 34, ['sicherungen' => ['abbild' => ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'laeuft', 'abbilder' => 0, 'lauf_alter' => 30 * 60 - 370]], 'laeuft' => 60]);
gleich($s['tag']['sicherungen'], [[$beginn, $jetzt + 8 * 60, 'abgebrochen']], 'abgebrochen: bis zur letzten Meldung, die ihn sah');
gleich([$s['text'], $karte($s, $jetzt + 33 * 60)[2]], ['Sicherung des Pi abgebrochen', 'abgebrochen 17:31–17:33 Uhr'], 'und so steht es da');
// Gescheitert nach Sekunden (Platte fehlt): ein kurzer Strich in Orange.
$s = $laufen(null, 0, 4, ['je' => function (int $m): array {
    return ['sicherungen' => ['abbild' => ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'fehler', 'grund' => 'platte', 'abbilder' => 0, 'lauf_alter' => 30 + $m * 60, 'dauer' => 4]]];
}]);
gleich([$s['tag']['sicherungen'], substr_count(tag_html($s, $jetzt + 240), 'class="lauf fehler"')], [[[$jetzt - 34, $jetzt - 30, 'fehler']], 1], 'gescheitert');
gleich($karte($laufen(null, 0, 4, $sich(['abbild' => ['gut_alter' => 3 * 86400, 'lauf_alter' => 3 * 86400 - 2400]])), $jetzt + 240),
    ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr', ''], 'eine Sicherung von vorgestern braucht keine Spur');

$minute = 1797796080;
gleich([zeitraum($minute, $minute + 3), zeitraum($minute, $minute + 60), zeitraum($minute, null)],
    [date('H:i', $minute) . ' Uhr', date('H:i', $minute) . '–' . date('H:i', $minute + 60) . ' Uhr', 'seit ' . date('H:i', $minute) . ' Uhr'],
    'was nicht einmal eine Minute dauerte, hat eine Uhrzeit');

// --- Speichern ---------------------------------------------------------------------------------------------------
gleich(stand_lesen(), null, 'noch nichts gespeichert');
meldung_speichern($mit([]), $jetzt);
gleich([stand_lesen()['stufe'], stand_lesen()['empfangen']], ['gruen', $jetzt], 'gespeichert und wieder gelesen');
file_put_contents($ordner . '/stand.json', '{"halb');
gleich(stand_lesen(), null, 'kaputte Datei stört nicht');
gleich(meldung_speichern($mit([]), $jetzt)['stufe'], 'gruen', 'die nächste Meldung heilt sie');
meldung_speichern($mit([]), $jetzt, $abdruck);
gleich(zugang(stand_lesen(), $schluessel), 'ja', 'der Fingerabdruck ist gespeichert');

gleich([dauer(20), dauer(600), dauer(7200), dauer(9000), dauer(200000)], ['1 Min.', '10 Min.', '2 Std.', '2 Std. 30 Min.', '2 Tage'], 'Dauer in Worten');

array_map('unlink', glob($ordner . '/*'));
rmdir($ordner);
echo $fehler === 0 ? "Statusseite: $zahl Prüfungen bestanden\n" : "$fehler von $zahl Prüfungen gescheitert\n";
exit($fehler === 0 ? 0 : 1);
