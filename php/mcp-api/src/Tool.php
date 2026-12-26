<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

/** Ein Werkzeug, das über MCP und API gleich funktioniert. */
final class Tool
{
    /**
     * @param array<string,mixed>                               $inputSchema
     * @param ?array<string,mixed>                              $outputSchema nur bei rein strukturierten Ergebnissen
     * @param string                                            $sourcePath   Seite des Werkzeugs auf der Webseite
     * @param \Closure(array<string,mixed>):array<string,mixed> $handler
     * @param array<string,mixed>                               $example
     */
    public function __construct(
        public readonly string $name,
        public readonly string $route,
        public readonly string $description,
        public readonly array $inputSchema,
        public readonly ?array $outputSchema,
        public readonly string $sourcePath,
        public readonly \Closure $handler,
        public readonly string $sourceName = 'Nordalux Tools',
        public readonly array $example = [],
    ) {
    }

    /**
     * Prüft die Felder gegen das Schema und führt das Werkzeug aus.
     *
     * @param array<string,mixed> $input
     * @return array<string,mixed>
     */
    public function run(array $input, string $channel): array
    {
        $properties = $this->inputSchema['properties'];
        foreach ($input as $name => $value) {
            // Zusätze und Zahlen als Barcode erklärt das Werkzeug selbst mit einer eigenen Meldung.
            if ($name === 'addon' && isset($properties['format'])) {
                continue;
            }
            $type = $properties[$name]['type'] ?? throw new ToolError('unknown_field', 'Unbekanntes Feld. Erlaubt sind: ' . implode(', ', array_keys($properties)) . '.');
            if ($name !== 'value' && !($type === 'boolean' ? is_bool($value) : is_string($value))) {
                throw new ToolError('invalid_type', "Das Feld $name muss " . ($type === 'boolean' ? 'true oder false' : 'eine Zeichenkette') . ' sein.');
            }
        }
        foreach ($this->inputSchema['required'] as $name) {
            if (!array_key_exists($name, $input)) {
                throw new ToolError('missing_field', "Das Feld $name fehlt.");
            }
        }

        return ($this->handler)($input) + ['source' => ['name' => $this->sourceName, 'url' => LocalPackage::SITE . $this->sourcePath . "?utm_source=$channel"]];
    }
}
