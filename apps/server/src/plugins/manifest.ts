/**
 * Reads a plugin folder's `manifest.json` (its shape is `@dnd/plugin-sdk`'s) and checks what this
 * server can run. Reading one never throws: a folder that is not a usable plugin comes back with
 * the reason.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { manifestCrossFieldErrors, manifestSchema, PLUGIN_API_VERSION, type Manifest } from '@dnd/plugin-sdk';

export { manifestSchema, PLUGIN_API_VERSION, type Manifest };

/** The entry kinds this server runs. */
const RUNNABLE_KINDS = new Set<string>(['mjs']);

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

  for (const error of manifestCrossFieldErrors(manifest)) {
    return { ok: false, id, manifest, error: `manifest.json: ${error}` };
  }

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
