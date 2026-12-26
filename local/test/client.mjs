// Kleiner MCP-Client über stdio für die Tests. Jede Zeile auf stdout muss JSON-RPC sein.
import { spawn } from 'node:child_process';
import { after } from 'node:test';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };

// Ein fehlgeschlagener Test darf keinen Server zurücklassen, sonst endet der Testlauf nie.
const children = new Set();
after(() => { for (const child of children) child.kill(); });

const BIN = fileURLToPath(new URL('../bin/tools-mcp.mjs', import.meta.url));

export function start(args = [], options = {}, bin = BIN) {
  const child = spawn(process.execPath, [bin, ...args], { stdio: 'pipe', ...options });
  children.add(child);
  const waiting = new Map();
  const lines = [];
  let id = 0, stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  createInterface({ input: child.stdout }).on('line', (line) => {
    lines.push(line);
    let message = {};
    try { message = JSON.parse(line); } catch { /* prüft der Test über lines */ }
    waiting.get(message.id)?.(message);
  });
  const exit = new Promise((r) => child.on('exit', r));
  const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  const request = (method, params) => new Promise((resolve, reject) => {
    const n = ++id;
    waiting.set(n, resolve);
    exit.then((code) => reject(new Error(`beendet mit ${code}: ${stderr}`)));
    send({ id: n, method, params });
  });
  return {
    lines, exit, request, lastId: () => id,
    notify: (method, params) => send({ method, params }),
    kill: (signal) => { child.kill(signal); return exit; },
    stderr: () => stderr,
    async initialize() {
      const { result } = await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
      send({ method: 'notifications/initialized' });
      return result;
    },
    call: async (name, args) => (await request('tools/call', { name, arguments: args })).result,
    close: () => { if (child.exitCode === null && child.signalCode === null) child.stdin.end(); return exit; },
  };
}
