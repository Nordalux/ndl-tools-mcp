// Vergleicht das lokale Paket mit den aufgezeichneten Ergebnissen der Webseite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { barcodeTools, prepare } from '../src/barcode.mjs';
import { build, qrTools } from '../src/qr.mjs';
import { checkInput } from '../src/schema.mjs';
import { analyze, clean } from '../src/text.mjs';

const fixtures = (name) => JSON.parse(readFileSync(new URL(`../../shared/fixtures/${name}.json`, import.meta.url), 'utf8'));

for (const { name, input, output, found } of fixtures('text')) {
  test(`Text: ${name}`, () => {
    const result = clean(input, true, true);
    assert.equal(result.text, output);
    assert.deepEqual(Object.fromEntries(result.changes.map((c) => [c.code, c.count])), found);
    assert.equal(result.total, Object.values(found).reduce((a, b) => a + b, 0));
  });
}

test('Text: ohne Optionen bleiben Typografie und Layout', () => {
  const text = '„A“ –  b…\n\n\nc\t>d <p data-id="1">\r\n ';
  assert.deepEqual(clean(text), { text, total: 0, changes: [] });
  assert.equal(clean('a\u200bb\u00a0c').text, 'ab c');
});

test('Text: Analyse zählt Zeichen, nicht UTF-16-Einheiten', () => {
  assert.deepEqual(analyze('👩\u200d💻 äöüß'), { length: 8, total: 0, found: [] });
  assert.equal(analyze('„a“\u200b\u200b').total, 4);
  assert.equal(analyze('😀'.repeat(100_000)).length, 100_000);
  assert.throws(() => analyze('ä'.repeat(100_001)), { code: 'text_too_long' });
});

test('Text: bösartige Eingaben bleiben schnell', () => {
  const start = performance.now();
  for (const part of [' ', 'data-', 'data-a="', ' data-a', '\n', '\t>', ' data-a="b" ']) clean(part.repeat(Math.floor(100_000 / part.length)), true, true);
  assert.ok(performance.now() - start < 2000);
});

const call = (tools, name, input) => {
  const tool = tools.find((t) => t.name === name);
  return tool.run(checkInput(tool.inputSchema, input), {});
};

for (const { format, input, result, error } of fixtures('barcode')) {
  test(`Barcode: ${format} ${JSON.stringify(input).slice(0, 40)}`, () => {
    if (error) return assert.throws(() => prepare(format, input), { message: error, code: 'invalid_barcode' });
    const { check_digit_added: added, ...rest } = prepare(format, input);
    assert.deepEqual({ ...rest, added }, result);
  });
}

test('Barcode: GS1-Daten werden vollständig geprüft', async () => {
  for (const format of ['gs1-128', 'gs1datamatrix']) {
    const value = '(01)09520000000004(10)LOT123';
    assert.deepEqual(await call(barcodeTools, 'barcode_validate', { format, value }), { valid: true, number: value, format, check_digit_added: false, detected: null });
    for (const wrong of ['(01)09520000000005', '(01)123', '(9999)abc', '(01)09520000000004(17)261399']) {
      const result = await call(barcodeTools, 'barcode_validate', { format, value: wrong });
      assert.equal(result.valid, false, wrong);
      assert.match(result.error, /^Ungültige GS1-Daten/);
      await assert.rejects(async () => call(barcodeTools, 'barcode_create', { format, value: wrong }), { code: 'invalid_barcode' });
    }
  }
});

test('Barcode: Zusätze nur, wo GS1 sie erlaubt', () => {
  assert.equal(prepare('ean13', '400638133393', '05').text, '4006381333931 05');
  for (const [format, value, addon] of [['ean13', '4006381333931', '5'], ['ean13', '4006381333931', '123'], ['ean8', '96385074', '05'], ['itf14', '10012345000017', '05'], ['gtin', '4006381333931', '05'], ['code128', 'a', '05'], ['ean2', '05', '05']]) {
    assert.throws(() => prepare(format, value, addon), { code: 'invalid_barcode' }, format);
  }
});

test('Barcode: Zahl statt Zeichenkette wird erklärt', () => {
  assert.throws(() => call(barcodeTools, 'barcode_validate', { format: 'ean13', value: 4006381333931 }), { code: 'invalid_type', message: /führende Nullen/ });
});

for (const [i, { type, fields, content, error }] of fixtures('qr').entries()) {
  test(`QR: ${i} ${type}`, () => {
    // Gewollte Abweichung: Chrome macht daraus eine unbrauchbare Adresse, der URL-Standard verbietet sie.
    if (fields.url === 'https://a b.de') return assert.throws(() => build(type, fields), { code: 'invalid_url' });
    // Bei ungültigen Adressen zeigt die Webseite die englische Meldung des Browsers.
    if (error) return assert.throws(() => build(type, fields), { message: error.startsWith('Failed to construct') ? 'Bitte eine gültige Website-Adresse eingeben.' : error });
    // Gewollte Abweichung: Mailprogramme zeigen "+" als Plus, nur %20 ist dort ein Leerzeichen (RFC 6068).
    const [address, query] = type === 'email' ? content.split('?') : [content];
    assert.equal(build(type, fields), query && /^(subject|body)=/.test(query) ? `${address}?${query.replaceAll('+', '%20')}` : content);
  });
}

test('QR: Grenzen und falsche Angaben', async () => {
  const tooLong = { code: 'content_too_long' };
  assert.equal(build('text', { text: 'a'.repeat(2000) }).length, 2000);
  assert.throws(() => build('text', { text: 'a'.repeat(2001) }), tooLong);
  assert.throws(() => build('text', { text: '😀'.repeat(700) }), tooLong);
  assert.throws(() => build('url', { url: 'https://a.de/' + 'ä'.repeat(1000) }), tooLong);
  const start = performance.now();
  assert.throws(() => build('url', { url: 'https://' + 'ü.'.repeat(165_000) + 'de' }), tooLong);
  assert.ok(performance.now() - start < 200);
  assert.throws(() => build('text', { text: 'a\ud800' }), { code: 'invalid_text' });
  assert.equal(build('wifi', { ssid: 'a\n', password: 'b' }), 'WIFI:T:WPA;S:a;P:b;H:false;;');
  await assert.rejects(async () => call(qrTools, 'qr_create', { type: 'text', text: 'a'.repeat(2000), level: 'H' }), tooLong);
  assert.throws(() => call(qrTools, 'qr_create', { type: 'wifi', ssid: 'a', password: 'b', security: 'WPA;P:x' }), { code: 'invalid_value' });
  assert.throws(() => call(qrTools, 'qr_create', { type: 'text', text: 'a', size: 100 }), { code: 'invalid_value' });
});
