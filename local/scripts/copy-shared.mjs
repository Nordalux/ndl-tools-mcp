// Kopiert die gemeinsamen Regeln ins Paket. npm nimmt nichts außerhalb des Paketordners auf.
import { copyFileSync, mkdirSync } from 'node:fs';

const target = new URL('../shared/', import.meta.url);
mkdirSync(target, { recursive: true });
for (const file of ['characters.json', 'barcode-formats.json']) copyFileSync(new URL(`../../shared/${file}`, import.meta.url), new URL(file, target));
