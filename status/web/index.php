<?php
/*
 * Statusmonitor für den 1337-Pi: eine Zeile in Grün, Orange oder Rot.
 *   /        die Zeile als Seite; mit dem Schlüssel aus HeyPi auch die Werte dahinter (einblicke.php, einblicke.js)
 *   /?json   die Zeile für HeyPi
 *   /?feed   RSS-Feed, ein Eintrag je Änderung
 */
declare(strict_types=1);
require __DIR__ . '/kern.php';
require __DIR__ . '/einblicke.php';

$jetzt = time();
$stand = stand_lesen();
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');
header('Referrer-Policy: no-referrer');

if (isset($_GET['json'])) {
    header('Content-Type: application/json; charset=utf-8');
    // Jede Seite darf die Zeile lesen, auch HeyPi auf dem Pi; mehr steht nicht drin.
    header('Access-Control-Allow-Origin: *');
    echo json_encode(als_json($stand, $jetzt), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
    exit;
}
if (isset($_GET['feed'])) {
    header('Content-Type: application/rss+xml; charset=utf-8');
    echo als_feed($stand, $jetzt, seiten_adresse());
    exit;
}

$s = status_jetzt($stand, $jetzt);
$farbe = ['gruen' => '15803d', 'orange' => 'b45309', 'rot' => 'b91c1c'][$s['stufe']];
// Weitere Hinweise stehen darunter, das „(+1)“ der Kurzfassung braucht es hier nicht.
$titel = $s['alle'][0] ?? $s['text'];
$zeichen = max(12, (int) preg_match_all('/./u', $titel));
$zusatz = [];
if ($s['stufe'] !== 'rot' && $s['seit'] !== null) {
    $zusatz[] = 'seit ' . zeitpunkt($s['seit'], $jetzt);
}
if ($s['stand'] !== null) {
    $zusatz[] = ($s['stufe'] === 'rot' ? 'letzte Meldung ' : 'Stand ') . zeitpunkt($s['stand'], $jetzt);
}
$zugang = zugang($stand, (string) ($_SERVER['HTTP_X_EINBLICKE_SCHLUESSEL'] ?? ''));
header('X-Einblicke: ' . $zugang);
// Falls doch einmal etwas dazwischen zwischenspeichert: Die Seite mit Werten ist eine andere als die ohne.
header('Vary: X-Einblicke-Schluessel');
header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
?>
<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<noscript><meta http-equiv="refresh" content="60"></noscript>
<meta name="color-scheme" content="light dark">
<title><?= x(PUNKT[$s['stufe']] . ' ' . PI_NAME . ': ' . $s['text']) ?></title>
<link rel="alternate" type="application/rss+xml" title="<?= x(PI_NAME . ': Status') ?>" href="?feed">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='7' fill='%23<?= $farbe ?>'/%3E%3C/svg%3E">
<script src="einblicke.js?<?= FASSUNG ?>"></script>
<style>
:root { --grund: #f5f5fa; --flaeche: #fff; --schrift: #1c1b29; --blass: #5d5b73; --rand: #d9d8e6; --balken: #3730a3; --spur: #e4e2fb;
  --warnspur: #fbe3cf; --gruen: #15803d; --orange: #b45309; --rot: #b91c1c; color-scheme: light dark; }
@media (prefers-color-scheme: dark) {
  :root { --grund: #14131c; --flaeche: #1f1e2b; --schrift: #ecebf5; --blass: #a9a7c0; --rand: #36344a; --balken: #8b85f0; --spur: #2f2d4d;
    --warnspur: #46301f; --gruen: #4ade80; --orange: #fb923c; --rot: #f87171; }
}
* { box-sizing: border-box; margin: 0; }
body { background: var(--grund); color: var(--blass); font: 1rem/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  -webkit-text-size-adjust: 100%; }
main { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: .75rem; padding: 1.5rem; text-align: center; }
/* Die Schrift richtet sich nach der Länge, damit der Status auch auf dem Handy in eine Zeile passt. */
h1 { font-size: clamp(1.1rem, calc((100vw - 3rem) / var(--zeichen) * 1.75), 3rem); line-height: 1.2; font-weight: 650;
  letter-spacing: -.01em; text-wrap: balance; }
p span { white-space: nowrap; }
.gruen { color: var(--gruen); } .orange { color: var(--orange); } .rot { color: var(--rot); }
ul { list-style: none; padding: 0; }
a { color: inherit; }

/* Einblicke: oben die Zeile, darunter Karten; auf dem Rechner zwei Spalten. */
.mit-einblicken main { justify-content: flex-start; padding: max(1.5rem, env(safe-area-inset-top)) 1rem max(1rem, env(safe-area-inset-bottom)); }
.mit-einblicken h1 { font-size: clamp(1.1rem, calc((100vw - 3rem) / var(--zeichen) * 1.75), 2.1rem); }
.einblicke { width: 100%; max-width: 46rem; margin: .75rem 0; text-align: left; color: var(--schrift); }
.einblicke, .spalte { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: .75rem; }
@media (min-width: 44rem) { .einblicke { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.karte { padding: .85rem 1rem .8rem; background: var(--flaeche); border: 1px solid var(--rand);
  border-radius: 14px; }
.karte h2 { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: .5rem; font-size: 1rem; font-weight: 650; }
small { color: var(--blass); font-size: .85rem; font-weight: 400; }
.angaben li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: .1rem .75rem; padding: .3rem 0; }
.wert { text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.wert small, .wert span { display: inline-block; }
.naeheres { grid-column: 1 / -1; text-align: right; overflow-wrap: anywhere; } .naeheres span { white-space: nowrap; }
.balken { grid-column: 1 / -1; height: 6px; margin: .15rem 0 .2rem; border-radius: 3px; background: var(--spur); overflow: hidden; }
.balken span { display: block; height: 100%; border-radius: 3px; background: var(--balken); }
.auffaellig .balken { background: var(--warnspur); } .auffaellig .balken span { background: var(--orange); }
.dienste { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 .75rem; }
.dienste li, .frueher li { display: flex; padding: .2rem 0; }
.dienste small, .frueher small { display: block; }
.breit { grid-column: 1 / -1; }
.zeichen { flex: none; width: 1.05em; height: 1.05em; margin-right: .45em; vertical-align: -.16em; fill: none; stroke: currentColor; stroke-width: 1.6;
  stroke-linecap: round; stroke-linejoin: round; }
.dienste .zeichen, .frueher .zeichen { margin-top: .2em; }
.zeichen.gut { color: var(--gruen); } .zeichen.fehlt { color: var(--orange); } .zeichen.rot { color: var(--rot); } .zeichen.startet { color: var(--blass); }
/* Tagesverlauf: Kurve und Band teilen sich die Zeitachse darunter; rechts ist Platz für die Skala. */
.tag { width: 100%; max-width: 46rem; margin-top: .75rem; text-align: left; color: var(--schrift); }
.tag + .einblicke { margin-top: 0; }
.tag .angaben { touch-action: pan-y; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.bild { grid-column: 1 / -1; position: relative; margin-right: 2.6rem; }
.bild > span { position: absolute; }
.bild small { position: absolute; font-size: .75rem; line-height: 1; white-space: nowrap; font-variant-numeric: tabular-nums; }
.kurve { height: 6rem; margin-top: .6rem; margin-bottom: .5rem; }
.kurve svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; fill: none; stroke: var(--balken); stroke-width: 2;
  stroke-linecap: round; stroke-linejoin: round; }
.kurve path { vector-effect: non-scaling-stroke; }
.linie { left: 0; right: 0; border-top: 1px solid var(--rand); }
.linie small { left: 100%; top: -.4rem; padding-left: .4rem; }
.stunde { top: 0; bottom: 0; border-left: 1px solid var(--rand); }
.grenze { left: 0; right: 0; border-top: 1.5px dashed var(--blass); }
.grenze small { left: 0; bottom: .25rem; padding-right: .3rem; background: var(--flaeche); }
.punkt, .stoerung { width: 8px; height: 8px; margin: -4px; border-radius: 50%; background: var(--balken); box-shadow: 0 0 0 2px var(--flaeche); }
.zeiger { display: none; top: 0; bottom: 0; border-left: 1px solid var(--schrift); }
.band { height: 14px; margin-top: .35rem; }
.band::before { content: ""; position: absolute; inset: 5px 0; border-radius: 2px; background: var(--spur); }
.notweg, .ausweich, .still, .unbekannt { top: 0; bottom: 0; min-width: 3px; border-radius: 2px; box-shadow: 0 0 0 1px var(--flaeche); }
.kabel, .heim { top: 5px; bottom: 5px; border-radius: 2px; background: var(--gruen); }
/* Orange und Rot liegen nah beieinander, darum ist „keine Meldung“ ein leerer Kasten. */
.notweg { background: var(--orange); } .still { min-width: 5px; border: 2px solid var(--rot); background: var(--flaeche); } .unbekannt { background: var(--blass); }
.ausweich { background: repeating-linear-gradient(135deg, var(--orange) 0 2px, var(--warnspur) 2px 4px); }
/* Ein Neustart ragt über das Band hinaus: Der Pi war kurz weg. Nach einem unerwarteten Ende in Orange. */
.neustart, .unerwartet { top: -3px; bottom: -3px; min-width: 3px; border-radius: 1px; background: var(--schrift); box-shadow: 0 0 0 1px var(--flaeche); }
.unerwartet { background: var(--orange); }
.stoerung { top: 50%; background: var(--orange); }
/* Sicherungen: eine schmale Spur, nur wenn in den 24 Stunden eine lief. */
.spur { height: 10px; margin-top: .35rem; }
.spur::before { content: ""; position: absolute; inset: 4px 0; border-radius: 2px; background: var(--spur); }
.lauf { top: 0; bottom: 0; min-width: 4px; border-radius: 2px; background: var(--balken); box-shadow: 0 0 0 1px var(--flaeche); }
.lauf.fehler, .lauf.abgebrochen { background: var(--orange); }
.uhrzeiten { position: relative; height: 1.1rem; margin-right: 2.6rem; color: var(--blass); font-size: .75rem; }
.uhrzeiten span { position: absolute; transform: translateX(-50%); }
.legende { display: flex; flex-wrap: wrap; gap: .1rem .9rem; margin-top: .4rem; color: var(--blass); font-size: .85rem; }
.legende span { display: flex; align-items: center; gap: .4rem; white-space: normal; }
.legende i { width: 12px; height: 12px; margin: 0; }
.legende .kabel, .legende .heim { height: 4px; }
.legende .stoerung { width: 8px; height: 8px; }
.legende .neustart, .legende .unerwartet { width: 4px; height: 15px; }
/* Beim Ablesen bleibt der Platz der Zusammenfassung stehen, sonst rutscht die Kurve unter dem Finger weg. */
.tag .wert { grid-area: 1 / 2; }
.dann, .liest .wert { visibility: hidden; }
.liest .dann { visibility: visible; }
.liest .zeiger { display: block; }
/* Der Pi ist weg: alte Werte ohne Grün und ohne Farbe im Balken. */
.von-vorhin .zeichen.gut { color: var(--blass); } .von-vorhin .balken span { background: var(--blass); }
.nurvorlesen { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
</head>
<body>
<main>
<p><?= x(PI_NAME) ?></p>
<h1 class="<?= $s['stufe'] ?>" style="--zeichen: <?= $zeichen ?>"><?= x($titel) ?></h1>
<?php if (count($s['alle']) > 1): ?>
<ul>
<?php foreach (array_slice($s['alle'], 1) as $weiterer): ?>
<li><?= x($weiterer) ?></li>
<?php endforeach ?>
</ul>
<?php endif ?>
<p><?php foreach ($zusatz as $teil): ?><span><?= x($teil) ?></span> · <?php endforeach ?><a href="?feed">RSS</a></p>
<p class="getrennt" hidden>Keine Verbindung zur Statusseite, die Anzeige ist nicht aktuell.</p>
<?php if ($zugang === 'ja' && $stand !== null): ?>
<?= einblicke_html($stand, $jetzt) ?>
<?php elseif ($zugang === 'nein'): ?>
<p>Mit diesem Schlüssel gehen die Einblicke nicht auf. Tipp in HeyPi in 2 Minuten noch einmal auf die Zeile.</p>
<?php elseif ($zugang === 'offen' && $stand !== null): ?>
<p>Die Einblicke kommen mit der nächsten Meldung des Pi, spätestens in 2 Minuten.</p>
<?php endif ?>
</main>
</body>
</html>
