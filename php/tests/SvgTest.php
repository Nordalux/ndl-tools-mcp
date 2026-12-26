<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tests;

use Nordalux\ToolsApi\ToolError;
use Nordalux\ToolsApi\Tools\BarcodeRules;
use Nordalux\ToolsApi\Tools\SvgRenderer;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class SvgTest extends TestCase
{
    public static function formats(): iterable
    {
        foreach (json_decode(file_get_contents(__DIR__ . '/../../shared/barcode-formats.json'), true, flags: JSON_THROW_ON_ERROR) as $format) {
            if ($format['online']) {
                yield $format['id'] => [$format['id'], $format['example']];
            }
        }
    }

    #[DataProvider('formats')]
    public function testStructure(string $format, string $example): void
    {
        $code = (new BarcodeRules())->prepare($format, $example);
        $svg = (new SvgRenderer())->render($code['format'], $code['symbol']);

        $xml = new \SimpleXMLElement($svg);
        [, , $width, $height] = array_map(intval(...), explode(' ', (string) $xml['viewBox']));
        self::assertCount(1, $xml->path);
        self::assertSame(['#fff', "$width", "$height"], [(string) $xml->rect['fill'], (string) $xml->rect['width'], (string) $xml->rect['height']]);
        self::assertStringNotContainsString($code['number'], $svg);

        preg_match_all('/M(\d+) (\d+)h(\d+)v(\d+)h-\3z/', (string) $xml->path['d'], $m);
        self::assertSame((string) $xml->path['d'], implode('', $m[0]));
        $quiet = 10;
        self::assertGreaterThanOrEqual($quiet, min(array_map(intval(...), $m[1])));
        self::assertGreaterThanOrEqual($quiet, min(array_map(intval(...), $m[2])));
        self::assertLessThanOrEqual($width - $quiet, max(array_map(static fn ($x, $w) => $x + $w, $m[1], $m[3])));
        self::assertLessThanOrEqual($height - $quiet, max(array_map(static fn ($y, $h) => $y + $h, $m[2], $m[4])));
    }

    public function testQrCodeHasFourModulesQuietZone(): void
    {
        preg_match_all('/M(\d+) (\d+)h/', (new SvgRenderer())->render('qrcode', 'https://nordalux.de'), $m);
        self::assertSame([4, 4], [min(array_map(intval(...), $m[1])), min(array_map(intval(...), $m[2]))]);
    }

    public function testLongPdf417StaysSmall(): void
    {
        self::assertLessThan(200 * 1024, strlen((new SvgRenderer())->render('pdf417', str_repeat('~a1B', 125))));
    }

    public function testLevelChangesQrOnly(): void
    {
        $svg = new SvgRenderer();
        $text = str_repeat('nordalux', 8);
        self::assertNotSame($svg->render('qrcode', $text, 'M'), $svg->render('qrcode', $text, 'H'));
        self::assertSame($svg->render('datamatrix', $text, 'M'), $svg->render('datamatrix', $text, 'H'));
        $this->assertError('invalid_level', $text, 'L');
    }

    public function testTooMuchForTheLevel(): void
    {
        $start = hrtime(true);
        $this->assertError('content_too_long', str_repeat('a', 2000), 'H');
        $this->assertError('content_too_long', str_repeat('😀', 1500), 'M');
        self::assertLessThan(100, (hrtime(true) - $start) / 1e6);
        self::assertStringContainsString('<path', (new SvgRenderer())->render('qrcode', str_repeat('7', 2000), 'H'));
    }

    private function assertError(string $code, string $text, string $level): void
    {
        try {
            (new SvgRenderer())->render('qrcode', $text, $level);
        } catch (ToolError $e) {
            self::assertSame([$code, 400], [$e->errorCode, $e->status]);

            return;
        }
        self::fail('kein Fehler');
    }
}
