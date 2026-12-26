// Prüft das Paket aus dist/php zusammen mit der Webseite. Vorher: node tests/site.mjs start
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE, inside } from './site.mjs';

const status = async (path, options) => (await fetch(BASE + path, { redirect: 'manual', ...options })).status;
const list = () => fetch(BASE + '/mcp', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25' },
  body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
});
const sessions = () => Number(inside("find / -xdev -name 'sess_*' -type f 2>/dev/null | wc -l"));

test('ähnliche Adressen erreichen weiter die Webseite', async () => {
  const page = await fetch(BASE + '/mcp-server');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<h1[^>]*>MCP-Server und API/);
  assert.equal(await status('/api/ki-text-cleaner/log-usage', { method: 'POST' }), 403);
});

test('Ordner der Schnittstelle ist nicht abrufbar', async () => {
  for (const p of ['/mcp-api/config.php', '/mcp-api/data/', '/mcp-api/data/limits.sqlite', '/mcp-api/vendor/autoload.php', '/../mcp-api/config.php', '/%2e%2e/mcp-api/config.php']) {
    // Der Schrägstrich am Ende wird erst entfernt, deshalb zählt die Antwort nach der Umleitung.
    const { status: code } = await fetch(BASE + p);
    assert.ok([400, 403, 404].includes(code), `${p}: ${code}`);
  }
  assert.match(inside('cat /var/www/html/mcp-api/.htaccess'), /Require all denied/);
});

test('50 MCP-Aufrufe legen keine Sitzung an', async () => {
  await fetch(BASE + '/');
  const before = sessions();
  assert.ok(before > 0, 'Die Webseite selbst legt Sitzungen an, sonst prüft der Test nichts');
  const answers = await Promise.all(Array.from({ length: 50 }, list));
  assert.deepEqual([...new Set(answers.map((r) => r.status))], [200]);
  assert.equal(sessions(), before);
});

test('kaputte config.php der Schnittstelle lässt die Webseite laufen', async () => {
  const config = '/var/www/html/mcp-api/config.php';
  inside(`cp ${config} /tmp/config.php && echo 'kaputt (' >> ${config}`);
  try {
    // PHP merkt sich Dateien kurz, bis die Änderung ankommt.
    for (let i = 0; i < 20 && (await list()).status !== 500; i++) await new Promise((r) => setTimeout(r, 500));
    const broken = await list();
    assert.equal(broken.status, 500);
    assert.equal((await broken.json()).error.code, 'internal_error');
    assert.equal(await status('/'), 200);
    assert.equal(await status('/qr-code'), 200);
  } finally {
    inside(`cat /tmp/config.php > ${config}`);
  }
  for (let i = 0; i < 20 && (await list()).status !== 200; i++) await new Promise((r) => setTimeout(r, 500));
  assert.equal((await list()).status, 200);
});

const DB = '/var/www/html/mcp-api/data/limits.sqlite';
const php = (code) => inside(`php -r '${code}'`);
const visits = () => php(`$r = (new PDO("sqlite:${DB}"))->query("SELECT day, tool, client, status, count FROM usage WHERE channel = \\"visit\\" ORDER BY tool, status")->fetchAll(PDO::FETCH_NUM); echo json_encode($r);`);
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36';
const visit = (path, agent = BROWSER, method = 'GET') => fetch(BASE + path, { method, headers: { 'User-Agent': agent } });
const count = (tool, status) => JSON.parse(visits()).filter((r) => r[1] === tool && r[3] === status).reduce((n, r) => n + r[4], 0);
async function reaches(tool, status, wanted) {
  for (let i = 0; i < 20 && count(tool, status) !== wanted; i++) await new Promise((r) => setTimeout(r, 200));
  assert.equal(count(tool, status), wanted, `${tool} ${status}`);
}

test('Besuche aus der Schnittstelle zählen je Tool und Zugang, ohne Angaben zur Person', async () => {
  await list();
  const mcp = count('qr-code', 'mcp'), api = count('qr-code', 'api');
  const page = await visit('/qr-code?utm_source=mcp');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<link rel="canonical" href="[^"?]*\/qr-code">/);
  await reaches('qr-code', 'mcp', mcp + 1);
  assert.equal(count('qr-code', 'api'), api);
  await visit('/qr-code?utm_source=api');
  await reaches('qr-code', 'api', api + 1);
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  for (const row of JSON.parse(visits())) assert.deepEqual([row[0], row[2]], [day, '-']);
});

test('Suchmaschinen, Agenten und andere Aufrufe zählen nicht', async () => {
  await list();
  const before = visits();
  for (const agent of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0)', 'curl/8.10.1', '']) {
    assert.equal((await visit('/qr-code?utm_source=mcp', agent)).status, 200, agent);
  }
  for (const path of ['/qr-code', '/qr-code?utm_source=newsletter', '/qr-code?utm_source[]=mcp', '/?utm_source=mcp', '/mcp-server?utm_source=mcp', '/gibt-es-nicht?utm_source=mcp']) await visit(path);
  await visit('/qr-code?utm_source=mcp', BROWSER, 'HEAD');
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(visits(), before);
});

test('gesperrte oder fehlende Zähler-Datenbank hält die Seite nicht auf', async () => {
  await list();
  const before = count('qr-code', 'mcp');
  inside(`nohup php -r '$d = new PDO("sqlite:${DB}"); $d->exec("BEGIN IMMEDIATE"); touch("/tmp/gesperrt"); sleep(4);' >/dev/null 2>&1 & while [ ! -f /tmp/gesperrt ]; do sleep 0.1; done; rm /tmp/gesperrt`);
  const start = Date.now();
  const locked = await visit('/qr-code?utm_source=mcp');
  await locked.text();
  assert.equal(locked.status, 200);
  assert.ok(Date.now() - start < 1500, `${Date.now() - start} ms`);
  await new Promise((r) => setTimeout(r, 4500));
  assert.equal(count('qr-code', 'mcp'), before);

  inside('mv /var/www/html/mcp-api/data /tmp/data-weg && mkdir /var/www/html/mcp-api/data && chown www-data /var/www/html/mcp-api/data');
  try {
    assert.equal((await visit('/qr-code?utm_source=mcp')).status, 200);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(inside('ls -A /var/www/html/mcp-api/data'), '');
  } finally {
    inside('rm -rf /var/www/html/mcp-api/data && mv /tmp/data-weg /var/www/html/mcp-api/data');
  }
});
