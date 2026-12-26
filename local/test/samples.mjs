// Je Format mindestens ein Code zum Zurücklesen. Wird auch vom Browsertest in ../../tests genutzt.
import { readFileSync } from 'node:fs';
import { barcodeTools } from '../src/barcode.mjs';
import { qrTools } from '../src/qr.mjs';
import { checkInput } from '../src/schema.mjs';

const NAMES = { ean13: /^EAN13$/, ean8: /^EAN8$/, upca: /^(EAN13|UPCA)$/, upce: /^UPCE$/, itf14: /^ITF/, code128: /^Code128$/, code39: /^Code39/, code93: /^Code93$/, interleaved2of5: /^ITF/, 'gs1-128': /^Code128$/, datamatrix: /^DataMatrix$/, gs1datamatrix: /^DataMatrix$/, qrcode: /^QRCode/, pdf417: /^PDF417$/, azteccode: /^Aztec/ };
const formats = JSON.parse(readFileSync(new URL('../../shared/barcode-formats.json', import.meta.url), 'utf8'));

export const SUPPLEMENTS = ['ean2', 'ean5'];
export const samples = [];
const barcode = (name, input) => samples.push({ name, tool: 'barcode_create', input });
const qr = (name, input) => samples.push({ name, tool: 'qr_create', input });

for (const { id, example } of formats) if (!SUPPLEMENTS.includes(id)) barcode(id, { format: id, value: example });
for (const value of ['96385074', '036000291452', '10012345000017']) barcode(`gtin ${value.length}`, { format: 'gtin', value });
for (const system of '01') for (const last of '0123456789') barcode(`upce ${system}..${last}`, { format: 'upce', value: `${system}12345${last}` });
for (const [format, value] of [['ean13', '4006381333931'], ['isbn', '978-0-306-40615-7'], ['upca', '036000291452'], ['upce', '0425261']]) {
  for (const addon of ['05', '51299']) for (const show_text of [true, false]) barcode(`${format} + ${addon}${show_text ? '' : ' ohne Text'}`, { format, value, addon, show_text });
}
barcode('code128 80 Zeichen', { format: 'code128', value: 'Abc ~}|{ 001'.padEnd(80, 'x9') });
barcode('code128 mit Steuerzeichen der Bibliothek', { format: 'code128', value: 'a^FNC1b^065 %d \\101' });
barcode('code93 60 Zeichen', { format: 'code93', value: 'A-. $/+%9'.padEnd(60, 'Z7') });
barcode('gs1-128 lang', { format: 'gs1-128', value: '(01)09520000000004(10)ABCDEFGHIJ1234567890(21)abcdefghij1234567890(17)261231' });
for (const format of ['datamatrix', 'pdf417', 'azteccode', 'qrcode']) barcode(`${format} 500 Zeichen`, { format, value: '~a1B '.repeat(100) });
for (const level of ['M', 'Q', 'H']) {
  qr(`wifi ${level}`, { type: 'wifi', ssid: 'Büro;"1"', password: 'a\\b:c,ä', level });
  qr(`text ${level}`, { type: 'text', text: 'Größe 😀👩\u200d💻', level });
  qr(`email ${level}`, { type: 'email', address: 'a@b.de', subject: 'Guten Tag', level });
}
qr('text 2000 Zeichen', { type: 'text', text: 'Nordalux 1 '.repeat(182).slice(0, 2000) });

export function create({ tool: name, input }, more = {}, context = {}) {
  const tool = [...barcodeTools, ...qrTools].find((t) => t.name === name);
  return tool.run(checkInput(tool.inputSchema, { ...input, ...more }), context);
}

/** Wirft, wenn der Decoder nicht genau den erwarteten Inhalt gelesen hat. */
export function check({ input }, result, found) {
  const codes = input.addon ? found.filter((f) => f.extra?.includes('EanAddOn')) : found;
  if (codes.length !== 1) throw new Error(`nicht genau ein Code gelesen: ${JSON.stringify(found.map((f) => [f.format, f.text]))}`);
  const [{ format, text, extra }] = codes;
  const expectedFormat = NAMES[result.format ?? 'qrcode'];
  if (!expectedFormat.test(format)) throw new Error(`Format ${format}`);
  const details = extra ? JSON.parse(extra) : {};
  let expected = result.content ?? result.text;
  let actual = text;
  if (input.addon) {
    if (details.EanAddOn !== input.addon) throw new Error(`Zusatz ${details.EanAddOn}`);
    actual = text.slice(0, -input.addon.length);
    expected = expected.split(' ')[0];
  }
  if (result.format === 'upce') actual = details.UPCE;
  if (result.format === 'upca') expected = `0${expected}`;
  if (actual !== expected) throw new Error(`gelesen ${actual}, erwartet ${expected}`);
}
