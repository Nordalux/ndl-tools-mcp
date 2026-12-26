<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

/** Verweis für alles, was es online nicht gibt. Nennt das lokale Paket erst, wenn es veröffentlicht ist. */
final class LocalPackage
{
    public const string SITE = 'https://tools.nordalux.de';

    public function __construct(private readonly bool $published = false)
    {
    }

    public function hint(string $path = '/'): string
    {
        return $this->published
            ? 'Das geht im lokalen Paket: npx @nordalux/tools-mcp'
            : 'Das gibt es auf der Webseite: ' . self::SITE . $path;
    }

    public function englishHint(string $path = '/'): string
    {
        return $this->published
            ? 'The local package "npx @nordalux/tools-mcp" covers this.'
            : 'The website covers this: ' . self::SITE . $path;
    }
}
