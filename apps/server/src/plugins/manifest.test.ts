import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { config } from '../config.js';
import { manifest, writePlugin } from '../test/plugins.js';
import { readPluginFolder } from './manifest.js';

let dir: string;
beforeEach(() => {
  dir = join(config.dataDir, `manifests-${randomUUID()}`);
  mkdirSync(dir, { recursive: true });
});

/** The reason a folder was refused; fails the test when it was accepted. */
function refusal(folder: string) {
  const result = readPluginFolder(dir, folder);
  if (result.ok) throw new Error(`${folder} was accepted`);
  return result;
}

describe('readPluginFolder', () => {
  it('refuses a folder without manifest.json, under the folder name', () => {
    writePlugin(dir, 'bare', { manifest: null });
    expect(refusal('bare')).toEqual({ ok: false, id: 'bare', error: 'manifest.json is missing' });
  });

  it('refuses a manifest that is not valid JSON', () => {
    writePlugin(dir, 'broken', { manifest: '{ "name": "x", ' });
    const result = refusal('broken');
    expect(result.id).toBe('broken');
    expect(result.error).toMatch(/^manifest\.json is not valid JSON/);
  });

  it('names the field a schema error is about', () => {
    const noName = manifest();
    delete noName.name;
    writePlugin(dir, 'nameless', { manifest: noName });
    const result = refusal('nameless');
    expect(result.error).toMatch(/^manifest\.json: name: /);

    writePlugin(dir, 'bad-limit', { manifest: manifest({ rateLimits: { fetch: { max: 0, windowSeconds: 1 } } }) });
    expect(refusal('bad-limit').error).toMatch(/^manifest\.json: rateLimits\.fetch\.max: /);

    writePlugin(dir, 'bad-id', { manifest: manifest({ id: 'has spaces!' }) });
    expect(refusal('bad-id').error).toMatch(/^manifest\.json: id: /);
  });

  it('refuses another plugin system version, with the reason', () => {
    writePlugin(dir, 'future', { manifest: manifest({ pluginApi: 2 }) });
    const result = refusal('future');
    expect(result.error).toBe('plugin system version 2 is not supported (this server runs 1)');
    expect(result.manifest?.name).toBe('Fixture');
  });

  it.each(['wasm', 'cli'])('lists entry kind %s as not supported yet', (kind) => {
    writePlugin(dir, kind, { manifest: manifest({ entry: { kind, path: 'index.mjs' } }) });
    expect(refusal(kind).error).toBe(`entry kind "${kind}" is not supported yet`);
  });

  it('refuses an unknown entry kind as a schema error', () => {
    writePlugin(dir, 'python', { manifest: manifest({ entry: { kind: 'py', path: 'index.mjs' } }) });
    expect(refusal('python').error).toMatch(/^manifest\.json: entry\.kind: /);
  });

  it('refuses a missing entry.path', () => {
    writePlugin(dir, 'no-path', { manifest: manifest({ entry: { kind: 'mjs' } }) });
    expect(refusal('no-path').error).toBe('entry.path is missing');
  });

  it.each(['../x.mjs', '../other/index.mjs', 'sub/../../x.mjs', '.'])('refuses an entry.path outside the folder (%s)', (path) => {
    writePlugin(dir, 'escape', { manifest: manifest({ entry: { kind: 'mjs', path } }) });
    // The file exists outside: the refusal is about where it is, not whether it exists.
    writeFileSync(join(dir, 'x.mjs'), 'export default { a() {} };');
    expect(refusal('escape').error).toBe('entry.path must point inside the plugin folder');
  });

  it('refuses an absolute entry.path', () => {
    const outside = join(dir, 'outside.mjs');
    writeFileSync(outside, 'export default { a() {} };');
    writePlugin(dir, 'absolute', { manifest: manifest({ entry: { kind: 'mjs', path: outside } }) });
    expect(refusal('absolute').error).toBe('entry.path must point inside the plugin folder');
  });

  it('refuses an entry file that is missing', () => {
    writePlugin(dir, 'no-entry', { code: null });
    expect(refusal('no-entry').error).toBe('entry file index.mjs is missing');
  });

  it('accepts a valid folder, its id falling back to the folder name', () => {
    const base = writePlugin(dir, 'my-plugin');
    const result = readPluginFolder(dir, 'my-plugin');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.id).toBe('my-plugin');
    expect(result.entryPath).toBe(join(base, 'index.mjs'));
  });

  it('accepts an entry in a sub-folder', () => {
    const base = writePlugin(dir, 'nested', {
      manifest: manifest({ entry: { kind: 'mjs', path: 'dist/main.mjs' } }),
      code: null,
    });
    mkdirSync(join(base, 'dist'));
    writeFileSync(join(base, 'dist', 'main.mjs'), 'export default { a() {} };');
    const result = readPluginFolder(dir, 'nested');
    expect(result.ok && result.entryPath).toBe(join(base, 'dist', 'main.mjs'));
  });

  it('takes the manifest id over the folder name', () => {
    writePlugin(dir, 'folder-name', { manifest: manifest({ id: 'internet-archive' }) });
    const result = readPluginFolder(dir, 'folder-name');
    expect(result.ok).toBe(true);
    expect(result.id).toBe('internet-archive');
  });

  it('defaults features, metadataFields, needs and rateLimits to empty', () => {
    writePlugin(dir, 'minimal');
    const result = readPluginFolder(dir, 'minimal');
    if (!result.ok) throw new Error(result.error);
    expect(result.manifest.features).toEqual([]);
    expect(result.manifest.metadataFields).toEqual([]);
    expect(result.manifest.needs).toEqual([]);
    expect(result.manifest.rateLimits).toEqual({});
    expect(result.manifest.source).toBeUndefined();
  });

  it('keeps the declared features, needs and rate limits', () => {
    writePlugin(dir, 'full', {
      manifest: manifest({
        source: 'https://example.com',
        features: ['latest', 'download'],
        metadataFields: ['license'],
        needs: ['fetch'],
        rateLimits: { fetch: { max: 30, windowSeconds: 60 } },
      }),
    });
    const result = readPluginFolder(dir, 'full');
    if (!result.ok) throw new Error(result.error);
    expect(result.manifest).toMatchObject({
      source: 'https://example.com',
      features: ['latest', 'download'],
      metadataFields: ['license'],
      needs: ['fetch'],
      rateLimits: { fetch: { max: 30, windowSeconds: 60 } },
    });
  });
});
