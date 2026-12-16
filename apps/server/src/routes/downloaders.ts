/**
 * Downloaders: browse, preview and download tracks through the server's plugins, and let an
 * administrator see the plugin folders, set their variables and reload them.
 *
 * The plugin host below knows no provider; this file only names the functions the app calls
 * (listPage, searchPage, getAlbum, getTrack, preview, download, cover), tidies what they
 * answer, and turns a download into an upload of the caller's.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ENTRY_TEXT_FIELDS } from '@dnd/plugin-sdk';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  DESCRIPTION_MAX,
  downloadTrackSchema,
  LICENSE_MAX,
  setPluginEnvSchema,
  SOUND_META_MAX,
  type AdminPlugin,
  type Downloader,
  type DownloaderItem,
  type DownloaderPage,
} from '@dnd/shared';
import { requireAdmin, requireUser } from '../auth.js';
import { AppError, notFound, parse } from '../errors.js';
import {
  allPlugins,
  anyPlugin,
  loadedPlugin,
  loadPlugins,
  pluginEnabled,
  pluginEnv,
  setPluginEnabled,
  setPluginEnv,
  type Plugin,
} from '../plugins/host.js';
import {
  forgetLocalFile,
  localAlbum,
  localDownloaders,
  localListPage,
  localPage,
  localSearchPage,
  localSource,
  localTrackOf,
  toLocalTrack,
} from '../local.js';
import { effectiveLimits } from '../settings.js';
import { receiveUpload, removeFile, storeImage } from '../storage.js';
import { createLinkedSound, createSoundFromTemp, soundResponse, SOUND_DETAIL_KEYS } from './sounds.js';

// What plugins answer, tidied: unknown fields dropped, wrong types ignored, nothing thrown.

const text = (value: unknown, max = 2000): string | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
};
const number = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

const ITEM_TEXT_KEYS = ENTRY_TEXT_FIELDS;

/** One entry, or null when it has no id or title. `kind` defaults to a track. */
export function toItem(value: unknown, fallbackCover?: string): DownloaderItem | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  const id = text(o.id);
  const title = text(o.title, 500);
  if (!id || !title) return null;
  const item: DownloaderItem = { id, kind: o.kind === 'album' ? 'album' : 'track', title };
  for (const key of ITEM_TEXT_KEYS) {
    const v = text(o[key]);
    if (v !== undefined) item[key] = v;
  }
  const durationSec = number(o.durationSec);
  if (durationSec !== undefined) item.durationSec = durationSec;
  const sizeBytes = number(o.sizeBytes);
  if (sizeBytes !== undefined) item.sizeBytes = Math.floor(sizeBytes);
  const trackCount = number(o.trackCount);
  if (trackCount !== undefined) item.trackCount = Math.floor(trackCount);
  if (!item.coverUrl && fallbackCover) item.coverUrl = fallbackCover;
  return item;
}

/** A page of entries; a bare array is a page with no next one. */
function toPage(value: unknown, fallbackCover?: string): DownloaderPage {
  const o = value as { items?: unknown; nextCursor?: unknown } | unknown[] | null;
  const list = Array.isArray(o) ? o : Array.isArray(o?.items) ? o.items : [];
  const items = list
    .map((entry) => toItem(entry, fallbackCover))
    .filter((entry): entry is DownloaderItem => entry !== null);
  const nextCursor = Array.isArray(o) ? undefined : text(o?.nextCursor);
  return nextCursor ? { items, nextCursor } : { items };
}

/** The sound details a track fills, cut to the same limits as a manual edit. */
function detailsOf(track: DownloaderItem | null) {
  if (!track) return {};
  const limits: Record<(typeof SOUND_DETAIL_KEYS)[number], number> = {
    description: DESCRIPTION_MAX,
    license: LICENSE_MAX,
    artists: SOUND_META_MAX,
    year: SOUND_META_MAX,
    movie: SOUND_META_MAX,
    game: SOUND_META_MAX,
    tv: SOUND_META_MAX,
    album: SOUND_META_MAX,
    url: SOUND_META_MAX,
  };
  const details: Partial<Record<(typeof SOUND_DETAIL_KEYS)[number], string>> = {};
  for (const key of SOUND_DETAIL_KEYS) {
    const value = track[key];
    if (!value) continue;
    if (key === 'url') {
      if (/^https?:\/\//i.test(value) && value.length <= limits.url) details.url = value;
      continue;
    }
    details[key] = value.slice(0, limits[key]).trim();
  }
  return details;
}

/** A sound name: no control characters, at most 100 characters. */
function soundName(...candidates: (string | undefined)[]): string {
  for (const candidate of candidates) {
    const name = candidate?.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100).trim();
    if (name) return name;
  }
  return 'Sound';
}

/** A file name without its extension. */
const baseName = (filename?: string) => filename?.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/_+/g, ' ');

// Response schemas, for the API documentation.

const itemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    kind: { type: 'string', enum: ['album', 'track'] },
    title: { type: 'string' },
    albumId: { type: 'string' },
    album: { type: 'string' },
    artists: { type: 'string' },
    year: { type: 'string' },
    description: { type: 'string' },
    license: { type: 'string' },
    url: { type: 'string' },
    movie: { type: 'string' },
    game: { type: 'string' },
    tv: { type: 'string' },
    durationSec: { type: 'number' },
    sizeBytes: { type: 'integer' },
    trackCount: { type: 'integer' },
    coverUrl: { type: 'string' },
  },
} as const;

const pageSchema = {
  type: 'object',
  properties: {
    items: { type: 'array', items: itemSchema },
    nextCursor: { type: 'string' },
  },
} as const;

const envFieldSchemaJson = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    type: { type: 'string', enum: ['text', 'password'] },
    description: { type: 'object', additionalProperties: { type: 'string' } },
    placeholder: { type: 'object', additionalProperties: { type: 'string' } },
    required: { type: 'boolean' },
  },
} as const;

const pageInfoSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'object', additionalProperties: { type: 'string' } },
    description: { type: 'object', additionalProperties: { type: 'string' } },
    features: { type: 'array', items: { type: 'string' } },
    metadataFields: { type: 'array', items: { type: 'string' } },
    illustration: {
      oneOf: [
        { type: 'object', properties: { type: { const: 'none' } }, required: ['type'] },
        {
          type: 'object',
          properties: { type: { const: 'icon' }, iconId: { type: 'string' }, svg: { type: 'string' } },
          required: ['type', 'iconId', 'svg'],
        },
        {
          type: 'object',
          properties: { type: { const: 'image' }, url: { type: 'string' } },
          required: ['type', 'url'],
        },
      ],
    },
  },
} as const;

const downloaderSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    version: { type: 'string' },
    developer: { type: 'string' },
    source: { type: 'string', nullable: true },
    icon: { type: 'string', nullable: true },
    repository: {
      type: 'object',
      nullable: true,
      properties: { type: { type: 'string' }, url: { type: 'string' } },
    },
    description: { type: 'object', additionalProperties: { type: 'string' } },
    guide: { type: 'object', additionalProperties: { type: 'string' } },
    agentDescription: { type: 'object', additionalProperties: { type: 'string' } },
    cachePolicy: { type: 'object', additionalProperties: { type: 'number' } },
    features: { type: 'array', items: { type: 'string' } },
    functions: { type: 'array', items: { type: 'string' } },
    pages: { type: 'array', items: pageInfoSchema },
    trackLicenses: { type: 'array', items: { type: 'string' } },
    kind: { type: 'string', enum: ['plugin', 'local'] },
    illustration: { type: 'object', additionalProperties: true },
  },
} as const;

const adminPluginSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    folder: { type: 'string' },
    status: { type: 'string', enum: ['loaded', 'failed'] },
    error: { type: 'string', nullable: true },
    name: { type: 'string', nullable: true },
    version: { type: 'string', nullable: true },
    developer: { type: 'string', nullable: true },
    source: { type: 'string', nullable: true },
    icon: { type: 'string', nullable: true },
    repository: {
      type: 'object',
      nullable: true,
      properties: { type: { type: 'string' }, url: { type: 'string' } },
    },
    description: { type: 'object', additionalProperties: { type: 'string' } },
    guide: { type: 'object', additionalProperties: { type: 'string' } },
    agentDescription: { type: 'object', additionalProperties: { type: 'string' } },
    cachePolicy: { type: 'object', additionalProperties: { type: 'number' } },
    features: { type: 'array', items: { type: 'string' } },
    needs: { type: 'array', items: { type: 'string' } },
    functions: { type: 'array', items: { type: 'string' } },
    pages: { type: 'array', items: pageInfoSchema },
    trackLicenses: { type: 'array', items: { type: 'string' } },
    envFields: { type: 'array', items: envFieldSchemaJson },
    enabled: { type: 'boolean' },
    ready: { type: 'boolean' },
    env: { type: 'object', additionalProperties: { type: 'string' } },
  },
} as const;

const idParam = { id: { type: 'string', description: 'Plugin id' } };
const cursorQuery = { cursor: { type: 'string', description: 'Opaque cursor of the next page' } };

const pageQuery = z.object({ cursor: z.string().max(2000).optional() });
const searchQuery = z.object({
  q: z.string().trim().min(1).max(200),
  cursor: z.string().max(2000).optional(),
});
const coverQuery = z.object({ url: z.string().min(1).max(2000) });

function toDownloader(p: Plugin): Downloader {
  const m = p.manifest!;
  return {
    id: p.id,
    name: m.name,
    version: m.version,
    developer: m.developer,
    source: m.source ?? null,
    icon: m.icon ?? null,
    repository: m.repository ?? null,
    description: m.description ?? {},
    guide: m.guide ?? {},
    agentDescription: m.agentDescription,
    cachePolicy: m.cachePolicy ?? {},
    features: m.features,
    functions: p.functions,
    pages: m.pages ?? [],
    trackLicenses: m.trackLicenses ?? [],
  };
}

function toAdminPlugin(p: Plugin): AdminPlugin {
  const m = p.manifest;
  return {
    id: p.id,
    folder: p.folder,
    status: p.status,
    error: p.error,
    name: m?.name ?? null,
    version: m?.version ?? null,
    developer: m?.developer ?? null,
    source: m?.source ?? null,
    icon: m?.icon ?? null,
    repository: m?.repository ?? null,
    description: m?.description ?? {},
    guide: m?.guide ?? {},
    agentDescription: m?.agentDescription,
    cachePolicy: m?.cachePolicy ?? {},
    features: m?.features ?? [],
    needs: m?.needs ?? [],
    functions: p.status === 'loaded' ? p.functions : [],
    pages: m?.pages ?? [],
    trackLicenses: m?.trackLicenses ?? [],
    envFields: m?.envFields ?? [],
    enabled: pluginEnabled(p.id),
    ready: readyOf(m, pluginEnv(p.id)),
    env: pluginEnv(p.id),
  };
}

/** A plugin is ready when every variable it declares required is set; always when it declares none. */
function readyOf(m: { envFields?: { name: string; required: boolean }[] } | undefined, env: Record<string, string>): boolean {
  return (m?.envFields ?? []).every((field) => !field.required || Boolean(env[field.name]?.trim()));
}

export function downloadersRoutes(app: FastifyInstance) {
  /** A plugin that loaded, is enabled and exports `fn`, or 404. */
  const pluginWith = (id: string, fn: string): Plugin => {
    const found = loadedPlugin(id);
    if (!found || !pluginEnabled(id)) throw notFound('Downloader');
    if (!found.functions.includes(fn)) throw notFound('Function');
    return found;
  };

  /** Runs plugin work; anything but a deliberate refusal becomes `provider_error`. */
  async function viaPlugin<T>(p: Plugin, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AppError) throw error;
      app.log.warn({ err: error, plugin: p.id }, 'Downloader plugin call failed');
      throw new AppError(502, 'provider_error', error instanceof Error ? error.message : 'The plugin failed');
    }
  }

  const params = (request: { params: unknown }) =>
    parse(
      z.object({
        id: z.string(),
        albumId: z.string().optional(),
        trackId: z.string().optional(),
        page: z.string().optional(),
      }),
      request.params,
    );

  /** A plugin's manifest page, or 404 when the plugin declares no such page. */
  const pluginPageOf = (p: Plugin, page: string) => {
    const declared = p.manifest?.pages?.find((entry) => entry.id === page);
    if (!declared) throw notFound('Page');
    return declared;
  };

  app.get(
    '/api/downloaders',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'List downloaders',
        description: 'The downloader plugins this server loaded, what they offer and the functions they export.',
        response: {
          200: { type: 'object', properties: { downloaders: { type: 'array', items: downloaderSchema } } },
        },
      },
    },
    async (request) => {
      await requireUser(request);
      return {
        downloaders: [
          ...allPlugins()
            .filter((p) => p.status === 'loaded' && pluginEnabled(p.id))
            .map(toDownloader),
          // The server's own folders, after the plugins.
          ...localDownloaders(),
        ],
      };
    },
  );

  app.get(
    '/api/downloaders/:id/pages/:page',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'List one page of a source',
        description:
          'What one page of the source lists (its `pages` entry `page`), through the plugin\'s `listPage`.',
        params: {
          type: 'object',
          required: ['id', 'page'],
          properties: { ...idParam, page: { type: 'string', description: 'A page id of the manifest' } },
        },
        querystring: { type: 'object', properties: cursorQuery },
        response: { 200: pageSchema },
      },
    },
    async (request) => {
      await requireUser(request);
      const { id, page } = params(request);
      const { cursor } = parse(pageQuery, request.query);
      if (localSource(id)) {
        if (!localPage(page!)) throw notFound('Page');
        return localListPage(id, page!, cursor);
      }
      const p = pluginWith(id, 'listPage');
      pluginPageOf(p, page!);
      return toPage(await viaPlugin(p, () => p.call('listPage', { page: page!, cursor })));
    },
  );

  app.get(
    '/api/downloaders/:id/pages/:page/search',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'Search one page of a source',
        description:
          'Searches within one page of the source (its `pages` entry `page`), through the plugin\'s `searchPage`.',
        params: {
          type: 'object',
          required: ['id', 'page'],
          properties: { ...idParam, page: { type: 'string', description: 'A page id of the manifest' } },
        },
        querystring: {
          type: 'object',
          required: ['q'],
          properties: { q: { type: 'string' }, ...cursorQuery },
        },
        response: { 200: pageSchema },
      },
    },
    async (request) => {
      await requireUser(request);
      const { id, page } = params(request);
      const { q, cursor } = parse(searchQuery, request.query);
      if (localSource(id)) {
        if (!localPage(page!)) throw notFound('Page');
        return localSearchPage(id, page!, q, cursor);
      }
      const p = pluginWith(id, 'searchPage');
      pluginPageOf(p, page!);
      return toPage(await viaPlugin(p, () => p.call('searchPage', { page: page!, query: q, cursor })));
    },
  );

  app.get(
    '/api/downloaders/:id/albums/:albumId',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'Open an album',
        description: 'One album and a page of its tracks. A track without a cover takes the album’s.',
        params: {
          type: 'object',
          required: ['id', 'albumId'],
          properties: { ...idParam, albumId: { type: 'string' } },
        },
        querystring: { type: 'object', properties: cursorQuery },
        response: {
          200: { type: 'object', properties: { album: itemSchema, tracks: pageSchema } },
        },
      },
    },
    async (request) => {
      await requireUser(request);
      const { id, albumId } = params(request);
      const { cursor } = parse(pageQuery, request.query);
      if (localSource(id)) {
        const found = localAlbum(id, albumId!, cursor);
        if (!found) throw notFound('Album');
        return found;
      }
      const p = pluginWith(id, 'getAlbum');
      const answer = (await viaPlugin(p, () => p.call('getAlbum', { albumId, cursor }))) as {
        album?: unknown;
        tracks?: unknown;
      } | null;
      const album = toItem({ id: albumId, title: albumId, ...(answer?.album as object) });
      if (!album) throw new AppError(502, 'provider_error', 'The plugin answered no album');
      album.kind = 'album';
      const tracks = toPage(answer?.tracks, album.coverUrl);
      for (const track of tracks.items) {
        track.kind = 'track';
        track.albumId ??= album.id;
        track.album ??= album.title;
        if (!track.artists && album.artists) track.artists = album.artists;
        if (!track.year && album.year) track.year = album.year;
        if (!track.license && album.license) track.license = album.license;
      }
      return { album, tracks };
    },
  );

  app.get(
    '/api/downloaders/:id/tracks/:trackId',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'Track details',
        description: 'Everything the source knows about one track.',
        params: {
          type: 'object',
          required: ['id', 'trackId'],
          properties: { ...idParam, trackId: { type: 'string' } },
        },
        response: { 200: itemSchema },
      },
    },
    async (request) => {
      await requireUser(request);
      const { id, trackId } = params(request);
      if (localSource(id)) {
        const file = localTrackOf(id, trackId!);
        if (!file) throw notFound('Track');
        return toLocalTrack(file);
      }
      const p = pluginWith(id, 'getTrack');
      const track = toItem(await viaPlugin(p, () => p.call('getTrack', { trackId })));
      if (!track) throw new AppError(502, 'provider_error', 'The plugin answered no track');
      track.kind = 'track';
      return track;
    },
  );

  app.get(
    '/api/downloaders/:id/tracks/:trackId/preview',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'Preview a track',
        description:
          'Streams the preview of one track through the server. The Range header is passed on when the plugin points to a URL.',
        params: {
          type: 'object',
          required: ['id', 'trackId'],
          properties: { ...idParam, trackId: { type: 'string' } },
        },
      },
    },
    async (request, reply) => {
      await requireUser(request);
      const { id, trackId } = params(request);
      const local = localSource(id);
      if (local) {
        // The file itself, from its folder, with Range support.
        const file = localTrackOf(id, trackId!);
        if (!file) throw notFound('Track');
        if (!existsSync(join(local.path, ...file.relPath.split('/')))) {
          forgetLocalFile(file.id);
          throw new AppError(404, 'file_missing', 'This file is gone from the server');
        }
        reply.header('cache-control', 'no-store');
        reply.type(file.mimeType);
        return reply.sendFile(file.relPath, local.path, { cacheControl: false });
      }
      const p = pluginWith(id, 'preview');
      const source = await viaPlugin(p, () => p.call('preview', { trackId }));
      const opened = await viaPlugin(p, () => p.open(source, 'preview', request.headers.range));
      reply.code(opened.status);
      for (const header of ['content-type', 'content-length', 'content-range']) {
        const value = opened.headers.get(header);
        if (value) reply.header(header, value);
      }
      reply.header('accept-ranges', opened.headers.get('accept-ranges') ?? 'none');
      reply.header('cache-control', 'no-store');
      return reply.send(opened.stream);
    },
  );

  app.get(
    '/api/downloaders/:id/cover',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'Cover through the plugin',
        description:
          'For a plugin that exports `cover`: serves a cover the source does not let the app load directly.',
        params: { type: 'object', required: ['id'], properties: idParam },
        querystring: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } },
      },
    },
    async (request, reply) => {
      await requireUser(request);
      const { id } = params(request);
      const { url } = parse(coverQuery, request.query);
      const p = pluginWith(id, 'cover');
      const source = await viaPlugin(p, () => p.call('cover', { url }));
      const opened = await viaPlugin(p, () => p.open(source, 'cover'));
      for (const header of ['content-type', 'content-length']) {
        const value = opened.headers.get(header);
        if (value) reply.header(header, value);
      }
      // A cover does not change under its address: the browser keeps it too.
      reply.header('cache-control', 'private, max-age=3600');
      return reply.send(opened.stream);
    },
  );

  app.post(
    '/api/downloaders/:id/tracks/:trackId/download',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'Download a track as a sound',
        description:
          'Saves one track as a new sound of the caller, exactly like an upload of theirs (same checks, limits and storage), with the details and cover the source gives.',
        params: {
          type: 'object',
          required: ['id', 'trackId'],
          properties: { ...idParam, trackId: { type: 'string' } },
        },
        body: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Sound name; defaults to the track title' },
            track: { type: 'object', description: 'The track as it was listed, for its details' },
          },
        },
        response: { 201: soundResponse },
      },
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const user = await requireUser(request);
      const { id, trackId } = params(request);
      const body = parse(downloadTrackSchema, request.body ?? {});
      if (localSource(id)) {
        // A local file is linked, never copied: no download, no storage used.
        const file = localTrackOf(id, trackId!);
        if (!file) throw notFound('Track');
        const sound = await createLinkedSound(user, file, soundName(body.name, file.title));
        return reply.code(201).send(sound);
      }
      const p = pluginWith(id, 'download');
      const limits = effectiveLimits(user);

      // The details: as listed, completed by the plugin's own when it has them.
      let track = toItem({ ...body.track, id: trackId, title: body.track?.title ?? trackId });
      if (p.functions.includes('getTrack')) {
        try {
          const full = toItem(await p.call('getTrack', { trackId }));
          // The title stays the one the user picked from the list, when the listing gave one.
          const listedTitle = body.track?.title ? track?.title : undefined;
          if (full) track = { ...track, ...full, title: listedTitle ?? full.title };
        } catch (error) {
          app.log.warn({ err: error, plugin: p.id }, 'Downloader getTrack failed; keeping the listed details');
        }
      }

      const source = await viaPlugin(p, () => p.call('download', { trackId }));
      const opened = await viaPlugin(p, () => p.open(source, 'download'));
      const temp = await receiveUpload(opened.stream, limits.audioFileBytes);

      let image: Awaited<ReturnType<typeof storeImage>> | undefined;
      try {
        if (track?.coverUrl) {
          // A cover is a bonus: the sound is saved without one if it cannot be had.
          try {
            const coverSource = p.functions.includes('cover')
              ? await p.call('cover', { url: track.coverUrl })
              : { url: track.coverUrl };
            const cover = await p.open(coverSource, 'cover');
            image = await storeImage(cover.stream, user.limitImageFileBytes ?? 5 * 1024 * 1024, user.id);
          } catch (error) {
            app.log.warn({ err: error, plugin: p.id }, 'Downloader cover not saved');
          }
        }
        const name = soundName(
          body.name,
          track?.title !== trackId ? track?.title : undefined,
          baseName(opened.filename),
        );
        const sound = await createSoundFromTemp(user, temp, name, {
          meta: detailsOf(track),
          ...(image ? { image: { key: image.key, bytes: image.bytes } } : {}),
        });
        return reply.code(201).send(sound);
      } catch (error) {
        await image?.cleanup();
        throw error;
      } finally {
        // Moved into place on success; this only cleans up after a refusal.
        await removeFile(temp.path);
      }
    },
  );

  // Administration.

  const adminList = {
    200: { type: 'object', properties: { plugins: { type: 'array', items: adminPluginSchema } } },
  };

  app.get(
    '/api/admin/plugins',
    {
      schema: {
        tags: ['admin'],
        summary: 'List plugin folders',
        description: 'Every folder of the plugins folder: loaded or not (with the reason), and its variables.',
        response: adminList,
      },
    },
    async (request) => {
      await requireAdmin(request);
      return { plugins: allPlugins().map(toAdminPlugin) };
    },
  );

  app.put(
    '/api/admin/plugins/:id/env',
    {
      schema: {
        tags: ['admin'],
        summary: 'Set plugin variables',
        description: 'Replaces the variables a plugin reads as `ctx.env`. Used from its next call on.',
        params: { type: 'object', required: ['id'], properties: idParam },
        body: {
          type: 'object',
          required: ['env'],
          properties: { env: { type: 'object', additionalProperties: { type: 'string' } } },
        },
        response: { 204: { type: 'null', description: 'Saved' } },
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const { id } = params(request);
      if (!anyPlugin(id)) throw notFound('Plugin');
      const { env } = parse(setPluginEnvSchema, request.body);
      setPluginEnv(id, env);
      return reply.code(204).send();
    },
  );

  app.put(
    '/api/admin/plugins/:id/enabled',
    {
      schema: {
        tags: ['admin'],
        summary: 'Enable or disable a plugin',
        description:
          'A server setting, not a change to the plugin folder: a disabled plugin is not listed in Discover and its functions 404.',
        params: { type: 'object', required: ['id'], properties: idParam },
        body: {
          type: 'object',
          required: ['enabled'],
          properties: { enabled: { type: 'boolean' } },
        },
        response: { 204: { type: 'null', description: 'Saved' } },
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const { id } = params(request);
      if (!anyPlugin(id)) throw notFound('Plugin');
      const { enabled } = parse(z.object({ enabled: z.boolean() }), request.body);
      setPluginEnabled(id, enabled);
      return reply.code(204).send();
    },
  );

  app.post(
    '/api/admin/plugins/reload',
    {
      schema: {
        tags: ['admin'],
        summary: 'Reload plugins',
        description: 'Reads the plugins folder again and restarts every plugin, without restarting the server.',
        response: adminList,
      },
    },
    async (request) => {
      await requireAdmin(request);
      await loadPlugins(app.log);
      return { plugins: allPlugins().map(toAdminPlugin) };
    },
  );
}
