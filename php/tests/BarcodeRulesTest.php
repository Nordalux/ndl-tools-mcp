<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tests;

use Nordalux\ToolsApi\ToolError;
use Nordalux\ToolsApi\Tools\BarcodeRules;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\TestWith;
use PHPUnit\Framework\TestCase;

final class BarcodeRulesTest extends TestCase
{
    private const array LOCAL = ['ean2', 'ean5', 'gs1-128', 'gs1datamatrix'];

    public static function websiteCases(): iterable
    {
        $cases = json_decode(file_get_contents(__DIR__ . '/../../shared/fixtures/barcode.json'), true, flags: JSON_THROW_ON_ERROR);
        foreach ($cases as $i => $case) {
            if (!in_array($case['format'], self::LOCAL, true)) {
                yield "$i {$case['format']}" => [$case];
            }
        }
    }

    #[DataProvider('websiteCases')]
    public function testParityWithWebsite(array $case): void
    {
        if (isset($case['error'])) {
            $this->assertError('invalid_barcode', $case['error'], $case['format'], $case['input']);

            return;
        }
        $got = (new BarcodeRules())->prepare($case['format'], $case['input']);
        unset($got['symbol']);
        self::assertSame([
            'format' => $case['result']['format'],
            'number' => $case['result']['number'],
            'text' => $case['result']['text'],
            'check_digit_added' => $case['result']['added'],
            'detected' => $case['result']['detected'],
        ], $got);
    }

    public function testUpceSymbolIsTheTwelveDigitUpca(): void
    {
        $rules = new BarcodeRules();

        self::assertSame('042100005264', $rules->prepare('upce', '04252614')['symbol']);
        self::assertSame('4006381333931', $rules->prepare('ean13', '400638133393')['symbol']);
    }

    #[TestWith(['ean2', '05'])]
    #[TestWith(['ean5', '51299'])]
    #[TestWith(['gs1-128', '(01)09520000000004'])]
    #[TestWith(['gs1datamatrix', '(01)09520000000004'])]
    public function testLocalOnlyFormats(string $format, string $value): void
    {
        $this->assertError('format_local_only', null, $format, $value);
    }

    public function testAddonRejected(): void
    {
        $this->assertError('addon_local_only', null, 'ean13', '9520000000004', '05');
        self::assertSame('9520000000004', (new BarcodeRules())->prepare('ean13', '9520000000004', '')['number']);
    }

    #[TestWith([9520000000004])]
    #[TestWith([1.5])]
    #[TestWith([null])]
    #[TestWith([['1']])]
    public function testNumberInputRejected(mixed $value): void
    {
        $this->assertError('invalid_type', 'Bitte als Zeichenkette senden, damit führende Nullen erhalten bleiben.', 'ean13', $value);
    }

    public function testUnknownFormatAndInvalidUtf8(): void
    {
        $this->assertError('unknown_format', null, 'ean99', '1');
        $this->assertError('invalid_text', null, 'code128', "a\xFF");
    }

    private function assertError(string $code, ?string $message, mixed ...$args): void
    {
        try {
            (new BarcodeRules())->prepare(...$args);
        } catch (ToolError $e) {
            self::assertSame([$code, 400], [$e->errorCode, $e->status]);
            self::assertSame($message ?? $e->getMessage(), $e->getMessage());

            return;
        }
        self::fail('kein Fehler');
    }
}
