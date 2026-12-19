<?php
/*
 * Statusmonitor für den 1337-Pi: eine Zeile in Grün, Orange oder Rot.
 *   /        die Zeile als Seite, lädt sich jede Minute neu
 *   /?json   dasselbe für HeyPi
 *   /?feed   RSS-Feed, ein Eintrag je Änderung
 */
declare(strict_types=1);
require __DIR__ . '/kern.php';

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
header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
?>
<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="refresh" content="60">
<meta name="color-scheme" content="light dark">
<title><?= x(PUNKT[$s['stufe']] . ' ' . PI_NAME . ': ' . $s['text']) ?></title>
<link rel="alternate" type="application/rss+xml" title="<?= x(PI_NAME . ': Status') ?>" href="?feed">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='7' fill='%23<?= $farbe ?>'/%3E%3C/svg%3E">
<style>
:root { --grund: #f5f5fa; --blass: #5d5b73; --gruen: #15803d; --orange: #b45309; --rot: #b91c1c; color-scheme: light dark; }
@media (prefers-color-scheme: dark) {
  :root { --grund: #14131c; --blass: #a9a7c0; --gruen: #4ade80; --orange: #fb923c; --rot: #f87171; }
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
</main>
</body>
</html>
