// Baut den Inhalt eines QR-Codes wie der QR-Generator der Webseite.
import { ToolError } from './errors.mjs';
import { level, output, outputFields } from './render.mjs';
import { flag, object, string } from './schema.mjs';

const MAX_BYTES = 2500;
// Muster aus dem HTML-Standard für <input type="email">, dazu mindestens ein Punkt in der Domain.
const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function build(type, fields) {
  const text = (name) => {
    const value = fields[name] ?? '';
    if (!value.isWellFormed()) throw new ToolError('invalid_text', 'Der Text enthält ungültige Zeichen.');
    return value;
  };
  // Einzeilige Felder verlieren im Browser ihre Zeilenumbrüche.
  const line = (name) => text(name).replace(/[\r\n]/g, '');
  const content = CONTENT[type](line, text, fields);
  if (!content) throw new ToolError('missing_content', 'Gib einen Inhalt ein, um den QR-Code zu erstellen.');
  if (Buffer.byteLength(content) > MAX_BYTES || (type === 'text' && content.length > 2000)) throw tooLong();
  return content;
}

const CONTENT = {
  url(line) {
    const raw = line('url').trim();
    if (!raw) return '';
    // Vor dem Zerlegen prüfen: Lange Hostnamen kosten dort viel Rechenzeit.
    if (Buffer.byteLength(raw) > MAX_BYTES) throw tooLong();
    const url = URL.parse(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!url?.hostname.includes('.')) throw new ToolError('invalid_url', 'Bitte eine gültige Website-Adresse eingeben.');
    return url.href;
  },
  text: (line, text) => text('text'),
  email(line, text) {
    const address = line('address').trim();
    if (!address) return '';
    if (!EMAIL.test(address)) throw new ToolError('invalid_email', 'Bitte eine gültige E-Mail-Adresse eingeben.');
    const query = new URLSearchParams(Object.entries({ subject: line('subject'), body: text('body') }).filter(([, value]) => value));
    // Leerzeichen als %20: Mailprogramme zeigen "+" als Plus. Ein echtes Plus ist hier schon %2B.
    return `mailto:${address}${query.size ? `?${query.toString().replaceAll('+', '%20')}` : ''}`;
  },
  phone(line) {
    const number = line('number').replace(/[\s().-]/g, '');
    if (number && !/^\+?\d{3,20}$/.test(number)) throw new ToolError('invalid_phone', 'Bitte eine gültige Telefonnummer eingeben.');
    return number && `tel:${number}`;
  },
  whatsapp(line, text) {
    const number = line('number').replace(/\D/g, '');
    if (!number) return '';
    if (number.length < 6 || number.length > 15) throw new ToolError('invalid_phone', 'Bitte eine WhatsApp-Nummer mit Ländervorwahl eingeben.');
    const message = encodeURIComponent(text('message'));
    return `https://wa.me/${number}${message && `?text=${message}`}`;
  },
  wifi(line, text, { security = 'WPA', hidden = false }) {
    const ssid = line('ssid');
    const password = line('password');
    if (!ssid) return '';
    if (security !== 'nopass' && !password) throw new ToolError('missing_password', 'Bitte das WLAN-Passwort eingeben.');
    const escape = (value) => value.replace(/[\\;,:"]/g, '\\$&');
    return `WIFI:T:${security};S:${escape(ssid)};P:${security === 'nopass' ? '' : escape(password)};H:${hidden};;`;
  },
};

const tooLong = () => new ToolError('content_too_long', 'Der Inhalt ist zu lang für einen gut scannbaren QR-Code.');

export const qrTools = [{
  name: 'qr_create',
  description: 'Creates a static QR code as SVG or PNG for a link, text, e-mail, phone number, WhatsApp chat or Wi-Fi access. The content is stored in the code itself; there is no redirect and no expiry.',
  inputSchema: object({
    type: string('Kind of content. Fields by type: url: url; text: text; email: address, subject, body; phone: number; whatsapp: number, message; wifi: ssid, security, password, hidden.', { enum: Object.keys(CONTENT) }),
    url: string('Web address; https:// is added if missing.'),
    text: string('Free text, up to 2,000 characters.'),
    address: string('E-mail address.'),
    subject: string('E-mail subject.'),
    body: string('E-mail text.'),
    number: string('Phone number. For whatsapp with country code, e.g. 49123456789.'),
    message: string('Prefilled WhatsApp message.'),
    ssid: string('Wi-Fi name.'),
    security: string('Wi-Fi encryption.', { enum: ['WPA', 'WEP', 'nopass'], default: 'WPA' }),
    password: string('Wi-Fi password.'),
    hidden: flag('Whether the Wi-Fi network is hidden.'),
    level,
    ...outputFields,
  }, ['type']),
  source: ['/qr-code', 'QR-Code Generator'],
  writes: true,
  async run(input, context) {
    const content = build(input.type, input);
    // Ein Modul ist hier zwei Einheiten breit, der Rand also vier Module.
    const code = await output({ bcid: 'qrcode', text: content, eclevel: input.level, paddingwidth: 8, paddingheight: 8 }, input, context, 'qr-code');
    return { ...code, content };
  },
}];
