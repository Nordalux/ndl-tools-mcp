// Abbruch einer laufenden Umwandlung über das Protokoll: kein Prozess, keine Zwischendatei, kein halbes Ergebnis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { findFfmpeg } from '../src/video.mjs';
import { start } from './client.mjs';

const ffmpeg = await findFfmpeg();
if (!ffmpeg && process.env.REQUIRE_FFMPEG) throw new Error('FFmpeg fehlt');

// Beide Umwandlungen rechnen mehrere Sekunden.
const JOBS = {
  image_convert: {
    args: { path: 'a.bmp', format: 'webp' },
    make: (path) => writeFileSync(path, bitmap(5000, 5000)),
    ready: (temp) => readdirSync(temp).length === 1,
  },
  video_convert: {
    skip: !ffmpeg && 'FFmpeg ist nicht installiert',
    args: { path: 'a.mp4', format: 'webm', quality: 'high' },
    make: (path) => execFileSync(ffmpeg.path, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=20', '-c:v', 'mpeg4', '-q:v', '5', path]),
    ready: (temp) => readdirSync(temp, { recursive: true }).some((name) => name.endsWith('video')),
  },
};

async function whileRunning(name, stop) {
  const { args, make, ready } = JOBS[name];
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'ndl-stop-')));
  const temp = join(folder, 'temp');
  mkdirSync(temp);
  make(join(folder, args.path));
  const client = start(['--allow', folder], { env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp } });
  try {
    await client.initialize();
    client.request('tools/call', { name, arguments: args }).catch(() => {});
    while (!ready(temp)) await sleep(50);
    await sleep(300);
    const started = performance.now();
    await stop(client);
    while (readdirSync(temp).length && performance.now() - started < 4000) await sleep(50);
    assert.deepEqual(readdirSync(temp), [], 'Zwischendateien');
    assert.ok(performance.now() - started < 4000, 'endet sofort');
    assert.deepEqual(readdirSync(folder).sort(), [args.path, 'temp']);
    // Unter Windows ließe sich der Ordner nicht löschen, solange ein Prozess darin schreibt.
    if (process.platform !== 'win32') assert.ok(!commandLines().includes(temp), 'kein Prozess übrig');
  } finally {
    await client.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  }
}

function commandLines() {
  if (!existsSync('/proc/self/cmdline')) return execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' });
  return readdirSync('/proc').filter((n) => /^\d+$/.test(n)).map((n) => { try { return readFileSync(`/proc/${n}/cmdline`, 'utf8'); } catch { return ''; } }).join('\n');
}

for (const [name, { skip }] of Object.entries(JOBS)) {
  test(`${name}: der Client beendet die Verbindung`, { skip }, () => whileRunning(name, (client) => client.close()));

  test(`${name}: der Client bricht den Aufruf ab, der Server läuft weiter`, { skip }, () => whileRunning(name, async (client) => {
    client.notify('notifications/cancelled', { requestId: client.lastId() });
    assert.ok(!(await client.call('text_clean', { text: 'a' })).isError);
  }));

  test(`${name}: SIGTERM`, { skip: skip || (process.platform === 'win32' && 'gibt es unter Windows nicht') }, () => whileRunning(name, (client) => client.kill('SIGTERM')));
}

function bitmap(width, height) {
  const data = Buffer.alloc(54 + width * height * 3, readFileSync(new URL(import.meta.resolve('@imagemagick/magick-wasm/magick.wasm'))));
  data.fill(0, 0, 54);
  data.write('BM');
  data.writeUInt32LE(data.length, 2); data.writeUInt32LE(54, 10); data.writeUInt32LE(40, 14);
  data.writeInt32LE(width, 18); data.writeInt32LE(height, 22); data.writeUInt16LE(1, 26); data.writeUInt16LE(24, 28);
  return data;
}
