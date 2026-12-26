# MCP-Konformitätstest, 2026-12-26

Werkzeug: `@modelcontextprotocol/conformance` 0.2.0, Suite „active“, gegen das Paket aus `dist/php` auf Apache:

    npx @modelcontextprotocol/conformance@0.2.0 server --url http://localhost:8484/mcp --spec-version 2025-11-25
    npx @modelcontextprotocol/conformance@0.2.0 server --url http://localhost:8484/mcp --spec-version 2026-07-28

| Version | bestanden | nicht bestanden |
|---|---|---|
| 2025-11-25 | 36 | 23 |
| 2026-07-28 | 77 | 30 |

Der Test ist für Server gedacht, die eigene Testwerkzeuge wie `test_simple_text` anbieten. Alle für uns passenden Szenarien bestehen: Verbindungsaufbau, Ping, Werkzeugliste, Schutz vor DNS-Rebinding, Zwischenspeicher-Angaben und die Ablehnung nicht angebotener Methoden.

## Abweichungen

- **Testwerkzeuge, Test-Prompts und Test-Ressourcen fehlen** (`tools-call-*`, `prompts-get-*`, `resources-read-*`, `resources-templates-read`, `completion-complete`, `elicitation-*`, `input-required-result-*`, vier Prüfungen in `server-stateless`): Wir bieten sie nicht an. Den Aufruf echter Werkzeuge, Fehler als `isError` und Umlaute prüft `tests/mcp.test.mjs`.
- **`logging/setLevel`, `resources/subscribe`, `resources/unsubscribe`**: brauchen eine Sitzung. Der Server arbeitet absichtlich ohne Sitzungen und kündigt diese Fähigkeiten nicht an.
- **`server-declares-prompts-in-discover`**: Das SDK beantwortet `prompts/list` mit einer leeren Liste, obwohl keine Prompts angekündigt sind. Für Clients folgenlos.

## Behoben

Das SDK kündigte von sich aus `completions` an, obwohl es hier nichts zu vervollständigen gibt. `McpEndpoint` nennt jetzt nur `tools` (`KernelTest::testAnnouncesOnlyTools`).

## Clients

- Codex CLI (lokal und live): verbunden, alle fünf Werkzeuge gefunden, `barcode_create` und `barcode_validate` richtig benutzt.
- Claude Code 2.1.347: verbunden, alle fünf Werkzeuge gefunden. Ein Werkzeugaufruf steht aus, die Anmeldung auf der Kommandozeile war abgelaufen.
- Cursor: nicht geprüft.
