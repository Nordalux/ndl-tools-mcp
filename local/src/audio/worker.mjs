import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import LibAV from '../../vendor/libav/libav-6.10.9.0-nordalux-audio.mjs';
import { ToolError } from '../errors.mjs';
import { ffmpegArgs, LIMITS } from './rules.mjs';

export const load = () => LibAV.LibAV({ noworker: true });

const fail = (message) => { throw new ToolError('invalid_audio', message); };

/** Wandelt eine geprüfte Datei um und legt das Ergebnis im Arbeitsordner ab. libav sieht nur seine eigenen Dateien im Speicher. */
export default async function ({ path, folder, settings }) {
  const libav = await load();
  await libav.writeFile('input', new Uint8Array(await readFile(path)));
  if (await libav.ffprobe('-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', '-o', 'probe', 'input') !== 0) {
    fail('Die Datei ist beschädigt oder kein unterstütztes Audioformat.');
  }
  const { streams = [], format } = JSON.parse(new TextDecoder().decode(await libav.readFile('probe')));
  const duration = Number(format?.duration);
  if (!streams.some((stream) => stream.codec_type === 'audio')) fail('Die Datei enthält keine Tonspur.');
  if (!(duration > 0)) fail('Die Spieldauer lässt sich nicht ermitteln. Bitte die Datei zuerst als WAV oder FLAC speichern.');
  if (duration > LIMITS.seconds) fail(`Maximal ${LIMITS.seconds / 60} Minuten pro Datei.`);
  if (await libav.ffmpeg(...ffmpegArgs(settings, 'input', 'output')) !== 0) fail('Die Tonspur lässt sich nicht umwandeln. Die Datei ist beschädigt oder nutzt ein nicht unterstütztes Format.');
  const tempPath = join(folder, 'audio');
  await writeFile(tempPath, await libav.readFile('output'));
  return { tempPath, duration };
}
