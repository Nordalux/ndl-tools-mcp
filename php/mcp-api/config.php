<?php

return [
    // Notschalter: false schaltet /mcp und /api/v1 ab, die Webseite läuft weiter.
    'enabled' => true,
    'allowed_hosts' => ['tools.nordalux.de', 'localhost'],
    'max_body_bytes' => 512 * 1024,
    // Aufrufe je Adresse und Minute, dazu alle Aufrufe zusammen pro Tag.
    'limits' => ['api' => 30, 'mcp' => 300, 'daily' => 20_000],
    'data_dir' => __DIR__ . '/data',
    // Erst auf true stellen, wenn das Paket bei npm verfügbar ist.
    'local_package_published' => false,
];
