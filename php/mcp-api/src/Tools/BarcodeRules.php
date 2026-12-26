<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tools;

use Nordalux\ToolsApi\JsString;
use Nordalux\ToolsApi\LocalPackage;
use Nordalux\ToolsApi\ToolError;

/** Prüfregeln des Barcode-Generators der Webseite (core.js), mit denselben Meldungen. */
final class BarcodeRules
{
    /** @var array<string,array{id:string,label:string,kind:string,length:?int,max:?int,matrix:bool,example:string,online:bool}> */
    private array $formats;

    public function __construct(
        private readonly LocalPackage $local = new LocalPackage(),
        string $file = __DIR__ . '/../../shared/barcode-formats.json',
    ) {
        $this->formats = array_column(json_decode((string) file_get_contents($file), true, flags: JSON_THROW_ON_ERROR), null, 'id');
    }

    /** @return list<string> */
    public function onlineFormats(): array
    {
        return array_keys(array_filter($this->formats, static fn (array $f): bool => $f['online']));
    }

    public function isMatrix(string $format): bool
    {
        return $this->formats[$format]['matrix'];
    }

    /** @return array{format:string,number:string,text:string,check_digit_added:bool,detected:?string,symbol:string} */
    public function prepare(string $format, mixed $value, mixed $addon = null): array
    {
        $spec = $this->formats[$format] ?? throw new ToolError('unknown_format', 'Bitte wähle ein unterstütztes Format: ' . implode(', ', $this->onlineFormats()) . '. QR-Codes erstellt qr_create (API: /api/v1/qr).');
        if (!$spec['online']) {
            throw new ToolError('format_local_only', "{$spec['label']} gibt es online nicht. " . $this->local->hint('/ean-generator'));
        }
        if ($addon !== null && $addon !== '') {
            throw new ToolError('addon_local_only', 'Zusätze zu EAN und UPC gibt es online nicht. ' . $this->local->hint('/ean-generator'));
        }
        if (!is_string($value)) {
            throw new ToolError('invalid_type', 'Bitte als Zeichenkette senden, damit führende Nullen erhalten bleiben.');
        }
        if (!mb_check_encoding($value, 'UTF-8')) {
            throw new ToolError('invalid_text', 'Der Text ist kein gültiges UTF-8.');
        }

        return match ($spec['kind']) {
            'gtin' => $this->gtin($value),
            'text' => $this->text($spec, $value),
            default => $this->number($spec, $value),
        };
    }

    private function gtin(string $value): array
    {
        $digits = JsString::withoutSpace($value);
        $target = [8 => 'ean8', 12 => 'upca', 13 => 'ean13', 14 => 'itf14'][strlen($digits)] ?? null;
        if ($target === null || !preg_match('/\A\d+\z/', $digits)) {
            $this->fail('GTIN benötigt 8, 12, 13 oder 14 Ziffern inklusive Prüfziffer.');
        }

        return array_replace($this->number($this->formats[$target], $digits), ['detected' => $this->formats[$target]['label']]);
    }

    private function text(array $spec, string $value): array
    {
        if (JsString::trim($value) === '') {
            $this->fail('Bitte gib einen Inhalt ein.');
        }
        if (JsString::length($value) > $spec['max']) {
            $this->fail("{$spec['label']}: maximal {$spec['max']} Zeichen in diesem Tool.");
        }
        if (!preg_match('/\A[\x20-\x7e]+\z/', $value)) {
            $this->fail('Dieses Format unterstützt hier druckbare ASCII-Zeichen. Bitte keine Umlaute, Emojis oder Zeilenumbrüche verwenden.');
        }
        if (in_array($spec['id'], ['code39', 'code93'], true) && !preg_match('#\A[A-Z0-9 .$/+%-]+\z#', $value)) {
            $this->fail("{$spec['label']}: nur A–Z, Ziffern, Leerzeichen und - . $ / + % verwenden.");
        }
        if ($spec['id'] === 'interleaved2of5' && (!preg_match('/\A\d+\z/', $value) || strlen($value) % 2 !== 0)) {
            $this->fail('Interleaved 2 of 5 benötigt eine gerade Anzahl von Ziffern.');
        }

        return $this->result($spec['id'], $value, false, $value);
    }

    private function number(array $spec, string $input): array
    {
        $isbn = $spec['id'] === 'isbn';
        $value = JsString::withoutSpace($isbn ? str_replace('-', '', $input) : $input);
        if (!preg_match('/\A\d+\z/', $value)) {
            $this->fail('Bitte gib ausschließlich Ziffern ein' . ($isbn ? ' (ISBN-Bindestriche sind erlaubt).' : '.'));
        }
        $data = substr($value, 0, $spec['length'] - 1);
        $short = $spec['length'] - 1;
        if (strlen($value) !== $short && strlen($value) !== $spec['length']) {
            $this->fail("{$spec['label']}: $short Stellen ohne oder {$spec['length']} Stellen mit Prüfziffer eingeben.");
        }
        if ($isbn && !preg_match('/\A97[89]/', $value)) {
            $this->fail('ISBN-13 muss mit 978 oder 979 beginnen.');
        }
        $upca = $spec['id'] === 'upce' ? $this->expandUpce($data) : null;
        $digit = $this->checkDigit($upca ?? $data);
        if (strlen($value) === $spec['length'] && $value[-1] !== $digit) {
            $this->fail("Falsche Prüfziffer: Erwartet wird $digit. Bitte prüfe deine Artikelnummer.");
        }

        return $this->result($isbn ? 'ean13' : $spec['id'], $data . $digit, strlen($value) === $short, ($upca ?? $data) . $digit);
    }

    private function result(string $format, string $number, bool $added, string $symbol): array
    {
        return ['format' => $format, 'number' => $number, 'text' => $number, 'check_digit_added' => $added, 'detected' => null, 'symbol' => $symbol];
    }

    private function checkDigit(string $data): string
    {
        $sum = 0;
        foreach (str_split(strrev($data)) as $i => $digit) {
            $sum += (int) $digit * ($i % 2 === 0 ? 3 : 1);
        }

        return (string) ((10 - $sum % 10) % 10);
    }

    private function expandUpce(string $data): string
    {
        [$system, $a, $b, $c, $d, $e, $f] = str_split($data);

        return match (true) {
            $system > '1' => $this->fail('UPC-E muss mit dem Nummernsystem 0 oder 1 beginnen.'),
            $f <= '2' => "$system$a$b{$f}0000$c$d$e",
            $f === '3' => "$system$a$b{$c}00000$d$e",
            $f === '4' => "$system$a$b$c{$d}00000$e",
            default => "$system$a$b$c$d{$e}0000$f",
        };
    }

    private function fail(string $message): never
    {
        throw new ToolError('invalid_barcode', $message);
    }
}
