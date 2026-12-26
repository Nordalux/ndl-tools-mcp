// Text Cleaner nach den Regeln der Webseite.
import { readFileSync } from 'node:fs';
import { ToolError } from './errors.mjs';
import { flag, object, SOURCE, string } from './schema.mjs';

const MAX_LENGTH = 100_000;
const CHARACTERS = JSON.parse(readFileSync(new URL('../shared/characters.json', import.meta.url), 'utf8'))
  .map((c) => ({ ...c, char: String.fromCodePoint(parseInt(c.code.slice(2), 16)) }));

export function analyze(text) {
  const length = check(text);
  const found = find(text, CHARACTERS);
  return { length, total: sum(found), found };
}

export function clean(text, normalizeTypography = false, websiteCleanup = false) {
  check(text);
  const table = normalizeTypography ? CHARACTERS : CHARACTERS.filter((c) => c.category !== 'typography');
  // Ein Textfeld im Browser vereinheitlicht Zeilenenden schon beim Einfügen, also vor dem Ersetzen.
  if (websiteCleanup) text = text.replace(/\r\n?/g, '\n');
  const changes = find(text, table);
  for (const { char, replace } of table) text = text.replaceAll(char, () => replace);
  if (websiteCleanup) {
    let count = 0;
    // Wie /\s*data-[a-zA-Z0-9_-]+="[^"]*"/gi auf der Webseite. Namen ohne Wert werden mitgelesen und
    // unverändert zurückgegeben, damit die Laufzeit auch bei bösartigen Texten linear bleibt.
    text = text.replace(/(?:(?<!\s)\s+)?data-[a-z0-9_-]+(="[^"]*")?/gi, (match, value) => (value === undefined ? match : (count++, '')));
    if (count) changes.push({ code: 'HTML:data-*', name: 'Data-Attribute', category: 'html', count });
    text = text.replace(/(?<!\s)\s+>/g, '>').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }
  return { text, total: sum(changes), changes };
}

const sum = (list) => list.reduce((total, c) => total + c.count, 0);

function find(text, table) {
  return table
    .map(({ code, name, category, char }) => ({ code, name, category, count: text.split(char).length - 1 }))
    .filter((c) => c.count > 0);
}

/** Prüft den Text und liefert die Zahl der Unicode-Zeichen. */
function check(text) {
  if (!text.isWellFormed()) throw new ToolError('invalid_text', 'Der Text enthält ungültige Zeichen.');
  let length = 0;
  for (const _ of text) length++;
  if (length > MAX_LENGTH) throw new ToolError('text_too_long', 'Der Text ist zu lang. Erlaubt sind höchstens 100.000 Zeichen.');
  return length;
}

const characters = { type: 'array', items: object({ code: { type: 'string' }, name: { type: 'string' }, category: { type: 'string' }, count: { type: 'integer' } }, ['code', 'name', 'category', 'count']) };
const source = ['/ki-text-cleaner', 'KI-Text Cleaner'];

export const textTools = [
  {
    name: 'text_analyze',
    description: 'Finds invisible characters, special spaces and typographic characters in a text, e.g. zero-width spaces, non-breaking spaces, soft hyphens or curly quotes. Does not change the text and does not detect whether a text was written by AI.',
    inputSchema: object({ text: string('Text to check, up to 100,000 characters.') }, ['text']),
    outputSchema: object({ length: { type: 'integer', description: 'Number of Unicode characters' }, total: { type: 'integer' }, found: characters, source: SOURCE }, ['length', 'total', 'found', 'source']),
    source,
    run: ({ text }) => analyze(text),
  },
  {
    name: 'text_clean',
    description: 'Removes invisible characters and replaces special spaces with normal ones. Quotes, dashes, line breaks and emoji stay untouched unless the options are set.',
    inputSchema: object({
      text: string('Text to clean, up to 100,000 characters.'),
      normalize_typography: flag('Also replace curly quotes, dashes and ellipses with plain ASCII characters.'),
      website_cleanup: flag('Also do the layout cleanup of the website: remove HTML data-* attributes, collapse spaces and tabs, limit blank lines to one, trim the ends.'),
    }, ['text']),
    outputSchema: object({ text: { type: 'string' }, total: { type: 'integer' }, changes: characters, source: SOURCE }, ['text', 'total', 'changes', 'source']),
    source,
    run: ({ text, normalize_typography, website_cleanup }) => clean(text, normalize_typography, website_cleanup),
  },
];
