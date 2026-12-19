<?php
// Prüft Deutung, Verlauf und Ausgaben der Statusseite: php status/test/kern.test.php
declare(strict_types=1);
$ordner = sys_get_temp_dir() . '/status-test-' . getmypid();
mkdir($ordner);
putenv('STATUS_DATEN=' . $ordner);
require __DIR__ . '/../web/kern.php';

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
    'fehler_sd' => 0, 'fehler_platte' => 0, 'fehler_speicher' => 0, 'netz' => 'kabel', 'netz_alter' => 8, 'stoerungen' => 0,
    'dienste' => array_fill_keys(array_keys(DIENSTE), 'active'), 'ausgefallen' => 0];
$mit = function (array $anders) use ($gut): array { return werte_saeubern(array_replace_recursive($gut, $anders)); };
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
foreach ($faelle as $i => [$anders, $soll]) gleich($zeile($anders), $soll, "Fall $i " . json_encode($anders));
gleich(zeile(deuten($mit(['sauber' => false, 'laeuft' => 7200]), strtotime('2026-12-20 01:00'))), 'Unerwarteter Neustart: gestern, 23:00 Uhr', 'Neustart gestern');

// Fehlt ein Wert (z. B. vcgencmd antwortet nicht), ist das kein Alarm; Unsinn fällt weg.
gleich(deuten(werte_saeubern(['format' => 1]), $jetzt), [], 'leere Meldung ist kein Alarm');
gleich(werte_saeubern(['last' => '9', 'kerne' => [], 'sauber' => 'nein', 'netz' => '<b>', 'temperatur' => INF,
    'dienste' => ['heypi' => "<script>", 'fremd' => 'failed', 'cups' => 'active']]), ['dienste' => ['cups' => 'active']], 'Unsinn fällt weg');
gleich(werte_saeubern(['dienste' => 'x']), ['dienste' => []], 'Dienste in falscher Form');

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

// --- Speichern ---------------------------------------------------------------------------------------------------
gleich(stand_lesen(), null, 'noch nichts gespeichert');
meldung_speichern($mit([]), $jetzt);
gleich([stand_lesen()['stufe'], stand_lesen()['empfangen']], ['gruen', $jetzt], 'gespeichert und wieder gelesen');
file_put_contents($ordner . '/stand.json', '{"halb');
gleich(stand_lesen(), null, 'kaputte Datei stört nicht');
gleich(meldung_speichern($mit([]), $jetzt)['stufe'], 'gruen', 'die nächste Meldung heilt sie');

gleich([dauer(20), dauer(600), dauer(7200), dauer(9000), dauer(200000)], ['1 Min.', '10 Min.', '2 Std.', '2 Std. 30 Min.', '2 Tage'], 'Dauer in Worten');

array_map('unlink', glob($ordner . '/*'));
rmdir($ordner);
echo $fehler === 0 ? "Statusseite: $zahl Prüfungen bestanden\n" : "$fehler von $zahl Prüfungen gescheitert\n";
exit($fehler === 0 ? 0 : 1);
