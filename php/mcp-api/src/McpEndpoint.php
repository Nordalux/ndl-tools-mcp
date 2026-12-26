<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

use Mcp\Schema\Content\TextContent;
use Mcp\Schema\Result\CallToolResult;
use Mcp\Schema\ServerCapabilities;
use Mcp\Schema\ToolAnnotations;
use Mcp\Server\Capability\Registry\ElementReference;
use Mcp\Server\Capability\Registry\ReferenceHandlerInterface;
use Mcp\Server\Exception\ToolCallException;
use Mcp\Server\Server;
use Mcp\Server\Transport\Http\Middleware\DnsRebindingProtectionMiddleware;
use Mcp\Server\Transport\StreamableHttpTransport;
use Nyholm\Psr7\Factory\Psr17Factory;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** Bietet den Katalog als MCP-Server an, ohne Sitzungen. */
final class McpEndpoint
{
    /** @param array<string,mixed> $config */
    public function __construct(private readonly ToolCatalog $catalog, private readonly LocalPackage $local, private readonly array $config)
    {
    }

    public function handle(ServerRequestInterface $request, ToolRunner $runner): ResponseInterface
    {
        $factory = new Psr17Factory();
        $builder = Server::builder()
            ->setServerInfo('nordalux-tools', '1.0.0', websiteUrl: LocalPackage::SITE, title: 'Nordalux Tools')
            ->setInstructions('Free tools by Nordalux: clean invisible characters from text, create QR codes and barcodes as SVG, validate GTIN check digits. Inputs are processed and not stored. Error messages are in German. Image, audio and video conversion, GS1 codes and PNG output are not available here. ' . $this->local->englishHint())
            // Ohne Angabe kündigt das SDK auch "completions" an, die es hier nicht gibt.
            ->setCapabilities(new ServerCapabilities(tools: true, resources: false, prompts: false))
            ->setReferenceHandler($this->referenceHandler($runner));
        foreach ($this->catalog->all() as $tool) {
            $builder->addTool(
                $tool->handler,
                name: $tool->name,
                description: $tool->description,
                annotations: new ToolAnnotations(readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false),
                inputSchema: $tool->inputSchema,
                outputSchema: $tool->outputSchema,
            );
        }

        return $builder->build()->run(new StreamableHttpTransport(
            $request,
            $factory,
            $factory,
            middleware: [new DnsRebindingProtectionMiddleware($this->config['allowed_hosts'], [], $factory, $factory)],
            maxBodyBytes: $this->config['max_body_bytes'],
        ));
    }

    private function referenceHandler(ToolRunner $runner): ReferenceHandlerInterface
    {
        return new class($this->catalog, $runner) implements ReferenceHandlerInterface {
            public function __construct(private readonly ToolCatalog $catalog, private readonly ToolRunner $runner)
            {
            }

            public function handle(ElementReference $reference, array $arguments): mixed
            {
                $name = $arguments['_request']->name;
                unset($arguments['_session'], $arguments['_request']);
                try {
                    $result = $this->runner->run($this->catalog->byName($name), $arguments);
                } catch (ToolError $e) {
                    throw new ToolCallException($e->getMessage());
                }
                if (!isset($result['svg'])) {
                    return $result;
                }
                // SVG nur einmal senden: als eigener Textblock, die übrigen Felder als JSON dahinter.
                $svg = $result['svg'];
                unset($result['svg']);

                return new CallToolResult([
                    new TextContent($svg),
                    new TextContent(json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)),
                ]);
            }
        };
    }
}
