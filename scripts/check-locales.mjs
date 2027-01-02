import { readFile } from 'node:fs/promises';

// UI copy lives only in the locale files. en-US.json is the reference:
// every locale must contain the same keys, placeholders and non-empty string values.
const localesDirectory = new URL('../src/locales/', import.meta.url);
const referenceLocale = 'en-US';
const locales = ['en-US', 'ru-RU', 'es-ES', 'de-DE', 'it-IT', 'pt-BR', 'pl-PL', 'zh-Hans-CN', 'hi-IN'];

function placeholders(value) {
  return [...String(value).matchAll(/\{[^}]+\}/g)]
    .map((match) => match[0])
    .sort()
    .join(',');
}

function flatten(value, prefix = '') {
  if (value === null || typeof value !== 'object') return { [prefix]: value };
  return Object.entries(value).flatMap(([key, child]) => {
    const next = prefix ? `${prefix}.${key}` : key;
    return child !== null && typeof child === 'object' && !Array.isArray(child)
      ? Object.entries(flatten(child, next)).map(([k, v]) => [k, v])
      : [[next, child]];
  });
}

async function snapshot(locale) {
  const raw = JSON.parse(await readFile(new URL(`${locale}.json`, localesDirectory), 'utf8'));
  return Object.fromEntries(flatten(raw));
}

const reference = await snapshot(referenceLocale);
const referenceKeys = Object.keys(reference).sort();

for (const locale of locales) {
  const data = await snapshot(locale);
  const keys = Object.keys(data).sort();
  const missing = referenceKeys.filter((key) => !(key in data));
  const extra = keys.filter((key) => !(key in reference));
  const empty = Object.entries(data)
    .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
    .map(([key]) => key);
  const placeholderMismatch = referenceKeys
    .filter((key) => key in data && placeholders(data[key]) !== placeholders(reference[key]))
    .map((key) => key);
  const problems = [
    missing.length ? `missing: ${missing.join(', ')}` : '',
    extra.length ? `extra: ${extra.join(', ')}` : '',
    empty.length ? `empty/non-string: ${empty.join(', ')}` : '',
    placeholderMismatch.length ? `placeholder mismatch: ${placeholderMismatch.join(', ')}` : '',
  ].filter(Boolean);
  if (problems.length > 0) {
    throw new Error(`${locale}: ${problems.join('; ')}`);
  }
}

console.log(`locales check passed: ${locales.length} locales, ${referenceKeys.length} messages.`);
