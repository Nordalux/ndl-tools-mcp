import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { ImageMagick, initializeImageMagick, MagickColors, MagickFormat, MagickImage, MagickImageCollection, NoiseType } from '@imagemagick/magick-wasm';
import { imageTools } from '../src/image.mjs';
import { workspace } from './media.mjs';

const HEIC = new URL('../../../nordalux_webseite/packages/webp-converter/test-results/example.heic', import.meta.url);
let w;
const convert = (path, more = {}) => w.call('image_convert', { path, format: 'webp', ...more });
const inspect = (path, look) => ImageMagick.read(new Uint8Array(readFileSync(path)), look);
const picture = (name, format, change = () => {}, color = MagickColors.Red) => ImageMagick.read(color, 80, 40, (image) => { change(image); writeFileSync(w.file(name), image.write(format, (d) => d.slice())); });
const frames = (name, format, count = 2) => {
  const list = MagickImageCollection.create();
  for (let i = 0; i < count; i++) { const image = MagickImage.create(i % 2 ? MagickColors.Blue : MagickColors.Red, 80, 40); image.animationDelay = 10; list.push(image); }
  writeFileSync(w.file(name), list.write(format, (d) => d.slice()));
  list.dispose();
};

before(async () => {
  await initializeImageMagick(readFileSync(new URL(import.meta.resolve('@imagemagick/magick-wasm/magick.wasm'))));
  w = workspace(imageTools);
});
after(() => w.remove());

for (const [name, format] of [['a.jpg', MagickFormat.Jpeg], ['b.png', MagickFormat.Png], ['c.webp', MagickFormat.WebP], ['d.gif', MagickFormat.Gif], ['e.avif', MagickFormat.Avif], ['f.tiff', MagickFormat.Tiff], ['g.bmp', MagickFormat.Bmp], ['h.ico', MagickFormat.Ico], ['i.psd', MagickFormat.Psd]]) {
  test(`${name} nach WebP, JPG und PNG`, async () => {
    picture(name, format);
    for (const [target, type] of [['webp', 'WEBP'], ['jpg', 'JPEG'], ['png', 'PNG']]) {
      const result = await convert(w.file(name), { format: target });
      assert.deepEqual([result.width, result.height, result.input_bytes, result.output_bytes], [80, 40, statSync(w.file(name)).size, statSync(result.path).size]);
      inspect(result.path, (image) => {
        assert.deepEqual([image.format, image.width, image.height], [type, 80, 40]);
        const [r, g, b] = image.getPixels((p) => p.getPixel(40, 20));
        assert.ok(r > 240 && g < 20 && b < 20, `Farbe ${r},${g},${b}`);
      });
    }
  });
}

test('HEIC', { skip: !existsSync(HEIC) && 'Beispieldatei aus dem Webseiten-Repo fehlt' }, async () => {
  writeFileSync(w.file('foto.heic'), readFileSync(HEIC));
  for (const format of ['webp', 'jpg', 'png']) assert.equal((await convert(w.file('foto.heic'), { format, width: 400 })).width, 400);
});

test('Breite behält das Seitenverhältnis und vergrößert nicht', async () => {
  picture('breite.png', MagickFormat.Png);
  for (const [width, expected] of [[40, [40, 20]], [400, [80, 40]], [0, [80, 40]]]) {
    const result = await convert(w.file('breite.png'), { width });
    assert.deepEqual([result.width, result.height], expected);
  }
});

test('Transparenz bleibt in WebP und PNG und wird in JPG weiß', async () => {
  picture('leer.png', MagickFormat.Png, undefined, MagickColors.Transparent);
  for (const format of ['webp', 'png']) inspect((await convert(w.file('leer.png'), { format })).path, (image) => assert.equal(image.getPixels((p) => p.getPixel(1, 1)).at(-1), 0));
  inspect((await convert(w.file('leer.png'), { format: 'jpg' })).path, (image) => assert.ok(image.getPixels((p) => p.getPixel(1, 1)).every((v) => v === 255)));
});

test('EXIF-Drehung wird angewendet, Metadaten verschwinden', async () => {
  picture('gedreht.jpg', MagickFormat.Jpeg);
  // EXIF mit Ausrichtung 6 (um 90 Grad gedreht) und einem Text dahinter
  const exif = Buffer.concat([Buffer.from('Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0', 'latin1'), Buffer.from('geheim')]);
  const jpeg = readFileSync(w.file('gedreht.jpg'));
  writeFileSync(w.file('gedreht.jpg'), Buffer.concat([jpeg.subarray(0, 2), Buffer.from([255, 225, 0, exif.length + 2]), exif, jpeg.subarray(2)]));
  const result = await convert(w.file('gedreht.jpg'), { format: 'jpg' });
  assert.deepEqual([result.width, result.height], [40, 80]);
  assert.ok(!readFileSync(result.path).includes('geheim'));
});

test('Qualität und verlustfrei wirken', async () => {
  picture('rauschen.png', MagickFormat.Png, (image) => { image.resize(300, 300); image.addNoise(NoiseType.Gaussian); });
  const size = async (more) => (await convert(w.file('rauschen.png'), more)).output_bytes;
  assert.ok(await size({ format: 'jpg', quality: 10 }) < await size({ format: 'jpg', quality: 95 }));
  assert.ok(await size({ lossless: false, quality: 10 }) !== await size({}));
});

test('Animation bleibt in WebP, sonst kommt ein Hinweis', async () => {
  frames('animation.gif', MagickFormat.Gif);
  const { path } = await convert(w.file('animation.gif'));
  ImageMagick.readCollection(new Uint8Array(readFileSync(path)), (images) => assert.equal(images.length, 2));
  await assert.rejects(convert(w.file('animation.gif'), { format: 'jpg' }), { message: /animiert.*webp/ });
  writeFileSync(w.file('bewegt.png'), apng());
  ImageMagick.readCollection(new Uint8Array(readFileSync((await convert(w.file('bewegt.png'))).path)), (images) => assert.equal(images.length, 2));
});

test('mehrseitiges TIFF ergibt eine Datei je Seite', async () => {
  frames('seiten.tif', MagickFormat.Tiff, 3);
  const result = await convert(w.file('seiten.tif'));
  assert.deepEqual(result.pages.map((p) => basename(p)), ['seiten-seite-1.webp', 'seiten-seite-2.webp', 'seiten-seite-3.webp']);
  assert.equal(result.path, result.pages[0]);
  assert.equal(result.output_bytes, result.pages.reduce((sum, p) => sum + statSync(p).size, 0));
});

test('Grenzen: 128 MiB und 32 Megapixel', async () => {
  writeFileSync(w.file('gross.jpg'), '');
  truncateSync(w.file('gross.jpg'), 128 * 1024 ** 2 + 1);
  await assert.rejects(convert(w.file('gross.jpg')), { code: 'invalid_image', message: /128 MiB/ });
  writeFileSync(w.file('bombe.png'), png(8000, 4001));
  await assert.rejects(convert(w.file('bombe.png')), { message: /32 Megapixel/ });
});

test('SVG und PDF verweisen auf die Webseite', async () => {
  writeFileSync(w.file('a.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(w.file('a.pdf'), '%PDF-1.4');
  for (const name of ['a.svg', 'a.pdf']) await assert.rejects(convert(w.file(name)), { message: 'Dieses Format kann nur die Webseite umwandeln: https://tools.nordalux.de/webp-konverter' });
});

test('falsche und beschädigte Dateien ergeben Meldungen, danach geht es weiter', async () => {
  writeFileSync(w.file('foto.jpg'), 'kein Bild');
  await assert.rejects(convert(w.file('foto.jpg')), { code: 'invalid_image', message: /kein erkanntes Bild/ });
  picture('ganz.png', MagickFormat.Png);
  writeFileSync(w.file('kaputt.png'), readFileSync(w.file('ganz.png')).subarray(0, 60));
  await assert.rejects(convert(w.file('kaputt.png')), { code: 'invalid_image' });
  writeFileSync(w.file('leer.jpg'), '');
  await assert.rejects(convert(w.file('leer.jpg')), { message: 'Die Datei ist leer.' });
  assert.equal((await convert(w.file('ganz.png'))).width, 80);
  assert.deepEqual(w.list().filter((n) => n.startsWith('.ndl')), []);
});

test('APNG mit zweitem Kopf oder überlangen Bilddaten wird vor dem Entpacken abgelehnt', async () => {
  const header = (width, height) => chunk('IHDR', Buffer.concat([u32(width, height), Buffer.from([8, 6, 0, 0, 0])]));
  const control = (n) => chunk('fcTL', Buffer.concat([u32(n, 2, 1, 0, 0), Buffer.from([0, 10, 0, 100, 0, 0])]));
  const bomb = deflateSync(Buffer.alloc(50_000_000));
  const row = deflateSync(Buffer.alloc(9));
  const end = chunk('IEND', Buffer.alloc(0));
  const start = [PNG, header(2, 1), chunk('acTL', u32(2, 0)), control(0)];
  for (const [name, message, ...parts] of [
    ['kopf.png', /Beschädigte APNG/, ...start, header(20000, 20000), chunk('IDAT', row), end],
    ['spaeterkopf.png', /Beschädigte APNG/, PNG, chunk('acTL', u32(2, 0)), header(2, 1), control(0), chunk('IDAT', row), end],
    ['bombe1.png', /Speicherbudget/, ...start, chunk('IDAT', bomb), end],
    ['bombe2.png', /Speicherbudget/, ...start, chunk('IDAT', row), control(1), chunk('fdAT', Buffer.concat([u32(2), bomb])), end],
  ]) {
    writeFileSync(w.file(name), Buffer.concat(parts));
    await assert.rejects(convert(w.file(name)), { code: 'invalid_image', message }, name);
  }
});

test('Zielordner wird vor dem Umwandeln geprüft', async () => {
  picture('ziel.png', MagickFormat.Png);
  await assert.rejects(convert(w.file('ziel.png'), { output_dir: '..' }), { code: 'path_not_allowed' });
});

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const u32 = (...values) => Buffer.concat(values.map((n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }));
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function png(width, height) {
  return Buffer.concat([PNG, chunk('IHDR', Buffer.concat([u32(width, height), Buffer.from([1, 0, 0, 0, 0])])), chunk('IDAT', deflateSync(Buffer.alloc((Math.ceil(width / 8) + 1) * height))), chunk('IEND', Buffer.alloc(0))]);
}
function apng() {
  const control = (n) => chunk('fcTL', Buffer.concat([u32(n, 2, 1, 0, 0), Buffer.from([0, 10, 0, 100, 0, 0])]));
  const row = (...rgba) => deflateSync(Buffer.from([0, ...rgba, ...rgba]));
  return Buffer.concat([PNG, chunk('IHDR', Buffer.concat([u32(2, 1), Buffer.from([8, 6, 0, 0, 0])])), chunk('acTL', u32(2, 0)), control(0), chunk('IDAT', row(255, 0, 0, 255)), control(1), chunk('fdAT', Buffer.concat([u32(2), row(0, 0, 255, 255)])), chunk('IEND', Buffer.alloc(0))]);
}
