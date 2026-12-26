import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { runInWorker, runProcess } from '../src/jobs.mjs';

const job = (args, options) => runInWorker('../test/worker-fixture.mjs', args, { timeoutMs: 20_000, ...options });

test('Ergebnis, eigene Fehler und Abstürze', async () => {
  assert.deepEqual(await job({ kind: 'ok', value: 5 }), { value: 5 });
  await assert.rejects(job({ kind: 'tool' }), { code: 'x', message: 'Meldung' });
  await assert.rejects(job({ kind: 'throw' }), { code: 'conversion_failed', message: /beschädigt/ });
  await assert.rejects(job({ kind: 'crash' }), { code: 'conversion_failed' });
  assert.deepEqual(await job({ kind: 'print', value: 1 }), { value: 1 });
});

test('Zeitgrenze und Abbruch beenden auch einen hängenden Prozess', async () => {
  const start = performance.now();
  await assert.rejects(job({ kind: 'hang' }, { timeoutMs: 700 }), { code: 'timeout' });
  await assert.rejects(job({ kind: 'hang' }, { signal: AbortSignal.timeout(700) }), { code: 'cancelled' });
  await assert.rejects(job({ kind: 'ok' }, { signal: AbortSignal.abort() }), { code: 'cancelled' });
  assert.ok(performance.now() - start < 8000);
});

test('höchstens zwei Umwandlungen gleichzeitig, wartende lassen sich abbrechen', async () => {
  const running = [1, 2, 3, 4].map(() => job({ kind: 'time' }));
  await assert.rejects(job({ kind: 'ok' }, { signal: AbortSignal.timeout(50) }), { code: 'cancelled' });
  const times = await Promise.all(running);
  const most = Math.max(...times.map((t) => times.filter((o) => o.start <= t.start && o.end > t.start).length));
  assert.equal(most, 2);
});

test('runProcess liefert Code und stderr, fehlendes Programm ist ein Fehler', async () => {
  const { code, stderr } = await runProcess(process.execPath, ['-e', 'console.error("x"); process.exit(3)'], { timeoutMs: 20_000 });
  assert.deepEqual([code, stderr.trim()], [3, 'x']);
  await assert.rejects(runProcess('/gibt/es/nicht', [], { timeoutMs: 1000 }), { code: 'ENOENT' });
});

// Chocolatey und Scoop legen für FFmpeg nur einen Starter ab, der das eigentliche Programm als eigenen Prozess ausführt.
test('Abbruch beendet unter Windows auch den Prozess hinter einem Starter', { skip: process.platform !== 'win32' && 'nur Windows' }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ndl-starter-'));
  const file = join(folder, 'pid');
  const script = join(folder, 'lang.mjs');
  writeFileSync(script, `import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[2], String(process.pid)); setTimeout(() => {}, 15000);`);
  const stop = new AbortController();
  const run = runProcess(join(process.env.SystemRoot, 'System32', 'cmd.exe'), ['/d', '/c', process.execPath, script, file], { timeoutMs: 20_000, signal: stop.signal });
  run.catch(() => {});
  while (!existsSync(file) || !readFileSync(file, 'utf8')) await sleep(50);
  const started = performance.now();
  stop.abort();
  await assert.rejects(run, { code: 'cancelled' });
  assert.ok(performance.now() - started < 4000, 'endet sofort');
  assert.throws(() => process.kill(Number(readFileSync(file, 'utf8')), 0), { code: 'ESRCH' });
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});
