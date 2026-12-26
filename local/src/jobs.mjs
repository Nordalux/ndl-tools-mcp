// Führt Umwandlungen in eigenen Prozessen aus, mit Zeitgrenze und Abbruch.
import { fork, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { children, killTree } from './cleanup.mjs';
import { ToolError } from './errors.mjs';

const MAX_PARALLEL = 2;
const waiting = [];
let running = 0;

/** Ruft die Standardfunktion eines Moduls in einem neuen Node-Prozess auf. */
export async function runInWorker(module, args, limits) {
  let answer;
  await inSlot(limits, () => {
    // Keine geerbten Kanäle: stdout gehört dem Protokoll.
    const child = fork(fileURLToPath(new URL('./worker.mjs', import.meta.url)), { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], serialization: 'advanced' });
    child.on('message', (message) => { answer = message; });
    child.send({ module, args }, () => {});
    return child;
  });
  if (answer?.error) throw new ToolError(answer.error.code, answer.error.message);
  if (!answer) throw new ToolError('conversion_failed', 'Die Datei konnte nicht verarbeitet werden. Sie ist beschädigt oder zu groß.');
  return answer.result;
}

/** Startet ein Programm ohne Shell. */
export async function runProcess(path, args, limits) {
  const output = { stdout: '', stderr: '' };
  const code = await inSlot(limits, () => {
    const child = spawn(path, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', (text) => { output[name] = (output[name] + text).slice(-1_000_000); });
    return child;
  });
  return { code, ...output };
}

async function inSlot({ timeoutMs, signal }, start) {
  await takeSlot(signal);
  try {
    return await supervise(start(), timeoutMs, signal);
  } finally {
    running--;
    waiting.shift()?.();
  }
}

function takeSlot(signal) {
  if (signal?.aborted) throw cancelled();
  if (running < MAX_PARALLEL) {
    running++;
    return;
  }
  return new Promise((resolve, reject) => {
    const next = () => { signal?.removeEventListener('abort', abort); running++; resolve(); };
    const abort = () => { waiting.splice(waiting.indexOf(next), 1); reject(cancelled()); };
    waiting.push(next);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Endet erst, wenn der Prozess wirklich weg ist. Vorher ließen sich seine Dateien unter Windows nicht löschen. */
function supervise(child, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    children.add(child);
    let reason;
    const stop = (error) => { reason ??= error; killTree(child); };
    const abort = () => stop(cancelled());
    const timer = setTimeout(() => stop(new ToolError('timeout', 'Die Umwandlung hat zu lange gedauert und wurde abgebrochen.')), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    child.on('error', (error) => { reason ??= error; });
    child.on('close', (code) => {
      children.delete(child);
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (reason) reject(reason);
      else resolve(code);
    });
  });
}

const cancelled = () => new ToolError('cancelled', 'Die Umwandlung wurde abgebrochen.');
