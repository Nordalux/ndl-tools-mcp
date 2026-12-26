import { ToolError } from '../src/errors.mjs';

export default async function ({ kind, value }) {
  if (kind === 'tool') throw new ToolError('x', 'Meldung');
  if (kind === 'throw') throw new Error('intern');
  if (kind === 'crash') process.abort();
  if (kind === 'print') console.log('stdout gehört dem Protokoll');
  if (kind === 'hang') for (;;);
  if (kind === 'time') { const start = Date.now(); await new Promise((r) => setTimeout(r, 300)); return { start, end: Date.now() }; }
  return { value };
}
