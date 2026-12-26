// Räumt auf, wenn der Server mitten in einer Umwandlung endet.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

export const children = new Set();
export const tempFolders = new Set();

/** Beendet einen Prozess. Unter Windows samt Unterprozessen, denn FFmpeg läuft dort oft hinter einem Starter (Chocolatey, Scoop). */
export function killTree(child) {
  if (process.platform === 'win32' && child.pid && child.exitCode === null && child.signalCode === null) {
    spawnSync(join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
  }
  child.kill('SIGKILL');
}

process.on('exit', () => {
  // Erst die Prozesse: Unter Windows lassen sich ihre offenen Dateien sonst nicht löschen.
  for (const child of children) killTree(child);
  for (const folder of tempFolders) {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch (error) {
      console.error(`Zwischendateien nicht gelöscht: ${error.code}`);
    }
  }
});
// Ohne eigene Behandlung beendet ein Signal den Prozess, ohne „exit“ auszulösen.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit());
