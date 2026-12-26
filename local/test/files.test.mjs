import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { createFiles } from '../src/files.mjs';

const bytes = (text) => new TextEncoder().encode(text);
const denied = { code: 'path_not_allowed' };
let base, root, files;
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'ndl-files-')));
  root = join(base, 'frei');
  for (const dir of ['frei', 'frei-geheim', 'fremd']) { mkdirSync(join(base, dir)); writeFileSync(join(base, dir, 'a.txt'), 'abc'); }
  files = createFiles([root]);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

test('liest Datei im freigegebenen Ordner, auch mit "Ordner mit ä und Leerzeichen"', async () => {
  const dir = join(root, 'Ordner mit ä und Leerzeichen');
  mkdirSync(dir);
  writeFileSync(join(dir, 'Bild größer.txt'), 'hallo');
  const path = join(dir, 'Bild größer.txt');
  assert.deepEqual(await files.input(path), { path, size: 5 });
  assert.deepEqual(await files.input(relative(root, path)), { path, size: 5 }, 'relativ zum freigegebenen Ordner');
  if (process.platform === 'win32') assert.equal((await files.input(dir.toUpperCase() + '/BILD GRößER.TXT')).size, 5, 'Großschreibung');
});

test('lehnt ../, absoluten fremden Pfad, UNC-Pfad und Symlink nach außen ab', async () => {
  symlinkSync(join(base, 'fremd'), join(root, 'verweis'), 'junction');
  const paths = ['../fremd/a.txt', join(base, 'fremd', 'a.txt'), join(root, '..', 'fremd', 'a.txt'), '//server/freigabe/a.txt', join(root, 'verweis', 'a.txt'), join(base, 'fremd', 'gibt-es-nicht')];
  if (process.platform === 'win32') paths.push('\\\\server\\freigabe\\a.txt', '\\\\?\\C:\\Windows\\win.ini', '\\\\.\\C:');
  for (const path of paths) await assert.rejects(files.input(path), denied, path);
});

test('Präfixfalle: /frei-geheim liegt nicht in /frei', async () => {
  await assert.rejects(files.input(join(base, 'frei-geheim', 'a.txt')), denied);
});

test('fehlende Datei, Ordner und unbrauchbare Pfade ergeben verständliche Fehler', async () => {
  await assert.rejects(files.input('fehlt.txt'), { code: 'file_not_found' });
  await assert.rejects(files.input('.'), { code: 'not_a_file' });
  await assert.rejects(files.input(''), { code: 'invalid_path' });
  await assert.rejects(files.input('a\0b'), { code: 'invalid_path' });
});

test('Datei, deren Name mit zwei Punkten beginnt, ist erlaubt', async () => {
  writeFileSync(join(root, '..name.txt'), 'x');
  assert.equal((await files.input('..name.txt')).size, 1);
});

test('überschreibt nie: bild.webp, bild-2.webp, bild-3.webp', async () => {
  const names = [];
  for (const text of ['1', '2', '3']) names.push(basename((await files.save(bytes(text), { name: 'bild.webp' })).path));
  assert.deepEqual(names, ['bild.webp', 'bild-2.webp', 'bild-3.webp']);
  assert.deepEqual(names.map((n) => readFileSync(join(root, n), 'utf8')), ['1', '2', '3']);
  assert.deepEqual(readdirSync(root).filter((n) => n.startsWith('.ndl-')), []);
});

for (const [name, options] of [['mit Links', {}], ['ohne Links wie auf exFAT', { link: async () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); } }]]) {
  test(`zwei gleichzeitige save() mit gleichem Namen ergeben zwei Dateien, ${name}`, async () => {
    files = createFiles([root], options);
    const saved = await Promise.all(Array.from({ length: 12 }, (_, i) => files.save(bytes(`Inhalt ${i}`), { name: 'x.bin' })));
    assert.equal(new Set(saved.map((s) => s.path)).size, 12);
    assert.deepEqual(saved.map((s) => readFileSync(s.path, 'utf8')), saved.map((_, i) => `Inhalt ${i}`));
    assert.deepEqual(readdirSync(root).filter((n) => n.startsWith('.ndl-')), []);
  });
}

test('Zielordner außerhalb der Freigabe wird abgelehnt', async () => {
  symlinkSync(join(base, 'fremd'), join(root, 'verweis'), 'junction');
  for (const dir of [join(base, 'fremd'), '..', 'verweis', '//server/freigabe']) await assert.rejects(files.save(bytes('x'), { dir, name: 'neu.txt' }), denied, dir);
  assert.deepEqual(readdirSync(join(base, 'fremd')), ['a.txt']);
  await assert.rejects(files.save(bytes('x'), { dir: 'fehlt', name: 'neu.txt' }), { code: 'folder_not_found' });
  await assert.rejects(files.save(bytes('x'), { dir: 'a.txt', name: 'neu.txt' }), { code: 'folder_not_found' });
});

test('Zielname mit Pfadanteil oder reserviertem Namen (CON, NUL) wird bereinigt', async () => {
  const cases = { '../../fremd/b.txt': 'b.txt', '..\\..\\b2.txt': 'b2.txt', 'CON': '_CON', 'nul.png': '_nul.png', 'a:b?.png': 'a_b_.png', '...': 'datei', '': 'datei', 'punkt. . ': 'punkt', '.htaccess': 'htaccess', 'Größe 5.png': 'Größe 5.png' };
  for (const [name, expected] of Object.entries(cases)) {
    const { path } = await files.save(bytes('x'), { name });
    assert.equal(basename(path), expected);
    assert.equal(dirname(path), root);
    rmSync(path);
  }
  const long = basename((await files.save(bytes('x'), { name: 'ä'.repeat(400) + '.png' })).path);
  assert.ok(Buffer.byteLength(long) <= 200 && long.endsWith('.png'), long);
});

test('übernimmt eine Zwischendatei, der Arbeitsordner ist danach weg, auch bei einem Fehler', async () => {
  for (const dir of [undefined, '..']) {
    let used;
    const saving = files.withTempFolder(async (temp) => {
      used = temp;
      writeFileSync(join(temp, 'film'), 'video');
      return files.save({ tempPath: join(temp, 'film') }, { dir, name: 'film.mp4' });
    });
    if (dir) await assert.rejects(saving, denied);
    else assert.equal(readFileSync((await saving).path, 'utf8'), 'video');
    assert.equal(existsSync(used), false);
  }
});

test('prüft den Zielordner ohne zu schreiben', async () => {
  await files.checkFolder(undefined);
  await assert.rejects(files.checkFolder('..'), denied);
});

test('ohne freigegebenen Ordner gibt es keinen Dateizugriff', async () => {
  await assert.rejects(createFiles([]).input('a.txt'), { code: 'no_folder' });
  await assert.rejects(createFiles([]).save(bytes('x'), { name: 'a' }), { code: 'no_folder' });
  assert.throws(() => createFiles([join(base, 'fehlt')]), { code: 'folder_not_found' });
});
