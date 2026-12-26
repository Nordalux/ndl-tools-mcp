// Braucht FFmpeg. In der CI ist es Pflicht (REQUIRE_FFMPEG), sonst werden die Tests übersprungen.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findFfmpeg, videoTools } from '../src/video.mjs';
import { checkInput } from '../src/schema.mjs';
import { workspace } from './media.mjs';

const ffmpeg = await findFfmpeg();
if (!ffmpeg && process.env.REQUIRE_FFMPEG) throw new Error('FFmpeg fehlt');
const skip = !ffmpeg && 'FFmpeg ist nicht installiert';
let w;
const convert = (name, more = {}, signal) => w.call('video_convert', { path: w.file(name), format: 'mp4', ...more }, signal);
const make = (name, ...args) => execFileSync(ffmpeg.path, ['-v', 'error', '-y', ...args, w.file(name)]);
const source = (size, seconds = 4) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=${seconds}`, '-f', 'lavfi', '-i', `sine=440:duration=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];

function probe(path) {
  const info = spawnSync(ffmpeg.path, ['-hide_banner', '-i', path], { encoding: 'utf8' }).stderr;
  const [, h, m, s] = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const video = info.match(/Stream #0:\d.*Video: (\w+).*? (\d{2,})x(\d+)/);
  return { info, duration: h * 3600 + m * 60 + Number(s), video: video[1], size: [Number(video[2]), Number(video[3])], audio: info.match(/Audio: (\w+)/)?.[1], fps: Number(info.match(/([\d.]+) fps/)?.[1]) };
}

before(() => {
  w = workspace(videoTools);
  if (skip) return;
  make('quer.mov', ...source('1920x1080'), '-metadata', 'title=geheim');
  make('hoch.mp4', ...source('720x1280', 2));
});
after(() => w.remove());

for (const [format, video, audio] of [['mp4', 'h264', 'aac'], ['webm', 'vp9', 'opus']]) {
  test(`1080p nach 720p als ${format}`, { skip }, async () => {
    const result = await convert('quer.mov', { format, edge: 720 });
    const out = probe(result.path);
    assert.deepEqual([out.video, out.audio, out.size], [video, audio, [1280, 720]]);
    assert.ok(Math.abs(out.duration - 4) < 0.15);
    assert.deepEqual([result.width, result.height, result.output_bytes], [1280, 720, statSync(result.path).size]);
    assert.ok(Math.abs(result.duration - 4) < 0.15);
    assert.ok(!readFileSync(result.path).includes('geheim'));
  });
}

test('Hochformat: die kürzere Seite zählt, nie vergrößern, gerade Maße', { skip }, async () => {
  assert.deepEqual(probe((await convert('hoch.mp4', { edge: 480 })).path).size, [480, 852]);
  assert.deepEqual(probe((await convert('hoch.mp4', { edge: 1080 })).path).size, [720, 1280]);
  make('ungerade.mkv', '-f', 'lavfi', '-i', 'testsrc2=size=321x241:rate=10:duration=1', '-c:v', 'ffv1');
  assert.deepEqual(probe((await convert('ungerade.mkv')).path).size, [320, 240]);
});

test('gedrehtes Handyvideo und nicht quadratische Pixel', { skip }, async () => {
  try {
    make('gedreht.mp4', '-display_rotation', '90', '-i', w.file('hoch.mp4'), '-c', 'copy');
  } catch {
    // Vor FFmpeg 6 gab es die Option noch nicht.
    make('gedreht.mp4', '-i', w.file('hoch.mp4'), '-c', 'copy', '-metadata:s:v', 'rotate=90');
  }
  assert.deepEqual(probe((await convert('gedreht.mp4', { edge: 480 })).path).size, [852, 480]);
  make('pal.mp4', ...source('720x576', 1), '-vf', 'setsar=64/45');
  assert.deepEqual(probe((await convert('pal.mp4')).path).size, [1024, 576]);
});

test('Ausschnitt 1 bis 3 Sekunden, Ton aus, Bildrate', { skip }, async () => {
  const result = await convert('quer.mov', { edge: 480, start: 1, end: 3, mute: true, fps: 25 });
  const out = probe(result.path);
  assert.ok(Math.abs(out.duration - 2) < 0.1, String(out.duration));
  assert.deepEqual([out.audio, out.fps], [undefined, 25]);
  await assert.rejects(convert('quer.mov', { start: 10 }), { message: /außerhalb/ });
});

test('Surround-Ton wird Stereo', { skip }, async () => {
  make('surround.mkv', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10:duration=1', '-f', 'lavfi', '-i', 'anoisesrc=d=1,aformat=channel_layouts=5.1(side)', '-c:v', 'libx264', '-c:a', 'ac3');
  for (const format of ['mp4', 'webm']) assert.match(probe((await convert('surround.mkv', { format })).path).info, /Audio: .*stereo/);
});

test('HDR und Transparenz werden abgelehnt statt falsch umgewandelt', { skip }, async () => {
  for (const trc of ['smpte2084', 'arib-std-b67']) {
    make('hdr.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10:duration=1', '-vf', `format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=${trc}:colorspace=bt2020nc`, '-c:v', 'libx265', '-x265-params', 'log-level=error');
    await assert.rejects(convert('hdr.mp4'), { message: /HDR/ });
  }
  make('alpha.webm', '-f', 'lavfi', '-i', 'color=red@0.5:size=320x240:rate=10:duration=1,format=yuva420p', '-c:v', 'libvpx-vp9');
  await assert.rejects(convert('alpha.webm'), { message: /Transparenz/ });
});

test('getarnte Playlist und concat-Liste werden abgelehnt', { skip }, async () => {
  const target = w.file('hoch.mp4').replaceAll('\\', '/');
  writeFileSync(w.file('playlist.mp4'), `#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nfile:${target}\n#EXT-X-ENDLIST\n`);
  writeFileSync(w.file('liste.mp4'), `ffconcat version 1.0\nfile '${target}'\n`);
  writeFileSync(w.file('sdp.mp4'), 'v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nm=video 5000 RTP/AVP 96\n');
  for (const name of ['playlist.mp4', 'liste.mp4', 'sdp.mp4']) await assert.rejects(convert(name), { code: 'invalid_video' }, name);
});

test('falsche Dateien und reiner Ton ergeben Meldungen', { skip }, async () => {
  writeFileSync(w.file('text.mp4'), 'kein Video');
  make('ton.m4a', '-f', 'lavfi', '-i', 'sine=440:duration=1', '-c:a', 'aac');
  await assert.rejects(convert('text.mp4'), { code: 'invalid_video' });
  await assert.rejects(convert('ton.m4a'), { message: /keine Videospur/ });
});

test('Abbruch hinterlässt keine Datei', { skip }, async () => {
  const temps = () => readdirSync(tmpdir()).filter((n) => /^ndl-\w{6}$/.test(n)).filter((n) => readdirSync(join(tmpdir(), n)).includes('video'));
  const before = w.list();
  const signal = AbortSignal.timeout(1200);
  await assert.rejects(convert('quer.mov', { format: 'webm', quality: 'high' }, signal), { code: 'cancelled' });
  assert.deepEqual(w.list(), before);
  assert.deepEqual(temps(), []);
});

test('ein fehlender Encoder wird genannt', { skip }, async () => {
  const input = checkInput(videoTools[0].inputSchema, { path: w.file('hoch.mp4'), format: 'webm' });
  await assert.rejects(videoTools[0].run(input, { files: w.files, ffmpeg: async () => ({ ...ffmpeg, encoders: new Set(['aac']) }) }), { code: 'ffmpeg_missing', message: /libvpx-vp9/ });
});
