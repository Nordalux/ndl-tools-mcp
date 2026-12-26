// Prüft die FFmpeg-Aufrufe ohne FFmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspace } from './media.mjs';
import { checkInput } from '../src/schema.mjs';
import { findFfmpeg, installHint, videoArgs, videoTools } from '../src/video.mjs';

const settings = (input) => checkInput(videoTools[0].inputSchema, { path: 'x', format: 'mp4', ...input });
const args = (input) => videoArgs(settings(input), '/in/a b.mov', '/out/x');
const after = (list, flag) => list[list.indexOf(flag) + 1];

test('Eingabe ist auf lokale Dateien und echte Videoformate beschränkt', () => {
  const list = args({});
  const input = list.indexOf('-i');
  for (const [flag, value] of [['-protocol_whitelist', 'file'], ['-format_whitelist', 'mov,matroska,avi,mpegts,mpeg,asf,flv,ogg']]) {
    assert.equal(after(list, flag), value);
    assert.ok(list.indexOf(flag) < input);
  }
  assert.ok(list.includes('-nostdin'));
  assert.equal(list[input + 1], 'file:/in/a b.mov');
  assert.equal(list.at(-1), 'file:/out/x');
  assert.equal(after(list, '-map_metadata'), '-1');
});

test('Codecs und Qualität je Format', () => {
  const crf = { mp4: { low: '30', medium: '25', high: '20' }, webm: { low: '38', medium: '33', high: '28' } };
  for (const [format, codecs] of [['mp4', ['libx264', 'aac', 'mp4']], ['webm', ['libvpx-vp9', 'libopus', 'webm']]]) for (const quality of ['low', 'medium', 'high']) {
    const list = args({ format, quality });
    assert.deepEqual([after(list, '-c:v'), after(list, '-c:a'), after(list, '-f')], codecs);
    assert.equal(after(list, '-crf'), crf[format][quality]);
    assert.equal(after(list, '-pix_fmt'), 'yuv420p');
  }
  assert.equal(after(args({}), '-movflags'), '+faststart');
});

test('Bitrate ersetzt CRF', () => {
  const list = args({ bitrate: 4, audio_bitrate: 96 });
  assert.equal(after(list, '-b:v'), '4M');
  assert.equal(after(list, '-b:a'), '96k');
  assert.ok(!list.includes('-crf'));
});

test('Ausschnitt, Bildrate und Ton aus', () => {
  const list = args({ start: 1.5, end: 3, fps: 25, mute: true });
  assert.ok(list.indexOf('-ss') < list.indexOf('-i'));
  assert.deepEqual([after(list, '-ss'), after(list, '-t')], ['1.5', '1.5']);
  assert.match(after(list, '-vf'), /fps=25/);
  assert.ok(list.includes('-an') && !list.includes('-c:a'));
  assert.ok(!args({}).includes('-ss') && !args({}).includes('-t'));
  assert.throws(() => args({ start: 3, end: 3 }), { message: /Ende muss nach dem Start/ });
});

test('unzulässige Werte werden abgelehnt', () => {
  for (const input of [{ edge: 900 }, { fps: 23 }, { bitrate: 3 }, { quality: 'max' }, { start: -1 }, { format: 'avi' }]) assert.throws(() => settings(input), { code: 'invalid_value' });
});

test('ohne FFmpeg kommt ein Installationshinweis je Betriebssystem', async () => {
  assert.equal(await findFfmpeg({ folders: [] }), null);
  for (const [platform, command] of [['win32', 'winget install Gyan.FFmpeg'], ['darwin', 'brew install ffmpeg'], ['linux', 'sudo apt install ffmpeg']]) assert.ok(installHint(platform).includes(command));
});

test('ein FFmpeg im aktuellen Ordner wird nicht gestartet', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ndl-path-'));
  writeFileSync(join(folder, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'), 'x', { mode: 0o755 });
  const cwd = process.cwd();
  process.chdir(folder);
  try { assert.equal(await findFfmpeg({ folders: ['', '.', './'] }), null); } finally { process.chdir(cwd); rmSync(folder, { recursive: true }); }
});

test('fehlendes FFmpeg und fehlende Encoder werden beim Aufruf genannt', async () => {
  const w = workspace(videoTools);
  try {
    writeFileSync(w.file('a.mp4'), 'x');
    const input = checkInput(videoTools[0].inputSchema, { path: w.file('a.mp4'), format: 'mp4' });
    await assert.rejects(videoTools[0].run(input, { files: w.files, ffmpeg: async () => null }), { code: 'ffmpeg_missing', message: /Installieren mit/ });
    assert.deepEqual(w.list(), ['a.mp4']);
  } finally { w.remove(); }
});
