<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

/** Liest die JSON-Eingabe einer API-Route und ruft das Werkzeug auf. */
final class RestApi
{
    /** @return array<string,mixed> */
    public static function call(Tool $tool, string $body, ToolRunner $runner): array
    {
        try {
            $input = json_decode($body, true, 8, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            $input = null;
        }
        if (!is_array($input) || ($input !== [] && array_is_list($input))) {
            throw new ToolError('invalid_json', 'Bitte ein gültiges JSON-Objekt in UTF-8 senden.');
        }

        return $runner->run($tool, $input);
    }
}
