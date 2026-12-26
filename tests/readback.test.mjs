// Zeichnet jeden erzeugten Code im Browser und liest ihn mit einem unabhängigen Decoder zurück.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { readBarcodes } from 'zxing-wasm/reader';

const NAMES = { ean13: 'EAN13', ean8: 'EAN8', upca: 'EAN13', upce: 'UPCE', itf14: 'ITF', code128: 'Code128', code39: 'Code39', code93: 'Code93', interleaved2of5: 'ITF', datamatrix: 'DataMatrix', qrcode: 'QRCode', pdf417: 'PDF417', azteccode: 'Aztec' };
const samples = JSON.parse(execFileSync(process.env.PHP_BIN || 'php', [fileURLToPath(new URL('../php/tests/samples.php', import.meta.url))], { maxBuffer: 64e6 }));
const plain = (s) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage({ viewport: { width: 1600, height: 900 } }); });
after(() => browser?.close());

for (const s of samples) {
  test(s.name, async () => {
    await page.setContent(`<body style="margin:0">${s.svg}</body>`);
    const png = await page.locator('svg').screenshot();
    const found = await readBarcodes(new Uint8Array(png), { tryHarder: true });
    assert.equal(found.length, 1, 'nicht genau ein Code gelesen');
    const expected = s.format === 'upca' || s.format === 'upce' ? '0' + s.symbol : s.text;
    assert.equal(found[0].text, expected);
    assert.ok(plain(found[0].format).startsWith(plain(NAMES[s.format])) || (s.format === 'upca' && /upca/i.test(plain(found[0].format))) || (s.format === 'itf14' && /itf/i.test(found[0].format)), `Format ${found[0].format}`);
  });
}
