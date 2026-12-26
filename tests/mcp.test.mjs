// Prüft MCP und API über HTTP, lokal auf Apache oder live. BASE_URL wählt das Ziel.
// Lokal muss data_dir im Container liegen: Ein eingebundener Windows-Ordner ist für SQLite zu langsam und liefert unter Last 503.
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';

const B = process.env.BASE_URL || 'http://localhost:8484';
const LIVE = B.startsWith('https://');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(path, options = {}) {
  if (LIVE) await wait(1000);
  return fetch(B + path, { redirect: 'manual', ...options });
}
const rpc = (path, body, headers = {}) => call(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const api = (route, data) => rpc(`/api/v1${route}`, data);
async function result(res) {
  const text = await res.text();
  const data = text.startsWith('{') ? text : text.split('\n').filter((l) => l.startsWith('data:')).at(-1)?.slice(5);
  assert.ok(data, `keine JSON-Antwort: ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(data);
}
const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'http-test', version: '1' } } };
const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'http-test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };
const old = { 'MCP-Protocol-Version': '2025-11-25' };
const modern = (method, name) => ({ 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...(name ? { 'Mcp-Name': name } : {}) });
const TOOLS = ['barcode_create', 'barcode_validate', 'qr_create', 'text_analyze', 'text_clean'];
const names = (r) => r.result.tools.map((t) => t.name).sort();

for (const path of ['/mcp', '/mcp/']) {
  test(`initialize über ${path} ohne Umleitung, Sitzung und Cookie`, async () => {
    const res = await rpc(path, init);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(res.headers.get('mcp-session-id'), null);
    assert.equal((await result(res)).result.protocolVersion, '2025-11-25');
  });
}

test('Version 2025-11-25: Werkzeuge auflisten und aufrufen', async () => {
  assert.deepEqual(names(await result(await rpc('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' }, old))), TOOLS);
  const res = await rpc('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'text_clean', arguments: { text: 'äöü\u200b„“ 👩\u200d💻' } } }, old);
  assert.equal((await result(res)).result.structuredContent.text, 'äöü„“ 👩\u200d💻');
});

test('Version 2026-07-28: entdecken, auflisten, aufrufen', async () => {
  assert.ok((await result(await rpc('/mcp', { jsonrpc: '2.0', id: 2, method: 'server/discover', params: { _meta: meta } }, modern('server/discover')))).result);
  assert.deepEqual(names(await result(await rpc('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/list', params: { _meta: meta } }, modern('tools/list')))), TOOLS);
  const res = await rpc('/mcp', { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'qr_create', arguments: { type: 'text', text: 'Größe „ä“' }, _meta: meta } }, modern('tools/call', 'qr_create'));
  const { content } = (await result(res)).result;
  assert.match(content[0].text, /^<svg/);
  assert.ok(content[1].text.includes('Größe „ä“'), content[1].text);
});

test('Fehler eines Werkzeugs kommt als isError mit deutscher Meldung', async () => {
  const r = await result(await rpc('/mcp', { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'barcode_create', arguments: { format: 'ean13', value: '4006381333932' } } }, old));
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /^Falsche Prüfziffer/);
});

test('fremder Origin 403, GET 405', async () => {
  assert.equal((await rpc('/mcp', init, { Origin: 'https://example.com' })).status, 403);
  assert.equal((await call('/mcp')).status, 405);
});

// Ohne Port im Hostnamen, wie auf dem Webspace. fetch() kann den Host-Header nicht setzen.
test('Hostname ohne Port wird erkannt, fremder Hostname abgelehnt', { skip: LIVE }, async () => {
  const status = (host) => new Promise((ok, fail) => {
    const req = request(B + '/mcp', { method: 'POST', headers: { Host: host, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' } }, (res) => { res.resume(); ok(res.statusCode); });
    req.on('error', fail);
    req.end(JSON.stringify(init));
  });
  assert.equal(await status('tools.nordalux.de'), 200);
  assert.equal(await status('example.com'), 403);
});

test('API: alle Routen, OpenAPI und Fehler als JSON', async () => {
  const spec = await (await call('/api/v1/openapi')).json();
  for (const [path, { post }] of Object.entries(spec.paths)) {
    const res = await rpc(path, post.requestBody.content['application/json'].example);
    assert.equal(res.status, 200, path);
    assert.match((await res.json()).source.url, /utm_source=api$/);
  }
  assert.equal((await api('/text/clean', '{kaputt')).status, 400);
  assert.equal((await api('/xyz', {})).status, 404);
  assert.equal((await call('/api/v1/qr')).headers.get('allow'), 'POST');
});

test('zu große Anfrage ergibt 413', async () => {
  assert.equal((await api('/text/clean', { text: 'a'.repeat(520 * 1024) })).status, 413);
});

test('ähnliche Adressen und die Webseite bleiben unberührt', async () => {
  assert.equal((await call('/')).status, 200);
  assert.equal((await call('/qr-code')).status, 200);
  assert.match(await (await call('/mcp-andere-seite')).text(), /Seite nicht gefunden/);
  assert.equal((await call('/api/ki-text-cleaner/log-usage', { method: 'POST' })).status, 403);
});

test('API-Grenze greift über HTTP', { skip: LIVE }, async () => {
  const all = await Promise.all(Array.from({ length: 70 }, () => api('/text/analyze', { text: 'a' })));
  const codes = all.map((r) => r.status);
  assert.ok(codes.every((c) => c === 200 || c === 429), String(codes));
  const last = all.find((r) => r.status === 429);
  assert.ok(Number(last.headers.get('retry-after')) >= 1);
  assert.equal((await rpc('/mcp', init)).status, 200, 'MCP hat eine eigene Grenze');
});
