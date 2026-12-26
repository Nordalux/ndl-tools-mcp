<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tools;

use Nordalux\ToolsApi\JsString;
use Nordalux\ToolsApi\ToolError;

/** Findet und ersetzt unsichtbare und typografische Zeichen nach den Regeln der Webseite. */
final class TextTool
{
    public const int MAX_LENGTH = 100_000;

    /** @var list<array{code:string,name:string,category:string,replace:string,char:string}> */
    private array $characters;

    public function __construct(string $table = __DIR__ . '/../../shared/characters.json')
    {
        $this->characters = array_map(
            static fn (array $c): array => $c + ['char' => mb_chr((int) hexdec(substr($c['code'], 2)), 'UTF-8')],
            json_decode((string) file_get_contents($table), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    /** @return array{length:int,total:int,found:list<array{code:string,name:string,category:string,count:int}>} */
    public function analyze(string $text): array
    {
        $length = $this->check($text);
        $found = $this->find($text, $this->characters);

        return ['length' => $length, 'total' => array_sum(array_column($found, 'count')), 'found' => $found];
    }

    /** @return array{text:string,total:int,changes:list<array{code:string,name:string,category:string,count:int}>} */
    public function clean(string $text, bool $normalizeTypography = false, bool $websiteCleanup = false): array
    {
        $this->check($text);
        $table = $normalizeTypography
            ? $this->characters
            : array_values(array_filter($this->characters, static fn (array $c): bool => $c['category'] !== 'typography'));
        if ($websiteCleanup) {
            // Ein Textfeld im Browser vereinheitlicht Zeilenenden schon beim Einfügen, also vor dem Ersetzen.
            $text = str_replace(["\r\n", "\r"], "\n", $text);
        }
        $changes = $this->find($text, $table);
        $text = strtr($text, array_column($table, 'replace', 'char'));

        if ($websiteCleanup) {
            [$text, $attributes] = $this->removeDataAttributes($text);
            if ($attributes > 0) {
                $changes[] = ['code' => 'HTML:data-*', 'name' => 'Data-Attribute', 'category' => 'html', 'count' => $attributes];
            }
            $text = $this->tidy($text);
        }

        return ['text' => $text, 'total' => array_sum(array_column($changes, 'count')), 'changes' => $changes];
    }

    private function check(string $text): int
    {
        if (!mb_check_encoding($text, 'UTF-8')) {
            throw new ToolError('invalid_text', 'Der Text ist kein gültiges UTF-8.');
        }
        $length = mb_strlen($text, 'UTF-8');
        if ($length > self::MAX_LENGTH) {
            throw new ToolError('text_too_long', 'Der Text ist zu lang. Erlaubt sind höchstens 100.000 Zeichen.', 413);
        }

        return $length;
    }

    /** @return list<array{code:string,name:string,category:string,count:int}> */
    private function find(string $text, array $table): array
    {
        $found = [];
        foreach ($table as $c) {
            $count = substr_count($text, $c['char']);
            if ($count > 0) {
                $found[] = ['code' => $c['code'], 'name' => $c['name'], 'category' => $c['category'], 'count' => $count];
            }
        }

        return $found;
    }

    /**
     * Gleiches Ergebnis wie /\s*data-[a-zA-Z0-9_-]+="[^"]*"/gi auf der Webseite. Leerraum beginnt nur am Anfang
     * einer Folge und (*SKIP) überspringt erfolglose Namen, damit die Laufzeit auch bei bösartigen Texten linear bleibt.
     *
     * @return array{string,int}
     */
    private function removeDataAttributes(string $text): array
    {
        $s = JsString::SPACE;
        $pattern = '/(?:(?<![' . $s . '])[' . $s . ']++)?[Dd][Aa][Tt][Aa]-[a-zA-Z0-9_-]++(?:="[^"]*+"|(*SKIP)(*FAIL))/u';
        $text = JsString::replace($pattern, '', $text, $count);

        return [$text, $count];
    }

    private function tidy(string $text): string
    {
        $s = JsString::SPACE;
        foreach ([
            '/(?<![' . $s . '])[' . $s . ']++>/u' => '>',
            '/[ \t]++/' => ' ',
            '/\n{3,}+/' => "\n\n",
        ] as $pattern => $replacement) {
            $text = JsString::replace($pattern, $replacement, $text);
        }

        return JsString::trim($text);
    }
}
