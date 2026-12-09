import { readFileSync, writeFileSync } from 'node:fs';

const dictionary = new URL('./translations.json', import.meta.url);
const page = new URL('./index.html', import.meta.url);
const data = JSON.parse(readFileSync(dictionary, 'utf8'));
const serialized = JSON.stringify(data).replaceAll('<', '\\u003c');
const html = readFileSync(page, 'utf8');
const pattern = /(<script id="translations-data" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!pattern.test(html)) throw new Error('Missing translations-data in index.html.');
const updated = html.replace(pattern, (_, open, close) => open + serialized + close);
if (process.argv.includes('--check')) {
  if (html !== updated) throw new Error('Run node sync-translations.mjs to refresh index.html.');
} else {
  writeFileSync(page, updated);
}
