// Installiert das gepackte Paket in einen leeren Ordner und nutzt es dort wie ein Programm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from './client.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const bin = dirname(process.execPath);
const NPM = [process.env.npm_execpath, join(bin, 'node_modules/npm/bin/npm-cli.js'), join(bin, '../lib/node_modules/npm/bin/npm-cli.js')].find((path) => path?.endsWith('.js') && existsSync(path));
const npm = (cwd, ...args) => execFileSync(process.execPath, [NPM, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

test('gepacktes Paket läuft in einem leeren Ordner und enthält nur, was hineingehört', async () => {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'ndl-pack-')));
  let client;
  try {
    // shared/ liegt durch pretest schon bereit; das Skript hier noch einmal zu starten, störte parallele Tests.
    const [{ filename, files, size }] = JSON.parse(npm(root, 'pack', '--json', '--ignore-scripts', '--pack-destination', folder));
    const names = files.map((file) => file.path);
    for (const name of ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'shared/characters.json', 'shared/barcode-formats.json', 'vendor/libav/FFmpeg-COPYING.LGPLv2.1', 'vendor/libav/LAME-COPYING', 'vendor/libav/BUILD-INFO.md']) assert.ok(names.includes(name), name);
    assert.deepEqual(names.filter((name) => !/^(bin|src|shared|vendor\/libav)\/|^(README\.md|LICENSE|THIRD_PARTY_NOTICES\.md|package\.json)$/.test(name) || /test|\.tar/.test(name)), []);
    assert.ok(size < 3_000_000, `Paketgröße ${size}`);

    writeFileSync(join(folder, 'package.json'), '{"private":true}');
    npm(folder, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', `./${filename}`);
    const installed = join(folder, 'node_modules/@nordalux/tools-mcp');
    const local = /[A-Z]:[\\/]+(Users[\\/]+(?![\\/]|me\b)|010)|\/home\/(?!web_user)[a-z]|\/Users\/(?!me\/)[a-z]/;
    assert.deepEqual(names.filter((name) => local.test(readFileSync(join(installed, name), 'latin1'))), [], 'lokale Pfade');

    const media = join(folder, 'media');
    mkdirSync(media);
    const tone = Buffer.alloc(44 + 16000);
    tone.write('RIFF'); tone.writeUInt32LE(36 + 16000, 4); tone.write('WAVEfmt ', 8); tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22);
    tone.writeUInt32LE(8000, 24); tone.writeUInt32LE(16000, 28); tone.writeUInt16LE(2, 32); tone.writeUInt16LE(16, 34); tone.write('data', 36); tone.writeUInt32LE(16000, 40);
    writeFileSync(join(media, 'ton.wav'), tone);

    const { bin: entry } = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
    client = start(['--allow', media], { cwd: folder }, join(installed, entry['tools-mcp']));
    await client.initialize();
    const call = async (name, args) => {
      const result = await client.call(name, args);
      assert.ok(!result.isError, `${name}: ${result.content[0].text}`);
      return JSON.parse(result.content.at(-1).text);
    };
    await call('text_clean', { text: 'a\u200Bb' });
    const { path } = await call('qr_create', { type: 'url', url: 'https://example.com', output: 'png' });
    assert.ok((await call('image_convert', { path, format: 'webp' })).width >= 256);
    assert.equal((await call('audio_convert', { path: 'ton.wav', format: 'mp3' })).duration, 1);
    assert.equal(readdirSync(media).length, 4);
  } finally {
    // Erst beenden: Windows löscht keinen Ordner, in dem noch ein Programm läuft.
    await client?.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  }
});

// Bei der Registry steht zuerst nur der Online-Server (server.json). Sobald das Paket bei npm liegt, folgt server-mit-paket.json als neue Version.
test('Namen und Versionen der Registry-Einträge passen zum Paket', () => {
  const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const pack = json('../package.json'), online = json('../../server.json'), full = json('../../docs/server-mit-paket.json');
  for (const server of [online, full]) {
    assert.equal(server.name, pack.mcpName);
    assert.ok(server.description.length <= 100);
    assert.equal(server.remotes[0].url, 'https://tools.nordalux.de/mcp');
  }
  assert.equal(online.packages, undefined);
  assert.deepEqual([full.packages[0].version, full.packages[0].identifier], [pack.version, pack.name]);
  assert.notEqual(full.version, online.version);
});
