// Erzeugt characters.json aus der Zeichentabelle der Webseite. WEB_ROOT zeigt auf deren Projektordner.
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const web = process.env.WEB_ROOT || new URL('../../../nordalux_tools_web/', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1').replaceAll('%20', ' ');
const source = readFileSync(`${web}/public/assets/js/tools/ki-text-cleaner.js`, 'utf8');
const literal = source.match(/const characters = (\{[\s\S]*?\n    \});/)[1];
const table = runInNewContext(`(${literal})`);
const list = Object.entries(table).filter(([, c]) => c.enabled).map(([code, c]) => ({ code, name: c.name, category: c.category, replace: c.replace }));
writeFileSync(new URL('../characters.json', import.meta.url), JSON.stringify(list, null, 2) + '\n');
console.log(`${list.length} Zeichen`);
