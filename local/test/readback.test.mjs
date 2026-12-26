// Speichert jeden Code als PNG und liest ihn mit einem unabhängigen Decoder zurück.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readBarcodes } from 'zxing-wasm/reader';
import { createFiles } from '../src/files.mjs';
import { check, create, samples } from './samples.mjs';

let folder, files;
before(() => { folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'ndl-read-'))); files = createFiles([folder]); });
after(() => rmSync(folder, { recursive: true, force: true }));

for (const sample of samples) {
  test(sample.name, async () => {
    const result = await create(sample, { output: 'png' }, { files });
    const png = readFileSync(result.path);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png.length], [result.width, result.height, result.bytes]);
    check(sample, result, await readBarcodes(new Uint8Array(png), { tryHarder: true, eanAddOnSymbol: 'Read' }));
    assert.match((await create(sample)).svg, /^<svg /);
  });
}

test('EAN-2 und EAN-5 haben dieselben Balken wie auf der Webseite', async () => {
  const bars = (svg) => [...svg.matchAll(/<path stroke="#000000" stroke-width="(\d+)" d="([^"]+)"/g)].map(([, width, d]) => [width, [...d.matchAll(/M([\d.]+)/g)].map((m) => m[1])]);
  for (const { format, text, svg } of JSON.parse(readFileSync(new URL('../../shared/fixtures/barcode-svg.json', import.meta.url), 'utf8')).filter((c) => !c.show_text)) {
    const own = await create({ tool: 'barcode_create', input: { format, value: text, show_text: false } });
    assert.ok(bars(svg).length > 0);
    assert.deepEqual(bars(own.svg), bars(svg));
    assert.equal(readFileSync((await create({ tool: 'barcode_create', input: { format, value: text } }, { output: 'png' }, { files })).path).subarray(1, 4).toString(), 'PNG');
  }
});

test('Größe, Klartext und Dateiname', async () => {
  const ean = { tool: 'barcode_create', input: { format: 'ean13', value: '4006381333931' } };
  for (const size of [256, 1024, 2048]) {
    const { width } = await create(ean, { output: 'png', size }, { files });
    assert.ok(width <= size && width > size - 140, `${size}: ${width}`);
    const code = await create({ tool: 'qr_create', input: { type: 'text', text: 'a' } }, { output: 'png', size }, { files });
    assert.equal(code.width, code.height);
    assert.ok(code.width <= size && code.width > size - 60, `${size}: ${code.width}`);
  }
  assert.notEqual((await create(ean)).svg, (await create(ean, { show_text: false })).svg);
  const saved = await create(ean, { output: 'svg', output_dir: '.' }, { files });
  assert.equal(saved.svg, undefined);
  assert.match(saved.path, /ean13-4006381333931\.svg$/);
  assert.match(readFileSync(saved.path, 'utf8'), /^<svg /);
});
