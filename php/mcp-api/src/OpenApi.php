<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

/** Beschreibung der API nach OpenAPI 3.1, aus dem Katalog erzeugt. */
final class OpenApi
{
    /** @return array<string,mixed> */
    public static function build(ToolCatalog $catalog): array
    {
        $json = static fn (array $schema): array => ['content' => ['application/json' => ['schema' => $schema]]];
        $error = ['$ref' => '#/components/responses/Error'];
        $paths = [];
        foreach ($catalog->all() as $tool) {
            $output = $tool->outputSchema ?? ['type' => 'object', 'properties' => ['svg' => ['type' => 'string', 'description' => 'SVG image']], 'required' => ['svg'], 'additionalProperties' => true];
            $body = $json($tool->inputSchema);
            $body['content']['application/json']['example'] = $tool->example;
            $paths["/api/v1$tool->route"] = ['post' => [
                'operationId' => $tool->name,
                'description' => $tool->description,
                'requestBody' => ['required' => true] + $body,
                'responses' => ['200' => ['description' => 'Result'] + $json($output), '400' => $error, '413' => $error, '429' => $error, '503' => $error],
            ]];
        }

        return [
            'openapi' => '3.1.0',
            'info' => ['title' => 'Nordalux Tools API', 'version' => '1.0.0', 'description' => 'Free tools by Nordalux. Inputs are processed and not stored. Error messages are in German.'],
            'servers' => [['url' => LocalPackage::SITE]],
            'paths' => $paths,
            'components' => ['responses' => ['Error' => ['description' => 'Error'] + $json([
                'type' => 'object',
                'properties' => ['error' => ['type' => 'object', 'properties' => ['code' => ['type' => 'string'], 'message' => ['type' => 'string']], 'required' => ['code', 'message']]],
                'required' => ['error'],
            ])]],
        ];
    }
}
