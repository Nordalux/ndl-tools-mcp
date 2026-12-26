// Erzeugt barcode-formats.json und die Vergleichsfälle aus core.js der Webseite.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const web = process.env.WEB_ROOT || new URL('../../../nordalux_tools_web/', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1').replaceAll('%20', ' ');
const core = createRequire(import.meta.url)(`${web}/public/assets/ean-generator/core.js`);
const LOCAL = ['ean2', 'ean5', 'gs1-128', 'gs1datamatrix'];

// QR-Codes erstellt nur qr_create. Sonst hätten Agenten zwei Werkzeuge für dasselbe.
const formats = Object.entries(core.formats).filter(([id]) => id !== 'qrcode').map(([id, f]) => ({
  id, label: f.label, kind: f.kind ?? (id === 'gtin' ? 'gtin' : 'number'), length: f.length ?? null, max: f.max ?? null, matrix: !!f.matrix, example: f.example, online: !LOCAL.includes(id),
}));
writeFileSync(new URL('../barcode-formats.json', import.meta.url), JSON.stringify(formats, null, 2) + '\n');

const cases = [];
const add = (format, ...inputs) => inputs.forEach((input) => cases.push([format, input]));
const wrong = (n) => n.slice(0, -1) + ((Number(n.at(-1)) + 1) % 10);
for (const f of formats) {
  add(f.id, f.example, 'Größe', '', '   ', f.example + '\n', '😀', '1\u00a02\u20283');
  if (f.kind === 'number' && f.online) {
    const full = core.prepare(f.id, f.example).number;
    add(f.id, full, wrong(full), full.slice(0, -2), full + '1', ` ${full.slice(0, 3)} ${full.slice(3)}\t`, full.slice(0, 3) + '-' + full.slice(3), '４００６３８１３３３９３');
  }
  if (f.max) add(f.id, (f.id === 'interleaved2of5' ? '1' : 'A').repeat(f.max), 'A'.repeat(f.max + 1), '😀'.repeat(f.max / 2), '😀'.repeat(f.max / 2) + 'a');
}
add('ean13', '400638133393', '4006381333932', '<script>', '4e11', '-1', '٠١٢٣٤٥٦٧٨٩٠١');
add('ean8', '9638507', '123');
add('upca', '03600029145', '000000000000');
add('upce', '0425261', '2425261', '9425261');
for (const system of ['0', '1']) for (const last of '0123456789') { add('upce', `${system}12345${last}`); add('upce', wrong(core.prepare('upce', `${system}12345${last}`).number)); }
add('isbn', '978-0-306-40615-7', '979-0-000-00000', '4006381333931', '978 0 306 40615 7');
add('itf14', '1001234500001', '10012345000018');
add('gtin', '96385074', '036000291452', '4006381333931', '10012345000017', '1234567', '4006381333932', '4006 3813 33931', '4006-381333931');
add('code128', ' Abc 001 ', 'ä', 'a\tb', '~}|{');
add('code39', 'lowercase', '*ABC*', 'A-. $/+%9', '#');
add('code93', '*ABC*', 'A-. $/+%9');
add('interleaved2of5', '0012', '123', '12a4', ' 12 ');
add('datamatrix', '😀', '"<&>\'');

const fixtures = cases.map(([format, input]) => {
  try {
    const r = core.prepare(format, input);
    return { format, input, result: { format: r.format, number: r.number, text: r.text, added: r.added, detected: r.detected ?? null } };
  } catch (error) {
    return { format, input, error: error.message };
  }
});
const ascii = JSON.stringify(fixtures, null, 1).replace(/[^\x00-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
writeFileSync(new URL('../fixtures/barcode.json', import.meta.url), ascii + '\n');
console.log(`${formats.length} Formate, ${fixtures.length} Fälle, davon ${fixtures.filter((f) => f.error).length} Fehler`);
