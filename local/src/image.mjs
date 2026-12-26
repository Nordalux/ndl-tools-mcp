// Bilder umwandeln wie der Bildkonverter der Webseite.
import { parse } from 'node:path';
import { ToolError } from './errors.mjs';
import { LIMITS } from './image/rules.mjs';
import { runInWorker } from './jobs.mjs';
import { flag, integer, object, OUTPUT_DIR, SOURCE, string } from './schema.mjs';

const TIMEOUT = 120_000;

export const imageTools = [{
  name: 'image_convert',
  description: 'Converts or compresses an image file to WebP, JPG or PNG. Reads JPG, PNG, APNG, WebP, GIF, AVIF, HEIC, TIFF, BMP, ICO, PSD and camera RAW files up to 128 MiB and 32 megapixels. Applies the EXIF rotation and removes metadata. Animations are kept with webp. The original stays unchanged; the result is a new file.',
  inputSchema: object({
    path: string('Image file, absolute or relative to the released folder.'),
    format: string('Target format.', { enum: ['webp', 'jpg', 'png'] }),
    quality: integer('Quality for JPG and lossy WebP.', 1, 100, 80),
    width: integer('Maximum width in pixels, 0 keeps the original size. Images are never enlarged.', 0, 16383, 0),
    lossless: flag('WebP only: lossless compression. Set to false for smaller photos.', true),
    output_dir: OUTPUT_DIR,
  }, ['path', 'format']),
  outputSchema: object({
    path: { type: 'string', description: 'New file' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    input_bytes: { type: 'integer' },
    output_bytes: { type: 'integer' },
    pages: { type: 'array', items: { type: 'string' }, description: 'All new files if the original has several pages' },
    source: SOURCE,
  }, ['path', 'width', 'height', 'input_bytes', 'output_bytes', 'source']),
  source: ['/webp-konverter', 'Bildkonverter'],
  writes: true,
  async run({ path, output_dir: dir, ...options }, { files, signal }) {
    const input = await files.input(path);
    // Vor dem Lesen prüfen, damit riesige Dateien nicht erst in den Speicher kommen.
    if (input.size > LIMITS.bytes) throw new ToolError('invalid_image', 'Maximal 128 MiB pro Datei. Bitte eine kleinere Datei wählen.');
    await files.checkFolder(dir);
    return files.withTempFolder(async (folder) => {
      const images = await runInWorker('./image/worker.mjs', { path: input.path, folder, options }, { timeoutMs: TIMEOUT, signal });
      const stem = parse(input.path).name;
      const saved = [];
      for (const [i, { tempPath }] of images.entries()) {
        saved.push(await files.save({ tempPath }, { dir, name: `${stem}${images.length > 1 ? `-seite-${i + 1}` : ''}.${options.format}` }));
      }
      return {
        path: saved[0].path,
        width: images[0].width,
        height: images[0].height,
        input_bytes: input.size,
        output_bytes: saved.reduce((sum, file) => sum + file.size, 0),
        ...(saved.length > 1 && { pages: saved.map((file) => file.path) }),
      };
    });
  },
}];
