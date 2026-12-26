// Bausteine für die Schemas der Werkzeuge und die Prüfung der Eingaben.
import { ToolError } from './errors.mjs';

export const object = (properties, required) => ({ type: 'object', properties, required });
export const string = (description, more = {}) => ({ type: 'string', description, ...more });
export const flag = (description, value = false) => ({ type: 'boolean', default: value, description });
export const integer = (description, minimum, maximum, value) => ({ type: 'integer', minimum, maximum, default: value, description });
export const choice = (description, values, value) => ({ type: 'integer', enum: values, ...(value !== undefined && { default: value }), description });
export const OUTPUT_DIR = string('Folder for the new file, inside a released folder. Default: the first released folder.');
export const SOURCE = object({ name: { type: 'string' }, url: { type: 'string' } }, ['name', 'url']);

/** Eigene Meldung bei falschem Typ. Als Symbol erscheint sie nicht im Schema für den Agenten. */
export const TYPE_ERROR = Symbol('typeError');

const TYPES = {
  string: [(v) => typeof v === 'string', 'eine Zeichenkette'],
  boolean: [(v) => typeof v === 'boolean', 'true oder false'],
  integer: [Number.isInteger, 'eine ganze Zahl'],
  number: [Number.isFinite, 'eine Zahl'],
};

/** Prüft die Eingaben mit deutschen Meldungen und ergänzt Standardwerte. */
export function checkInput({ properties, required }, input) {
  const result = Object.fromEntries(Object.entries(properties).filter(([, p]) => 'default' in p).map(([name, p]) => [name, p.default]));
  for (const [name, value] of Object.entries(input ?? {})) {
    if (!Object.hasOwn(properties, name)) throw new ToolError('unknown_field', `Unbekanntes Feld. Erlaubt sind: ${Object.keys(properties).join(', ')}.`);
    const { type, enum: values, minimum, maximum, [TYPE_ERROR]: typeError } = properties[name];
    const [valid, label] = TYPES[type];
    if (!valid(value)) throw new ToolError('invalid_type', typeError ?? `Das Feld ${name} muss ${label} sein.`);
    if (values && !values.includes(value)) throw new ToolError('invalid_value', `Das Feld ${name} muss einen dieser Werte haben: ${values.join(', ')}.`);
    if (value < minimum || value > maximum) throw new ToolError('invalid_value', `Das Feld ${name} muss zwischen ${minimum} und ${maximum} liegen.`);
    result[name] = value;
  }
  for (const name of required) if (!Object.hasOwn(result, name)) throw new ToolError('missing_field', `Das Feld ${name} fehlt.`);
  return result;
}
