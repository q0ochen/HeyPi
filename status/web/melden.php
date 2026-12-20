<?php
/*
 * Nimmt die Meldungen des Pi an (POST, JSON). Der Schlüssel steht im Kopf X-Statusmelder-Schluessel;
 * hier liegt nur sein SHA-256-Wert (daten/schluessel.txt), das Einrichtungsskript legt ihn ab.
 */
declare(strict_types=1);
require __DIR__ . '/kern.php';

/** @param array<string, mixed> $inhalt */
function antworten(int $code, array $inhalt): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($inhalt, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
    exit;
}

const MEHR_NICHT = 16384;

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    antworten(405, ['ok' => false, 'fehler' => 'Hier meldet sich nur der Pi.']);
}
$soll = trim((string) @file_get_contents(daten_ordner() . '/schluessel.txt'));
$ist = (string) ($_SERVER['HTTP_X_STATUSMELDER_SCHLUESSEL'] ?? '');
if (preg_match('/^[0-9a-f]{64}$/', $soll) !== 1) {
    antworten(503, ['ok' => false, 'fehler' => 'Noch kein Schlüssel hinterlegt.']);
}
if ($ist === '' || !hash_equals($soll, hash('sha256', $ist))) {
    antworten(403, ['ok' => false, 'fehler' => 'Der Schlüssel stimmt nicht.']);
}
$text = (string) file_get_contents('php://input', false, null, 0, MEHR_NICHT + 1);
$roh = strlen($text) > MEHR_NICHT ? null : json_decode($text, true, 6);
if (!is_array($roh) || ($roh['format'] ?? null) !== 1) {
    antworten(400, ['ok' => false, 'fehler' => 'Die Meldung ist nicht lesbar.']);
}
// Seit 1.1: Fingerabdruck des Schlüssels, mit dem der Link aus HeyPi die Einblicke öffnet.
$einblicke = is_string($roh['einblicke'] ?? null) && preg_match('/^[0-9a-f]{64}$/D', $roh['einblicke']) === 1 ? $roh['einblicke'] : null;
try {
    $stand = meldung_speichern(werte_saeubern($roh), time(), $einblicke);
} catch (Throwable $fehler) {
    antworten(500, ['ok' => false, 'fehler' => $fehler instanceof RuntimeException ? $fehler->getMessage() : 'Interner Fehler.']);
}
antworten(200, ['ok' => true, 'stufe' => $stand['stufe'], 'text' => $stand['text'], 'alle' => $stand['alle']]);
