# Third-party notices

The code of this package is MIT licensed, see `LICENSE`. It contains and uses the following components.

## Included in this package

`vendor/libav/` is an unmodified copy of the libav.js build of the Nordalux audio converter. The combined build is distributed under **LGPL-2.1-or-later**. `src/audio/worker.mjs` loads it as separate files, so you can replace them with your own build of the same version.

| Component | Version | License | License text |
|---|---|---|---|
| [libav.js](https://github.com/Yahweasel/libav.js) | 6.10.9.0 | LGPL-2.1-or-later | `vendor/libav/libav.js-LICENSE.md` |
| [FFmpeg](https://ffmpeg.org) | 9.0 | LGPL-2.1-or-later | `vendor/libav/FFmpeg-COPYING.LGPLv2.1`, `vendor/libav/FFmpeg-LICENSE.md` |
| [LAME](https://lame.sourceforge.io) | 3.100 | LGPL-2.0-or-later | `vendor/libav/LAME-COPYING` |
| [Opus](https://opus-codec.org) | 1.6.1 | BSD-3-Clause | `vendor/libav/opus-COPYING` |
| [libvorbis](https://xiph.org/vorbis/) | 1.3.7 | BSD-3-Clause | `vendor/libav/libvorbis-COPYING` |
| [libogg](https://xiph.org/ogg/) | 1.3.6 | BSD-3-Clause | `vendor/libav/libogg-COPYING` |
| [emfiberthreads](https://github.com/Yahweasel/emfiberthreads) | 1.3 | ISC-style | header of `vendor/libav/*.mjs` |
| [Emscripten](https://emscripten.org) runtime with musl | 6.0.5 | MIT | header of `vendor/libav/*.mjs` |

**Source code:** The complete corresponding source, including patches and build script, is available as `nordalux-audio-libav-source-6.10.9.0.tar` (31 MB):

- https://github.com/Nordalux/ndl-tools-mcp/releases/tag/v0.1.0
- https://tools.nordalux.de/assets/audio-converter/licenses/source/nordalux-audio-libav-source-6.10.9.0.tar

`vendor/libav/BUILD-INFO.md` and `vendor/libav/nordalux-audio.ffmpeg-config.txt` describe how it was built.

## Installed as dependencies by npm

These packages are not part of this package. npm installs them from their own authors, together with their license files.

| Package | Version | License |
|---|---|---|
| [@imagemagick/magick-wasm](https://github.com/dlemstra/magick-wasm) | 0.0.43 | Apache-2.0; contains ImageMagick and further libraries, some under the LGPL, listed in its `NOTICE` file |
| [@modelcontextprotocol/server](https://github.com/modelcontextprotocol/typescript-sdk) and `core` | 2.6.0 | Apache-2.0 |
| [@opentelemetry/api](https://github.com/open-telemetry/opentelemetry-js) | 1.9.1 | Apache-2.0 |
| [bwip-js](https://github.com/metafloor/bwip-js) | 4.11.4 | MIT |
| [upng-js](https://github.com/photopea/UPNG.js) | 2.1.0 | MIT |
| [pako](https://github.com/nodeca/pako) | 1.0.11 | MIT and Zlib |
| [zod](https://github.com/colinhacks/zod) | 4.6.7 | MIT |

## Not included

`video_convert` starts the FFmpeg that you installed yourself. This package neither contains nor downloads it. Its license depends on the version you choose; builds with libx264 are usually under the GPL.
