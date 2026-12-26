<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tests;

use Nordalux\ToolsApi\Kernel;
use Nordalux\ToolsApi\Tool;
use Nordalux\ToolsApi\ToolCatalog;
use Nyholm\Psr7\ServerRequest;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Http\Message\ResponseInterface;

final class KernelTest extends TestCase
{
    private const string MCP_BODY = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';

    private string $dir;
    private int $now = 1_798_282_800;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/ndl-kernel-' . bin2hex(random_bytes(6));
        mkdir($this->dir);
    }

    protected function tearDown(): void
    {
        gc_collect_cycles();
        array_map(unlink(...), glob($this->dir . '/*'));
        rmdir($this->dir);
    }

    private function send(string $method, string $path, ?string $body = null, array $headers = [], array $config = [], ?ToolCatalog $catalog = null): ResponseInterface
    {
        $config = array_replace(require __DIR__ . '/../mcp-api/config.php', ['data_dir' => $this->dir], $config);
        $headers += ['Host' => 'tools.nordalux.de', 'Content-Type' => 'application/json', 'Accept' => 'application/json, text/event-stream'];
        $request = new ServerRequest($method, "https://tools.nordalux.de$path", $headers, $body, '1.1', ['REMOTE_ADDR' => '203.0.113.5']);

        return (new Kernel($config, $catalog, fn (): int => $this->now))->handle($request);
    }

    private static function json(ResponseInterface $response): array
    {
        return json_decode((string) $response->getBody(), true, flags: JSON_THROW_ON_ERROR);
    }

    private function post(string $route, array $data, array $config = []): ResponseInterface
    {
        return $this->send('POST', "/api/v1$route", json_encode($data, JSON_THROW_ON_ERROR), config: $config);
    }

    private function mcpCall(string $tool, array $arguments, array $config = [], ?ToolCatalog $catalog = null): array
    {
        $body = json_encode(['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => (object) $arguments]], JSON_THROW_ON_ERROR);
        $response = $this->send('POST', '/mcp', $body, ['MCP-Protocol-Version' => '2025-11-25'], $config, $catalog);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());

        return self::json($response);
    }

    private function assertProblem(int $status, string $code, ResponseInterface $response): array
    {
        self::assertSame($status, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame('application/json', $response->getHeaderLine('Content-Type'));
        $error = self::json($response)['error'];
        self::assertSame($code, $error['code']);
        self::assertNotSame('', $error['message']);

        return $error;
    }

    public static function toolExamples(): iterable
    {
        yield 'text_analyze' => ['/text/analyze', ['text' => "a\u{200B}b"], ['length' => 3, 'total' => 1], '/ki-text-cleaner'];
        yield 'text_clean' => ['/text/clean', ['text' => "„a“\u{200B}  b", 'normalize_typography' => true, 'website_cleanup' => true], ['text' => '"a" b', 'total' => 3], '/ki-text-cleaner'];
        yield 'qr_create' => ['/qr', ['type' => 'wifi', 'ssid' => 'Büro', 'password' => 'x', 'level' => 'Q'], ['content' => 'WIFI:T:WPA;S:Büro;P:x;H:false;;'], '/qr-code'];
        yield 'barcode_validate' => ['/barcode/validate', ['format' => 'gtin', 'value' => '4006381333931'], ['valid' => true, 'number' => '4006381333931', 'format' => 'ean13', 'check_digit_added' => false, 'detected' => 'EAN-13'], '/ean-generator'];
        yield 'barcode_create' => ['/barcode', ['format' => 'ean13', 'value' => '400638133393'], ['text' => '4006381333931', 'format' => 'ean13', 'check_digit_added' => true], '/ean-generator'];
    }

    #[DataProvider('toolExamples')]
    public function testEveryToolViaRest(string $route, array $input, array $expected, string $page): void
    {
        $response = $this->post($route, $input);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame('application/json', $response->getHeaderLine('Content-Type'));
        self::assertSame('*', $response->getHeaderLine('Access-Control-Allow-Origin'));
        $data = self::json($response);
        self::assertSame($expected, array_intersect_key($data, $expected));
        self::assertSame("https://tools.nordalux.de$page?utm_source=api", $data['source']['url']);
        self::assertSame(in_array($route, ['/qr', '/barcode'], true), str_starts_with($data['svg'] ?? '', '<svg'));
    }

    #[DataProvider('toolExamples')]
    public function testEveryToolViaMcp(string $route, array $input, array $expected, string $page): void
    {
        $name = $this->dataName();
        $result = $this->mcpCall($name, $input)['result'];
        self::assertFalse($result['isError'] ?? false);
        if (in_array($name, ['qr_create', 'barcode_create'], true)) {
            self::assertArrayNotHasKey('structuredContent', $result);
            self::assertCount(2, $result['content']);
            self::assertStringStartsWith('<svg', $result['content'][0]['text']);
            $data = json_decode($result['content'][1]['text'], true, flags: JSON_THROW_ON_ERROR);
            self::assertArrayNotHasKey('svg', $data);
        } else {
            $data = $result['structuredContent'];
        }
        self::assertSame($expected, array_intersect_key($data, $expected));
        self::assertSame("https://tools.nordalux.de$page?utm_source=mcp", $data['source']['url']);
    }

    public function testToolList(): void
    {
        $tools = array_column(self::json($this->send('POST', '/mcp', self::MCP_BODY, ['MCP-Protocol-Version' => '2025-11-25']))['result']['tools'], null, 'name');
        self::assertEqualsCanonicalizing(['text_analyze', 'text_clean', 'qr_create', 'barcode_validate', 'barcode_create'], array_keys($tools));
        foreach ($tools as $name => $tool) {
            self::assertSame(['readOnlyHint' => true, 'destructiveHint' => false, 'idempotentHint' => true, 'openWorldHint' => false], array_intersect_key($tool['annotations'], array_flip(['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'])));
            self::assertSame(!str_ends_with($name, '_create'), isset($tool['outputSchema']), $name);
        }
    }

    public function testOnlyQrCreateOffersQrCodes(): void
    {
        $tools = array_column(self::json($this->send('POST', '/mcp', self::MCP_BODY, ['MCP-Protocol-Version' => '2025-11-25']))['result']['tools'], null, 'name');
        foreach (['barcode_validate', 'barcode_create'] as $name) {
            self::assertNotContains('qrcode', $tools[$name]['inputSchema']['properties']['format']['enum'], $name);
            self::assertArrayNotHasKey('level', $tools[$name]['inputSchema']['properties'], $name);
        }
        self::assertStringContainsString('use qr_create', $tools['barcode_create']['description']);
        foreach (['/barcode', '/barcode/validate'] as $route) {
            $response = $this->post($route, ['format' => 'qrcode', 'value' => 'a']);
            self::assertSame(400, $response->getStatusCode());
            self::assertStringContainsString('qr_create', self::json($response)['error']['message']);
        }
    }

    public function testMcpToolErrorIsGerman(): void
    {
        $result = $this->mcpCall('barcode_create', ['format' => 'ean13', 'value' => '4006381333932'])['result'];
        self::assertTrue($result['isError']);
        self::assertSame('Falsche Prüfziffer: Erwartet wird 1. Bitte prüfe deine Artikelnummer.', $result['content'][0]['text']);
    }

    public function testInvalidBarcodeIsNotAnError(): void
    {
        $response = $this->post('/barcode/validate', ['format' => 'ean13', 'value' => '4006381333932']);
        self::assertSame(200, $response->getStatusCode());
        $data = self::json($response);
        self::assertFalse($data['valid']);
        self::assertStringContainsString('Falsche Prüfziffer', $data['error']);
        self::assertFalse($this->mcpCall('barcode_validate', ['format' => 'ean13', 'value' => '4006381333932'])['result']['structuredContent']['valid']);
        $this->assertProblem(400, 'format_local_only', $this->post('/barcode/validate', ['format' => 'gs1-128', 'value' => '1']));
    }

    public static function badBodies(): iterable
    {
        yield 'leer' => [''];
        yield 'kaputt' => ['{"text":'];
        yield 'ungültiges UTF-8' => ["{\"text\":\"a\xFF\"}"];
        yield 'halbes Ersatzzeichen' => ['{"text":"\ud800"}'];
        yield 'Liste' => ['["a"]'];
        yield 'Zeichenkette' => ['"a"'];
        yield 'zu tief' => [str_repeat('[', 5000) . str_repeat(']', 5000)];
    }

    #[DataProvider('badBodies')]
    public function testBrokenJson(string $body): void
    {
        $this->assertProblem(400, 'invalid_json', $this->send('POST', '/api/v1/text/clean', $body));
    }

    public function testFieldProblems(): void
    {
        $this->assertProblem(400, 'missing_field', $this->post('/text/clean', []));
        $this->assertProblem(400, 'invalid_type', $this->post('/text/clean', ['text' => 5]));
        $this->assertProblem(400, 'invalid_type', $this->post('/text/clean', ['text' => 'a', 'website_cleanup' => 'false']));
        $this->assertProblem(400, 'unknown_field', $this->post('/text/clean', ['text' => 'a', 'normalise_typography' => true]));
        $error = $this->assertProblem(400, 'invalid_type', $this->post('/barcode', ['format' => 'ean13', 'value' => 9520000000004]));
        self::assertStringContainsString('führende Nullen', $error['message']);
        $this->assertProblem(400, 'addon_local_only', $this->post('/barcode', ['format' => 'ean13', 'value' => '9520000000004', 'addon' => '05']));
        $this->assertProblem(400, 'invalid_type', $this->post('/barcode', ['format' => ['a'], 'value' => '1']));
        $this->assertProblem(413, 'text_too_long', $this->post('/text/clean', ['text' => str_repeat('a', 100_001)]));
    }

    public function testBodyTooLarge(): void
    {
        $this->assertProblem(413, 'body_too_large', $this->send('POST', '/api/v1/text/clean', str_repeat('a', 512 * 1024 + 1)));
        $this->assertProblem(400, 'invalid_json', $this->send('POST', '/api/v1/text/clean', str_repeat('a', 512 * 1024)));
        self::assertSame(413, $this->send('POST', '/mcp', str_repeat('a', 512 * 1024 + 1))->getStatusCode());
    }

    public function testRoutingErrors(): void
    {
        $this->assertProblem(404, 'not_found', $this->send('POST', '/api/v1/xyz', '{}'));
        $this->assertProblem(404, 'not_found', $this->send('GET', '/api/v1'));
        $response = $this->send('GET', '/api/v1/text/clean');
        $this->assertProblem(405, 'method_not_allowed', $response);
        self::assertSame('POST', $response->getHeaderLine('Allow'));
        self::assertSame(405, $this->send('GET', '/mcp')->getStatusCode());
        $preflight = $this->send('OPTIONS', '/api/v1/text/clean');
        self::assertSame([204, '*', 'Content-Type'], [$preflight->getStatusCode(), $preflight->getHeaderLine('Access-Control-Allow-Origin'), $preflight->getHeaderLine('Access-Control-Allow-Headers')]);
    }

    public function testRateLimited(): void
    {
        $limits = ['limits' => ['api' => 1, 'mcp' => 1, 'daily' => 100]];
        self::assertSame(200, $this->post('/text/analyze', ['text' => 'a'], $limits)->getStatusCode());
        $response = $this->post('/text/analyze', ['text' => 'a'], $limits);
        $error = $this->assertProblem(429, 'rate_limited', $response);
        self::assertSame('60', $response->getHeaderLine('Retry-After'));
        self::assertStringContainsString('https://tools.nordalux.de', $error['message']);

        self::assertSame(200, $this->send('POST', '/mcp', self::MCP_BODY, config: $limits)->getStatusCode());
        $response = $this->send('POST', '/mcp', self::MCP_BODY, config: $limits);
        self::assertSame([429, '60'], [$response->getStatusCode(), $response->getHeaderLine('Retry-After')]);
        self::assertSame('2.0', self::json($response)['jsonrpc']);
    }

    public function testKillSwitch(): void
    {
        $mcp = $this->send('POST', '/mcp', self::MCP_BODY, config: ['enabled' => false]);
        self::assertSame([503, 'disabled'], [$mcp->getStatusCode(), self::json($mcp)['error']['data']['code']]);
        foreach (['/api/v1/text/clean', '/api/v1/openapi'] as $path) {
            $this->assertProblem(503, 'disabled', $this->send('POST', $path, '{}', config: ['enabled' => false]));
        }
    }

    public function testStoreUnavailable(): void
    {
        $config = ['data_dir' => $this->dir . '/fehlt'];
        $response = $this->post('/text/analyze', ['text' => 'a'], $config);
        $this->assertProblem(503, 'temporarily_unavailable', $response);
        self::assertSame('30', $response->getHeaderLine('Retry-After'));
        self::assertSame(503, $this->send('POST', '/mcp', self::MCP_BODY, config: $config)->getStatusCode());
    }

    public function testNoIndexNoCookie(): void
    {
        $responses = [
            $this->post('/text/analyze', ['text' => 'a']), $this->send('GET', '/api/v1/openapi'), $this->send('GET', '/api/v1/x'),
            $this->send('OPTIONS', '/api/v1/qr'), $this->send('POST', '/mcp', self::MCP_BODY), $this->send('GET', '/mcp'),
            $this->send('POST', '/mcp', self::MCP_BODY, ['Origin' => 'https://example.com']), $this->send('POST', '/mcp', '{}', config: ['enabled' => false]),
        ];
        self::assertSame(403, $responses[6]->getStatusCode());
        foreach ($responses as $response) {
            self::assertSame('noindex', $response->getHeaderLine('X-Robots-Tag'));
            self::assertSame('no-store', $response->getHeaderLine('Cache-Control'));
            self::assertFalse($response->hasHeader('Set-Cookie'));
            self::assertFalse($response->hasHeader('Mcp-Session-Id'));
        }
    }

    public function testNothingLogged(): void
    {
        $log = $this->dir . '/php.log';
        $old = ini_set('error_log', $log);
        $schema = ['type' => 'object', 'properties' => ['text' => ['type' => 'string']], 'required' => ['text']];
        $catalog = new ToolCatalog([new Tool('kaputt', '/kaputt', 'x', $schema, null, '/', static fn (array $in) => throw new \RuntimeException($in['text']))]);
        try {
            $response = $this->send('POST', '/api/v1/kaputt', '{"text":"GEHEIM-4711"}', catalog: $catalog);
            $mcp = $this->mcpCall('kaputt', ['text' => 'GEHEIM-4711'], catalog: $catalog);
        } finally {
            ini_set('error_log', (string) $old);
        }
        $this->assertProblem(500, 'internal_error', $response);
        self::assertTrue($mcp['result']['isError']);
        $written = file_get_contents($log);
        self::assertSame(2, substr_count($written, 'RuntimeException'));
        foreach (glob($this->dir . '/*') as $file) {
            self::assertStringNotContainsString('GEHEIM-4711', file_get_contents($file));
        }
        self::assertStringNotContainsString('GEHEIM-4711', $response->getBody() . json_encode($mcp));
    }

    public function testUsageIsCounted(): void
    {
        $this->post('/text/analyze', ['text' => 'a']);
        $this->post('/text/analyze', []);
        $this->mcpCall('text_analyze', ['text' => 'a']);
        $this->mcpCall('barcode_create', ['format' => 'ean13', 'value' => '1']);
        $this->send('POST', '/mcp', self::MCP_BODY);
        $rows = (new \PDO('sqlite:' . $this->dir . '/limits.sqlite'))->query('SELECT channel, tool, client, status, count FROM usage ORDER BY channel, tool, status')->fetchAll(\PDO::FETCH_NUM);
        self::assertSame([
            ['api', 'text_analyze', 'unbekannt', 'error', 1],
            ['api', 'text_analyze', 'unbekannt', 'ok', 1],
            ['mcp', 'barcode_create', 'unbekannt', 'error', 1],
            ['mcp', 'text_analyze', 'unbekannt', 'ok', 1],
        ], $rows);
    }

    public function testOpenApi(): void
    {
        $response = $this->send('GET', '/api/v1/openapi');
        self::assertSame(200, $response->getStatusCode());
        $spec = self::json($response);
        self::assertStringStartsWith('3.1', $spec['openapi']);
        self::assertSame(['/api/v1/text/analyze', '/api/v1/text/clean', '/api/v1/qr', '/api/v1/barcode/validate', '/api/v1/barcode'], array_keys($spec['paths']));
    }

    public function testLocalPackageOnlyNamedWhenPublished(): void
    {
        foreach ([false, true] as $published) {
            $config = ['local_package_published' => $published, 'limits' => ['api' => 0, 'mcp' => 100, 'daily' => 100]];
            $texts = [
                self::json($this->send('POST', '/mcp', '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}', config: $config))['result']['instructions'],
                $this->mcpCall('barcode_create', ['format' => 'ean13', 'value' => '9520000000004', 'addon' => '05'], $config)['result']['content'][0]['text'],
                self::json($this->post('/qr', [], $config))['error']['message'],
            ];
            foreach ($texts as $text) {
                self::assertSame($published, str_contains($text, '@nordalux/tools-mcp'), $text);
            }
            $all = $this->send('POST', '/mcp', self::MCP_BODY, config: $config)->getBody() . $this->send('GET', '/api/v1/openapi', config: $config)->getBody();
            self::assertSame($published, str_contains($all, 'tools-mcp'));
        }
    }

    public function testAnnouncesOnlyTools(): void
    {
        $body = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}';
        self::assertSame(['tools'], array_keys(self::json($this->send('POST', '/mcp', $body))['result']['capabilities']));
    }
}
