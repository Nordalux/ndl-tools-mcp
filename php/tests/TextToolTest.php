<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tests;

use Nordalux\ToolsApi\ToolError;
use Nordalux\ToolsApi\Tools\TextTool;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class TextToolTest extends TestCase
{
    public static function websiteCases(): iterable
    {
        foreach (json_decode(file_get_contents(__DIR__ . '/../../shared/fixtures/text.json'), true, flags: JSON_THROW_ON_ERROR) as $case) {
            yield $case['name'] => [$case['input'], $case['output'], $case['found']];
        }
    }

    #[DataProvider('websiteCases')]
    public function testWebsiteParity(string $input, string $output, array $found): void
    {
        $result = (new TextTool())->clean($input, normalizeTypography: true, websiteCleanup: true);

        self::assertSame($output, $result['text']);
        self::assertEquals($found, array_column($result['changes'], 'count', 'code'));
        self::assertSame(array_sum($found), $result['total']);
    }

    public function testDefaultKeepsTypographyAndLayout(): void
    {
        $text = "„A“ –  b…\n\n\nc\t>d <p data-id=\"1\">\r\n ";

        self::assertSame(['text' => $text, 'total' => 0, 'changes' => []], (new TextTool())->clean($text));
    }

    public function testDefaultRemovesInvisible(): void
    {
        $result = (new TextTool())->clean("a\u{200B}b\u{00A0}c");

        self::assertSame('ab c', $result['text']);
        self::assertSame(2, $result['total']);
        self::assertSame([
            ['code' => 'U+200B', 'name' => 'Zero Width Space', 'category' => 'zero_width', 'count' => 1],
            ['code' => 'U+00A0', 'name' => 'Non-Breaking Space', 'category' => 'special_spaces', 'count' => 1],
        ], $result['changes']);
    }

    public function testKeepsEmojiAndUmlauts(): void
    {
        $tool = new TextTool();

        self::assertSame('👩‍💻 äöüß', $tool->clean('👩‍💻 äöüß')['text']);
        self::assertSame(['length' => 8, 'total' => 0, 'found' => []], $tool->analyze('👩‍💻 äöüß'));
    }

    public function testAnalyzeAlsoReportsTypography(): void
    {
        $result = (new TextTool())->analyze("„a“\u{200B}\u{200B}");

        self::assertSame(5, $result['length']);
        self::assertSame(4, $result['total']);
        self::assertEquals(['U+200B' => 2, 'U+201E' => 1, 'U+201C' => 1], array_column($result['found'], 'count', 'code'));
    }

    public function testAcceptsExactlyTheLimit(): void
    {
        self::assertSame(100_000, (new TextTool())->analyze(str_repeat('ä', 100_000))['length']);
    }

    public function testRejectsTooLong(): void
    {
        $this->assertError('text_too_long', 413, str_repeat('ä', 100_001));
    }

    public function testRejectsInvalidUtf8(): void
    {
        $this->assertError('invalid_text', 400, "a\xFFb");
    }

    public static function slowInputs(): iterable
    {
        yield 'Leerzeichen' => [str_repeat(' ', 99_999) . 'x'];
        yield 'Leerzeichen, dann größer als' => [str_repeat(' ', 99_997) . 'x>x'];
        yield 'Leerzeichen, dann data-Attribut' => [str_repeat(' ', 99_980) . 'x data-a="1"'];
        yield 'viele data-' => [str_repeat('data-', 20_000)];
        yield 'offene Anführungszeichen' => [str_repeat('data-a="', 12_500)];
        yield 'Leerzeichen vor data-' => [str_repeat(str_repeat(' ', 994) . 'data-x', 100)];
    }

    #[DataProvider('slowInputs')]
    public function testHostileInputStaysFast(string $text): void
    {
        $start = hrtime(true);
        (new TextTool())->clean($text, true, true);

        self::assertLessThan(200, (hrtime(true) - $start) / 1e6);
    }

    private function assertError(string $code, int $status, string $text): void
    {
        foreach (['analyze', 'clean'] as $method) {
            try {
                (new TextTool())->$method($text);
                self::fail("$method: kein Fehler");
            } catch (ToolError $e) {
                self::assertSame([$code, $status], [$e->errorCode, $e->status]);
                self::assertNotSame('', $e->getMessage());
            }
        }
    }
}
