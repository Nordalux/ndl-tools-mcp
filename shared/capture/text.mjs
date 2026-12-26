// Lässt die echte Webseite Texte bereinigen und speichert die Ergebnisse als Vergleichsfälle.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const web = process.env.WEB_ROOT || new URL('../../../nordalux_tools_web/', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1').replaceAll('%20', ' ');
const { chromium } = createRequire(`${web}/tests/package.json`)('@playwright/test');
const base = process.env.BASE_URL || 'http://localhost:8480';
const table = JSON.parse(readFileSync(new URL('../characters.json', import.meta.url), 'utf8'));

const cases = table.map(({ code, name }) => [`${code} ${name}`, `a${String.fromCodePoint(parseInt(code.slice(2), 16))}b`]);
cases.push(
  ['Absätze und Leerzeilen', 'Eins\n\n\n\nZwei\n\nDrei\n'],
  ['Leerzeilen mit Leerzeichen', 'Eins\n \n \n\nZwei'],
  ['Windows-Zeilenenden', 'Eins\r\n\r\n\r\nZwei\r\nDrei\rVier'],
  ['Wagenrücklauf vor Zeilentrenner', 'A\r\u2028B\r\u200b\nC'],
  ['Tabulatoren und Mehrfach-Leerzeichen', '\tSpalte\t\tWert   Ende  '],
  ['Typografie', '„Zitat“ – so… ‚halb‘ — ‹a›'],
  ['Mehrere Funde', '\u200bA\u200bB\u00a0C\u00a0\u00a0D\ufeff'],
  ['Zeilentrenner', 'A\u2028\u2028B\u2029\u2029C'],
  ['data-Attribut', '<p data-id="1" class="x">Text</p>'],
  ['mehrere data-Attribute', '<p  data-id="1"\n DATA-Foo_bar-2="a b" >Text data-="x" data-a=\'y\'</p>'],
  ['data-Attribut mit typografischen Anführungszeichen', '<p data-id=“1”>Text</p>'],
  ['data-Attribut nicht geschlossen', 'data-a="offen data-b'],
  ['data im Wort', 'Metadata-id="1" data-data-x="2" data-x data-y="3"'],
  ['data mit Sonderbuchstaben', 'data-\u017f="1" data-\u212a="2" data-ä="3"'],
  ['Leerraum vor größer als', 'a >b \n > c\u00a0>d'],
  ['Leerraum-Sonderfälle', '\u000b a\u000c>b\u1680> \u0085>c\u180e>d\u200d>\u000b'],
  ['Ränder', '\u1680\u000c\u0085Text\u0085\u1680'],
  ['Emoji mit ZWJ', '👩\u200d💻 äöüß 👨\u200d👩\u200d👧'],
  ['Zusammengesetzte Zeichen', 'a\u0308 e\u0301 n\u0303'],
  ['Richtungszeichen und Joiner bleiben', 'a\u200cb\u200ec\u202ad\u202ce\u2060f'],
  ['Unauffälliger Text', 'Ganz normaler Text.'],
  ['Leerer Text', ''],
);

const browser = await chromium.launch();
const page = await browser.newPage();
await page.route('**/log-usage', (route) => route.fulfill({ json: { success: true } }));
await page.goto(`${base}/ki-text-cleaner`);
const out = [];
for (const [name, input] of cases) {
  const got = await page.evaluate((text) => {
    const $ = (id) => document.getElementById(id);
    $('output-text').value = '';
    $('findings-grid').innerHTML = '';
    $('input-text').value = text;
    $('clean-btn').click();
    const found = {};
    for (const b of document.querySelectorAll('#findings-grid .finding-badge')) {
      found[b.querySelector('.finding-code').textContent] = parseInt(b.querySelector('.finding-count').textContent, 10);
    }
    return { output: $('output-text').value, found };
  }, input);
  out.push({ name, input, ...got });
}
await browser.close();
const ascii = JSON.stringify(out, null, 2).replace(/[^\x00-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
writeFileSync(new URL('../fixtures/text.json', import.meta.url), ascii + '\n');
console.log(`${out.length} Fälle`);
