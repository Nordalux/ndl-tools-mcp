// Übernommen aus dem Audio-Konverter der Webseite (packages/audio-converter/src/rules.mjs im Repo nordalux_webseite).
import { ToolError } from '../errors.mjs';

const fail = (message) => { throw new ToolError('invalid_audio_options', message); };

export const LIMITS = { bytes: 500 * 1024 * 1024, seconds: 60 * 60 };

// CBR values supported by LAME (wasm-media-encoders) and sensible for the other encoders.
export const BITRATES = [32, 40, 48, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
export const SAMPLE_RATES = [22050, 44100, 48000];

export const PRESETS = {
  sprache: {label: 'Sprache', bitrate: 64, channels: 1, sampleRate: 44100},
  podcast: {label: 'Podcast', bitrate: 96, channels: 1, sampleRate: 44100},
  musik: {label: 'Musik', bitrate: 128, channels: 2, sampleRate: 44100},
  hoch: {label: 'Hohe Qualität', bitrate: 192, channels: 2, sampleRate: 44100},
};

export const FORMATS = ['mp3', 'm4a', 'opus', 'ogg', 'wav', 'flac', 'aac'];

// Validates the raw form values and returns normalised settings.
export function options(raw) {
  const { format } = raw;
  if(format==='flac') return {format,bitrate:null,channels:null,sampleRate:null};
  const preset = raw.preset === 'eigene' ? null : PRESETS[raw.preset];
  if (raw.preset !== 'eigene' && !preset) fail('Unbekannte Voreinstellung.');
  const bitrate = preset ? preset.bitrate : Number(raw.bitrate);
  const channels = preset ? preset.channels : Number(raw.channels);
  const sampleRate = preset ? preset.sampleRate : Number(raw.sampleRate);
  if (!BITRATES.includes(bitrate)) fail('Bitrate muss zwischen 32 und 320 kbps liegen.');
  if (channels !== 1 && channels !== 2) fail('Bitte Mono oder Stereo wählen.');
  if (!SAMPLE_RATES.includes(sampleRate)) fail('Nicht unterstützte Abtastrate.');
  if (format === 'mp3' && sampleRate === 22050 && bitrate > 160) fail('MP3 mit 22,05 kHz unterstützt maximal 160 kbps. Bitte 44,1 oder 48 kHz wählen.');
  // libopus only accepts 48 kHz (and lower telephony rates); keep Opus files at 48 kHz.
  const effectiveRate = format === 'opus' ? 48000 : sampleRate;
  return {format, bitrate, channels, sampleRate: effectiveRate};
}

// ffmpeg command line (libav.js CLI). Input and output live in libav's virtual FS.
export function ffmpegArgs(settings, input, output) {
  const args = ['-hide_banner', '-nostdin', '-y', '-i', input, '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1'];
  if(settings.format!=='flac')args.push('-ac',String(settings.channels),'-ar',String(settings.sampleRate));
  const bitrate = `${settings.bitrate}k`;
  switch (settings.format) {
    case 'mp3': args.push('-c:a', 'libmp3lame', '-b:a', bitrate, '-f', 'mp3'); break;
    case 'm4a': args.push('-c:a', 'aac', '-b:a', bitrate, '-f', 'ipod'); break;
    case 'aac': args.push('-c:a', 'aac', '-b:a', bitrate, '-f', 'adts'); break;
    case 'flac': args.push('-c:a', 'flac', '-sample_fmt', 's32', '-bits_per_raw_sample', '24', '-compression_level', '5', '-f', 'flac'); break;
    case 'opus': args.push('-c:a', 'libopus', '-b:a', bitrate, '-f', 'ogg'); break;
    case 'ogg': args.push('-c:a', 'libvorbis', '-b:a', bitrate, '-f', 'ogg'); break;
    case 'wav': args.push('-c:a', 'pcm_s16le', '-f', 'wav'); break;
    default: fail('Unbekanntes Ausgabeformat.');
  }
  args.push(output);
  return args;
}
