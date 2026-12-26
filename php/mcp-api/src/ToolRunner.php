<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

use Nordalux\ToolsApi\Limits\UsageCounter;

/** Führt ein Werkzeug aus, zählt den Aufruf und macht aus unerwarteten Fehlern eine neutrale Meldung. */
final class ToolRunner
{
    public function __construct(
        private readonly UsageCounter $usage,
        private readonly string $channel,
        private readonly string $client,
        private readonly string $day,
    ) {
    }

    /**
     * @param array<string,mixed> $input
     * @return array<string,mixed>
     */
    public function run(Tool $tool, array $input): array
    {
        $status = 'error';
        try {
            $result = $tool->run($input, $this->channel);
            $status = 'ok';

            return $result;
        } catch (ToolError $e) {
            throw $e;
        } catch (\Throwable $e) {
            throw self::internal($e);
        } finally {
            try {
                $this->usage->add($this->day, $this->channel, $tool->name, $this->client, $status);
            } catch (ToolError) {
                // Ein verpasster Zählerstand darf kein Ergebnis verhindern.
            }
        }
    }

    /** Protokolliert nur Klasse und Ort, nie die Meldung: Sie könnte eingegebene Inhalte enthalten. */
    public static function internal(\Throwable $e): ToolError
    {
        error_log(sprintf('tools-api: %s in %s:%d', $e::class, $e->getFile(), $e->getLine()));

        return new ToolError('internal_error', 'Interner Fehler. Bitte später erneut versuchen.', 500);
    }
}
