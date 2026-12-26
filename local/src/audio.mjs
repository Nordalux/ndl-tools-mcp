// Audio umwandeln wie der Audio-Konverter der Webseite.
import { parse } from 'node:path';
import { BITRATES, FORMATS, LIMITS, options, PRESETS, SAMPLE_RATES } from './audio/rules.mjs';
import { ToolError } from './errors.mjs';
import { runInWorker } from './jobs.mjs';
import { choice, object, OUTPUT_DIR, SOURCE, string } from './schema.mjs';

const TIMEOUT = 15 * 60_000;
const own = (description, values) => choice(`${description} Only with preset "eigene".`, values);

export const audioTools = [{
  name: 'audio_convert',
  description: 'Converts or compresses an audio file, or extracts the sound of a video, to MP3, M4A (AAC), Opus, OGG Vorbis, WAV, FLAC or AAC. Reads MP3, WAV, M4A, AAC, MP4, MOV, OGG, Opus, FLAC, AIFF, WMA, WebM and MKV up to 500 MB and 60 minutes. Uses the first audio track and removes metadata. The original stays unchanged; the result is a new file. Long files can take several minutes.',
  inputSchema: object({
    path: string('Audio or video file, absolute or relative to the released folder.'),
    format: string('Target format. flac keeps channels and sample rate and ignores the preset.', { enum: FORMATS }),
    preset: string('sprache: speech, 64 kbps mono. podcast: 96 kbps mono. musik: 128 kbps stereo. hoch: 192 kbps stereo. eigene: own values.', { enum: [...Object.keys(PRESETS), 'eigene'], default: 'musik' }),
    bitrate: own('Bitrate in kbps, default 128.', BITRATES),
    channels: own('1 mono, 2 stereo (default).', [1, 2]),
    sample_rate: own('Sample rate in Hz, default 44100. Opus always uses 48000.', SAMPLE_RATES),
    output_dir: OUTPUT_DIR,
  }, ['path', 'format']),
  outputSchema: object({
    path: { type: 'string', description: 'New file' },
    duration: { type: 'number', description: 'Seconds' },
    input_bytes: { type: 'integer' },
    output_bytes: { type: 'integer' },
    source: SOURCE,
  }, ['path', 'duration', 'input_bytes', 'output_bytes', 'source']),
  source: ['/audio-konverter', 'Audio-Konverter'],
  writes: true,
  async run({ path, format, preset, bitrate, channels, sample_rate: sampleRate, output_dir: dir }, { files, signal }) {
    if (preset !== 'eigene' && [bitrate, channels, sampleRate].some((v) => v !== undefined)) {
      throw new ToolError('invalid_audio_options', 'bitrate, channels und sample_rate gelten nur mit preset "eigene".');
    }
    const settings = options({ format, preset, bitrate: bitrate ?? 128, channels: channels ?? 2, sampleRate: sampleRate ?? 44100 });
    const input = await files.input(path);
    if (input.size > LIMITS.bytes) throw new ToolError('invalid_audio', 'Maximal 500 MB pro Datei.');
    await files.checkFolder(dir);
    return files.withTempFolder(async (folder) => {
      const { tempPath, duration } = await runInWorker('./audio/worker.mjs', { path: input.path, folder, settings }, { timeoutMs: TIMEOUT, signal });
      const saved = await files.save({ tempPath }, { dir, name: `${parse(input.path).name}.${format}` });
      return { path: saved.path, duration, input_bytes: input.size, output_bytes: saved.size };
    });
  },
}];
