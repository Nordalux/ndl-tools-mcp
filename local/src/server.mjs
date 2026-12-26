// Meldet die Werkzeuge am MCP-Server an.
import { readFileSync } from 'node:fs';
import { fromJsonSchema, McpServer } from '@modelcontextprotocol/server';
import { ToolError } from './errors.mjs';
import { imageTools } from './image.mjs';
import { audioTools } from './audio.mjs';
import { barcodeTools } from './barcode.mjs';
import { qrTools } from './qr.mjs';
import { checkInput } from './schema.mjs';
import { textTools } from './text.mjs';
import { videoTools } from './video.mjs';

const SITE = 'https://tools.nordalux.de';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// Die Eingaben prüft checkInput mit eigenen Meldungen, das SDK soll nur das Schema weitergeben.
const unchecked = { getValidator: () => (data) => ({ valid: true, data, errorMessage: undefined }) };

export function createServer({ files }) {
  const server = new McpServer({ name: 'nordalux-tools', title: 'Nordalux Tools', version, websiteUrl: SITE }, {
    instructions: 'Free tools by Nordalux that run on this computer: nothing is uploaded. File access is limited to the folders released at start, and existing files are never overwritten. Error messages are in German.',
  });
  for (const tool of [...textTools, ...qrTools, ...barcodeTools, ...imageTools, ...audioTools, ...videoTools]) {
    server.registerTool(tool.name, {
      description: tool.description,
      inputSchema: fromJsonSchema(tool.inputSchema, unchecked),
      ...(tool.outputSchema && { outputSchema: fromJsonSchema(tool.outputSchema) }),
      annotations: { readOnlyHint: !tool.writes, destructiveHint: false, idempotentHint: !tool.writes, openWorldHint: false },
    }, async (input, context) => {
      try {
        const [path, name] = tool.source;
        const { svg, ...result } = { ...await tool.run(checkInput(tool.inputSchema, input), { files, signal: context.mcpReq.signal }), source: { name, url: `${SITE}${path}?utm_source=mcp` } };
        const content = [svg, JSON.stringify(result)].filter(Boolean).map((text) => ({ type: 'text', text }));
        return tool.outputSchema ? { content, structuredContent: result } : { content };
      } catch (error) {
        // Nur Klasse und Ort protokollieren: Die Meldung könnte eingegebene Inhalte enthalten.
        if (!(error instanceof ToolError)) console.error(`${error?.name}: ${error?.stack?.split('\n').find((line) => line.trim().startsWith('at '))?.trim()}`);
        return { isError: true, content: [{ type: 'text', text: error instanceof ToolError ? error.message : 'Interner Fehler.' }] };
      }
    });
  }
  return server;
}
