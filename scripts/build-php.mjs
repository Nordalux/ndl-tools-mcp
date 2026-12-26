/**
 * Baut das Upload-Paket der Online-Schnittstelle nach dist/php/ (mcp-api/ und public/mcp-api.php).
 *
 * node scripts/build-php.mjs      PHP_BIN und COMPOSER_PHAR wählen die Programme, sonst "php" und "composer".
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'dist', 'php');
const API = join(OUT, 'mcp-api');

rmSync(OUT, { recursive: true, force: true });
for (const dir of ['public', 'mcp-api/data', 'mcp-api/shared']) mkdirSync(join(OUT, dir), { recursive: true });
copyFileSync(join(ROOT, 'php/public/mcp-api.php'), join(OUT, 'public/mcp-api.php'));
cpSync(join(ROOT, 'php/mcp-api/src'), join(API, 'src'), { recursive: true });
for (const file of ['.htaccess', 'config.php']) copyFileSync(join(ROOT, 'php/mcp-api', file), join(API, file));
for (const file of ['characters.json', 'barcode-formats.json']) copyFileSync(join(ROOT, 'shared', file), join(API, 'shared', file));

// Eigene Installation statt Kopie: So kommen weder PHPUnit noch dessen Autoloader ins Paket.
const composer = ['composer.json', 'composer.lock'];
for (const file of composer) copyFileSync(join(ROOT, 'php', file), join(OUT, file));
const args = ['install', '--no-dev', '--classmap-authoritative', '--prefer-dist', '--no-scripts', '--no-interaction', '--quiet'];
if (process.env.COMPOSER_PHAR) execFileSync(process.env.PHP_BIN ?? 'php', [process.env.COMPOSER_PHAR, ...args], { cwd: OUT, stdio: 'inherit' });
else execFileSync('composer', args, { cwd: OUT, stdio: 'inherit', shell: process.platform === 'win32' });
for (const file of composer) rmSync(join(OUT, file));

const files = readdirSync(OUT, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const wrong = files.filter((f) => /^(probe|\.env)|\.(sqlite|log|sha256)/.test(f.name));
if (wrong.length || existsSync(join(API, 'vendor/phpunit'))) throw new Error('Gehört nicht ins Paket: ' + (wrong.map((f) => f.name).join(', ') || 'phpunit'));
console.log(`dist/php: ${files.length} Dateien`);
