import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { convert, initialize } from './codec.mjs';

/** Wandelt eine geprüfte Datei um und legt die Ergebnisse im Arbeitsordner ab. */
export default async function ({ path, folder, options }) {
  await initialize(await readFile(new URL(import.meta.resolve('@imagemagick/magick-wasm/magick.wasm'))));
  const images = convert(new Uint8Array(await readFile(path)), path, options);
  return Promise.all(images.map(async ({ bytes, width, height }, i) => {
    const tempPath = join(folder, String(i));
    await writeFile(tempPath, bytes);
    return { tempPath, width, height };
  }));
}
