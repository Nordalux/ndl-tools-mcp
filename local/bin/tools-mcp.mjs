#!/usr/bin/env node
// Startet den MCP-Server über stdio. stdout gehört dem Protokoll, Hinweise gehen auf stderr.
import { parse } from 'node:path';
import { parseArgs } from 'node:util';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createFiles } from '../src/files.mjs';
import { createServer } from '../src/server.mjs';

try {
  const { values } = parseArgs({ options: { allow: { type: 'string', multiple: true } } });
  const files = createFiles(values.allow ?? defaultFolders());
  console.error(files.folders.length ? `Freigegeben: ${files.folders.join(', ')}` : 'Kein Ordner freigegeben. Für Dateien mit --allow <ordner> starten.');
  serveStdio(() => createServer({ files }), { onerror: (error) => console.error(error.message) });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

/** Aktueller Ordner. Manche Programme starten Server im Hauptverzeichnis oder im Windows-Ordner, das wäre zu viel. */
function defaultFolders() {
  const folder = process.cwd();
  const windows = process.env.SystemRoot?.toLowerCase();
  return folder === parse(folder).root || (windows && folder.toLowerCase().startsWith(windows)) ? [] : [folder];
}
