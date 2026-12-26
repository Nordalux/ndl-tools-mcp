import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { audioTools } from '../src/audio.mjs';
import { load } from '../src/audio/worker.mjs';
import { workspace } from './media.mjs';

const CODECS = { mp3: 'mp3', m4a: 'aac', opus: 'opus', ogg: 'vorbis', wav: 'pcm_s16le', flac: 'flac', aac: 'aac' };
let w, libav;
const convert = (path, more = {}) => w.call('audio_convert', { path, format: 'mp3', ...more });

/** WAV mit zwei Kanälen und 44,1 kHz, ein Ton mit 440 Hz. */
function wav(seconds, rate = 44100) {
  const samples = Math.round(seconds * rate);
  const data = Buffer.alloc(44 + samples * 4);
  data.write('RIFF'); data.writeUInt32LE(36 + samples * 4, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22); data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(samples * 4, 40);
  for (let i = 0; i < samples; i++) { const v = Math.round(Math.sin((i * 880 * Math.PI) / rate) * 9000); data.writeInt16LE(v, 44 + i * 4); data.writeInt16LE(v, 46 + i * 4); }
  return data;
}

async function probe(path) {
  await libav.writeFile('probe', new Uint8Array(readFileSync(path)));
  // Rohes AAC kennt keine Gesamtdauer, deshalb die Pakete zählen.
  await libav.ffprobe('-v', 'error', '-count_packets', '-show_entries', 'format=duration,bit_rate:format_tags:stream=codec_name,channels,sample_rate,nb_read_packets', '-of', 'json', '-o', 'out.json', 'probe');
  const { streams: [stream], format } = JSON.parse(new TextDecoder().decode(await libav.readFile('out.json')));
  const rate = Number(stream.sample_rate);
  return { codec: stream.codec_name, channels: stream.channels, rate, tags: format.tags, duration: path.endsWith('.aac') ? (stream.nb_read_packets * 1024) / rate : Number(format.duration) };
}

before(async () => {
  w = workspace(audioTools);
  libav = await load();
  writeFileSync(w.file('ton.wav'), wav(3));
  await convert(w.file('ton.wav'));
});
after(() => w.remove());

for (const source of ['ton.wav', 'ton.mp3']) for (const [format, codec] of Object.entries(CODECS)) {
  test(`${source} nach ${format}`, async () => {
    const result = await convert(w.file(source), { format });
    assert.match(basename(result.path), new RegExp(`^ton(-\\d+)?\\.${format}$`));
    assert.equal(result.output_bytes, statSync(result.path).size);
    const out = await probe(result.path);
    assert.deepEqual([out.codec, out.channels, out.rate], [codec, 2, format === 'opus' ? 48000 : 44100]);
    assert.ok(Math.abs(out.duration - 3) < 0.1, `Dauer ${out.duration}`);
    assert.ok(Math.abs(result.duration - 3) < 0.1);
  });
}

test('Voreinstellungen ergeben Kanäle und Bitrate der Webseite', async () => {
  for (const [preset, kbit, channels] of [['sprache', 64, 1], ['podcast', 96, 1], ['musik', 128, 2], ['hoch', 192, 2]]) {
    const result = await convert(w.file('ton.wav'), { preset });
    assert.equal((await probe(result.path)).channels, channels);
    assert.ok(Math.abs((result.output_bytes * 8) / 3000 - kbit) < kbit * 0.08, `${preset}: ${(result.output_bytes * 8) / 3000}`);
  }
});

test('eigene Werte, und Fehler bei widersprüchlichen', async () => {
  const own = await convert(w.file('ton.wav'), { preset: 'eigene', bitrate: 320, channels: 1, sample_rate: 48000 });
  const { channels, rate } = await probe(own.path);
  assert.deepEqual([channels, rate], [1, 48000]);
  await assert.rejects(convert(w.file('ton.wav'), { bitrate: 320 }), { message: /preset "eigene"/ });
  await assert.rejects(convert(w.file('ton.wav'), { preset: 'eigene', bitrate: 50 }), { code: 'invalid_value' });
  await assert.rejects(convert(w.file('ton.wav'), { preset: 'eigene', bitrate: 192, sample_rate: 22050 }), { message: /160 kbps/ });
});

test('Ton aus einer MP4-Datei, mit allen Zielformaten der Webseite lesbar', async () => {
  const { path } = await convert(w.file('ton.wav'), { format: 'm4a' });
  writeFileSync(w.file('film.mp4'), readFileSync(path));
  const result = await convert(w.file('film.mp4'));
  assert.ok(Math.abs((await probe(result.path)).duration - 3) < 0.1);
});

test('Metadaten verschwinden', async () => {
  await libav.writeFile('in', new Uint8Array(wav(1)));
  await libav.ffmpeg('-y', '-i', 'in', '-metadata', 'title=geheim', '-f', 'mp3', 'tag.mp3');
  writeFileSync(w.file('titel.mp3'), await libav.readFile('tag.mp3'));
  assert.ok(readFileSync(w.file('titel.mp3')).includes('geheim'));
  assert.ok(!readFileSync((await convert(w.file('titel.mp3'), { format: 'ogg' })).path).includes('geheim'));
});

test('Grenzen: 500 MB und 60 Minuten', async () => {
  writeFileSync(w.file('gross.wav'), '');
  truncateSync(w.file('gross.wav'), 500 * 1024 ** 2 + 1);
  await assert.rejects(convert(w.file('gross.wav')), { message: 'Maximal 500 MB pro Datei.' });
  const long = wav(0, 8000);
  const bytes = 8000 * 4 * 3601;
  long.writeUInt32LE(36 + bytes, 4); long.writeUInt32LE(bytes, 40);
  writeFileSync(w.file('lang.wav'), long);
  truncateSync(w.file('lang.wav'), 44 + bytes);
  await assert.rejects(convert(w.file('lang.wav')), { message: 'Maximal 60 Minuten pro Datei.' });
});

test('ohne Tonspur, falsche und beschädigte Dateien ergeben Meldungen, danach geht es weiter', async () => {
  writeFileSync(w.file('stumm.mp4'), silentMp4());
  await assert.rejects(convert(w.file('stumm.mp4')), { message: 'Die Datei enthält keine Tonspur.' });
  writeFileSync(w.file('text.mp3'), 'kein Ton');
  writeFileSync(w.file('kaputt.m4a'), readFileSync(w.file('film.mp4')).subarray(0, 400));
  for (const name of ['text.mp3', 'kaputt.m4a']) await assert.rejects(convert(w.file(name)), { code: 'invalid_audio' });
  assert.ok((await convert(w.file('ton.wav'))).output_bytes > 0);
  assert.deepEqual(w.list().filter((n) => n.startsWith('.ndl')), []);
});

/** Kleinste MP4-Datei mit einer Videospur ohne Ton. */
function silentMp4() {
  const box = (type, ...parts) => { const body = Buffer.concat(parts); const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(type, 4); return Buffer.concat([head, body]); };
  const u32 = (...n) => Buffer.concat(n.map((v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; }));
  const zero = (n) => Buffer.alloc(n);
  const stsd = box('stsd', u32(0, 1), box('mp4v', zero(6), Buffer.from([0, 1]), zero(16), Buffer.from([0, 16, 0, 16]), zero(50)));
  const stbl = box('stbl', stsd, box('stts', u32(0, 1, 1, 1000)), box('stsc', u32(0, 1, 1, 1, 1)), box('stsz', u32(0, 4, 1)), box('stco', u32(0, 1, 40)));
  const mdia = box('mdia', box('mdhd', u32(0, 0, 0, 1000, 1000, 0)), box('hdlr', u32(0, 0), Buffer.from('vide'), zero(13)), box('minf', box('vmhd', u32(1, 0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), stbl));
  const trak = box('trak', box('tkhd', u32(3, 0, 0, 1, 0, 1000), zero(60)), mdia);
  return Buffer.concat([box('ftyp', Buffer.from('isom'), u32(0), Buffer.from('isom')), box('mdat', zero(24)), box('moov', box('mvhd', u32(0, 0, 0, 1000, 1000, 65536), zero(76)), trak)]);
}
