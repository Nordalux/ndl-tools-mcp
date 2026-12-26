// Hilfen für die Dateitests: eigener Ordner und Aufruf eines Werkzeugs ohne MCP.
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFiles } from '../src/files.mjs';
import { checkInput } from '../src/schema.mjs';

export function workspace(tools) {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'ndl media ä-')));
  const files = createFiles([folder]);
  return {
    folder,
    files,
    file: (name) => join(folder, name),
    list: () => readdirSync(folder).sort(),
    call: async (name, input, signal) => {
      const tool = tools.find((t) => t.name === name);
      return tool.run(checkInput(tool.inputSchema, input), { files, signal });
    },
    remove: () => rmSync(folder, { recursive: true, force: true }),
  };
}
