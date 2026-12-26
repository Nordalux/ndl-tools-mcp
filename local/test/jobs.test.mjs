import test from 'node:test';
import assert from 'node:assert/strict';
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
