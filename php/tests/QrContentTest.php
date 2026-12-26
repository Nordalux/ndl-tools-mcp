<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tests;

use Nordalux\ToolsApi\ToolError;
use Nordalux\ToolsApi\Tools\QrContent;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class QrContentTest extends TestCase
{
    public static function websiteCases(): iterable
    {
        foreach (json_decode(file_get_contents(__DIR__ . '/../../shared/fixtures/qr.json'), true, flags: JSON_THROW_ON_ERROR) as $i => $case) {
            yield "$i {$case['type']}" => [$case];
        }
    }

    #[DataProvider('websiteCases')]
    public function testMatchesWebsite(array $case): void
    {
        if (($case['fields']['url'] ?? '') === 'https://a b.de') {
            // Gewollte Abweichung: Chrome macht daraus eine unbrauchbare Adresse, der URL-Standard verbietet sie.
            $this->assertError('invalid_url', null, 'url', $case['fields']);

            return;
        }
        if (isset($case['error'])) {
            // Bei ungültigen Adressen zeigt die Webseite die englische Meldung des Browsers.
            $message = str_starts_with($case['error'], 'Failed to construct') ? 'Bitte eine gültige Website-Adresse eingeben.' : $case['error'];
            $this->assertError(null, $message, $case['type'], $case['fields']);

            return;
        }
        $expected = $case['content'];
        if ($case['type'] === 'email' && preg_match('/\?(subject|body)=/', $expected)) {
            // Gewollte Abweichung: Mailprogramme zeigen "+" als Plus, nur %20 ist dort ein Leerzeichen (RFC 6068).
            [$address, $query] = explode('?', $expected, 2);
            $expected = $address . '?' . str_replace('+', '%20', $query);
        }
        self::assertSame($expected, (new QrContent())->build($case['type'], $case['fields']));
    }

    public function testLimits(): void
    {
        $qr = new QrContent();
        self::assertSame(2000, strlen($qr->build('text', ['text' => str_repeat('a', 2000)])));
        $this->assertError('content_too_long', null, 'text', ['text' => str_repeat('a', 2001)]);
        $this->assertError('content_too_long', null, 'text', ['text' => str_repeat('😀', 700)]);
        $this->assertError('content_too_long', null, 'url', ['url' => 'https://a.de/' . str_repeat('ä', 1000)]);
    }

    public function testWrongTypes(): void
    {
        $this->assertError('unknown_type', null, 'vcard', []);
        $this->assertError('invalid_type', null, 'phone', ['number' => 49123456]);
        $this->assertError('invalid_type', null, 'wifi', ['ssid' => 'a', 'password' => 'b', 'hidden' => 'false']);
        $this->assertError('invalid_wifi_security', null, 'wifi', ['ssid' => 'a', 'password' => 'b', 'security' => 'WPA;P:x']);
        $this->assertError('invalid_text', null, 'text', ['text' => "a\xFF"]);
        self::assertSame('WIFI:T:WPA;S:a;P:b;H:false;;', (new QrContent())->build('wifi', ['ssid' => "a\n", 'password' => 'b']));
    }

    private function assertError(?string $code, ?string $message, string $type, array $fields): void
    {
        try {
            (new QrContent())->build($type, $fields);
        } catch (ToolError $e) {
            self::assertSame($code ?? $e->errorCode, $e->errorCode);
            self::assertSame($message ?? $e->getMessage(), $e->getMessage());
            self::assertSame(400, $e->status);

            return;
        }
        self::fail('kein Fehler');
    }

    /** Die Länge muss vor dem Zerlegen geprüft werden, das bei langen Hostnamen sehr teuer ist. */
    public function testOverlongUrlIsRejectedBeforeParsing(): void
    {
        $start = microtime(true);
        try {
            (new QrContent())->build('url', ['url' => 'https://' . str_repeat('ü.', 165_000) . 'de']);
            self::fail('kein Fehler');
        } catch (ToolError $e) {
            self::assertSame('content_too_long', $e->errorCode);
        }
        self::assertLessThan(0.2, microtime(true) - $start);
    }
}
