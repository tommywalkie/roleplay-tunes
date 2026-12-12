/**
 * The translation manifests live with the app, not in `@dnd/shared`: the server only needs
 * the known language codes (which stay in shared), while everything about translation
 * progress is web-only content. The folder is meant to be read by humans:
 *
 * - `languages/<code>.json` — one manifest per known language: who it is (`code`, `name`),
 *   where its translation stands (`level`, `supported`, `planned`, `aiGenerated`), and
 *   `keys`, which mirrors the app's message keys one by one with
 *   `{ ok, ai, translatorNotes }`.
 * - `keys.json` — every message key with a plain description of what the string says.
 */
import enManifest from './languages/en.json' with { type: 'json' };
import esManifest from './languages/es.json' with { type: 'json' };
import frManifest from './languages/fr.json' with { type: 'json' };
import itManifest from './languages/it.json' with { type: 'json' };
import jaManifest from './languages/ja.json' with { type: 'json' };
import koManifest from './languages/ko.json' with { type: 'json' };
import ptManifest from './languages/pt.json' with { type: 'json' };
import ruManifest from './languages/ru.json' with { type: 'json' };
import zhManifest from './languages/zh.json' with { type: 'json' };
import keysFile from './keys.json' with { type: 'json' };

/** How far a language's translation goes. */
export const SUPPORT_LEVELS = ['not-supported', 'partial', 'complete'] as const;

export type SupportLevel = (typeof SUPPORT_LEVELS)[number];

/**
 * One message key's translation state in one language: `ok` when the language has its own
 * string for the key (otherwise the app shows the English one), `ai` when a machine produced
 * that string, and `translatorNotes` for whoever reviews or fixes it.
 */
export interface TranslationKeyStatus {
  ok: boolean;
  ai: boolean;
  translatorNotes: string;
}

/** One language's manifest, from `languages/<code>.json`. */
export interface LanguageManifest {
  code: string;
  name: string;
  level: SupportLevel;
  supported: boolean;
  planned: boolean;
  aiGenerated: boolean;
  keys: Record<string, TranslationKeyStatus>;
}

/** Throws when a manifest file does not hold what the app reads from it. */
function checkManifest(manifest: unknown, file: string): LanguageManifest {
  const m = manifest as LanguageManifest;
  if (
    typeof m?.code !== 'string' ||
    typeof m?.name !== 'string' ||
    !SUPPORT_LEVELS.includes(m?.level) ||
    typeof m?.supported !== 'boolean' ||
    typeof m?.planned !== 'boolean' ||
    typeof m?.aiGenerated !== 'boolean' ||
    typeof m?.keys !== 'object' ||
    m?.keys === null
  ) {
    throw new Error(`Invalid language manifest: ${file}`);
  }
  return m;
}

/** Every language manifest, in display order: supported languages first, planned ones after. */
export const LANGUAGE_MANIFESTS: LanguageManifest[] = [
  ['en', enManifest],
  ['fr', frManifest],
  ['es', esManifest],
  ['it', itManifest],
  ['zh', zhManifest],
  ['ja', jaManifest],
  ['pt', ptManifest],
  ['ru', ruManifest],
  ['ko', koManifest],
].map(([code, manifest]) => checkManifest(manifest, `${code}.json`));

/**
 * The languages the app itself speaks, taken from the manifests: the ones selectable in the
 * app's language pickers. English is the fallback for any string a language does not have.
 */
export const SUPPORTED_LOCALES = ['en', 'fr', 'es', 'it', 'zh', 'ja'] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

/** Every message key with its description, from `keys.json`. */
export const KEY_DESCRIPTIONS: Record<string, string> = keysFile.keys;
