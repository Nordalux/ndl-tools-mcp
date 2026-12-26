<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi;

/** Fehler, dessen Meldung für den Aufrufer bestimmt ist. Enthält nie eingegebene Inhalte. */
final class ToolError extends \RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 400,
        public readonly ?int $retryAfter = null,
        ?\Throwable $previous = null,
    ) {
        parent::__construct($message, 0, $previous);
    }
}
