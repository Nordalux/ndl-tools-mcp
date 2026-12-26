<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tools;

use Com\Tecnick\Barcode\Barcode;
use Com\Tecnick\Barcode\Exception as BarcodeException;
use Nordalux\ToolsApi\ToolError;

/** Zeichnet einen Code als SVG: weißer Hintergrund und alle Balken in einem einzigen Pfad. */
final class SvgRenderer
{
    public const array LEVELS = ['M', 'Q', 'H'];

    private const array TYPES = [
        'ean13' => 'EAN13', 'ean8' => 'EAN8', 'upca' => 'UPCA', 'upce' => 'UPCE', 'itf14' => 'ITF14',
        'code128' => 'C128', 'code39' => 'C39', 'code93' => 'C93', 'interleaved2of5' => 'I25',
        'datamatrix' => 'DATAMATRIX', 'qrcode' => 'QRCODE', 'pdf417' => 'PDF417', 'azteccode' => 'AZTEC',
    ];

    /** Bytes in der größten QR-Version. */
    private const array QR_BYTES = ['M' => 2331, 'Q' => 1663, 'H' => 1273];

    private const int LINEAR_HEIGHT = 50;

    public function render(string $format, string $symbol, string $level = 'M'): string
    {
        if (!in_array($level, self::LEVELS, true)) {
            throw new ToolError('invalid_level', 'Die Fehlerkorrektur muss M, Q oder H sein.');
        }
        $type = self::TYPES[$format];
        if ($format === 'qrcode') {
            $type .= ",$level";
            // Vorab prüfen: Die Bibliothek braucht sonst über eine Sekunde, bis sie ablehnt. Reine Ziffern passen dichter.
            if (strlen($symbol) > self::QR_BYTES[$level] && !ctype_digit($symbol)) {
                $this->tooLong();
            }
        }
        try {
            $code = (new Barcode())->getBarcodeObj($type, $symbol)->getArray();
        } catch (BarcodeException) {
            $this->tooLong();
        }

        $stretch = $code['nrows'] === 1 ? self::LINEAR_HEIGHT : 1;
        $quiet = $format === 'qrcode' ? 4 : 10;
        $path = '';
        foreach ($code['bars'] as [$x, $y, $w, $h]) {
            $path .= sprintf('M%d %dh%dv%dh-%3$dz', $x + $quiet, $y * $stretch + $quiet, $w, $h * $stretch);
        }
        $width = $code['ncols'] + 2 * $quiet;
        $height = $code['nrows'] * $stretch + 2 * $quiet;

        return sprintf(
            '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" shape-rendering="crispEdges"><rect width="%3$d" height="%4$d" fill="#fff"/><path d="%5$s"/></svg>',
            $width * 4,
            $height * 4,
            $width,
            $height,
            $path,
        );
    }

    private function tooLong(): never
    {
        throw new ToolError('content_too_long', 'Der Inhalt passt nicht in diesen Code. Kürze ihn oder wähle eine niedrigere Fehlerkorrektur.');
    }
}
