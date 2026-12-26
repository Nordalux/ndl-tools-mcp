// Eigener Prozess für eine Umwandlung, siehe runInWorker in jobs.mjs.
import { ToolError } from './errors.mjs';

process.on('disconnect', () => process.exit());
process.once('message', async ({ module, args }) => {
  let answer;
  try {
    const { default: work } = await import(new URL(module, import.meta.url));
    answer = { result: await work(args) };
  } catch (error) {
    answer = { error: error instanceof ToolError
      ? { code: error.code, message: error.message }
      : { code: 'conversion_failed', message: 'Die Datei ist beschädigt oder lässt sich nicht lesen.' } };
  }
  process.send(answer, () => process.exit());
});
