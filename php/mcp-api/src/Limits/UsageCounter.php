<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Limits;

/** Anonyme Tageszähler: wie oft welches Werkzeug über welchen Weg lief. */
final class UsageCounter
{
    private const array CLIENTS = ['claude' => 'claude', 'chatgpt' => 'chatgpt', 'openai' => 'chatgpt', 'cursor' => 'cursor', 'vscode' => 'vscode', 'visual studio code' => 'vscode', 'gemini' => 'gemini'];

    public function __construct(private readonly Store $store)
    {
    }

    public function add(string $day, string $channel, string $tool, string $client, string $status): void
    {
        $this->store->write(static fn (\PDO $db): bool => $db
            ->prepare('INSERT INTO usage (day, channel, tool, client, status, count) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1')
            ->execute([$day, $channel, $tool, $client, $status]));
    }

    /** Nur bekannte Namen werden gespeichert, damit über den Client-Namen keine Inhalte in die Datenbank gelangen. */
    public static function client(?string $name): string
    {
        if ($name === null || $name === '') {
            return 'unbekannt';
        }
        foreach (self::CLIENTS as $part => $client) {
            if (stripos($name, $part) !== false) {
                return $client;
            }
        }

        return 'sonstige';
    }
}
