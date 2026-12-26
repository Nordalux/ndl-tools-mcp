# Nordalux Tools: local MCP server

The free tools from [tools.nordalux.de](https://tools.nordalux.de) for AI agents, running on your own computer. No account, no API key, nothing is uploaded.

| Tool | What it does |
|---|---|
| `text_analyze`, `text_clean` | Finds and removes invisible characters and special spaces in text, on request also curly quotes and long dashes |
| `qr_create` | QR codes for links, text, e-mail, phone, WhatsApp and Wi-Fi as SVG or PNG |
| `barcode_validate`, `barcode_create` | Checks and creates EAN, UPC, Code 128, GS1 and other barcodes as SVG or PNG |
| `image_convert` | Converts, compresses and resizes JPG, PNG, WebP, GIF, AVIF, HEIC, TIFF, BMP, ICO, PSD and RAW to WebP, JPG or PNG |
| `audio_convert` | Converts audio and video sound to MP3, M4A, Opus, OGG, WAV, FLAC or AAC |
| `video_convert` | Converts, trims, resizes and compresses videos to MP4 or WebM (needs FFmpeg) |

## Setup

You need [Node.js](https://nodejs.org) 24 or newer.

**Claude Desktop** (Settings, Developer, Edit Config) and **Cursor** (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "nordalux-tools": {
      "command": "npx",
      "args": ["-y", "@nordalux/tools-mcp", "--allow", "/Users/me/Pictures"]
    }
  }
}
```

On Windows, write the folder with double backslashes, for example `"C:\\Users\\me\\Pictures"`. Restart the program afterwards.

**Claude Code:**

```sh
claude mcp add --transport stdio nordalux-tools -- npx -y @nordalux/tools-mcp --allow /path/to/folder
```

Then ask, for example: "Convert photo.heic to a WebP that is 1200 pixels wide."

### Folders

The server only reads and writes inside the folders you release with `--allow`. Repeat the option for several folders. Relative paths and new files without `output_dir` use the first folder. Without `--allow` it uses the folder it was started in, unless that is the root of a drive or the Windows folder. Links that lead out of a released folder are rejected.

### Videos

`video_convert` uses the FFmpeg on your computer. All other tools work without it.

- Windows: `winget install Gyan.FFmpeg`
- macOS: `brew install ffmpeg`
- Debian and Ubuntu: `sudo apt install ffmpeg`

## Good to know

- Existing files are never overwritten. If the name is taken, the new file gets a number.
- Metadata such as location, camera and title is removed from converted files.
- Limits: images 128 MiB and 32 megapixels, audio 500 MB and 60 minutes. A video may take up to 60 minutes to convert.
- Some AI programs stop waiting after a while. The conversion is then cancelled and leaves no file behind. For long videos, convert a section with `start` and `end`, or prefer `mp4` over the slower `webm`.
- At most two conversions run at the same time, further ones wait.
- SVG and PDF as input only work on the [website](https://tools.nordalux.de/webp-konverter). HDR and transparent videos are not supported.
- Error messages are in German.

## Privacy

The server makes no network requests and collects no usage data. Your files and texts stay on your computer; what your AI program does with the results is up to that program. The MCP SDK depends on `@opentelemetry/api`. That is only an interface and sends nothing on its own.

Prefer not to install anything? Text, QR codes and barcodes are also available online at `https://tools.nordalux.de/mcp`.

## Deutsch

Die kostenlosen Werkzeuge von [tools.nordalux.de](https://tools.nordalux.de) für KI-Agenten, direkt auf deinem Rechner: Texte bereinigen, QR-Codes und Barcodes erstellen, Bilder, Audio und Videos umwandeln. Deine Dateien werden nicht hochgeladen. Der Server liest und schreibt nur in Ordnern, die du mit `--allow` freigibst, und überschreibt nie eine vorhandene Datei. Für Videos muss FFmpeg installiert sein. Die Einrichtung steht oben unter „Setup“.

## License

MIT, © Nordalux. Included components and their licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
