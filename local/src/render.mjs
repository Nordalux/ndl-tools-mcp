// Zeichnet Codes als SVG oder PNG, mit denselben Einstellungen wie die Webseite.
import bwip from 'bwip-js/node';
import { ToolError } from './errors.mjs';
import { integer, OUTPUT_DIR, string } from './schema.mjs';

export const outputFields = {
  output: string('svg returns the image as text. png saves a file and returns its path.', { enum: ['svg', 'png'], default: 'svg' }),
  size: integer('Largest PNG width in pixels. The image uses the largest whole module width that fits, so it is usually narrower; very long contents can be wider. The result states the actual size.', 256, 2048, 1024),
  output_dir: { ...OUTPUT_DIR, description: `${OUTPUT_DIR.description} With svg the file is only saved if this is set.` },
};
export const level = string('Error correction, QR codes only. Higher levels survive more damage but hold less.', { enum: ['M', 'Q', 'H'], default: 'M' });

export function drawSvg(options) {
  return draw(() => bwip.toSVG({ ...settings(options), scale: 1 }));
}

/** Liefert { svg } oder speichert eine Datei und liefert deren Pfad und Größe. */
export async function output(options, { output: type, size, output_dir: dir }, { files }, name) {
  const svg = drawSvg(options);
  if (type === 'svg' && dir === undefined) return { svg };
  if (type === 'svg') {
    const { path, size: bytes } = await files.save(new TextEncoder().encode(svg), { dir, name: `${name}.svg` });
    return { path, bytes };
  }
  const [width] = svg.match(/viewBox="0 0 (\d+)/).slice(1).map(Number);
  // Nur ganze Vielfache, sonst werden Balken ungleich breit.
  const png = await bwip.toBuffer({ ...settings(options), scale: Math.max(1, Math.floor(size / width)) });
  const { path, size: bytes } = await files.save(png, { dir, name: `${name}.png` });
  return { path, width: png.readUInt32BE(16), height: png.readUInt32BE(20), bytes };
}

const settings = (options) => ({ backgroundcolor: 'FFFFFF', barcolor: '000000', paddingwidth: 12, paddingheight: 8, ...options });

function draw(render) {
  try {
    return render();
  } catch (error) {
    if (!/^bwipp\./.test(error?.message)) throw error;
    if (/^bwipp\.GS1/i.test(error.message)) {
      throw new ToolError('invalid_barcode', 'Ungültige GS1-Daten: Prüfe Bezeichner, Feldlängen, Datumswerte und GTIN-Prüfziffer. Beispiel: (01)09520000000004(10)LOT123');
    }
    throw new ToolError('content_too_long', 'Der Inhalt passt nicht in diesen Code. Kürze ihn oder wähle eine niedrigere Fehlerkorrektur.');
  }
}
