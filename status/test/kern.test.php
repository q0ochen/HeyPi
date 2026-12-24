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
    'dienste' => array_fill_keys(dienst_namen(), 'active'), 'ausgefallen' => 0];
$mit = function (array $anders) use ($gut): array { return werte_saeubern(array_replace_recursive($gut, $anders)); };
// Die Sicherungen, wenn alles gut ist: das Pi-Abbild von gestern (40 Minuten), die Kontakte von heute Mittag.
$sg = ['abbild' => ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'ok', 'abbilder' => 1, 'gut_alter' => 86400, 'lauf_alter' => 84000, 'dauer' => 2400, 'abstand' => 7, 'uhr_in' => 69300],
    'kontakte' => ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'ok', 'kopie' => 'ok', 'alter' => 18000, 'karten' => 870, 'uhr_in' => 68700], 'platte' => 'da'];
$sich = function (array $anders) use ($sg): array { return ['sicherungen' => array_replace_recursive($sg, $anders)]; };
// BackupDrive, wenn alles gut ist: heute um 12:35 Uhr, 870 Karten, 2 Stände in OneDrive (ab Melder 1.5).
$bd = ['uhr' => 'an', 'aktiv' => false, 'ergebnis' => 'ok', 'lauf_alter' => 17400, 'gut_alter' => 17400, 'karten' => 870, 'staende' => 2, 'angemeldet' => true, 'uhr_in' => 69300];
$mit_bd = function (array $anders = []) use ($sich, $bd): array { return $sich(['backupdrive' => $anders + $bd]); };
// Die Websites (ab Melder 1.6), wenn alles gut ist: das erste Archiv heute um 13:43 Uhr, wie am 24.12.2026 am Pi.
$ws = ['staende' => 1, 'tage' => 0, 'alter' => 13320, 'bytes' => 31397384, 'datenbanken' => 3, 'dateien' => 2913, 'ergebnis' => 'vollstaendig', 'versuch_alter' => 13318];
$mit_ws = function (array $anders = [], array $bd_anders = []) use ($mit_bd, $ws): array {
    return array_replace_recursive($mit_bd($bd_anders), ['sicherungen' => ['websites' => $anders + $ws]]);
};
// Ein Archiv vor `$tage` Tagen um 13:43 Uhr; der letzte Versuch war heute um 12:35 Uhr und hat es nicht gebaut.
$alt_ws = function (int $tage, array $anders = []) use ($ws): array {
    return $anders + ['alter' => $tage * 86400 + 13320, 'tage' => $tage, 'datenbanken' => null, 'dateien' => null, 'versuch_alter' => 17400] + $ws;
};
// Die Google-Kalender (ab Melder 1.7), wenn alles gut ist: der erste Stand heute um 12:31 Uhr, 9 Kalender wie am 24.12.2026 am Pi.
$kal = ['uhr' => 'an', 'staende' => 1, 'tage' => 0, 'alter' => 17610, 'kalender' => 9, 'eintraege' => 13540, 'ergebnis' => 'vollstaendig', 'versuch_alter' => 17610];
$mit_kal = function (array $anders = [], array $bd_anders = [], array $ws_anders = []) use ($mit_ws, $kal): array {
    return array_replace_recursive($mit_ws($ws_anders, $bd_anders), ['sicherungen' => ['kalender' => $anders + $kal]]);
};
// Ein Stand vor `$tage` Tagen um 12:31 Uhr; versucht hat es kalender-sicherung zuletzt heute um 12:31 Uhr.
$alt_kal = function (int $tage, array $anders = []) use ($kal): array {
    return $anders + ['alter' => $tage * 86400 + 17610, 'tage' => $tage] + $kal;
};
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
    [$sich([]) + ['platte_gesamt' => 500107, 'platte_frei' => 24999], 'USB-Platte fast voll: 24 GB frei'],
    [$sich([]) + ['platte_gesamt' => 500107, 'platte_frei' => 25000], 'Alles in Ordnung'],
    [$sich([]) + ['platte_gesamt' => 64000, 'platte_frei' => 24990], 'USB-Platte fast voll: 24,9 GB frei'],    // eine kleine mit Nachkommastelle
    [['sd_frei' => 1499], 'SD-Karte fast voll: 1,4 GB frei'],                                       // abgerundet: knapp ist knapp
    [['aussetzer_platte' => 3, 'fehler_platte' => 1], 'USB-Platte meldet Fehler'],
    [$sich(['platte' => 'fehlt', 'abbild' => ['ergebnis' => 'fehler', 'grund' => 'platte', 'lauf_alter' => 300]]), 'Platte für Sicherungen fehlt (+1)'],
]);
// Das Dateifach (ab Melder 1.5): ein Eintrag aus zwei Diensten. Steht nur einer, sagt die Zeile, welcher.
$faelle = array_merge($faelle, [
    [['dienste' => ['onedrive' => 'failed']], 'Dateifach: OneDrive-Abgleich läuft nicht'],
    [['dienste' => ['dateifach' => 'inactive']], 'Dateifach: Upload ins Netz läuft nicht'],
    [['dienste' => ['onedrive' => 'inactive', 'dateifach' => 'failed']], 'Dateifach läuft nicht'],
    [['dienste' => ['dateifach' => 'activating'], 'laeuft' => 120], 'Alles in Ordnung'],               // startet noch
    [['dienste' => ['onedrive' => 'failed'], 'laeuft' => 120], 'Dateifach: OneDrive-Abgleich läuft nicht'],
    [['dienste' => ['heypi' => 'failed', 'onedrive' => 'failed']], '2 Dienste laufen nicht: HeyPi, Dateifach'],
    [['dienste' => ['onedrive' => 'reloading']], 'Alles in Ordnung'],
]);
// BackupDrive (ab Melder 1.5): wie bei den Kontakten, dazu die Anmeldung bei Microsoft.
$faelle = array_merge($faelle, [
    [$mit_bd(), 'Alles in Ordnung'],
    [$mit_bd(['ergebnis' => 'fehler', 'schritt' => 'hochladen', 'lauf_alter' => 600]), 'BackupDrive gescheitert'],
    [$mit_bd(['ergebnis' => 'fehler', 'schritt' => 'bauen', 'lauf_alter' => 600, 'gut_alter' => null, 'karten' => null]), 'BackupDrive gescheitert'],
    [$mit_bd(['aktiv' => true, 'ergebnis' => 'fehler', 'lauf_alter' => 86400]), 'Alles in Ordnung'],          // der nächste Versuch läuft gerade
    [$mit_bd(['gut_alter' => 2 * 86400 + 3600]), 'Alles in Ordnung'],                                       // ein Lauf darf ausfallen
    [$mit_bd(['gut_alter' => 2 * 86400 + 3601]), 'BackupDrive seit 2 Tagen ohne neuen Stand'],
    [$mit_bd(['ergebnis' => 'keins', 'gut_alter' => null, 'lauf_alter' => null, 'karten' => null, 'staende' => 0]), 'BackupDrive: noch kein Stand'],
    [$mit_bd(['uhr' => 'aus']), 'BackupDrive: Zeitschaltung aus'],
    [$mit_bd(['angemeldet' => false]), 'BackupDrive: nicht mehr angemeldet'],
    [$mit_bd(['angemeldet' => null]), 'Alles in Ordnung'],                                                  // nicht zu sagen: kein Alarm
    [$mit_bd(['ergebnis' => 'fehler', 'schritt' => 'hochladen', 'lauf_alter' => 600, 'angemeldet' => false]), 'BackupDrive gescheitert (+1)'],
    [$mit_bd(['ergebnis' => 'fehler', 'lauf_alter' => 600]) + ['laeuft' => 120], 'BackupDrive gescheitert'],     // gleich nach dem Start: bleibt
]);
// Die Websites (ab Melder 1.6): Orange erst, wenn das neueste vollständige Archiv zehn Tage alt ist. Ein einzelner gescheiterter Versuch
// davor ist kein Alarm (backup-drive.md, Abschnitt „Für den Statusmonitor“).
$faelle = array_merge($faelle, [
    [$mit_ws(), 'Alles in Ordnung'],
    [$mit_ws($alt_ws(9)), 'Alles in Ordnung'],
    [$mit_ws($alt_ws(10)), 'Websites seit 10 Tagen ohne neues Archiv'],
    [$mit_ws($alt_ws(8, ['ergebnis' => 'gescheitert'])), 'Alles in Ordnung'],
    [$mit_ws($alt_ws(8, ['ergebnis' => 'unvollstaendig', 'luecken' => 2])), 'Alles in Ordnung'],
    [$mit_ws(['staende' => 0, 'tage' => null, 'alter' => null, 'bytes' => null, 'datenbanken' => null, 'dateien' => null, 'ergebnis' => 'gescheitert', 'versuch_alter' => 600]),
        'Websites: noch kein vollständiges Archiv'],
    [$mit_ws(['staende' => 0, 'tage' => null, 'ergebnis' => null, 'versuch_alter' => null]), 'Websites: noch kein vollständiges Archiv'],
    [$mit_ws($alt_ws(8, ['ergebnis' => 'gescheitert']), ['ergebnis' => 'fehler', 'schritt' => 'websites', 'lauf_alter' => 600]), 'BackupDrive gescheitert'],
    [$mit_ws($alt_ws(11), ['ergebnis' => 'fehler', 'schritt' => 'websites', 'lauf_alter' => 600]), 'BackupDrive gescheitert (+1)'],
]);
// Die Google-Kalender (ab Melder 1.7): Orange erst, wenn der neueste vollständige Stand 40 Tage alt ist oder es keinen gibt. Ein
// gescheiterter oder unvollständiger Versuch davor ist kein Alarm, die Zeitschaltung steht nur in der Karte (Florian, 24.12.2026).
$faelle = array_merge($faelle, [
    [$mit_kal(), 'Alles in Ordnung'],
    [$mit_kal($alt_kal(39)), 'Alles in Ordnung'],
    [$mit_kal($alt_kal(40)), 'Kalender seit 40 Tagen ohne neuen Stand'],
    [$mit_kal($alt_kal(35, ['ergebnis' => 'gescheitert'])), 'Alles in Ordnung'],
    [$mit_kal($alt_kal(35, ['ergebnis' => 'unvollstaendig', 'luecken' => 2])), 'Alles in Ordnung'],
    [$mit_kal(['uhr' => 'aus']), 'Alles in Ordnung'],
    [$mit_kal(['staende' => 0, 'tage' => null, 'alter' => null, 'kalender' => null, 'eintraege' => null, 'ergebnis' => 'gescheitert']),
        'Kalender: noch kein vollständiger Stand'],
    [$mit_kal(['staende' => 0, 'tage' => null, 'ergebnis' => null, 'versuch_alter' => null]), 'Kalender: noch kein vollständiger Stand'],
    [$mit_kal($alt_kal(41), [], $alt_ws(10)), 'Websites seit 10 Tagen ohne neues Archiv (+1)'],
    [$mit_kal($alt_kal(41), ['ergebnis' => 'fehler', 'lauf_alter' => 600]), 'BackupDrive gescheitert (+1)'],
]);
foreach ($faelle as $i => [$anders, $soll]) gleich($zeile($anders), $soll, "Fall $i " . json_encode($anders));
gleich(array_column(deuten($mit($mit_ws($alt_ws(12))), $jetzt), 'id'), ['websites-alt'], 'eigener Hinweis, auch wenn die Zahl wächst');
gleich(array_column(deuten($mit($mit_kal($alt_kal(45))), $jetzt), 'id'), ['kalender-alt'], 'die Kalender: eigener Hinweis, auch wenn die Zahl wächst');
gleich(array_column(deuten($mit(['sicherungen' => ['kalender' => ['staende' => 2]]]), $jetzt), 'id'), ['kalender-keins'],
    'nur unvollständige Stände: keiner');
gleich(zeile(deuten($mit(['sauber' => false, 'laeuft' => 7200]), strtotime('2026-12-20 01:00'))), 'Unerwarteter Neustart: gestern, 23:00 Uhr', 'Neustart gestern');

// Fehlt ein Wert (z. B. vcgencmd antwortet nicht), ist das kein Alarm; Unsinn fällt weg.
gleich(deuten(werte_saeubern(['format' => 1]), $jetzt), [], 'leere Meldung ist kein Alarm');
gleich(werte_saeubern(['last' => '9', 'kerne' => [], 'sauber' => 'nein', 'netz' => '<b>', 'temperatur' => INF,
    'dienste' => ['heypi' => "<script>", 'fremd' => 'failed', 'cups' => 'active']]), ['dienste' => ['cups' => 'active']], 'Unsinn fällt weg');
gleich(werte_saeubern(['dienste' => 'x']), ['dienste' => []], 'Dienste in falscher Form');
gleich(werte_saeubern(['start' => '6f1c2e0a', 'aus_dauer' => 95, 'platte_gesamt' => 500107, 'platte_frei' => 266776]),
    ['platte_gesamt' => 500107, 'platte_frei' => 266776, 'start' => '6f1c2e0a', 'aus_dauer' => 95, 'dienste' => []], 'Start, Auszeit und Platte kommen durch');
foreach ([['start' => '6F1C2E0A'], ['start' => '6f1c2e0a1'], ['start' => "6f1c2e0\n"], ['start' => 12345678], ['aus_dauer' => -1], ['aus_dauer' => 9.5],
    ['aus_dauer' => JAHR + 1], ['aus_dauer' => '95'], ['platte_frei' => 'viel']] as $unsinn) {
    gleich(werte_saeubern($unsinn), ['dienste' => []], 'Unsinn fällt weg: ' . json_encode($unsinn));
}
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
    return array_map(function ($a) {
        $dazu = implode(' · ', array_filter([$a['dazu'], $a['naeheres']], 'strlen'));
        return ($a['auffaellig'] ? '!' : '') . $a['name'] . ': ' . $a['wert'] . ($dazu === '' ? '' : ' (' . $dazu . ')');
    }, $angaben);
};
$stand = function (array $anders = []) use ($mit, $jetzt): array { return aufnehmen(null, $mit($anders), $jetzt); };
$e = einblicke($stand(), $jetzt);
gleich($lesen($e['auslastung']), ['Temperatur: 52 °C (Grenze 80 °C)', 'Prozessor: 9 % (letzte 15 Minuten)', 'Arbeitsspeicher: 1,7 von 7,6 GB', 'SD-Karte: 14,4 von 29,0 GB (14,6 GB frei)'], 'Auslastung');
gleich(array_map(function ($a) { return round($a['anteil'], 2); }, $e['auslastung']), [0.65, 0.09, 0.22, 0.5], 'Balken');
$e = einblicke($stand($sich([]) + ['platte_gesamt' => 500107, 'platte_frei' => 266776]), $jetzt);
gleich([$lesen($e['auslastung'])[4], round($e['auslastung'][4]['anteil'], 2)], ['USB-Platte: 233 von 500 GB (266 GB frei)', 0.47], 'der fünfte Balken: die USB-Platte');
gleich($lesen(einblicke($stand($sich([]) + ['platte_gesamt' => 500107, 'platte_frei' => 24999]), $jetzt)['auslastung'])[4], '!USB-Platte: 475 von 500 GB (24 GB frei)', 'fast voll');
gleich(count(einblicke($stand($sich(['platte' => 'fehlt'])), $jetzt)['auslastung']), 4, 'ohne eingehängte Platte kein Balken');
gleich(count(einblicke($stand($sich([]) + ['platte_gesamt' => 0, 'platte_frei' => 0]), $jetzt)['auslastung']), 4, 'eine Platte mit 0 GB auch nicht');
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

// „⍽“: ein geschütztes Leerzeichen, damit „12:35 Uhr“ am Handy nicht mitten in der Uhrzeit umbricht.
$nb = function (string $text): string { return str_replace('⍽', "\u{a0}", $text); };

// BackupDrive: ein eigener Eintrag direkt unter den Kontakten (Florian, 23.12.2026), zusammengeschrieben.
$karte_bd = function (array $anders = []) use ($stand, $jetzt, $lesen, $mit_bd): array { return $lesen(einblicke($stand($mit_bd($anders)), $jetzt)['sicherungen']); };
gleich($karte_bd(), ['Pi-Abbild: gestern, 17:25 Uhr (Dauer 40 Min. · nächste am 25.12.)', 'Kontakte: 12:25 Uhr (870 Karten · auch auf der Platte)',
    'BackupDrive: 12:35 Uhr (870 Karten in OneDrive · 2 Stände)', 'USB-Platte: angeschlossen'], 'BackupDrive unter den Kontakten');
gleich($karte_bd(['ergebnis' => 'fehler', 'schritt' => 'hochladen', 'lauf_alter' => 600, 'gut_alter' => 17400 + 86400])[2],
    $nb('!BackupDrive: gescheitert (17:15⍽Uhr beim Hochladen · letzte gute gestern, 12:35⍽Uhr · Näheres: bash ~/Claude/30-backupdrive.sh stand)'), 'gescheitert beim Hochladen');
gleich($karte_bd(['ergebnis' => 'fehler', 'schritt' => 'bauen', 'lauf_alter' => 600, 'gut_alter' => null])[2],
    $nb('!BackupDrive: gescheitert (17:15⍽Uhr beim Bauen der Datei · Näheres: bash ~/Claude/30-backupdrive.sh stand)'), 'gescheitert beim Bauen, noch nie gut');
gleich($karte_bd(['ergebnis' => 'fehler', 'schritt' => null, 'lauf_alter' => null])[2],
    $nb('!BackupDrive: gescheitert (letzte gute 12:35⍽Uhr · Näheres: bash ~/Claude/30-backupdrive.sh stand)'), 'gescheitert, mehr weiß der Melder nicht');
gleich($karte_bd(['aktiv' => true])[2], 'BackupDrive: läuft gerade', 'läuft gerade');
gleich(strpos(einblicke_html($stand($mit_bd(['ergebnis' => 'fehler', 'schritt' => 'hochladen', 'lauf_alter' => 600])), $jetzt),
    '<small class="naeheres"><span>Näheres:</span> <span>bash</span> <span>~/Claude/30-backupdrive.sh</span> <span>stand</span></small>') !== false, true,
    'wo man nachsieht: eine eigene Zeile, Befehle ganz');
gleich($karte_bd(['ergebnis' => 'keins', 'gut_alter' => null, 'lauf_alter' => null, 'staende' => 0])[2], '!BackupDrive: noch kein Stand', 'noch kein Stand');
gleich($karte_bd(['gut_alter' => 3 * 86400 + 60])[2], '!BackupDrive: 16.12.2026, 17:24 Uhr (870 Karten in OneDrive · 2 Stände)', 'überfällig');
gleich($karte_bd(['uhr' => 'aus', 'angemeldet' => false])[2], '!BackupDrive: 12:35 Uhr (870 Karten in OneDrive · 2 Stände · Zeitschaltung ist aus · nicht mehr angemeldet)', 'aus und abgemeldet');
gleich($karte_bd(['karten' => null, 'staende' => 1])[2], 'BackupDrive: 12:35 Uhr (Kontakte in OneDrive · 1 Stand)', 'ohne Kartenzahl, ein Stand');
gleich($karte_bd(['karten' => 1, 'staende' => null])[2], 'BackupDrive: 12:35 Uhr (1 Karte in OneDrive)', 'eine Karte, Stände unbekannt');
gleich($lesen(einblicke($stand(['sicherungen' => ['backupdrive' => $bd]]), $jetzt)['sicherungen']), ['BackupDrive: 12:35 Uhr (870 Karten in OneDrive · 2 Stände)'], 'BackupDrive allein');
gleich(werte_saeubern(['sicherungen' => ['backupdrive' => ['uhr' => 'nie', 'aktiv' => 1, 'ergebnis' => 'laeuft', 'schritt' => 'Pfad /home/q0ochen', 'lauf_alter' => -1,
    'gut_alter' => '5', 'karten' => 2000000, 'staende' => 1.5, 'angemeldet' => 'ja', 'uhr_in' => null, 'fremd' => 'x']]])['sicherungen'],
    ['backupdrive' => ['uhr' => 'aus', 'aktiv' => false, 'ergebnis' => 'keins']], 'Unsinn bei BackupDrive fällt weg');
gleich($sortiert(werte_saeubern(['sicherungen' => ['backupdrive' => $bd]])['sicherungen']['backupdrive']), $sortiert($bd), 'was der Melder von BackupDrive schickt, kommt durch');
gleich(werte_saeubern(['sicherungen' => ['backupdrive' => ['angemeldet' => false]]])['sicherungen']['backupdrive']['angemeldet'], false, '„nicht angemeldet“ geht nicht verloren');

// Die Websites: ein eigener Eintrag unter BackupDrive (Florian, 24.12.2026), mit dem, was ein Archiv enthält, und wann das nächste kommt.
$karte_ws = function (array $anders = [], array $bd_anders = []) use ($stand, $jetzt, $lesen, $mit_ws): array {
    return $lesen(einblicke($stand($mit_ws($anders, $bd_anders)), $jetzt)['sicherungen']);
};
gleich($karte_ws(), ['Pi-Abbild: gestern, 17:25 Uhr (Dauer 40 Min. · nächste am 25.12.)', 'Kontakte: 12:25 Uhr (870 Karten · auch auf der Platte)',
    'BackupDrive: 12:35 Uhr (870 Karten in OneDrive · 2 Stände)', 'Websites: 13:43 Uhr (31,4 MB · 3 Datenbanken, 2913 Dateien · 1 Stand · nächstes am 26.12.)',
    'USB-Platte: angeschlossen'], 'Websites unter BackupDrive');
gleich($karte_ws(['staende' => 4, 'tage' => 3, 'alter' => 3 * 86400 + 13320])[3],
    'Websites: 16.12.2026, 13:43 Uhr (31,4 MB · 3 Datenbanken, 2913 Dateien · 4 Stände · nächstes am 23.12.)', 'vier Stände, das nächste in vier Tagen');
gleich($karte_ws(['tage' => 6, 'alter' => 6 * 86400 + 13320], ['uhr_in' => 600])[3],
    'Websites: 13.12.2026, 13:43 Uhr (31,4 MB · 3 Datenbanken, 2913 Dateien · 1 Stand · nächstes am 20.12.)', 'morgen fällig');
gleich($karte_ws($alt_ws(7, ['staende' => 4]), ['uhr_in' => 600])[3],
    $nb('Websites: 12.12.2026, 13:43 Uhr (31,4 MB · 4 Stände · nächstes heute, 17:35⍽Uhr)'), 'heute fällig, der Lauf kommt noch');
gleich($karte_ws($alt_ws(7, ['staende' => 4, 'ergebnis' => 'gescheitert']))[3],
    $nb('Websites: 12.12.2026, 13:43 Uhr (31,4 MB · 4 Stände · letzter Versuch gescheitert (12:35⍽Uhr) · nächstes morgen, 12:40⍽Uhr · Näheres: backupdrive-websites stand)'),
    'ein gescheiterter Versuch: nicht markiert, aber wo man nachsieht');
gleich($karte_ws($alt_ws(8, ['staende' => 4, 'ergebnis' => 'unvollstaendig', 'luecken' => 1]))[3],
    $nb('Websites: 11.12.2026, 13:43 Uhr (31,4 MB · 4 Stände · letzter Versuch unvollständig (12:35⍽Uhr, 1⍽Teil⍽fehlt) · nächstes morgen, 12:40⍽Uhr · Näheres: backupdrive-websites stand)'),
    'unvollständig, ein Teil fehlt');
gleich($karte_ws($alt_ws(8, ['ergebnis' => 'unvollstaendig', 'luecken' => 3, 'versuch_alter' => 86400 + 17400]))[3],
    $nb('Websites: 11.12.2026, 13:43 Uhr (31,4 MB · 1 Stand · letzter Versuch unvollständig (gestern, 12:35⍽Uhr, 3⍽Teile⍽fehlen) · nächstes morgen, 12:40⍽Uhr · Näheres: backupdrive-websites stand)'),
    'unvollständig, gestern');
gleich($karte_ws($alt_ws(12, ['staende' => 4, 'ergebnis' => 'gescheitert']))[3],
    $nb('!Websites: 07.12.2026, 13:43 Uhr (31,4 MB · 4 Stände · letzter Versuch gescheitert (12:35⍽Uhr) · nächstes morgen, 12:40⍽Uhr · Näheres: backupdrive-websites stand)'),
    'zu alt: markiert');
gleich($karte_ws($alt_ws(12, ['ergebnis' => 'vollstaendig', 'versuch_alter' => 12 * 86400 + 13318]))[3],
    $nb('!Websites: 07.12.2026, 13:43 Uhr (31,4 MB · 1 Stand · nächstes morgen, 12:40⍽Uhr · Näheres: backupdrive-websites stand)'), 'zu alt, ohne Versuch seitdem');
gleich($karte_ws(['staende' => 0, 'tage' => null, 'ergebnis' => 'gescheitert', 'versuch_alter' => 17400])[3],
    $nb('!Websites: noch keins (letzter Versuch gescheitert (12:35⍽Uhr) · nächstes morgen, 12:40⍽Uhr · Näheres: backupdrive-websites stand)'), 'noch keins');
gleich($karte_ws(['tage' => 2, 'alter' => null, 'bytes' => null, 'datenbanken' => null, 'dateien' => null])[3],
    'Websites: 17.12.2026 (1 Stand · nächstes am 24.12.)', 'nur der Name ist bekannt');
gleich($karte_ws(['datenbanken' => 1, 'dateien' => 1, 'bytes' => 50000])[3], 'Websites: 13:43 Uhr (0,1 MB · 1 Datenbank, 1 Datei · 1 Stand · nächstes am 26.12.)', 'Einzahl');
gleich($karte_ws([], ['uhr' => 'aus'])[3], 'Websites: 13:43 Uhr (31,4 MB · 3 Datenbanken, 2913 Dateien · 1 Stand)', 'ohne Zeitschaltung kein „nächstes“');
gleich($karte_ws([], ['ergebnis' => 'fehler', 'schritt' => 'websites', 'lauf_alter' => 600, 'gut_alter' => 17400 + 86400])[2],
    $nb('!BackupDrive: gescheitert (17:15⍽Uhr beim Bauen der Websites · letzte gute gestern, 12:35⍽Uhr · Näheres: backupdrive-websites stand)'),
    'BackupDrive gescheitert an den Websites');
gleich(strpos(einblicke_html($stand($mit_ws($alt_ws(8, ['ergebnis' => 'gescheitert']))), $jetzt), "<span>letzter Versuch gescheitert (12:35\u{a0}Uhr) ·</span>") !== false, true,
    'die Uhrzeit bricht nicht um');
gleich(strpos(einblicke_html($stand($mit_ws($alt_ws(12))), $jetzt),
    '<small class="naeheres"><span>Näheres:</span> <span>backupdrive-websites</span> <span>stand</span></small>') !== false, true, 'Näheres für die Websites');
gleich($lesen(einblicke($stand(['sicherungen' => ['websites' => $ws]]), $jetzt)['sicherungen']),
    ['Websites: 13:43 Uhr (31,4 MB · 3 Datenbanken, 2913 Dateien · 1 Stand · nächstes am 26.12.)'], 'Websites allein');
gleich($lesen(einblicke($stand(['sicherungen' => ['websites' => $alt_ws(8, ['ergebnis' => 'gescheitert'])]]), $jetzt)['sicherungen']),
    [$nb('Websites: 11.12.2026, 13:43 Uhr (31,4 MB · 1 Stand · letzter Versuch gescheitert (12:35⍽Uhr) · Näheres: backupdrive-websites stand)')],
    'allein und fällig: wann der nächste Lauf ist, weiß nur BackupDrive');
gleich(werte_saeubern(['sicherungen' => ['websites' => ['staende' => -1, 'tage' => '3', 'alter' => 1.5, 'bytes' => 3000000000, 'datenbanken' => 3,
    'ergebnis' => 'toll', 'versuch_alter' => 5, 'luecken' => 2, 'meldung' => 'DB000000001: keine Verbindung', 'datei' => 'websites-2026-12-24.zip', 'fremd' => 'x']]])['sicherungen'],
    ['websites' => ['staende' => 0]], 'Unsinn bei den Websites fällt weg, Texte und Namen kommen nie durch');
gleich(werte_saeubern(['sicherungen' => ['websites' => ['staende' => 2, 'tage' => 1, 'ergebnis' => 'vollstaendig', 'luecken' => 2]]])['sicherungen']['websites'],
    ['staende' => 2, 'tage' => 1], 'ein Ergebnis ohne Zeit zählt nicht, Lücken nur bei „unvollständig“');
gleich(werte_saeubern(['sicherungen' => ['websites' => ['staende' => 0, 'alter' => 500, 'bytes' => 5, 'datenbanken' => 3, 'dateien' => 4]]])['sicherungen']['websites'],
    ['staende' => 0], 'ohne vollständiges Archiv keine Angaben dazu');
gleich($sortiert(werte_saeubern(['sicherungen' => ['websites' => $ws]])['sicherungen']['websites']), $sortiert($ws), 'was der Melder von den Websites schickt, kommt durch');
gleich(werte_saeubern(['sicherungen' => ['backupdrive' => ['schritt' => 'websites']]])['sicherungen']['backupdrive']['schritt'], 'websites', 'der neue Schritt kommt durch');

// Die Google-Kalender: ein eigener Eintrag direkt unter den Websites (Florian, 24.12.2026), mit Datum, Kalendern und Einträgen, Ständen
// und wann der nächste kommt. Ein gescheiterter oder unvollständiger Versuch steht mit „Näheres“ da, orange erst nach 40 Tagen.
$karte_kal = function (array $anders = [], array $bd_anders = [], array $ws_anders = []) use ($stand, $jetzt, $lesen, $mit_kal): array {
    return $lesen(einblicke($stand($mit_kal($anders, $bd_anders, $ws_anders)), $jetzt)['sicherungen']);
};
gleich($karte_kal(), ['Pi-Abbild: gestern, 17:25 Uhr (Dauer 40 Min. · nächste am 25.12.)', 'Kontakte: 12:25 Uhr (870 Karten · auch auf der Platte)',
    'BackupDrive: 12:35 Uhr (870 Karten in OneDrive · 2 Stände)', 'Websites: 13:43 Uhr (31,4 MB · 3 Datenbanken, 2913 Dateien · 1 Stand · nächstes am 26.12.)',
    'Kalender: 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · nächster ab 01.01.)', 'USB-Platte: angeschlossen'], 'Kalender unter den Websites');
gleich($karte_kal($alt_kal(18, ['staende' => 3]))[4], 'Kalender: 01.12.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 3 Stände · nächster ab 01.01.)',
    'drei Stände, der nächste im neuen Monat');
gleich($karte_kal($alt_kal(19, ['staende' => 3]))[4], $nb('Kalender: 30.11.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 3 Stände · nächster morgen, 12:40⍽Uhr)'),
    'aus dem Vormonat: fällig, beim nächsten Lauf von BackupDrive');
gleich($karte_kal($alt_kal(19), ['uhr_in' => 600])[4], $nb('Kalender: 30.11.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · nächster heute, 17:35⍽Uhr)'),
    'fällig, der Lauf kommt heute noch');
gleich($karte_kal($alt_kal(25, ['ergebnis' => 'gescheitert']))[4],
    $nb('Kalender: 24.11.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · letzter Versuch gescheitert (12:31⍽Uhr) · nächster morgen, 12:40⍽Uhr · Näheres: kalender-sicherung stand)'),
    'ein gescheiterter Versuch: nicht markiert, aber wo man nachsieht');
gleich($karte_kal($alt_kal(25, ['ergebnis' => 'unvollstaendig', 'luecken' => 1, 'kalender' => null, 'eintraege' => null]))[4],
    $nb('Kalender: 24.11.2026, 12:31 Uhr (1 Stand · letzter Versuch unvollständig (12:31⍽Uhr, 1⍽Kalender⍽fehlt) · nächster morgen, 12:40⍽Uhr · Näheres: kalender-sicherung stand)'),
    'unvollständig, ein Kalender fehlt');
gleich($karte_kal($alt_kal(25, ['ergebnis' => 'unvollstaendig', 'luecken' => 2, 'versuch_alter' => 86400 + 17610]))[4],
    $nb('Kalender: 24.11.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · letzter Versuch unvollständig (gestern, 12:31⍽Uhr, 2⍽Kalender⍽fehlen) · nächster morgen, 12:40⍽Uhr · Näheres: kalender-sicherung stand)'),
    'unvollständig, gestern, zwei fehlen');
gleich($karte_kal($alt_kal(3, ['ergebnis' => 'unvollstaendig', 'luecken' => 0]))[4],
    $nb('Kalender: 16.12.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · letzter Versuch unvollständig (12:31⍽Uhr) · nächster ab 01.01. · Näheres: kalender-sicherung stand)'),
    'unvollständig neben einem vollständigen aus diesem Monat: wie viele fehlten, weiß der Melder nicht');
gleich($karte_kal($alt_kal(40, ['staende' => 2, 'ergebnis' => 'gescheitert']))[4],
    $nb('!Kalender: 09.11.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 2 Stände · letzter Versuch gescheitert (12:31⍽Uhr) · nächster morgen, 12:40⍽Uhr · Näheres: kalender-sicherung stand)'),
    'zu alt: markiert');
gleich($karte_kal($alt_kal(40, ['versuch_alter' => 40 * 86400 + 17610]))[4],
    $nb('!Kalender: 09.11.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · nächster morgen, 12:40⍽Uhr · Näheres: kalender-sicherung stand)'), 'zu alt, ohne Versuch seitdem');
gleich($karte_kal(['staende' => 0, 'tage' => null, 'ergebnis' => 'gescheitert'])[4],
    $nb('!Kalender: noch kein Stand (letzter Versuch gescheitert (12:31⍽Uhr) · nächster morgen, 12:40⍽Uhr · Näheres: kalender-sicherung stand)'), 'noch keiner');
gleich($karte_kal(['tage' => 2, 'alter' => null, 'kalender' => null, 'eintraege' => null])[4], 'Kalender: 17.12.2026 (1 Stand · nächster ab 01.01.)',
    'nur der Name des Ordners ist bekannt');
gleich($karte_kal(['kalender' => 1, 'eintraege' => 1])[4], 'Kalender: 12:31 Uhr (1 Kalender, 1 Eintrag · 1 Stand · nächster ab 01.01.)', 'Einzahl');
gleich(array_map(function (int $n) use ($karte_kal): string { return $karte_kal(['eintraege' => $n])[4]; }, [9999, 10000, 1234567]),
    ['Kalender: 12:31 Uhr (9 Kalender, 9999 Einträge · 1 Stand · nächster ab 01.01.)', 'Kalender: 12:31 Uhr (9 Kalender, 10.000 Einträge · 1 Stand · nächster ab 01.01.)',
        'Kalender: 12:31 Uhr (9 Kalender, 1.234.567 Einträge · 1 Stand · nächster ab 01.01.)'], 'Punkte erst ab fünf Stellen');
gleich($karte_kal(['uhr' => 'aus'])[4], 'Kalender: 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · Zeitschaltung ist aus)',
    'Zeitschaltung von kalender-sicherung aus: kein „nächster“, nicht markiert');
gleich($karte_kal(['uhr' => null])[4], 'Kalender: 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · nächster ab 01.01.)', 'ohne Angabe zur Zeitschaltung');
gleich($karte_kal([], ['uhr' => 'aus'])[4], 'Kalender: 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand)', 'ohne Zeitschaltung von BackupDrive kein „nächster“');
gleich(strpos(einblicke_html($stand($mit_kal($alt_kal(25, ['ergebnis' => 'gescheitert']))), $jetzt), "<span>letzter Versuch gescheitert (12:31\u{a0}Uhr) ·</span>") !== false,
    true, 'die Uhrzeit bricht nicht um');
gleich(strpos(einblicke_html($stand($mit_kal($alt_kal(40))), $jetzt),
    '<small class="naeheres"><span>Näheres:</span> <span>kalender-sicherung</span> <span>stand</span></small>') !== false, true, 'Näheres für die Kalender');
gleich($lesen(einblicke($stand(['sicherungen' => ['kalender' => $kal]]), $jetzt)['sicherungen']),
    ['Kalender: 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · nächster ab 01.01.)'], 'Kalender allein');
gleich($lesen(einblicke($stand(['sicherungen' => ['kalender' => $alt_kal(19)]]), $jetzt)['sicherungen']),
    ['Kalender: 30.11.2026, 12:31 Uhr (9 Kalender, 13.540 Einträge · 1 Stand)'], 'allein und fällig: wann der nächste Lauf ist, weiß nur BackupDrive');
// Rund um den Monatswechsel: am letzten Tag kommt er morgen, im Januar ist der Februar dran.
$um = function (string $wann, array $kalender, array $bd_anders = []) use ($mit, $sich, $bd, $lesen): string {
    $t = (int) strtotime($wann);
    $werte = $mit($sich(['backupdrive' => $bd_anders + $bd, 'kalender' => $kalender]));
    return $lesen(einblicke(aufnehmen(null, $werte, $t), $t)['sicherungen'])[3];
};
gleich($um('2026-12-31 18:00', ['tage' => 7, 'alter' => 7 * 86400 + 20670] + $kal, ['uhr_in' => 66900]),
    $nb('Kalender: 24.12.2026, 12:15 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · nächster morgen, 12:35⍽Uhr)'), 'Silvester: morgen');
gleich($um('2027-01-01 12:00', ['tage' => 8, 'alter' => 8 * 86400 - 900] + $kal, ['uhr_in' => 2100]),
    $nb('Kalender: 24.12.2026, 12:15 Uhr (9 Kalender, 13.540 Einträge · 1 Stand · nächster heute, 12:35⍽Uhr)'), 'Neujahr vor dem Lauf: heute');
gleich($um('2027-01-01 13:00', ['staende' => 2, 'tage' => 0, 'alter' => 1740] + $kal, ['uhr_in' => 84900]),
    'Kalender: 12:31 Uhr (9 Kalender, 13.540 Einträge · 2 Stände · nächster ab 01.02.)', 'Neujahr danach: im Februar');
gleich($um('2027-01-30 13:00', ['staende' => 2, 'tage' => 29, 'alter' => 29 * 86400 + 1740] + $kal, ['uhr_in' => 84900]),
    'Kalender: 01.01.2027, 12:31 Uhr (9 Kalender, 13.540 Einträge · 2 Stände · nächster ab 01.02.)', 'am 30. Januar: noch im Januar');
gleich($um('2027-01-31 13:00', ['staende' => 2, 'tage' => 30, 'alter' => 30 * 86400 + 1740] + $kal, ['uhr_in' => 84900]),
    $nb('Kalender: 01.01.2027, 12:31 Uhr (9 Kalender, 13.540 Einträge · 2 Stände · nächster morgen, 12:35⍽Uhr)'), 'am 31. Januar: morgen');
gleich(werte_saeubern(['sicherungen' => ['kalender' => ['uhr' => 'vielleicht', 'staende' => -1, 'tage' => '3', 'alter' => 1.5, 'kalender' => 9, 'eintraege' => 13540,
    'ergebnis' => 'toll', 'versuch_alter' => 5, 'luecken' => 2, 'namen' => ['Vereinskalender'], 'meldung' => '„Vereinskalender“: die Adresse gilt nicht mehr',
    'adressen' => ['0123456789abcdef' => 'Vereinskalender'], 'datei' => 'Vereinskalender.ics', 'fremd' => 'x']]])['sicherungen'],
    ['kalender' => ['staende' => 0]], 'Unsinn bei den Kalendern fällt weg, Namen und Texte kommen nie durch');
gleich(werte_saeubern(['sicherungen' => ['kalender' => ['staende' => 2, 'tage' => 1, 'ergebnis' => 'unvollstaendig', 'luecken' => 2]]])['sicherungen']['kalender'],
    ['staende' => 2, 'tage' => 1], 'ein Ergebnis ohne Zeit zählt nicht, Lücken nur mit ihm');
gleich(werte_saeubern(['sicherungen' => ['kalender' => ['staende' => 2, 'tage' => 1, 'ergebnis' => 'vollstaendig', 'versuch_alter' => 5, 'luecken' => 2]]])['sicherungen']['kalender'],
    ['staende' => 2, 'tage' => 1, 'ergebnis' => 'vollstaendig', 'versuch_alter' => 5], 'Lücken nur bei „unvollständig“');
gleich(werte_saeubern(['sicherungen' => ['kalender' => ['staende' => 0, 'alter' => 500, 'kalender' => 3, 'eintraege' => 4]]])['sicherungen']['kalender'],
    ['staende' => 0], 'ohne vollständigen Stand keine Angaben dazu');
gleich(werte_saeubern(['sicherungen' => ['kalender' => ['tage' => 1, 'kalender' => 1001, 'eintraege' => 100000001]]])['sicherungen']['kalender'],
    ['staende' => 0, 'tage' => 1], 'zu große Zahlen fallen weg');
gleich($sortiert(werte_saeubern(['sicherungen' => ['kalender' => $kal]])['sicherungen']['kalender']), $sortiert($kal), 'was der Melder von den Kalendern schickt, kommt durch');

// Das Dateifach unter „Dienste“: ein Eintrag aus zwei Diensten am Pi.
gleich(array_column(dienste_liste($stand()), 'name'), ['HeyPi', 'Music Assistant', 'Lautsprecher', 'Druckserver', 'Webserver', 'Kontakte-Server', 'Mail-Abgleich', 'Dateifach'], 'acht Einträge');
gleich(strpos(einblicke_html($stand(), $jetzt), 'Dienste <small>8 von 8 laufen</small>') !== false, true, '8 von 8');
gleich(dienste_liste($stand(['dienste' => ['onedrive' => 'failed']]))[7], ['name' => 'Dateifach', 'zustand' => 'fehlt', 'text' => 'OneDrive-Abgleich läuft nicht'], 'der Abgleich steht');
gleich(dienste_liste($stand(['dienste' => ['dateifach' => 'inactive']]))[7]['text'], 'Upload ins Netz läuft nicht', 'der Upload steht');
gleich(dienste_liste($stand(['dienste' => ['dateifach' => 'inactive', 'onedrive' => 'inactive']]))[7]['text'], 'läuft nicht', 'beides steht');
gleich(dienste_liste($stand(['laeuft' => 120, 'dienste' => ['dateifach' => 'activating']]))[7]['zustand'], 'startet', 'gleich nach dem Start');
$vorher = $gut;
unset($vorher['dienste']['onedrive'], $vorher['dienste']['dateifach']);
$alt = aufnehmen(null, werte_saeubern($vorher), $jetzt);
gleich([count(dienste_liste($alt)), $alt['text']], [7, 'Alles in Ordnung'], 'Melder bis 1.4: ohne Dateifach, wie bisher');
unset($vorher['dienste']['dateifach']);
$vorher['dienste']['onedrive'] = 'failed';
gleich(count(dienste_liste(aufnehmen(null, werte_saeubern($vorher), $jetzt))), 7, 'ein Teil allein ist kein Eintrag');
gleich(werte_saeubern(['dienste' => ['dateifach' => 'failed', 'backupdrive' => 'failed', 'onedrive' => 'active']]), ['dienste' => ['onedrive' => 'active', 'dateifach' => 'failed']],
    'nur überwachte Dienste, in fester Reihenfolge');
gleich(array_column(deuten($mit(['dienste' => ['onedrive' => 'failed']]), $jetzt), 'id'), ['dienst-dateifach-onedrive'], 'Kennung nennt den Teil');
gleich(array_column(deuten($mit(['dienste' => ['onedrive' => 'failed', 'dateifach' => 'failed']]), $jetzt), 'id'), ['dienst-dateifach'], 'beide: wie jeder andere Dienst');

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
gleich($s['tag'], ['seit' => $jetzt, 'temperatur' => [intdiv($jetzt, 600) => 52.1], 'wege' => [[$jetzt, 'kabel']], 'stoerungen' => [], 'neustarts' => [], 'sicherungen' => []], 'die erste Meldung');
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
/** Was beim Ablesen eines Fachs von heute steht: „Wert (Zusatz)“ je Zeile; Uhrzeiten nur bei dem, was in dem Fenster geschah. */
$ablesen = function (array $t, string $uhr, array $zeilen = ['temperatur', 'netz']): string {
    foreach ($t['faecher'] as $f) {
        if (strpos($f['zeit'], 'Heute, ' . $uhr . '–') === 0) {
            return implode('; ', array_map(function ($z) use ($f) { return $f[$z][0] . ($f[$z][1] === '' ? '' : ' (' . $f[$z][1] . ')'); }, $zeilen));
        }
    }
    return '';
};
gleich([count($t['faecher']), $t['faecher'][0]['zeit'], $t['faecher'][143]['zeit']], [144, 'Gestern, 19:10–19:20 Uhr', 'Heute, 19:00–19:10 Uhr'], '24 Stunden in Fächern, das Fenster je Fach');
gleich(array_map(function ($u) use ($t, $ablesen) { return $ablesen($t, $u); }, ['17:10', '17:20', '17:30', '18:00', '18:50', '19:00']),
    ['kein Wert; kein Wert', 'kein Wert; Kabel', 'kein Wert; WLAN (17:35–18:05 Uhr)', 'kein Wert; WLAN (17:35–18:05 Uhr)',
        'kein Wert; keine Meldung (18:13–18:55 Uhr)', 'höchstens 52,1 °C; Vodafone (18:55–19:05 Uhr)'], 'Ablesen: Was heraussticht, geht vor');
gleich(array_map(function ($a) { return [$a['weg'], round($a['links'] * 1440, 1), round($a['breite'] * 1440, 1)]; }, array_slice($t['abschnitte'], 0, 3)),
    [['kabel', 1335.0, 10.0], ['notweg', 1345.0, 30.0], ['kabel', 1375.0, 8.0]], 'Stellen im Band, in Minuten');
$u = $laufen(null, 0, 10, ['netz' => 'notweg']);
gleich($ablesen(tagesverlauf($u, $jetzt + 600), '17:30'), 'höchstens 52,1 °C; WLAN (seit 17:25 Uhr)', 'was noch läuft, hat kein Ende');
gleich($ablesen(tagesverlauf($u, $jetzt + 3600), '18:10'), 'kein Wert; keine Meldung (seit 17:33 Uhr)', 'der Pi ist weg');
$u = $laufen(null, 0, 120, ['je' => function (int $m): array { return ['netz' => $m >= 60 && $m < 80 ? 'notweg' : 'kabel', 'netz_dauer' => $m >= 60 && $m < 80 ? ($m - 60) * 60 : 0,
    'stoerungen_tag' => array_merge($m >= 20 ? [[($m - 20) * 60, ($m - 20) * 60]] : [], $m >= 60 ? [[($m - 59) * 60, ($m - 59) * 60]] : [])]; }]);
$t = tagesverlauf($u, $jetzt + 119 * 60);
gleich([$t['stoerungen'], count($t['punkte']), $ablesen($t, '17:40')], [2, 1, 'höchstens 52,1 °C; Kabel (Störung 17:45 Uhr)'], 'eine Störung mit Notweg danach braucht keinen Punkt');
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
// Was im Band nicht zu sehen ist, braucht keinen Namen: ein „unbekannt“ unter 10 Minuten nennt die Legende so wenig wie die Zeile
// (Florian, 22.12.2026). Ab 10 Minuten nennen es beide.
$u = $laufen(null, 0, 25 * 60, $tagelang);
$u = $laufen($u, 25 * 60, 25 * 60 + 4, ['netz' => 'fehlt'] + $tagelang);
$u = $laufen($u, 25 * 60 + 4, 25 * 60 + 20, $tagelang);
gleich([array_column(tagesverlauf($u, (int) $u['empfangen'])['abschnitte'], 'weg'), $karte($u, (int) $u['empfangen'])],
    [['kabel', 'unbekannt', 'kabel'], ['52 °C', 'immer über Kabel keine Störung', '']], 'kurz unbekannt: im Band, aber ohne Namen');
$u = $laufen(null, 0, 25 * 60, $tagelang);
$u = $laufen($u, 25 * 60, 25 * 60 + 16, ['netz' => 'fehlt'] + $tagelang);
$u = $laufen($u, 25 * 60 + 16, 25 * 60 + 20, $tagelang);
gleich($karte($u, (int) $u['empfangen']), ['52 °C', '16 Min. unbekannt keine Störung', 'Kabel unbekannt'], 'lange unbekannt: mit Namen');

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
gleich($karte($s, $jetzt + 19 * 60), ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr', 'läuft seit 17:31 Uhr', 'Kabel Pi-Abbild'], 'sie läuft, und die Legende sagt, was die Spur zeigt');
$s = $laufen($s, 20, 60, ['je' => $je]);
gleich($s['tag']['sicherungen'], [[$beginn, $ende, 'ok']], 'und endet, auf die Sekunde');
$nun = $jetzt + 59 * 60;
gleich($karte($s, $nun), ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr', 'Pi-Abbild 17:31–18:02 Uhr', 'Kabel Pi-Abbild'], 'die Spur unter dem Band');
$x = simplexml_load_string(tag_html($s, $nun));
$ablesen_s = function (string $uhr) use ($x): string {
    foreach (json_decode((string) $x->script, true) as $f) if (strpos($f['zeit'], 'Heute, ' . $uhr . '–') === 0) return trim(implode(' ', $f['zeilen'][2]));
    return '';
};
gleich([$ablesen_s('17:20'), $ablesen_s('17:30'), $ablesen_s('18:00'), $ablesen_s('18:10')], ['keine', 'Pi-Abbild 17:31–18:02 Uhr', 'Pi-Abbild 17:31–18:02 Uhr', 'keine'], 'Ablesen der Spur');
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
gleich([$s['tag']['sicherungen'], substr_count(tag_html($s, $jetzt + 240), '<span class="lauf fehler"')], [[[$jetzt - 34, $jetzt - 30, 'fehler']], 1], 'gescheitert');
gleich(substr($karte($s, $jetzt + 240)[3], -21), 'Pi-Abbild gescheitert', 'die Legende nennt es');
$s['tag']['sicherungen'][] = [$jetzt + 60, $jetzt + 100, 'abgebrochen'];
gleich(substr($karte($s, $jetzt + 240)[3], -22), 'Pi-Abbild nicht fertig', 'beides in einem Eintrag');
gleich([fach_zeit(strtotime('2026-12-20 23:50'), strtotime('2026-12-21 00:05')), fach_zeit(strtotime('2026-12-21 00:00'), strtotime('2026-12-21 00:05'))],
    ['Gestern, 23:50–00:00 Uhr', 'Heute, 00:00–00:10 Uhr'], 'Fenster von gestern und heute');
gleich(strpos(tag_html($s, $jetzt + 240), '<h2><span class="titel">Letzte 24 Stunden</span><span class="fenster" hidden="hidden"></span></h2>') !== false, true, 'Platz für das Fenster beim Ablesen');
gleich($karte($laufen(null, 0, 4, $sich(['abbild' => ['gut_alter' => 3 * 86400, 'lauf_alter' => 3 * 86400 - 2400]])), $jetzt + 240),
    ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr', ''], 'eine Sicherung von vorgestern braucht keine Spur');

// Neustarts: Der Pi meldet, woran man einen Start erkennt, und nach einem sauberen Herunterfahren auch, wie lange er aus war.
// 17:25 bis 18:23 läuft er (letzte Meldung 18:23:00), fährt um 18:23:40 sauber herunter und startet um 18:24:20 wieder. Die erste
// Meldung danach (18:24:50) kennt den Weg noch nicht, der Wächter startet erst; die Uhr ist auch noch nicht gestellt.
$vor = function (?array $s, int $bis, array $anders = []) use ($laufen): array {
    return $laufen($s, 0, $bis, ['je' => function (int $m) use ($anders): array { return ['start' => 'aaaa1111', 'laeuft' => 3700 + $m * 60] + $anders; }]);
};
$t0 = $jetzt + 58 * 60;            // 18:23:00, die letzte Meldung davor
$an = $t0 + 80;                    // 18:24:20
$melden = function (array $s, int $zeit, array $anders) use ($mit): array {
    return aufnehmen($s, $mit(['start' => 'bbbb2222', 'laeuft' => $zeit - 18 * 3600 - 24 * 60 - 20 + 18 * 3600 + 24 * 60 + 20] + $anders), $zeit);
};
$nach = function (array $s, int $an, int $ab, int $bis, array $anders, ?callable $je = null) use ($mit): array {
    for ($zeit = $ab; $zeit < $bis; $zeit += 120) {
        $s = aufnehmen($s, $mit(['start' => 'bbbb2222', 'laeuft' => $zeit - $an] + ($je === null ? [] : $je($zeit)) + $anders), $zeit);
    }
    return $s;
};
$uhr = function (int $zeit): string { return date('H:i:s', $zeit); };
$sauber = ['sauber' => true];
$s = $vor(null, 60);
$s = $nach($s, $an, $an + 30, $an + 31, $sauber + ['netz' => 'fehlt']);
gleich($s['tag']['neustarts'], [[$an, null, true, $t0, 'bbbb2222']], 'die erste Meldung nach dem Start erkennt ihn');
$s = $nach($s, $an, $an + 150, $an + 151, $sauber + ['aus_dauer' => 40, 'netz_dauer' => 100]);
gleich([$s['tag']['neustarts'], $uhren($s['tag']['wege'])], [[[$an, 40, true, $t0, 'bbbb2222']], ['17:25:00 kabel', '18:24:50 unbekannt', '18:25:10 kabel']],
    'die nächste weiß, wie lange er aus war; der Wächter läuft seit 18:25:10');
$s = $nach($s, $an, $an + 270, $an + 60 * 60, $sauber + ['aus_dauer' => 40]);
gleich(json_decode(json_encode($s), true)['tag']['neustarts'], $s['tag']['neustarts'], 'übersteht das Speichern');
$nun = $an + 59 * 60;
$t = tagesverlauf($s, $nun);
gleich(array_map(function ($a) use ($uhr) { return $uhr($a['beginn']) . ' ' . $a['weg']; }, $t['abschnitte']), ['17:25:00 kabel', '18:23:40 neustart', '18:25:10 kabel'],
    'im Band: vom Herunterfahren, bis der Wächter den Weg wieder kennt');
gleich([$ablesen($t, '18:20'), $ablesen($t, '18:30'), $t['neustarts']], ['höchstens 52,1 °C; Neustart (18:23–18:25 Uhr)', 'höchstens 52,1 °C; Kabel', 1], 'abgelesen');
gleich($karte($s, $nun), ['52 °C seit 17:25 Uhr', 'immer über Kabel seit 17:25 Uhr · 1 Neustart', 'Kabel Neustart'], 'kein Weg, aber gezählt und in der Legende');
gleich(substr_count(tag_html($s, $nun), '<span class="neustart" style="left:'), 1, 'eine Marke im Band');
gleich(deuten($s['werte'], $nun), [], 'ein sauberer Neustart ist kein Alarm');
// Startet der Wächter schneller, weiß schon die erste Meldung den Weg: Er steht noch einmal da, ab da gilt er.
$b = $vor(null, 60);
$b = $nach($b, $an, $an + 30, $an + 270, $sauber + ['aus_dauer' => 40, 'netz_dauer' => 20], function (int $zeit) use ($an): array { return ['netz_dauer' => $zeit - $an - 10]; });
gleich($uhren($b['tag']['wege']), ['17:25:00 kabel', '18:24:30 kabel'], 'derselbe Weg nach dem Neustart');
gleich(array_map(function ($a) use ($uhr) { return $uhr($a['beginn']) . ' ' . $a['weg']; }, tagesverlauf($b, $an + 300)['abschnitte']), ['17:25:00 kabel', '18:23:40 neustart', '18:24:30 kabel'], 'dann bis dahin');
// Ohne sauberes Herunterfahren (Strom weg): ab dem Start, in Orange, und die Zeile sagt es.
$d = $vor(null, 60);
$d = $nach($d, $an, $an + 30, $an + 31, ['sauber' => false, 'netz' => 'fehlt']);
$d = $nach($d, $an, $an + 150, $an + 600, ['sauber' => false, 'aus_dauer' => 40, 'netz_dauer' => 100]);
gleich($d['tag']['neustarts'], [[$an, null, false, $t0, 'bbbb2222']], 'ohne sauberes Ende zählt keine Auszeit');
$t = tagesverlauf($d, $an + 600);
gleich([array_column($t['abschnitte'], 'weg'), $ablesen($t, '18:20')], [['kabel', 'unerwartet', 'kabel'], 'höchstens 52,1 °C; unerwarteter Neustart (18:24–18:25 Uhr)'], 'unerwartet');
gleich([$karte($d, $an + 600)[2], $d['text']], ['Kabel unerwarteter Neustart', 'Unerwarteter Neustart: 18:24 Uhr'], 'Legende und Zeile');
gleich(substr_count(tag_html($d, $an + 600), '<span class="unerwartet"'), 1, 'die Marke in Orange');
// Zwei Stunden aus, sauber: keine Stille, ein langer Neustart.
$an2 = $t0 + 40 + 7200 + 40;
$c = $vor(null, 60);
$c = $nach($c, $an2, $an2 + 30, $an2 + 31, $sauber + ['netz' => 'fehlt']);
$c = $nach($c, $an2, $an2 + 150, $an2 + 600, $sauber + ['aus_dauer' => 7240, 'netz_dauer' => 100]);
$t = tagesverlauf($c, $an2 + 600);
gleich(array_map(function ($a) use ($uhr) { return $uhr($a['beginn']) . ' ' . $a['weg']; }, $t['abschnitte']), ['17:25:00 kabel', '18:23:40 neustart', '20:25:10 kabel'], 'zwei Stunden aus');
gleich($ablesen($t, '19:00'), 'kein Wert; Neustart (18:23–20:25 Uhr)', 'abgelesen mittendrin');
// Ohne sauberes Ende und lange weg: Bis zum Start weiß niemand, was war.
$e2 = $vor(null, 60);
$e2 = $nach($e2, $an2, $an2 + 30, $an2 + 31, ['sauber' => false, 'netz' => 'fehlt']);
$e2 = $nach($e2, $an2, $an2 + 150, $an2 + 600, ['sauber' => false, 'netz_dauer' => 100]);
gleich(array_map(function ($a) use ($uhr) { return $uhr($a['beginn']) . ' ' . $a['weg']; }, tagesverlauf($e2, $an2 + 600)['abschnitte']),
    ['17:25:00 kabel', '18:23:00 still', '20:24:20 unerwartet', '20:25:10 kabel'], 'Stille bis zum Start, dann der Neustart');
// Gerade erst gestartet: Der Neustart läuft noch.
$g = $nach($vor(null, 60), $an, $an + 30, $an + 31, $sauber + ['netz' => 'fehlt']);
gleich($ablesen(tagesverlauf($g, $an + 60), '18:20'), 'höchstens 52,1 °C; Neustart (seit 18:24 Uhr)', 'der Neustart läuft noch');
// Kennt der Wächter den Weg 10 Minuten nach dem Start noch immer nicht, ist das kein Neustart mehr.
$w = $nach($vor(null, 60), $an, $an + 30, $an + 1500, $sauber + ['netz' => 'fehlt']);
$t = tagesverlauf($w, $an + 1500);
gleich(array_map(function ($a) use ($uhr) { return $uhr($a['beginn']) . ' ' . $a['weg']; }, $t['abschnitte']), ['17:25:00 kabel', '18:24:20 neustart', '18:34:20 unbekannt'], 'höchstens 10 Minuten');
gleich([$karte($w, $an + 1500)[1], $w['text']], ['15 Min. unbekannt seit 17:25 Uhr · 1 Neustart', 'Internet-Wächter läuft nicht'], 'und das steht dann auch da');
// Eine Störung kurz vor dem Neustart (18:21, im Fach vor der Marke) bleibt ein Punkt: Der Neustart erklärt sie nicht.
$p = $vor(null, 60);
$p = $nach($p, $an, $an + 30, $an + 270, $sauber + ['aus_dauer' => 40, 'netz_dauer' => 20],
    function (int $zeit) use ($t0): array { return ['stoerungen_tag' => [[$zeit - $t0 + 120, $zeit - $t0 + 120]]]; });
gleich([$p['tag']['stoerungen'], count(tagesverlauf($p, $an + 300)['punkte']), $karte($p, $an + 300)[2]], [[[$t0 - 120, $t0 - 120]], 1, 'Kabel Neustart Störung'],
    'die Störung davor bleibt zu sehen, mit Namen');
// Kommt die erste Meldung erst mehr als 6 Minuten nach dem Start, war bis dahin Stille: Der Weg gilt erst ab ihr, wie sonst nach Stille.
$l = $nach($vor(null, 60), $an, $an + 480, $an + 481, $sauber + ['aus_dauer' => 40, 'netz_dauer' => 420]);
gleich(array_map(function ($a) use ($uhr) { return $uhr($a['beginn']) . ' ' . $a['weg']; }, tagesverlauf($l, $an + 600)['abschnitte']),
    ['17:25:00 kabel', '18:23:40 neustart', '18:32:20 kabel'], 'erste Meldung spät: Neustart bis zu ihr');
// Wann er startete, sagt die Meldung, die am schnellsten ankam. Wirkt der Start früher als die letzte Meldung davor (sie war lange
// unterwegs), gilt die Sekunde nach ihr.
$v = $nach($vor(null, 60), $an + 10, $an + 30, $an + 31, $sauber + ['netz' => 'fehlt']);
$v = $nach($v, $an, $an + 150, $an + 151, $sauber + ['netz_dauer' => 100]);
gleich(array_column($v['tag']['neustarts'], 0), [$an], 'die schnellste Meldung zählt');
gleich(array_column($nach($v, $t0 - 50, $an + 270, $an + 271, $sauber)['tag']['neustarts'], 0), [$t0 + 1], 'nie vor der letzten Meldung davor');
gleich(array_column($nach($vor(null, 60), $t0 - 50, $an + 30, $an + 31, $sauber + ['netz' => 'fehlt'])['tag']['neustarts'], 0), [$t0 + 1], 'auch nicht bei der ersten');
// Länger aus, als seit der letzten Meldung vergangen ist (die Uhren gehen verschieden): ab der letzten Meldung.
$x = $nach($vor(null, 60), $an, $an + 30, $an + 31, $sauber + ['netz' => 'fehlt']);
$x = $nach($x, $an, $an + 150, $an + 600, $sauber + ['aus_dauer' => 200, 'netz_dauer' => 100]);
gleich(array_map(function ($a) use ($uhr) { return $uhr($a['beginn']) . ' ' . $a['weg']; }, tagesverlauf($x, $an + 600)['abschnitte']),
    ['17:25:00 kabel', '18:23:00 neustart', '18:25:10 kabel'], 'Auszeit nie vor der letzten Meldung');
// Gleich nach dem Einrichten neu gestartet: Ein Neustart ist kein Weg, „unbekannt“ bleibt das Einzige, was zu sagen ist.
$k = $laufen(null, 0, 2, ['start' => 'aaaa1111', 'laeuft' => 3700, 'netz' => 'fehlt']);
$k = $nach($k, $jetzt + 200, $jetzt + 230, $jetzt + 231, $sauber + ['netz' => 'fehlt']);
gleich($karte($k, $jetzt + 240)[1], 'unbekannt seit ' . date('H:i', $jetzt) . ' Uhr · 1 Neustart', 'nur unbekannt und ein Neustart');
// Ein Neustart, der vor gut 24 Stunden begann, ragt noch ins Band, zählt aber nicht mehr.
$t = tagesverlauf($nach($w, $an, $an + 86400 + 300, $an + 86400 + 301, $sauber), $an + 86400 + 300);
gleich([$t['abschnitte'][0]['weg'], $t['neustarts']], ['neustart', 0], 'ragt hinein, zählt nicht');
// Nach einem Tag vergessen; ein Melder ohne Kennung (bis Fassung 1.3) und der Wechsel auf 1.4 sind kein Neustart.
gleich($nach($s, $an, $an + 25 * 3600, $an + 25 * 3600 + 1, $sauber)['tag']['neustarts'], [], 'nach einem Tag vergessen');
gleich($laufen($laufen(null, 0, 10), 10, 20, ['start' => 'aaaa1111', 'laeuft' => 9000])['tag']['neustarts'], [], 'der neue Melder ist kein Neustart');
gleich($laufen(null, 0, 10, ['je' => function (int $m): array { return ['laeuft' => 100 + $m]; }])['tag']['neustarts'], [], 'ohne Kennung kein Neustart');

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
