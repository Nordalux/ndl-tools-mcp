// Speichert die SVG-Ausgabe der Webseite für EAN-2 und EAN-5. Diese Zusatzcodes liest kein Decoder allein.
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';

const web = process.env.WEB_ROOT || new URL('../../../nordalux_tools_web/', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1').replaceAll('%20', ' ');
const context = vm.createContext({ atob, console, setTimeout, Uint8Array, Uint8ClampedArray });
context.globalThis = context.self = context.window = context;
vm.runInContext(readFileSync(`${web}/public/assets/ean-generator/bwip-js.js`, 'utf8'), context);

const cases = [];
for (const [format, texts] of [['ean2', ['05', '00', '99', '42']], ['ean5', ['51299', '00000', '90000', '12345']]]) {
  for (const text of texts) for (const show_text of [true, false]) {
    // Optionen wie in generator.js
    const svg = context.bwipjs.toSVG({ bcid: format, text, scale: 1, includetext: show_text, backgroundcolor: 'FFFFFF', barcolor: '000000', paddingwidth: 12, paddingheight: 8 });
    cases.push({ format, text, show_text, svg });
  }
}
writeFileSync(new URL('../fixtures/barcode-svg.json', import.meta.url), JSON.stringify(cases, null, 1) + '\n');
console.log(`${cases.length} Fälle`);
