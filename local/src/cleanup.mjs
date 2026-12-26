// Räumt auf, wenn der Server mitten in einer Umwandlung endet.
import { rmSync } from 'node:fs';

export const children = new Set();
export const tempFolders = new Set();

process.on('exit', () => {
  // Erst die Prozesse: Unter Windows lassen sich ihre offenen Dateien sonst nicht löschen.
  for (const child of children) child.kill('SIGKILL');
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
