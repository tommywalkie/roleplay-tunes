// Writes manifest.schema.json from the manifest schema: `pnpm --filter @dnd/plugin-sdk schema`.
// A test fails when the committed file is out of date. Formatted like the rest of the repo.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { manifestJsonSchema } from '../src/manifest.js';

const target = fileURLToPath(new URL('../manifest.schema.json', import.meta.url));
const options = (await resolveConfig(target)) ?? {};
writeFileSync(
  target,
  await format(JSON.stringify(manifestJsonSchema()), { ...options, filepath: target }),
);
console.log(`Wrote ${target}`);
