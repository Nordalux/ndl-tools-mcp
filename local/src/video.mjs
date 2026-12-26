// Videos umwandeln wie der Video-Konverter der Webseite, aber über das FFmpeg des Nutzers.
import { execFile } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { delimiter, isAbsolute, join, parse } from 'node:path';
import { promisify } from 'node:util';
import { ToolError } from './errors.mjs';
import { runProcess } from './jobs.mjs';
import { choice, flag, object, OUTPUT_DIR, SOURCE, string } from './schema.mjs';

const TIMEOUT = 60 * 60_000;
const PROBE_TIMEOUT = 60_000;
const MAX_SECONDS = 24 * 60 * 60;
const EXE = process.platform === 'win32' ? '.exe' : '';
const CODECS = {
  mp4: { video: 'libx264', audio: 'aac', crf: { low: 30, medium: 25, high: 20 }, more: ['-preset', 'medium', '-movflags', '+faststart'] },
  webm: { video: 'libvpx-vp9', audio: 'libopus', crf: { low: 38, medium: 33, high: 28 }, more: ['-row-mt', '1', '-cpu-used', '3'] },
};
// Nur lokale Dateien und echte Container: Playlists und concat-Listen könnten sonst andere Dateien oder Adressen öffnen.
const SAFE_INPUT = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,avi,mpegts,mpeg,asf,flv,ogg'];

const fail = (message, code = 'invalid_video') => { throw new ToolError(code, message); };

/** Programme mit eigener Oberfläche bekommen oft einen kürzeren PATH, daher die üblichen Ordner zusätzlich. */
const searchFolders = () => [
  ...(process.env.PATH ?? '').split(delimiter),
  ...(process.platform === 'win32'
    ? [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')]
    : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']),
];

/** Sucht FFmpeg samt ffprobe. Relative Einträge zählen nicht, sonst liefe ein Programm aus dem Arbeitsordner. */
export async function findFfmpeg({ folders = searchFolders() } = {}) {
  for (const folder of new Set(folders)) {
    if (!folder || !isAbsolute(folder)) continue;
    const path = join(folder, `ffmpeg${EXE}`);
    const probe = join(folder, `ffprobe${EXE}`);
    try {
      await Promise.all([path, probe].map((file) => access(file, constants.X_OK)));
      const { stdout } = await promisify(execFile)(path, ['-hide_banner', '-encoders'], { windowsHide: true, timeout: 20_000, maxBuffer: 4_000_000 });
      return { path, probe, encoders: new Set([...stdout.matchAll(/^ [VAS][A-Z.]{5} (\S+)/gm)].map((match) => match[1])) };
    } catch {
      // Nicht vorhanden oder nicht startbar: nächster Ordner.
    }
  }
  return null;
}

export function installHint(platform = process.platform) {
  const command = { win32: 'winget install Gyan.FFmpeg', darwin: 'brew install ffmpeg' }[platform] ?? 'sudo apt install ffmpeg';
  return `Für Videos wird FFmpeg mit ffprobe benötigt, es wurde nicht gefunden. Installieren mit: ${command}. Danach das Programm neu starten, das diesen Server nutzt.`;
}

/** FFmpeg-Aufruf für geprüfte Einstellungen. */
export function videoArgs(settings, input, output) {
  const { format, edge, quality, fps, bitrate, audio_bitrate: audioBitrate, start, end, mute } = settings;
  if (end && end <= start) fail('Das Ende muss nach dem Start liegen.', 'invalid_video_options');
  const codec = CODECS[format];
  // Quadratische Pixel, die kürzere Seite begrenzt, nie vergrößert, gerade Maße. FFmpeg dreht Handyvideos vorher selbst.
  const factor = edge ? `min(1,${edge}/min(iw*sar,ih))` : '1';
  const side = (length) => `'max(2,trunc(${length}*${factor}/2+0.001)*2)'`;
  const filters = [`scale=w=${side('iw*sar')}:h=${side('ih')}`, 'setsar=1', ...(fps ? [`fps=${fps}`] : [])];
  return [
    '-hide_banner', '-nostdin', '-v', 'error', '-n',
    ...SAFE_INPUT,
    ...(start ? ['-ss', String(start)] : []),
    ...(end ? ['-t', String(Number((end - start).toFixed(3)))] : []),
    '-i', `file:${input}`,
    // V statt v: ohne eingebettete Titelbilder.
    '-map', '0:V:0', ...(mute ? ['-an'] : ['-map', '0:a:0?']), '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
    '-vf', filters.join(','),
    '-c:v', codec.video, '-pix_fmt', 'yuv420p',
    ...(bitrate ? ['-b:v', `${bitrate}M`] : ['-crf', String(codec.crf[quality]), '-b:v', '0']),
    ...codec.more,
    ...(mute ? [] : ['-c:a', codec.audio, '-ac', '2', '-b:a', `${audioBitrate || 128}k`]),
    '-f', format, `file:${output}`,
  ];
}

async function inspect(ffmpeg, path, signal) {
  const { code, stdout } = await runProcess(ffmpeg.probe, ['-v', 'error', ...SAFE_INPUT, '-show_entries', 'format=duration:stream=codec_type,width,height,pix_fmt,color_transfer:stream_disposition=attached_pic:stream_tags=alpha_mode', '-of', 'json', '-i', `file:${path}`], { timeoutMs: PROBE_TIMEOUT, signal });
  if (code !== 0) fail('Die Datei ist beschädigt oder kein unterstütztes Video.');
  const { streams = [], format = {} } = JSON.parse(stdout);
  return {
    video: streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic),
    audio: streams.some((s) => s.codec_type === 'audio'),
    duration: Number(format.duration) || 0,
  };
}

function checkSource({ video, duration }, start) {
  if (!video) fail('Die Datei enthält keine Videospur.');
  if (/^(smpte2084|arib-std-b67)$/.test(video.color_transfer)) fail('HDR-Videos werden noch nicht unterstützt. Bitte zuerst als SDR exportieren.');
  const alpha = Object.entries(video.tags ?? {}).some(([name, value]) => name.toLowerCase() === 'alpha_mode' && value === '1');
  if (alpha || /^(yuva|rgba|argb|bgra|abgr|gbrap|ya\d)/.test(video.pix_fmt)) fail('Videos mit Transparenz werden noch nicht unterstützt. Bitte zuerst mit einem Hintergrund exportieren.');
  if (duration && start >= duration) fail('Der Start liegt außerhalb des Videos.', 'invalid_video_options');
}

const seconds = (description) => ({ type: 'number', minimum: 0, maximum: MAX_SECONDS, default: 0, description });

export const videoTools = [{
  name: 'video_convert',
  description: 'Converts, compresses, trims or resizes a video file to MP4 (H.264, AAC) or WebM (VP9, Opus). Reads MP4, MOV, MKV, WebM, AVI, MPEG, WMV, FLV and OGV. Needs FFmpeg installed on this computer; without it the tool returns an installation hint. Removes metadata, subtitles and additional audio tracks. HDR and transparent videos are not supported. The original stays unchanged; the result is a new file. This can take many minutes, webm is slower than mp4.',
  inputSchema: object({
    path: string('Video file, absolute or relative to the released folder.'),
    format: string('Target format.', { enum: ['mp4', 'webm'] }),
    edge: choice('Maximum length of the shorter side in pixels, 0 keeps the original size. Videos are never enlarged.', [0, 480, 720, 1080], 0),
    quality: string('Quality, ignored if bitrate is set.', { enum: ['low', 'medium', 'high'], default: 'medium' }),
    fps: choice('Frames per second, 0 keeps the original.', [0, 24, 25, 30, 50, 60], 0),
    bitrate: choice('Video bitrate in Mbit/s, 0 uses quality instead.', [0, 1, 2, 4, 8, 12, 20], 0),
    audio_bitrate: choice('Audio bitrate in kbps, 0 uses 128.', [0, 64, 96, 128, 192, 256], 0),
    start: seconds('Start of the section in seconds.'),
    end: seconds('End of the section in seconds, 0 for the end of the video.'),
    mute: flag('Remove the sound.'),
    output_dir: OUTPUT_DIR,
  }, ['path', 'format']),
  outputSchema: object({
    path: { type: 'string', description: 'New file' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    duration: { type: 'number', description: 'Seconds' },
    input_bytes: { type: 'integer' },
    output_bytes: { type: 'integer' },
    source: SOURCE,
  }, ['path', 'width', 'height', 'duration', 'input_bytes', 'output_bytes', 'source']),
  source: ['/video-konverter', 'Video-Konverter'],
  writes: true,
  async run({ path, output_dir: dir, ...settings }, { files, signal, ffmpeg = findFfmpeg }) {
    const input = await files.input(path);
    await files.checkFolder(dir);
    const program = await ffmpeg();
    if (!program) fail(installHint(), 'ffmpeg_missing');
    return files.withTempFolder(async (folder) => {
      const tempPath = join(folder, 'video');
      const args = videoArgs(settings, input.path, tempPath);
      const source = await inspect(program, input.path, signal);
      checkSource(source, settings.start);
      const { video, audio } = CODECS[settings.format];
      for (const encoder of [video, ...(source.audio && !settings.mute ? [audio] : [])]) {
        if (!program.encoders.has(encoder)) fail(`Dem installierten FFmpeg fehlt der Encoder ${encoder}. Bitte eine vollständige Version installieren.`, 'ffmpeg_missing');
      }
      const { code } = await runProcess(program.path, args, { timeoutMs: TIMEOUT, signal });
      if (code !== 0) fail('Das Video lässt sich nicht umwandeln. Die Datei ist beschädigt oder nutzt ein nicht unterstütztes Format.');
      const result = await inspect(program, tempPath, signal);
      if (!result.video) fail('Der gewählte Ausschnitt enthält kein Bild.');
      const saved = await files.save({ tempPath }, { dir, name: `${parse(input.path).name}.${settings.format}` });
      return { path: saved.path, width: result.video.width, height: result.video.height, duration: result.duration, input_bytes: input.size, output_bytes: saved.size };
    });
  },
}];
