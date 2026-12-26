<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

use Nordalux\ToolsApi\Tools\BarcodeRules;
use Nordalux\ToolsApi\Tools\QrContent;
use Nordalux\ToolsApi\Tools\SvgRenderer;
use Nordalux\ToolsApi\Tools\TextTool;

/** Alle Werkzeuge der Online-Schnittstelle, gemeinsame Quelle für MCP, API und OpenAPI. */
final class ToolCatalog
{
    /** @param list<Tool> $tools */
    public function __construct(private readonly array $tools)
    {
    }

    /** @return list<Tool> */
    public function all(): array
    {
        return $this->tools;
    }

    public function byName(string $name): ?Tool
    {
        return array_find($this->tools, static fn (Tool $t): bool => $t->name === $name);
    }

    public function byRoute(string $route): ?Tool
    {
        return array_find($this->tools, static fn (Tool $t): bool => $t->route === $route);
    }

    public static function standard(LocalPackage $local): self
    {
        $string = static fn (string $description, array $more = []): array => ['type' => 'string', 'description' => $description] + $more;
        $flag = static fn (string $description): array => ['type' => 'boolean', 'default' => false, 'description' => $description];
        $object = static fn (array $properties, array $required): array => ['type' => 'object', 'properties' => $properties, 'required' => $required];

        $source = $object(['name' => ['type' => 'string'], 'url' => ['type' => 'string']], ['name', 'url']);
        $characters = ['type' => 'array', 'items' => $object([
            'code' => ['type' => 'string'], 'name' => ['type' => 'string'], 'category' => ['type' => 'string'], 'count' => ['type' => 'integer'],
        ], ['code', 'name', 'category', 'count'])];

        $rules = new BarcodeRules($local);
        $format = $string('Barcode type. "gtin" detects EAN-8, UPC-A, EAN-13 or ITF-14 by length; "isbn" yields an EAN-13.', ['enum' => $rules->onlineFormats()]);
        $value = $string('Content as a string so that leading zeros survive. For EAN, UPC, ISBN and ITF-14 the check digit may be omitted and is then added.');
        $level = $string('Error correction, QR codes only. Higher levels survive more damage but hold less.', ['enum' => SvgRenderer::LEVELS, 'default' => 'M']);

        $cleaner = ['/ki-text-cleaner', 'KI-Text Cleaner'];
        $barcode = ['/ean-generator', 'EAN- und Barcode-Generator'];

        return new self([
            new Tool(
                'text_analyze',
                '/text/analyze',
                'Finds invisible characters, special spaces and typographic characters in a text, e.g. zero-width spaces, non-breaking spaces, soft hyphens or curly quotes. Does not change the text and does not detect whether a text was written by AI.',
                $object(['text' => $string('Text to check, up to 100,000 characters.')], ['text']),
                $object(['length' => ['type' => 'integer', 'description' => 'Number of Unicode characters'], 'total' => ['type' => 'integer'], 'found' => $characters, 'source' => $source], ['length', 'total', 'found', 'source']),
                $cleaner[0],
                static fn (array $in): array => (new TextTool())->analyze($in['text']),
                $cleaner[1],
                ['text' => "Hallo\u{200B} Welt"],
            ),
            new Tool(
                'text_clean',
                '/text/clean',
                'Removes invisible characters and replaces special spaces with normal ones. Quotes, dashes, line breaks and emoji stay untouched unless the options are set.',
                $object([
                    'text' => $string('Text to clean, up to 100,000 characters.'),
                    'normalize_typography' => $flag('Also replace curly quotes, dashes and ellipses with plain ASCII characters.'),
                    'website_cleanup' => $flag('Also do the layout cleanup of the website: remove HTML data-* attributes, collapse spaces and tabs, limit blank lines to one, trim the ends.'),
                ], ['text']),
                $object(['text' => ['type' => 'string'], 'total' => ['type' => 'integer'], 'changes' => $characters, 'source' => $source], ['text', 'total', 'changes', 'source']),
                $cleaner[0],
                static fn (array $in): array => (new TextTool())->clean($in['text'], $in['normalize_typography'] ?? false, $in['website_cleanup'] ?? false),
                $cleaner[1],
                ['text' => "Hallo\u{200B} Welt"],
            ),
            new Tool(
                'qr_create',
                '/qr',
                'Creates a static QR code as SVG for a link, text, e-mail, phone number, WhatsApp chat or Wi-Fi access. The content is stored in the code itself; there is no redirect and no expiry. For real Wi-Fi passwords prefer a tool that works on the device. ' . $local->englishHint('/qr-code'),
                $object([
                    'type' => $string('Kind of content. Fields by type: url: url; text: text; email: address, subject, body; phone: number; whatsapp: number, message; wifi: ssid, security, password, hidden.', ['enum' => QrContent::TYPES]),
                    'url' => $string('Web address; https:// is added if missing.'),
                    'text' => $string('Free text, up to 2,000 characters.'),
                    'address' => $string('E-mail address.'),
                    'subject' => $string('E-mail subject.'),
                    'body' => $string('E-mail text.'),
                    'number' => $string('Phone number. For whatsapp with country code, e.g. 49123456789.'),
                    'message' => $string('Prefilled WhatsApp message.'),
                    'ssid' => $string('Wi-Fi name.'),
                    'security' => $string('Wi-Fi encryption.', ['enum' => QrContent::SECURITY, 'default' => 'WPA']),
                    'password' => $string('Wi-Fi password.'),
                    'hidden' => $flag('Whether the Wi-Fi network is hidden.'),
                    'level' => $level,
                ], ['type']),
                null,
                '/qr-code',
                static function (array $in): array {
                    $content = (new QrContent())->build($in['type'], $in);

                    return ['svg' => (new SvgRenderer())->render('qrcode', $content, $in['level'] ?? 'M'), 'content' => $content];
                },
                'QR-Code Generator',
                ['type' => 'url', 'url' => 'https://nordalux.de'],
            ),
            new Tool(
                'barcode_validate',
                '/barcode/validate',
                'Checks whether a value is valid for a barcode type, including the GS1 check digit of EAN, UPC, ISBN and ITF-14. Checks the number only, not whether it is registered or belongs to a product.',
                $object(['format' => $format, 'value' => $value], ['format', 'value']),
                $object([
                    'valid' => ['type' => 'boolean'],
                    'format' => ['type' => 'string'],
                    'number' => ['type' => 'string'],
                    'check_digit_added' => ['type' => 'boolean', 'description' => 'true if the input had no check digit'],
                    'detected' => ['type' => ['string', 'null'], 'description' => 'Detected type for format "gtin"'],
                    'error' => ['type' => 'string', 'description' => 'Reason if invalid, in German'],
                    'source' => $source,
                ], ['valid', 'format', 'source']),
                $barcode[0],
                static function (array $in) use ($rules): array {
                    try {
                        $code = $rules->prepare($in['format'], $in['value'], $in['addon'] ?? null);
                    } catch (ToolError $e) {
                        if ($e->errorCode !== 'invalid_barcode') {
                            throw $e;
                        }

                        return ['valid' => false, 'format' => $in['format'], 'error' => $e->getMessage()];
                    }

                    return ['valid' => true, 'number' => $code['number'], 'format' => $code['format'], 'check_digit_added' => $code['check_digit_added'], 'detected' => $code['detected']];
                },
                $barcode[1],
                ['format' => 'ean13', 'value' => '4006381333931'],
            ),
            new Tool(
                'barcode_create',
                '/barcode',
                'Creates a barcode or 2D code as SVG: EAN, UPC, ISBN, ITF-14, Code 128/39/93, Interleaved 2 of 5, Data Matrix, QR, PDF417 or Aztec. The number is returned in "text" and is not printed below the bars. It does not assign official GTINs; those come from GS1. GS1-128, GS1 DataMatrix, EAN-2, EAN-5 and add-ons are not available here. ' . $local->englishHint('/ean-generator'),
                $object(['format' => $format, 'value' => $value, 'level' => $level], ['format', 'value']),
                null,
                $barcode[0],
                static function (array $in) use ($rules): array {
                    $code = $rules->prepare($in['format'], $in['value'], $in['addon'] ?? null);

                    return ['svg' => (new SvgRenderer())->render($code['format'], $code['symbol'], $in['level'] ?? 'M'), 'text' => $code['text'], 'format' => $code['format'], 'check_digit_added' => $code['check_digit_added']];
                },
                $barcode[1],
                ['format' => 'ean13', 'value' => '4006381333931'],
            ),
        ]);
    }
}
