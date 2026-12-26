// Barcodes nach den Regeln der Webseite (core.js im EAN- und Barcode-Generator), mit denselben Meldungen.
import { readFileSync } from 'node:fs';
import { ToolError } from './errors.mjs';
import { drawSvg, level, output, outputFields } from './render.mjs';
import { flag, object, SOURCE, string, TYPE_ERROR } from './schema.mjs';

const FORMATS = Object.fromEntries(JSON.parse(readFileSync(new URL('../shared/barcode-formats.json', import.meta.url), 'utf8')).map((f) => [f.id, f]));
const GTIN = { 8: 'ean8', 12: 'upca', 13: 'ean13', 14: 'itf14' };
// Wie auf der Webseite. Für EAN-8 sieht GS1 keine Zusätze vor.
const WITH_ADDON = ['ean13', 'isbn', 'upca', 'upce'];

/** Prüft einen Wert und ergänzt die Prüfziffer. */
export function prepare(format, value, addon = '') {
  const spec = FORMATS[format];
  if (addon && format === 'gtin') fail('Wähle für Zusätze das konkrete EAN-/UPC-Format.');
  if (addon && !WITH_ADDON.includes(format)) fail('EAN-Zusätze sind für dieses Format nicht verfügbar.');
  if (addon && !/^(\d{2}|\d{5})$/.test(addon)) fail('Der Zusatz muss genau 2 oder 5 Ziffern enthalten.');
  if (spec.kind === 'gtin') {
    const digits = value.replace(/\s/g, '');
    const target = GTIN[digits.length];
    if (!/^\d+$/.test(digits) || !target) fail('GTIN benötigt 8, 12, 13 oder 14 Ziffern inklusive Prüfziffer.');
    return { ...prepare(target, digits), detected: FORMATS[target].label };
  }
  return spec.kind === 'number' ? number(spec, value, addon) : text(spec, value);
}

function text({ id, label, kind, max }, value) {
  if (!value.trim()) fail('Bitte gib einen Inhalt ein.');
  if (value.length > max) fail(`${label}: maximal ${max} Zeichen in diesem Tool.`);
  if (!/^[\x20-\x7e]+$/.test(value)) fail('Dieses Format unterstützt hier druckbare ASCII-Zeichen. Bitte keine Umlaute, Emojis oder Zeilenumbrüche verwenden.');
  if (['code39', 'code93'].includes(id) && !/^[A-Z0-9 .$/+%-]+$/.test(value)) fail(`${label}: nur A–Z, Ziffern, Leerzeichen und - . $ / + % verwenden.`);
  if (id === 'interleaved2of5' && (!/^\d+$/.test(value) || value.length % 2)) fail('Interleaved 2 of 5 benötigt eine gerade Anzahl von Ziffern.');
  if (kind === 'gs1' && !/^\(\d{2,4}\)/.test(value)) fail('GS1-Daten beginnen mit einem Bezeichner in Klammern, z. B. (01)09520000000004.');
  return { format: id, number: value, text: value, check_digit_added: false, detected: null };
}

function number({ id, label, length }, input, addon) {
  const isbn = id === 'isbn';
  const value = input.replace(isbn ? /[\s-]/g : /\s/g, '');
  if (!/^\d+$/.test(value)) fail('Bitte gib ausschließlich Ziffern ein' + (isbn ? ' (ISBN-Bindestriche sind erlaubt).' : '.'));
  if (['ean2', 'ean5'].includes(id)) {
    if (value.length !== length) fail(`${label} benötigt genau ${length} Ziffern.`);
    return { format: id, number: value, text: value, check_digit_added: false, detected: null };
  }
  if (![length - 1, length].includes(value.length)) fail(`${label}: ${length - 1} Stellen ohne oder ${length} Stellen mit Prüfziffer eingeben.`);
  if (isbn && !/^97[89]/.test(value)) fail('ISBN-13 muss mit 978 oder 979 beginnen.');
  const data = value.slice(0, length - 1);
  const digit = checkDigit(id === 'upce' ? expandUpce(data) : data);
  if (value.length === length && value.at(-1) !== digit) fail(`Falsche Prüfziffer: Erwartet wird ${digit}. Bitte prüfe deine Artikelnummer.`);
  const full = data + digit;
  return { format: isbn ? 'ean13' : id, number: full, text: full + (addon && ` ${addon}`), check_digit_added: value.length < length, detected: null };
}

function checkDigit(data) {
  const sum = [...data].reverse().reduce((total, n, i) => total + Number(n) * (i % 2 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}

function expandUpce(data) {
  const [system, a, b, c, d, e, f] = data;
  if (!/^[01]/.test(data)) fail('UPC-E muss mit dem Nummernsystem 0 oder 1 beginnen.');
  if ('012'.includes(f)) return `${system}${a}${b}${f}0000${c}${d}${e}`;
  if (f === '3') return `${system}${a}${b}${c}00000${d}${e}`;
  if (f === '4') return `${system}${a}${b}${c}${d}00000${e}`;
  return `${system}${a}${b}${c}${d}${e}0000${f}`;
}

function fail(message) {
  throw new ToolError('invalid_barcode', message);
}

function options(code, { level: eclevel = 'M', show_text: showText = true } = {}) {
  return {
    bcid: code.format,
    text: code.text,
    includetext: showText && !FORMATS[code.format].matrix,
    ...(code.format === 'qrcode' && { eclevel }),
    // Die Prüfzeichen C und K gehören bei Code 93 dazu, ohne sie lehnen Scanner den Code ab. Der Webseite fehlen sie.
    ...(code.format === 'code93' && { includecheck: true }),
    // 9 Module statt 12 wie auf der Webseite: beides erlaubt GS1, verbreitete Decoder lesen Zusätze aber nur bis 10.
    ...(code.text.includes(' ') && WITH_ADDON.includes(code.format) && { addongap: 9 }),
  };
}

/** GS1-Daten prüft erst die Bibliothek vollständig, deshalb einmal zeichnen. */
function checked(format, value, addon) {
  const code = prepare(format, value, addon);
  if (FORMATS[code.format].kind === 'gs1') drawSvg(options(code));
  return code;
}

const format = string('Barcode type. "gtin" detects EAN-8, UPC-A, EAN-13 or ITF-14 by length; "isbn" yields an EAN-13; "ean2" and "ean5" are supplements, not product codes.', { enum: Object.keys(FORMATS) });
const value = string('Content as a string so that leading zeros survive. For EAN, UPC, ISBN and ITF-14 the check digit may be omitted and is then added. GS1 data with identifiers in brackets, e.g. (01)09520000000004(10)LOT123.', { [TYPE_ERROR]: 'Bitte als Zeichenkette senden, damit führende Nullen erhalten bleiben.' });
const source = ['/ean-generator', 'EAN- und Barcode-Generator'];

export const barcodeTools = [
  {
    name: 'barcode_validate',
    description: 'Checks whether a value is valid for a barcode type, including the GS1 check digit of EAN, UPC, ISBN and ITF-14 and the structure of GS1 data. Checks the number only, not whether it is registered or belongs to a product.',
    inputSchema: object({ format, value }, ['format', 'value']),
    outputSchema: object({
      valid: { type: 'boolean' },
      format: { type: 'string' },
      number: { type: 'string' },
      check_digit_added: { type: 'boolean', description: 'true if the input had no check digit' },
      detected: { type: ['string', 'null'], description: 'Detected type for format "gtin"' },
      error: { type: 'string', description: 'Reason if invalid, in German' },
      source: SOURCE,
    }, ['valid', 'format', 'source']),
    source,
    run(input) {
      try {
        const { text: _, ...code } = checked(input.format, input.value);
        return { valid: true, ...code };
      } catch (error) {
        if (error.code !== 'invalid_barcode') throw error;
        return { valid: false, format: input.format, error: error.message };
      }
    },
  },
  {
    name: 'barcode_create',
    description: 'Creates a barcode or 2D code as SVG or PNG: EAN, UPC, ISBN, ITF-14, Code 128/39/93, Interleaved 2 of 5, GS1-128, Data Matrix, GS1 DataMatrix, QR, PDF417 or Aztec. It does not assign official GTINs; those come from GS1.',
    inputSchema: object({
      format, value, level,
      addon: string('Supplement with 2 or 5 digits next to EAN-13, ISBN, UPC-A or UPC-E, e.g. an issue number or price.'),
      show_text: flag('Print the content below the bars. Not available for 2D codes.', true),
      ...outputFields,
    }, ['format', 'value']),
    source,
    writes: true,
    async run(input, context) {
      const code = prepare(input.format, input.value, input.addon);
      const name = FORMATS[code.format].kind === 'number' ? `${code.format}-${code.text.replace(' ', '-')}` : `${code.format}-barcode`;
      return { ...await output(options(code, input), input, context, name), text: code.text, format: code.format, check_digit_added: code.check_digit_added };
    },
  },
];
