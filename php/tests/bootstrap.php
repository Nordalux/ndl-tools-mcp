<?php

declare(strict_types=1);

require __DIR__ . '/../mcp-api/vendor/autoload.php';

// Der PHP-Teil liest nur seine eigene Kopie der gemeinsamen Regeln.
$target = __DIR__ . '/../mcp-api/shared';
if (!is_dir($target)) {
    mkdir($target);
}
foreach (['characters.json', 'barcode-formats.json'] as $file) {
    copy(__DIR__ . '/../../shared/' . $file, "$target/$file");
}
