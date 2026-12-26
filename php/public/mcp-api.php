<?php

/**
 * Einstieg für /mcp und /api/v1. Läuft unabhängig von der Webseite, ohne Sitzung und ohne Cookie.
 */

declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('memory_limit', '128M');
set_time_limit(15);

$base = dirname(__DIR__) . '/mcp-api';
try {
    require $base . '/vendor/autoload.php';
    (new Nordalux\ToolsApi\Kernel(require $base . '/config.php'))->run();
} catch (Throwable $e) {
    // Nur Klasse und Ort, die Meldung könnte Inhalte der Anfrage enthalten.
    error_log(sprintf('tools-api: %s in %s:%d', $e::class, $e->getFile(), $e->getLine()));
    http_response_code(500);
    header('Content-Type: application/json');
    header('X-Robots-Tag: noindex');
    echo '{"error":{"code":"internal_error","message":"Interner Fehler. Bitte später erneut versuchen."}}';
}
