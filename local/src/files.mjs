// Einziger Ort für Dateizugriffe. Alles außerhalb der freigegebenen Ordner wird abgelehnt.
import { randomUUID } from 'node:crypto';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { tempFolders } from './cleanup.mjs';
import { ToolError } from './errors.mjs';

const MAX_NAME_BYTES = 200;
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³])\s*(\.|$)/i;

/**
 * @param {string[]} allowed freigegebene Ordner, der erste ist das Standardziel
 * @param {{ link?: typeof fs.link }} options nur für Tests
 */
export function createFiles(allowed, { link = fs.link } = {}) {
  const roots = allowed.map((dir) => {
    const given = resolve(dir);
    try {
      if (statSync(given).isDirectory()) return { given, real: realpathSync.native(given) };
    } catch { /* gleiche Meldung wie bei einer Datei */ }
    throw new ToolError('folder_not_found', `Der freigegebene Ordner ist nicht vorhanden: ${given}`);
  });

  /** Echter Pfad mit aufgelösten Verweisen oder null, wenn es ihn nicht gibt. */
  async function locate(path) {
    if (!roots.length) throw new ToolError('no_folder', 'Es ist kein Ordner freigegeben. Starte den Server mit --allow <ordner>.');
    if (typeof path !== 'string' || path.trim() === '' || path.includes('\0')) throw new ToolError('invalid_path', 'Bitte einen gültigen Pfad angeben.');
    let inside = false;
    for (const root of roots) {
      const candidate = resolve(root.real, path);
      // Vor jedem Zugriff prüfen: Schon das Auflösen eines Netzwerkpfads würde Windows-Anmeldedaten an fremde Server senden.
      if (!roots.some((r) => within(r.real, candidate) || within(r.given, candidate))) continue;
      inside = true;
      let real;
      try {
        real = await fs.realpath(candidate);
      } catch (error) {
        if (['ENOENT', 'ENOTDIR'].includes(error.code)) continue;
        throw new ToolError('not_readable', 'Der Pfad lässt sich nicht öffnen.');
      }
      if (!roots.some((r) => within(r.real, real))) throw denied();
      return real;
    }
    if (!inside) throw denied();
    return null;
  }

  const denied = () => new ToolError('path_not_allowed', `Der Pfad liegt außerhalb der freigegebenen Ordner: ${roots.map((r) => r.real).join(', ')}`);

  async function targetFolder(dir) {
    const folder = await locate(dir ?? '.');
    if (!folder || !(await fs.stat(folder)).isDirectory()) throw new ToolError('folder_not_found', 'Der Zielordner ist nicht vorhanden.');
    return folder;
  }

  /** Legt die fertige Zwischendatei unter dem ersten freien Namen ab, ohne je eine Datei zu ersetzen. */
  async function place(temp, folder, name) {
    const extension = extname(name);
    const stem = name.slice(0, name.length - extension.length);
    for (let n = 1; n <= 10_000; n++) {
      const target = join(folder, n === 1 ? name : `${stem}-${n}${extension}`);
      try {
        await link(temp, target);
        return target;
      } catch (error) {
        if (error.code === 'EEXIST') continue;
      }
      // Dateisysteme ohne Links, z. B. exFAT: "wx" legt nur neue Dateien an.
      let handle;
      try {
        handle = await fs.open(target, 'wx');
      } catch (error) {
        if (error.code === 'EEXIST') continue;
        throw error;
      }
      try {
        await pipeline(createReadStream(temp), handle.createWriteStream());
        return target;
      } catch (error) {
        await handle.close().catch(() => {});
        await fs.rm(target, { force: true });
        throw error;
      }
    }
    throw new ToolError('too_many_files', 'Zu viele Dateien mit diesem Namen im Zielordner.');
  }

  return {
    async input(path) {
      const real = await locate(path);
      if (!real) throw new ToolError('file_not_found', 'Die Datei ist nicht vorhanden.');
      const stat = await fs.stat(real);
      if (!stat.isFile()) throw new ToolError('not_a_file', 'Der Pfad ist keine Datei.');
      return { path: real, size: stat.size };
    },

    /** Speichert Daten oder übernimmt eine fertige Datei aus dem Arbeitsordner. */
    async save(data, { dir, name }) {
      let temp;
      try {
        const folder = await targetFolder(dir);
        temp = join(folder, `.ndl-${randomUUID()}.tmp`);
        if (data.tempPath) await fs.copyFile(data.tempPath, temp, fs.constants.COPYFILE_EXCL);
        else await fs.writeFile(temp, data, { flag: 'wx' });
        const path = await place(temp, folder, cleanName(name));
        return { path, size: (await fs.stat(path)).size };
      } catch (error) {
        if (error instanceof ToolError) throw error;
        throw new ToolError('write_failed', `Die Datei konnte nicht gespeichert werden (${error.code ?? 'unbekannt'}).`);
      } finally {
        if (temp) await fs.rm(temp, { force: true }).catch(() => {});
      }
    },

    folders: roots.map((r) => r.real),

    /** Prüft den Zielordner vorab, damit eine lange Umwandlung nicht erst am Ende scheitert. */
    async checkFolder(dir) {
      await targetFolder(dir);
    },

    /** Stellt einen leeren Arbeitsordner bereit und löscht ihn danach immer. */
    async withTempFolder(work) {
      const folder = await fs.mkdtemp(join(tmpdir(), 'ndl-'));
      tempFolders.add(folder);
      try {
        return await work(folder);
      } finally {
        await fs.rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
        tempFolders.delete(folder);
      }
    },
  };
}

function within(root, path) {
  const rest = relative(root, path);
  return rest !== '..' && !rest.startsWith('..' + sep) && !isAbsolute(rest);
}

function cleanName(name) {
  let clean = name.split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f\x7f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '') || 'datei';
  if (RESERVED.test(clean)) clean = `_${clean}`;
  const extension = extname(clean).slice(0, 20);
  const characters = [...clean.slice(0, clean.length - extname(clean).length)];
  while (Buffer.byteLength(characters.join('') + extension) > MAX_NAME_BYTES) characters.pop();
  return characters.join('') + extension;
}
