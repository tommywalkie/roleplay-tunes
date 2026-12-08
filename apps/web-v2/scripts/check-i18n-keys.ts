/**
 * Checks that every supported language's message file and the keys registry
 * (`src/i18n/manifests/keys.json`) hold exactly the same message keys.
 * Run with `pnpm --filter @dnd/web-v2 check:keys` (also a CI step).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const translationsDir = join(root, 'src/i18n/translations');
const keysFile = join(root, 'src/i18n/manifests/keys.json');

/** Every `  'key':` or `  "key":` entry of a message file. */
function keysOf(file: string): Set<string> {
  const text = readFileSync(file, 'utf8');
  const re = /^ {2}['"]((?:[^'"\\]|\\.)+)['"]:/gm;
  const keys = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) keys.add(m[1]);
  return keys;
}

const registry = new Set<string>(Object.keys(JSON.parse(readFileSync(keysFile, 'utf8')).keys));

const files = readdirSync(translationsDir).filter((f) => f.endsWith('.ts'));
if (files.length === 0) {
  console.error(`No message files found in ${translationsDir}`);
  process.exit(1);
}

let failed = false;
const report = (name: string, keys: Set<string>): void => {
  const missing = [...registry].filter((k) => !keys.has(k));
  const extra = [...keys].filter((k) => !registry.has(k));
  if (missing.length === 0 && extra.length === 0) {
    console.log(`${name}: ${keys.size} keys, in sync with keys.json (${registry.size})`);
  } else {
    failed = true;
    console.error(`${name}: ${keys.size} keys, keys.json has ${registry.size}`);
    if (missing.length) console.error(`  missing from ${name}: ${missing.join(', ')}`);
    if (extra.length) console.error(`  not in keys.json: ${extra.join(', ')}`);
  }
};

console.log(`manifests/keys.json: ${registry.size} keys`);
for (const file of files) report(`translations/${file}`, keysOf(join(translationsDir, file)));

if (failed) {
  console.error('Message files and keys.json must list exactly the same keys.');
  process.exit(1);
}
