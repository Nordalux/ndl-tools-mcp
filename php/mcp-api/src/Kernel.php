<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

use Nordalux\ToolsApi\Limits\RateLimiter;
use Nordalux\ToolsApi\Limits\Store;
use Nordalux\ToolsApi\Limits\UsageCounter;
use Nyholm\Psr7\Factory\Psr17Factory;
use Nyholm\Psr7Server\ServerRequestCreator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** Verteilt Anfragen auf MCP und API. Notschalter, Größe und Grenzen gelten für beide. */
final class Kernel
{
    private readonly Psr17Factory $factory;
    private readonly LocalPackage $local;
    private readonly ToolCatalog $catalog;
    private readonly \Closure $clock;

    /** @param array{enabled:bool,allowed_hosts:list<string>,max_body_bytes:int,limits:array{api:int,mcp:int,daily:int},data_dir:string,local_package_published:bool} $config */
    public function __construct(private readonly array $config, ?ToolCatalog $catalog = null, ?\Closure $clock = null)
    {
        $this->factory = new Psr17Factory();
        $this->local = new LocalPackage($config['local_package_published']);
        $this->catalog = $catalog ?? ToolCatalog::standard($this->local);
        $this->clock = $clock ?? time(...);
    }

    public function run(): void
    {
        $f = $this->factory;
        $request = (new ServerRequestCreator($f, $f, $f, $f))->fromGlobals();
        // The creator adds the Host header twice (from the URI and from the headers), which the host check rejects.
        $request = $request->withHeader('Host', (string) ($_SERVER['HTTP_HOST'] ?? ''));
        $response = $this->handle($request);
        http_response_code($response->getStatusCode());
        foreach ($response->getHeaders() as $name => $values) {
            foreach ($values as $i => $value) {
                header("$name: $value", $i === 0);
            }
        }
        echo $response->getBody();
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $path = rtrim($request->getUri()->getPath(), '/');
        $mcp = $path === '/mcp';
        try {
            $response = $this->dispatch($request, $path, $mcp);
        } catch (ToolError $e) {
            $response = $this->error($e, $mcp);
        } catch (\Throwable $e) {
            $response = $this->error(ToolRunner::internal($e), $mcp);
        }
        if (!$mcp) {
            $response = $response
                ->withHeader('Access-Control-Allow-Origin', '*')
                ->withHeader('Access-Control-Expose-Headers', 'Retry-After');
        }

        return $response->withHeader('X-Robots-Tag', 'noindex')->withHeader('Cache-Control', 'no-store');
    }

    private function dispatch(ServerRequestInterface $request, string $path, bool $mcp): ResponseInterface
    {
        if (!$this->config['enabled']) {
            throw new ToolError('disabled', 'Die Schnittstelle ist zurzeit abgeschaltet. Die Tools gibt es weiter auf ' . LocalPackage::SITE . '.', 503);
        }
        if ($mcp) {
            $body = $this->body($request);
            $runner = $this->admit($request, 'mcp', $this->clientName($body));

            return (new McpEndpoint($this->catalog, $this->local, $this->config))->handle($request->withBody($this->factory->createStream($body)), $runner);
        }

        $route = str_starts_with($path, '/api/v1/') ? substr($path, 7) : '';
        $tool = $this->catalog->byRoute($route);
        if ($tool === null && $route !== '/openapi') {
            throw new ToolError('not_found', 'Diese Adresse gibt es nicht. Alle Routen stehen unter ' . LocalPackage::SITE . '/api/v1/openapi.', 404);
        }
        $allowed = $tool === null ? 'GET' : 'POST';
        if ($request->getMethod() === 'OPTIONS') {
            return $this->factory->createResponse(204)
                ->withHeader('Access-Control-Allow-Methods', $allowed)
                ->withHeader('Access-Control-Allow-Headers', 'Content-Type')
                ->withHeader('Access-Control-Max-Age', '86400');
        }
        if ($request->getMethod() !== $allowed && !($allowed === 'GET' && $request->getMethod() === 'HEAD')) {
            return $this->error(new ToolError('method_not_allowed', "Diese Adresse erwartet $allowed.", 405), false)->withHeader('Allow', $allowed);
        }
        if ($tool === null) {
            return $this->json(200, OpenApi::build($this->catalog));
        }
        $body = $this->body($request);

        return $this->json(200, RestApi::call($tool, $body, $this->admit($request, 'api', null)));
    }

    /** Prüft die Grenzen und liefert den Ausführer für diesen Aufruf. */
    private function admit(ServerRequestInterface $request, string $channel, ?string $client): ToolRunner
    {
        $now = ($this->clock)();
        $store = new Store($this->config['data_dir'] . '/limits.sqlite');
        $wait = (new RateLimiter($store, $this->config['limits']))->check($channel, (string) ($request->getServerParams()['REMOTE_ADDR'] ?? ''), $now);
        if ($wait !== null) {
            throw new ToolError('rate_limited', "Zu viele Aufrufe. Bitte in $wait Sekunden erneut versuchen. " . ($this->config['local_package_published'] ? 'Ohne Begrenzung: npx @nordalux/tools-mcp' : 'Ohne Begrenzung auf der Webseite: ' . LocalPackage::SITE), 429, $wait);
        }
        $day = (new \DateTimeImmutable("@$now"))->setTimezone(new \DateTimeZone('Europe/Berlin'))->format('Y-m-d');

        return new ToolRunner(new UsageCounter($store), $channel, UsageCounter::client($client ?? $request->getHeaderLine('User-Agent')), $day);
    }

    private function body(ServerRequestInterface $request): string
    {
        $max = $this->config['max_body_bytes'];
        $stream = $request->getBody();
        if ($stream->isSeekable()) {
            $stream->rewind();
        }
        $body = '';
        while (!$stream->eof() && strlen($body) <= $max) {
            $body .= $stream->read(min(65_536, $max + 1 - strlen($body)));
        }
        if (strlen($body) > $max) {
            throw new ToolError('body_too_large', 'Die Anfrage ist zu groß. Erlaubt sind höchstens ' . intdiv($max, 1024) . ' KB.', 413);
        }

        return $body;
    }

    /** Name des Programms aus der Anfrage. Ältere Clients nennen ihn nur beim Verbinden, dann zählt der User-Agent. */
    private function clientName(string $body): ?string
    {
        $name = json_decode($body, true)['params']['_meta']['io.modelcontextprotocol/clientInfo']['name'] ?? null;

        return is_string($name) ? $name : null;
    }

    private function error(ToolError $e, bool $mcp): ResponseInterface
    {
        $error = ['code' => $e->errorCode, 'message' => $e->getMessage()];
        $data = $mcp
            ? ['jsonrpc' => '2.0', 'id' => null, 'error' => ['code' => -32000, 'message' => $error['message'], 'data' => ['code' => $error['code']]]]
            : ['error' => $error];
        $response = $this->json($e->status, $data);

        return $e->retryAfter === null ? $response : $response->withHeader('Retry-After', (string) $e->retryAfter);
    }

    /** @param array<string,mixed> $data */
    private function json(int $status, array $data): ResponseInterface
    {
        return $this->factory->createResponse($status)
            ->withHeader('Content-Type', 'application/json')
            ->withBody($this->factory->createStream(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)));
    }
}
