/**
 * A plugin folder's `manifest.json`: who the plugin is, what it offers, what it needs, how the
 * server runs it, and its rate limits. Reading one never throws: a folder that is not a usable
 * plugin comes back with the reason.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { z } from 'zod';

/** The plugin system version this server runs. */
export const PLUGIN_API_VERSION = 1;

/** Entry kinds the manifest may declare, and the ones this server runs. */
const ENTRY_KINDS = ['mjs', 'wasm', 'cli'] as const;
const RUNNABLE_KINDS = new Set<string>(['mjs']);

const rateLimitSchema = z.object({
  max: z.number().int().min(1),
  windowSeconds: z.number().positive(),
});

export const manifestSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i, 'Letters, digits, "-" and "_" only')
    .optional(),
  name: z.string().trim().min(1).max(100),
  version: z.string().trim().min(1).max(50),
  pluginApi: z.number().int(),
  developer: z.string().trim().min(1).max(200),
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
  /** How long a response of each request type (fetch, browse, …) may be cached, in seconds. */
  cachePolicy: z.record(z.string(), z.number().int().min(0)).optional(),
  /** What the plugin offers: latest, search, albums, albumCover, trackCover, preview, metadata, download... */
  features: z.array(z.string()).default([]),
  /** The sound details its tracks may fill: license, artists, year, album... */
  metadataFields: z.array(z.string()).default([]),
  /** What the server must provide: fetch, browse. */
  needs: z.array(z.string()).default([]),
  entry: z
    .object({
      kind: z.enum(ENTRY_KINDS),
      path: z.string().min(1).optional(),
    })
    .passthrough(),
  /** Per request type (fetch, browse, download, preview, cover): at most `max` per `windowSeconds`. */
  rateLimits: z.record(z.string(), rateLimitSchema).default({}),
});

export type Manifest = z.infer<typeof manifestSchema>;

export type ManifestResult =
  | { ok: true; id: string; manifest: Manifest; entryPath: string }
  | { ok: false; id: string; error: string; manifest?: Manifest };

/** Reads and checks one plugin folder. `folder` is its name, the fallback id. */
export function readPluginFolder(dir: string, folder: string): ManifestResult {
  const base = resolve(dir, folder);
  const file = join(base, 'manifest.json');
  if (!existsSync(file)) return { ok: false, id: folder, error: 'manifest.json is missing' };

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return { ok: false, id: folder, error: `manifest.json is not valid JSON (${(error as Error).message})` };
  }

  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      id: folder,
      error: `manifest.json: ${issue.path.join('.') || 'root'}: ${issue.message}`,
    };
  }
  const manifest = parsed.data;
  const id = manifest.id ?? folder;

  if (manifest.pluginApi !== PLUGIN_API_VERSION) {
    return {
      ok: false,
      id,
      manifest,
      error: `plugin system version ${manifest.pluginApi} is not supported (this server runs ${PLUGIN_API_VERSION})`,
    };
  }
  if (!RUNNABLE_KINDS.has(manifest.entry.kind)) {
    return { ok: false, id, manifest, error: `entry kind "${manifest.entry.kind}" is not supported yet` };
  }
  if (!manifest.entry.path) return { ok: false, id, manifest, error: 'entry.path is missing' };

  const entryPath = resolve(base, manifest.entry.path);
  const inside = relative(base, entryPath);
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
    return { ok: false, id, manifest, error: 'entry.path must point inside the plugin folder' };
  }
  if (!existsSync(entryPath)) {
    return { ok: false, id, manifest, error: `entry file ${manifest.entry.path} is missing` };
  }
  return { ok: true, id, manifest, entryPath };
}
