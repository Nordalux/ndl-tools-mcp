# Nordalux Tools for AI agents

MCP server and API for the free tools on [tools.nordalux.de](https://tools.nordalux.de). No account, no API key.

| Folder | Content |
|---|---|
| [`local/`](local/README.md) | Local MCP server (Node.js): text cleanup, QR codes, barcodes, image, audio and video conversion. Files stay on your computer. |
| `php/` | Online MCP server and API: text cleanup, QR codes and barcodes at `https://tools.nordalux.de/mcp` and `https://tools.nordalux.de/api/v1/` |
| `shared/` | Rules and test cases that both parts use, so they give the same results |

## Where to find it

- [Setup and examples](https://tools.nordalux.de/mcp-server) (German)
- [npm package](https://www.npmjs.com/package/@nordalux/tools-mcp) for the local server
- [Glama](https://glama.ai/mcp/connectors/de.nordalux/tools) for the online server, with status and tool list
- MCP Registry: `de.nordalux/tools`

## Tests

```sh
cd local
npm ci
npm test
```

## Security

Please report security problems to info@nordalux.de instead of opening a public issue.

## License

MIT, © Nordalux. Included components keep their own licenses, see [THIRD_PARTY_NOTICES.md](local/THIRD_PARTY_NOTICES.md).
