import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { META, start } from './client.mjs';

const TOOLS = ['audio_convert', 'barcode_create', 'barcode_validate', 'image_convert', 'qr_create', 'text_analyze', 'text_clean', 'video_convert'];

test('stdio: beide Protokollversionen listen die Werkzeuge, stdout enthält nur JSON-RPC', async () => {
  const old = start(['--allow', tmpdir()]);
  assert.equal((await old.initialize()).protocolVersion, '2025-11-25');
  const modern = start(['--allow', tmpdir()]);
  assert.ok((await modern.request('server/discover', { _meta: META })).result);
  for (const [client, params] of [[old, {}], [modern, { _meta: META }]]) {
    const { result } = await client.request('tools/list', params);
    assert.deepEqual(result.tools.map((t) => t.name).sort(), TOOLS);
    assert.doesNotMatch(JSON.stringify(result), /typeError/);
    assert.equal(await client.close(), 0, 'beendet sich mit dem Client');
    for (const line of client.lines) assert.equal(JSON.parse(line).jsonrpc, '2.0');
  }
});

test('meldet freigegebene Ordner auf stderr und lehnt falsche Angaben ab', async () => {
  const good = start(['--allow', tmpdir()]);
  await good.initialize();
  await good.close();
  assert.match(good.stderr(), /Freigegeben/);
  for (const args of [['--allow', '/gibt/es/nicht'], ['--quatsch']]) {
    const bad = start(args);
    assert.equal(await bad.exit, 1);
    assert.notEqual(bad.stderr(), '');
    assert.deepEqual(bad.lines, []);
  }
});

test('Ergebnis und Fehler kommen verständlich an, der Server läuft weiter', async () => {
  const client = start(['--allow', tmpdir()]);
  await client.initialize();
  const good = await client.call('text_clean', { text: 'a\u200bb' });
  assert.equal(good.structuredContent.text, 'ab');
  assert.deepEqual(JSON.parse(good.content[0].text), good.structuredContent);
  assert.deepEqual(good.structuredContent.source, { name: 'KI-Text Cleaner', url: 'https://tools.nordalux.de/ki-text-cleaner?utm_source=mcp' });
  for (const [args, message] of [
    [{}, 'Das Feld text fehlt.'],
    [{ text: 5 }, 'Das Feld text muss eine Zeichenkette sein.'],
    [{ text: 'a', website_cleanup: 'ja' }, 'Das Feld website_cleanup muss true oder false sein.'],
    [{ text: 'a', constructor: 'x' }, 'Unbekanntes Feld. Erlaubt sind: text, normalize_typography, website_cleanup.'],
    [{ text: 'a\ud800' }, 'Der Text enthält ungültige Zeichen.'],
  ]) {
    const bad = await client.call('text_clean', args);
    assert.equal(bad.isError, true);
    assert.equal(bad.content[0].text, message);
  }
  assert.equal((await client.call('text_analyze', { text: 'ok' })).structuredContent.total, 0);
  await client.close();
});

test('Start im Hauptverzeichnis gibt nicht die ganze Festplatte frei', async () => {
  const client = start([], { cwd: parse(process.cwd()).root });
  await client.initialize();
  const result = await client.call('qr_create', { type: 'text', text: 'a', output: 'png' });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /--allow/);
  assert.match((await client.call('qr_create', { type: 'text', text: 'a' })).content[0].text, /^<svg /, 'SVG geht ohne Ordner');
  await client.close();
});

test('SVG kommt als Text, PNG nur als Datei', async () => {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'ndl-png-')));
  const client = start(['--allow', folder]);
  await client.initialize();
  for (const [name, args] of [['qr_create', { type: 'url', url: 'nordalux.de' }], ['barcode_create', { format: 'ean13', value: '400638133393' }]]) {
    const svg = await client.call(name, args);
    assert.equal(svg.content.length, 2);
    assert.match(svg.content[0].text, /^<svg [\s\S]*<\/svg>\s*$/);
    assert.match(JSON.parse(svg.content[1].text).source.url, /utm_source=mcp$/);
    const png = await client.call(name, { ...args, output: 'png' });
    assert.equal(png.content.length, 1);
    const result = JSON.parse(png.content[0].text);
    assert.equal(dirname(result.path), folder);
    assert.equal(readFileSync(result.path).subarray(1, 4).toString(), 'PNG');
    assert.ok(png.content[0].text.length < 1000, 'keine Dateidaten');
  }
  assert.match((await client.call('qr_create', { type: 'text', text: 'a', output: 'png', output_dir: '..' })).content[0].text, /außerhalb/);
  await client.close();
  rmSync(folder, { recursive: true });
});

test('nur qr_create bietet QR-Codes an', async () => {
  const client = start([]);
  await client.initialize();
  const tools = Object.fromEntries((await client.request('tools/list', {})).result.tools.map((tool) => [tool.name, tool]));
  for (const name of ['barcode_validate', 'barcode_create']) {
    const { format, level } = tools[name].inputSchema.properties;
    assert.ok(!format.enum.includes('qrcode'), name);
    assert.equal(level, undefined, name);
  }
  assert.match(tools.barcode_create.description, /use qr_create/);
  await client.close();
});
