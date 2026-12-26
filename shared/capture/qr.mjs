// Füllt die Felder der echten QR-Seite aus und speichert den Inhalt, den sie an den QR-Generator übergibt.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const web = process.env.WEB_ROOT || new URL('../../../nordalux_tools_web/', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1').replaceAll('%20', ' ');
const { chromium } = createRequire(`${web}/tests/package.json`)('@playwright/test');
const base = process.env.BASE_URL || 'http://localhost:8480';
const IDS = { url: { url: 'qr-url' }, text: { text: 'qr-text' }, email: { address: 'qr-email', subject: 'qr-subject', body: 'qr-email-body' }, phone: { number: 'qr-phone' }, whatsapp: { number: 'qr-whatsapp', message: 'qr-whatsapp-message' }, wifi: { ssid: 'qr-ssid', security: 'qr-wifi-security', password: 'qr-wifi-password', hidden: 'qr-wifi-hidden' } };

const cases = [
  ...['https://nordalux.de', 'nordalux.de', '  nordalux.de/shop  ', 'HTTP://Nordalux.DE:80/A/../b?x=1&y=ä#t ö', 'https://nordalux.de:443', 'https://nordalux.de:8443/x', 'https://bücher.de/größe', 'https://xn--bcher-kva.de', 'https://a.de/ü?q=a b|c"<>', 'https://a.de/%C3%BC%zz', 'https://user:pass@a.de/', 'https://a.de\\b', 'https://1.2.3.4', 'https://127.1', 'https://[::1]/', 'localhost', 'mailto:a@b.de', 'javascript:alert(1)', 'https://', 'https://a b.de', 'https://a.de/\u200b', 'https://ß.de', 'https://a.de/?a=\'x\'', 'https://a..de', 'https://a.de.', 'ftp://a.de', 'https://a.de:99999', 'https://😀.de', '', '   '].map((url) => ['url', { url }]),
  ...['Hallo Welt', ' Ränder ', 'Zeile 1\nZeile 2', 'Emoji 😀👩\u200d💻', '"<&>\'', '', ' '].map((text) => ['text', { text }]),
  ['email', { address: 'hallo@beispiel.de' }],
  ['email', { address: ' hallo@beispiel.de ', subject: 'Guten Tag', body: 'Zeile 1\nZeile 2 & mehr + ~*\'()!-._' }],
  ['email', { address: 'a+b@beispiel.de', subject: 'Größe 😀' }],
  ['email', { address: 'a@beispiel.de', body: 'nur Text' }],
  ...['a@b', 'a b@c.de', 'a@bücher.de', 'ä@b.de', 'a@-b.de', 'a@b..de', 'a@b_c.de', 'a?x=1&y@b.de', '', 'a@b@c.de', 'a..b@c.de'].map((address) => ['email', { address }]),
  ...['+49 123 456789', '(030) 12-34.56', '110', '12', '+49abc', '', '1'.repeat(20), '1'.repeat(21), '++49123', '\u00a0+49123'].map((number) => ['phone', { number }]),
  ['whatsapp', { number: '+49 123 456789' }], ['whatsapp', { number: '49123456789', message: 'Hallo & „Tschüss“ (a) *b* \'c\'!~\n😀' }],
  ...['12345', '1'.repeat(16), 'abc', ''].map((number) => ['whatsapp', { number }]),
  ['wifi', { ssid: 'Büro', security: 'WPA', password: 'geheim123' }],
  ['wifi', { ssid: 'a;b"c,d:e\\f', security: 'WPA', password: 'p;w"x,y:z\\' }],
  ['wifi', { ssid: 'Gast', security: 'nopass', password: 'egal', hidden: true }],
  ['wifi', { ssid: 'Alt', security: 'WEP', password: '12345', hidden: true }],
  ['wifi', { ssid: ' Rand ', security: 'WPA', password: ' x ' }],
  ['wifi', { ssid: 'Ohne', security: 'WPA', password: '' }], ['wifi', { ssid: '', security: 'WPA', password: 'x' }],
];

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${base}/qr-code`, { waitUntil: 'networkidle' });
const out = [];
for (const [type, fields] of cases) {
  const got = await page.evaluate(async ([type, fields, ids]) => {
    const original = (window.__original ??= window.NordaluxQRCode.toCanvas);
    let content = null;
    window.NordaluxQRCode.toCanvas = (canvas, text, options) => { content = text; return original.call(window.NordaluxQRCode, canvas, text, options); };
    for (const id of Object.values(ids)) { const f = document.getElementById(id); if (f.type === 'checkbox') f.checked = false; else if (f.tagName !== 'SELECT') f.value = ''; }
    for (const [name, value] of Object.entries(fields)) { const f = document.getElementById(ids[name]); if (f.type === 'checkbox') f.checked = value; else f.value = value; }
    document.getElementById('qr-status').textContent = '';
    document.querySelector(`[data-qr-type="${type}"]`).click();
    for (let i = 0; i < 200 && !document.getElementById('qr-status').textContent; i++) await new Promise((r) => setTimeout(r, 5));
    return content === null ? { error: document.getElementById('qr-status').textContent } : { content };
  }, [type, fields, IDS[type]]);
  out.push({ type, fields, ...got });
}
await browser.close();
const ascii = JSON.stringify(out, null, 1).replace(/[^\x00-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
writeFileSync(new URL('../fixtures/qr.json', import.meta.url), ascii + '\n');
console.log(`${out.length} Fälle`);
