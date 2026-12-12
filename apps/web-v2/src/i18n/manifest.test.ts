/**
 * The language manifests in `packages/shared/languages/` must stay in step with the app:
 * one manifest per known language, every manifest mirroring the English message keys, and
 * each supported language's message file holding exactly the keys its manifest marks as
 * translated (`ok: true`).
 */
import { KNOWN_LANGUAGES } from '@dnd/shared';

import {
  KEY_DESCRIPTIONS,
  LANGUAGE_MANIFESTS,
  SUPPORTED_LOCALES,
  type LanguageManifest,
} from './manifests';

import { describe, expect, it } from 'vitest';

import { en, type Messages } from './translations/en';

import { es } from './translations/es';

import { fr } from './translations/fr';

import { it as itMessages } from './translations/it';
import { ja } from './translations/ja';
import { zh } from './translations/zh';

const manifestOf = (code: string) =>
  LANGUAGE_MANIFESTS.find((m) => m.code === code) as LanguageManifest;

const sorted = (values: string[]) => [...values].sort();

describe('LANGUAGE_MANIFESTS', () => {
  it('has one entry per known language, with unique codes', () => {
    const codes = LANGUAGE_MANIFESTS.map((m) => m.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(sorted(codes)).toEqual(sorted([...KNOWN_LANGUAGES]));
  });

  it('marks exactly the supported locales as supported', () => {
    const supported = LANGUAGE_MANIFESTS.filter((m) => m.supported).map((m) => m.code);
    expect(sorted(supported)).toEqual(sorted([...SUPPORTED_LOCALES]));
  });

  it('gives every manifest exactly the key set of the English message file', () => {
    const enKeys = sorted(Object.keys(en));
    for (const manifest of LANGUAGE_MANIFESTS) {
      expect(sorted(Object.keys(manifest.keys)), manifest.code).toEqual(enKeys);
    }
  });

  it.each([
    ['fr', fr],
    ['es', es],
    ['it', itMessages],
    ['zh', zh],
    ['ja', ja],
  ] as [string, Partial<Messages>][])(
    'message file %s holds exactly the keys its manifest marks as translated',
    (code, messages) => {
      const manifest = manifestOf(code);
      const okKeys = sorted(Object.keys(manifest.keys).filter((k) => manifest.keys[k].ok));
      expect(sorted(Object.keys(messages))).toEqual(okKeys);
    },
  );

  it.each(['es', 'it', 'zh', 'ja'])('is fully translated and machine-generated in %s', (code) => {
    const manifest = manifestOf(code);
    const values = Object.values(manifest.keys);
    expect(values.every((k) => k.ok), manifest.code).toBe(true);
    expect(values.every((k) => k.ai), manifest.code).toBe(true);
  });

  it('describes exactly the key set of the English message file in keys.json', () => {

    expect(sorted(Object.keys(KEY_DESCRIPTIONS))).toEqual(sorted(Object.keys(en)));

  });

  it('marks every key of a planned language as not translated', () => {
    const planned = LANGUAGE_MANIFESTS.filter((m) => m.planned);
    expect(planned.length).toBeGreaterThan(0);
    for (const manifest of planned) {
      expect(manifest.supported, manifest.code).toBe(false);
      expect(Object.values(manifest.keys).every((k) => !k.ok), manifest.code).toBe(true);
    }
  });
});
