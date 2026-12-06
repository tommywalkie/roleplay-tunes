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

  it('accepts a valid pages array, filling each page defaults', () => {
    const parsed = manifestSchema.parse({
      ...minimal,
      features: ['pages'],
      pages: [
        {
          id: 'field-recordings',
          name: { en: 'Field recordings', fr: 'Enregistrements' },
          description: { en: 'Clips' },
        },
        { id: 'studio', name: { en: 'Studio' } },
      ],
    });
    expect(parsed.pages).toEqual([
      {
        id: 'field-recordings',
        name: { en: 'Field recordings', fr: 'Enregistrements' },
        description: { en: 'Clips' },
        features: [],
        metadataFields: [],
      },
      { id: 'studio', name: { en: 'Studio' }, features: [], metadataFields: [] },
    ]);
  });

  it('refuses a page with an empty name record or a bad id', () => {
    const withPages = (pages: unknown) => ({ ...minimal, features: ['pages'], pages });
    expect(manifestSchema.safeParse(withPages([{ id: 'field', name: {} }])).success).toBe(false);
    expect(manifestSchema.safeParse(withPages([{ id: 'has spaces!', name: { en: 'Field' } }])).success).toBe(false);
    expect(manifestSchema.safeParse(withPages([{ id: '-leading-dash', name: { en: 'Field' } }])).success).toBe(false);
    expect(manifestSchema.safeParse(withPages([{ name: { en: 'No id' } }])).success).toBe(false);
  });

  it('accepts a page with a valid illustration, of each variant, and keeps it', () => {
    const icon = { type: 'icon', iconId: 'lucide:music', svg: '<svg>…</svg>' } as const;
    const image = { type: 'image', url: 'https://cdn.example/page.png' } as const;
    const parsed = manifestSchema.parse({
      ...minimal,
      features: ['pages'],
      pages: [
        { id: 'field', name: { en: 'Field' }, illustration: icon },
        { id: 'studio', name: { en: 'Studio' }, illustration: image },
        { id: 'plain', name: { en: 'Plain' }, illustration: { type: 'none' } },
      ],
    });
    expect(parsed.pages?.map((page) => page.illustration)).toEqual([icon, image, { type: 'none' }]);
  });

  it('refuses a malformed page illustration, with the issue path under pages.<i>.illustration.<field>', () => {
    // The bad illustration sits on page `index` of two.
    const withPage = (illustration: unknown, index = 0) => ({
      ...minimal,
      features: ['pages'],
      pages: [0, 1].map((i) => ({
        id: `page-${i}`,
        name: { en: `Page ${i}` },
        ...(i === index ? { illustration } : {}),
      })),
    });
    const issuePaths = (illustration: unknown, index = 0) => {
      const result = manifestSchema.safeParse(withPage(illustration, index));
      expect(result.success).toBe(false);
      return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
    };
    // A bad iconId: unknown set, or no "set:slug" shape.
    expect(issuePaths({ type: 'icon', iconId: 'nope:music', svg: '<svg/>' })).toContain(
      'pages.0.illustration.iconId',
    );
    expect(issuePaths({ type: 'icon', iconId: 'lucide', svg: '<svg/>' })).toContain('pages.0.illustration.iconId');
    // An icon without its svg.
    expect(issuePaths({ type: 'icon', iconId: 'lucide:music' })).toContain('pages.0.illustration.svg');
    // An image without its url.
    expect(issuePaths({ type: 'image' })).toContain('pages.0.illustration.url');
    // An unknown illustration type, on the second page: the index names the page.
    expect(issuePaths({ type: 'sticker' }, 1)).toContain('pages.1.illustration.type');
  });

  it('accepts envFields and trackLicenses, filling the field type default', () => {
    const parsed = manifestSchema.parse({
      ...minimal,
      envFields: [
        {
          name: 'API_KEY',
          type: 'password',
          description: { en: 'The source key' },
          placeholder: { en: 'k-…' },
          required: true,
        },
        { name: 'REGION', description: { en: 'The region to read' }, required: false },
      ],
      trackLicenses: ['CC0 1.0', 'CC BY 4.0'],
    });
    expect(parsed.envFields).toEqual([
      {
        name: 'API_KEY',
        type: 'password',
        description: { en: 'The source key' },
        placeholder: { en: 'k-…' },
        required: true,
      },
      { name: 'REGION', type: 'text', description: { en: 'The region to read' }, required: false },
    ]);
    expect(parsed.trackLicenses).toEqual(['CC0 1.0', 'CC BY 4.0']);
  });

  it('refuses a bad env field name, a field without a description, or a license outside the app’s kinds', () => {
    expect(
      manifestSchema.safeParse({
        ...minimal,
        envFields: [{ name: 'has-dash', description: { en: 'Nope' }, required: true }],
      }).success,
    ).toBe(false);
    // The description is required.
    expect(manifestSchema.safeParse({ ...minimal, envFields: [{ name: 'OK', required: true }] }).success).toBe(false);
    // A license the app does not accept.
    expect(manifestSchema.safeParse({ ...minimal, trackLicenses: ['GPL-3.0'] }).success).toBe(false);
  });

  it('keeps manifest.schema.json in step with the schema (pnpm --filter @dnd/plugin-sdk schema)', () => {
    const committed = JSON.parse(
      readFileSync(new URL('../manifest.schema.json', import.meta.url), 'utf8'),
    );
    expect(committed).toEqual(manifestJsonSchema());
  });
});
