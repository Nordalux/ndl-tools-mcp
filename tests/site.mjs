/**
 * Startet Webseite und Upload-Paket zusammen auf Apache, ohne eingebundene Ordner.
 * node tests/site.mjs start|stop     Webseite aus TOOLS_WEB (Standard: Nachbarordner nordalux_tools_web), Stand HEAD.
 * start --worktree                 nimmt app, config und public samt nicht committeter Änderungen.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const NAME = 'ndl-tools-site';
export const BASE = 'http://localhost:8484';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WEB = process.env.TOOLS_WEB ?? fileURLToPath(new URL('../../nordalux_tools_web', import.meta.url));
const run = (cmd, args, input) => execFileSync(cmd, args, { input, maxBuffer: 1024 ** 3 });
export const inside = (script) => run('docker', ['exec', NAME, 'sh', '-c', script]).toString().trim();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'stop') run('docker', ['stop', NAME]);
  else {
    run('docker', ['run', '-d', '--rm', '--name', NAME, '-p', '127.0.0.1:8484:80', '--env-file', `${WEB}/tests/env.docker`, 'nordalux-tools-test-web']);
    run('docker', ['cp', '-', `${NAME}:/var/www/html`], run('git', ['-C', WEB, 'archive', 'HEAD']));
    if (process.argv.includes('--worktree')) for (const d of ['app', 'config', 'public']) run('docker', ['cp', `${WEB}/${d}/.`, `${NAME}:/var/www/html/${d}`]);
    run('docker', ['cp', `${ROOT}/dist/php/.`, `${NAME}:/var/www/html`]);
    inside('cd /var/www/html && mkdir -p storage/logs storage/cache database && chown -R www-data storage database mcp-api/data');
    console.log(BASE);
  }
}
