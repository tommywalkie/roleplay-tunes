import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { manifestJsonSchema, manifestSchema, PLUGIN_API_VERSION } from './manifest.js';

const minimal = {
  name: 'Example',
  version: '1.0.0',
  pluginApi: PLUGIN_API_VERSION,
  developer: 'Someone',
  entry: { kind: 'mjs', path: 'index.mjs' },
};

describe('manifest', () => {
  it('accepts a minimal manifest and fills the defaults', () => {
    const parsed = manifestSchema.parse(minimal);
    expect(parsed.features).toEqual([]);
    expect(parsed.metadataFields).toEqual([]);
    expect(parsed.needs).toEqual([]);
    expect(parsed.rateLimits).toEqual({});
  });

  it('accepts a manifest naming its JSON Schema', () => {
    const parsed = manifestSchema.safeParse({ $schema: './manifest.schema.json', ...minimal });
    expect(parsed.success).toBe(true);
  });

  it('refuses a manifest without a name or an entry kind it knows', () => {
    expect(manifestSchema.safeParse({ ...minimal, name: '' }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...minimal, entry: { kind: 'exe' } }).success).toBe(false);
  });

  it('keeps manifest.schema.json in step with the schema (pnpm --filter @dnd/plugin-sdk schema)', () => {
    const committed = JSON.parse(
      readFileSync(new URL('../manifest.schema.json', import.meta.url), 'utf8'),
    );
    expect(committed).toEqual(manifestJsonSchema());
  });
});
