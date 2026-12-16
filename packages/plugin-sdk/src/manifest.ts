/**
 * A plugin folder's `manifest.json`: who the plugin is, what it offers, what it needs, how the
 * server runs it, its rate limits and its cache policy.
 */
import { z } from 'zod';

/** The plugin system version this package describes. A manifest's `pluginApi` must match it. */
export const PLUGIN_API_VERSION = 1;

/** Entry kinds a manifest may declare. Which of them a server runs is its own business. */
export const ENTRY_KINDS = ['mjs', 'wasm', 'cli'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/**
 * The request types a manifest's `rateLimits` and `cachePolicy` name: `fetch` and `browse` (the
 * plugin's own requests through `ctx`), and `preview`, `download` and `cover` (the server fetching
 * what a plugin points to).
 */
export const REQUEST_TYPES = ['fetch', 'browse', 'preview', 'download', 'cover'] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

/**
 * The features a manifest's `features` usually lists, to describe the plugin to people. Not
 * enforced: what the app can ask of a plugin is decided by the functions its entry exports.
 */
export const KNOWN_FEATURES = [
  'albumCover',
  'trackCover',
  'preview',
  'metadata',
  'download',
  /** Tracks tell their length before they are played. */
  'duration',
  /** Tracks tell the size of the file a download saves before it is fetched. */
  'size',
  /** The source has named pages (`pages`), browsed with `listPage` and `searchPage`. */
  'pages',
] as const;

/** The sound details a manifest's `metadataFields` may name: what its tracks can fill. */
export const KNOWN_METADATA_FIELDS = [
  'license',
  'artists',
  'year',
  'album',
  'movie',
  'game',
  'tv',
  'description',
  'url',
] as const;

const rateLimitSchema = z.object({
  max: z.number().int().min(1),
  windowSeconds: z.number().positive(),
});

import { illustrationSchema, licenseKindSchema } from '@dnd/shared';

const localizedText = z.record(z.string(), z.string());

/**
 * One variable a plugin reads as `ctx.env`, declared so the Admin page can ask for it with a
 * label, a placeholder and whether it is required.
 */
export const envFieldSchema = z.object({
  /** The variable's name, e.g. `NAVIDROME_API_KEY`. */
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Z0-9_]+$/, 'Letters, digits and "_" only'),
  /** `text`, or `password` for a key: shown masked. */
  type: z.enum(['text', 'password']).default('text'),
  /** What the variable is for, per language. */
  description: localizedText,
  /** An example value shown in the empty field, per language. */
  placeholder: localizedText.optional(),
  /** Whether the plugin is not ready without it. */
  required: z.boolean(),
});
export type ManifestEnvField = z.infer<typeof envFieldSchema>;

/**
 * One page a source offers (feature `pages`): a named listing the app shows as a navigation
 * option. `id` is what the entry's `listPage`/`searchPage` receive back in their args.
 */
export const pageSchema = z.object({
  /** The page's id; unique in the manifest. */
  id: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, 'Letters, digits, "-" and "_" only'),
  /** The page's name, per language (`{ "en": "…", "fr": "…" }`); at least one language. */
  name: localizedText.refine((value) => Object.keys(value).length > 0, 'at least one language'),
  /** What the page holds, per language. */
  description: localizedText.optional(),
  /** What the page offers; the plugin's `features` when missing. */
  features: z.array(z.enum(KNOWN_FEATURES)).default([]),
  /** The sound details its tracks may fill; the plugin's `metadataFields` when missing. */
  metadataFields: z.array(z.string()).default([]),
  /** The page's picture, shown where the app lists the source's pages. */
  illustration: illustrationSchema.optional(),
});

export type ManifestPage = z.infer<typeof pageSchema>;

export const manifestSchema = z.object({
  /** The plugin's id; its folder name when missing. */
  id: z
    .string()
    // Both cases spelled out: a JSON Schema pattern carries no `i` flag.
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, 'Letters, digits, "-" and "_" only')
    .optional(),
  name: z.string().trim().min(1).max(100),
  version: z.string().trim().min(1).max(50),
  /** The plugin system version the plugin is written for. */
  pluginApi: z.number().int(),
  developer: z.string().trim().min(1).max(200),
  /** The site the plugin reads. */
  source: z.string().trim().max(500).optional(),
  /** A small image for the source, shown beside its name (a URL). */
  icon: z.string().trim().max(500).optional(),
  /** Where the plugin's code lives, for people who want to look or contribute. */
  repository: z
    .object({
      type: z.string().trim().min(1).max(50),
      url: z.string().trim().min(1).max(500),
    })
    .optional(),
  /** A short, generalist line about the source, per language: `{ "en": "…", "fr": "…" }`. */
  description: z.record(z.string(), z.string()).optional(),
  /**
   * A longer, practical guide for someone choosing a source, per language (Markdown): what they
   * will find, the quality to expect, how random it is, and any warning (loud sounds, …).
   */
  guide: z.record(z.string(), z.string()).optional(),
  /**
   * What the source is for, written for AI assistants, per language (`{ "en": "…", "fr": "…" }`):
   * which kinds of sounds it holds, when to reach for it.
   */
  agentDescription: z.record(z.string(), z.string()).optional(),
  /** How long things may be cached, in seconds, per request type (see REQUEST_TYPES). */
  cachePolicy: z.record(z.string(), z.number().int().min(0)).optional(),
  /** What the plugin offers (see KNOWN_FEATURES). */
  features: z.array(z.enum(KNOWN_FEATURES)).default([]),
  /** The sound details its tracks may fill (see KNOWN_METADATA_FIELDS). */
  metadataFields: z.array(z.string()).default([]),
  /**
   * The pages the source offers as navigation options (feature `pages`). Required and
   * non-empty exactly when `features` includes `"pages"`; ids must be unique. Checked by the
   * server when it reads the manifest, alongside the schema.
   */
  pages: z.array(pageSchema).optional(),
  /** The variables the plugin reads as `ctx.env`, declared for the Admin page. */
  envFields: z.array(envFieldSchema).default([]),
  /** The license kinds its tracks carry, among the app's accepted licenses. */
  trackLicenses: z.array(licenseKindSchema).optional(),
  /** What the server must provide: fetch, browse. */
  needs: z.array(z.string()).default([]),
  entry: z
    .object({
      kind: z.enum(ENTRY_KINDS),
      path: z.string().min(1).optional(),
    })
    .passthrough(),
  /** Per request type (see REQUEST_TYPES): at most `max` per `windowSeconds`. */
  rateLimits: z.record(z.string(), rateLimitSchema).default({}),
});

export type Manifest = z.infer<typeof manifestSchema>;

/**
 * The cross-field rules a JSON Schema cannot say on its own: `pages` is required and non-empty
 * exactly when `features` includes `"pages"`, and page ids are unique. The server checks these
 * when it reads a manifest, after the schema.
 */
export function manifestCrossFieldErrors(manifest: {
  features: string[];
  pages?: ManifestPage[];
}): string[] {
  const errors: string[] = [];
  const hasPages = manifest.features.includes('pages');
  if (hasPages && (!manifest.pages || manifest.pages.length === 0)) {
    errors.push('pages: required, with at least one page, when features includes "pages"');
  }
  if (!hasPages && manifest.pages && manifest.pages.length > 0) {
    errors.push('pages: only allowed when features includes "pages"');
  }
  const ids = new Set<string>();
  for (const page of manifest.pages ?? []) {
    if (ids.has(page.id)) errors.push(`pages: duplicate id "${page.id}"`);
    ids.add(page.id);
  }
  return errors;
}

/** The manifest as a JSON Schema, for editors to check and complete a `manifest.json`. */
export function manifestJsonSchema(): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Roleplay Tunes downloader plugin manifest',
    ...z.toJSONSchema(manifestSchema, { io: 'input' }),
  };
}
