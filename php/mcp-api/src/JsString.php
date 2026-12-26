<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

/** Zeichenkettenregeln von JavaScript, damit Ergebnisse mit der Webseite übereinstimmen. */
final class JsString
{
    /** Leerraum wie \s, für Zeichenklassen in PCRE. PCRE zählt U+0085 und U+180E mit und U+FEFF nicht. */
    public const string SPACE = '\t\n\x{0B}\f\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}';

    public static function replace(string $pattern, string $replacement, string $text, ?int &$count = null): string
    {
        return preg_replace($pattern, $replacement, $text, -1, $count)
            ?? throw new \RuntimeException('preg: ' . preg_last_error_msg());
    }

    public static function trim(string $text): string
    {
        $s = self::SPACE;

        return self::replace('/(?<![' . $s . '])[' . $s . ']++\z/u', '', self::replace('/\A[' . $s . ']++/u', '', $text));
    }

    public static function withoutSpace(string $text): string
    {
        return self::replace('/[' . self::SPACE . ']++/u', '', $text);
    }

    /** Länge in UTF-16-Einheiten wie String.length. */
    public static function length(string $text): int
    {
        return intdiv(strlen(mb_convert_encoding($text, 'UTF-16LE', 'UTF-8')), 2);
    }
}
