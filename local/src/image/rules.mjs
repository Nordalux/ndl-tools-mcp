// Übernommen aus dem Bildkonverter der Webseite (packages/webp-converter/src/rules.mjs im Repo nordalux_webseite): Formate und Grenzen.
import { ToolError } from '../errors.mjs';

export const LIMITS = Object.freeze({ bytes: 128 * 1024 ** 2, pixels: 32_000_000, totalPixels: 100_000_000, frames: 200 });
export const RAW = ['dng','cr2','cr3','nef','arw','raf','rw2','orf','pef','srw'];
export const EXTENSIONS = ['jpg','jpeg','jfif','png','apng','webp','gif','bmp','avif','heic','heif','tif','tiff','svg','pdf','ico','psd', ...RAW];
const fail = (message) => { throw new ToolError('invalid_image', message); };
export function identify(bytes, name) {
  const ext = name.toLowerCase().split('.').pop(), s = new TextDecoder('latin1').decode(bytes.slice(0, 40));
  if (!EXTENSIONS.includes(ext)) fail('Dieses Dateiformat ist nicht unterstützt.');
  if (!bytes.length) fail('Die Datei ist leer.');
  if (bytes.length > LIMITS.bytes) fail('Maximal 128 MiB pro Datei. Bitte eine kleinere Datei wählen.');
  if (s.startsWith('%PDF-')) return 'pdf';
  if (ext === 'svg') return 'svg';
  if (RAW.includes(ext) && (s.startsWith('II') || s.startsWith('MM') || s.includes('ftyp') || s.startsWith('FUJIFILM'))) return ext;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if ([137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    for(let offset=8;offset+12<=bytes.length;){const length=view.getUint32(offset);if(length>bytes.length-offset-12)fail('Beschädigte PNG-Datei.');const type=String.fromCharCode(...bytes.slice(offset+4,offset+8));if(type==='acTL')return 'apng';offset+=length+12;}
    return 'png';
  }
  if (/^GIF8[79]a/.test(s)) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8,12) === 'WEBP') return 'webp';
  if (s.startsWith('BM')) return 'bmp';
  if (s.startsWith('II*\0') || s.startsWith('MM\0*') || s.startsWith('II+\0') || s.startsWith('MM\0+')) return 'tiff';
  if (s.startsWith('8BPS')) return 'psd';
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'ico';
  if (s.slice(4,8) === 'ftyp' && /avif|avis|heic|heix|hevc|hevx|mif1|msf1/.test(s)) return /avif|avis/.test(s) ? 'avif' : 'heic';
  fail('Der Dateiinhalt ist kein erkanntes Bild. Bitte Originalformat und Dateiendung prüfen.');
}
