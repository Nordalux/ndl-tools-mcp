// Zeichnet die SVG-Ausgabe des lokalen Pakets im Browser und liest jeden Code zurück.
import test, { after, before } from 'node:test';
import { chromium } from '@playwright/test';
import { readBarcodes } from 'zxing-wasm/reader';
import { check, create, samples } from '../local/test/samples.mjs';

let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage({ viewport: { width: 2400, height: 1600 } }); });
after(() => browser?.close());

for (const sample of samples) {
  test(sample.name, async () => {
    const result = await create(sample);
    const [, width, height] = result.svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
    const scale = Math.max(1, Math.floor(Math.min(2400 / width, 1600 / height, 4)));
    await page.setContent(`<body style="margin:0">${result.svg.replace('<svg', `<svg width="${width * scale}" height="${height * scale}"`)}`);
    const png = await page.locator('svg').screenshot();
    check(sample, result, await readBarcodes(new Uint8Array(png), { tryHarder: true, eanAddOnSymbol: 'Read' }));
  });
}
