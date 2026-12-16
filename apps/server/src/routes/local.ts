/**
 * Local folders, as administrators manage them: add a folder of the server (chosen through a
 * folder browser), describe it, rescan it, remove it. Plus the covers its files carry.
 *
 * Browsing them in Discover and saving their tracks go through the downloader routes, like a
 * plugin's (`downloaders.ts`).
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse as parsePath, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createLocalSourceSchema,
  updateLocalSourceSchema,
  type AdminLocalSource,
  type FolderListing,
} from '@dnd/shared';
import { requireAdmin, requireUser } from '../auth.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { images, localSources } from '../db/schema.js';
import { AppError, invalid, notFound, parse } from '../errors.js';
import { illustrationValues } from '../illustrations.js';
import {
  isCoverHash,
  localSource,
  pruneCovers,
  scanLocalSource,
  toAdminLocalSource,
} from '../local.js';
import { releaseImages } from '../sharing.js';
import { storeImage } from '../storage.js';

const AUDIO_FILE = /\.(mp3|m4a|mp4|aac|ogg|oga|opus|wav|flac|webm)$/i;

const sourceSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string', nullable: true },
    agentDescription: { type: 'string', nullable: true, description: 'What the folder is for, written for AI assistants' },
    path: { type: 'string' },
    illustration: { type: 'object', additionalProperties: true },
    fileCount: { type: 'integer' },
    scanning: { type: 'boolean' },
    scannedAt: { type: 'string', nullable: true },
    scanError: { type: 'string', nullable: true },
  },
} as const;

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', description: 'Local folder ID' } },
} as const;

const idOf = (request: { params: unknown }) => parse(z.object({ id: z.string() }), request.params).id;

function sourceOrThrow(id: string) {
  const row = localSource(id);
  if (!row) throw notFound('Local folder');
  return row;
}

/** A path the server can use as a folder: absolute, existing, a directory. */
async function folderPath(input: string): Promise<string> {
  if (!isAbsolute(input)) throw invalid('Invalid request', { path: 'Expected an absolute path' });
  const path = resolve(input);
  const info = await stat(path).catch(() => null);
  if (!info?.isDirectory()) throw invalid('Invalid request', { path: 'No such folder on the server' });
  return path;
}

/** Where the folder browser opens without a path: the top of the server's file system. */
const topFolder = () => parsePath(resolve(config.dataDir)).root;

/** The drives of a Windows server (those that answer now), or the one root elsewhere. */
function fileSystemRoots(): string[] {
  if (process.platform !== 'win32') return ['/'];
  const drives: string[] = [];
  for (let code = 65; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\`;
    if (existsSync(drive)) drives.push(drive);
  }
  return drives;
}

export function localRoutes(app: FastifyInstance) {
  app.get(
    '/api/admin/local-sources',
    {
      schema: {
        tags: ['admin'],
        summary: 'List local folders',
        description: 'The folders of the server offered as sources in Discover, with what their last scan found.',
        response: { 200: { type: 'object', properties: { sources: { type: 'array', items: sourceSchema } } } },
      },
    },
    async (request): Promise<{ sources: AdminLocalSource[] }> => {
      await requireAdmin(request);
      const rows = db.select().from(localSources).orderBy(localSources.name).all();
      return { sources: rows.map(toAdminLocalSource) };
    },
  );

  app.post(
    '/api/admin/local-sources',
    {
      schema: {
        tags: ['admin'],
        summary: 'Add a local folder',
        description:
          'Offers a folder of the server as a source in Discover. Its files are scanned in the background; they are never copied.',
        response: { 201: sourceSchema },
      },
    },
    async (request, reply) => {
      const admin = await requireAdmin(request);
      const body = parse(createLocalSourceSchema, request.body ?? {});
      const path = await folderPath(body.path);
      if (db.select().from(localSources).where(eq(localSources.path, path)).get()) {
        throw new AppError(409, 'conflict', 'This folder is already a source');
      }
      const id = randomUUID();
      db.insert(localSources)
        .values({
          id,
          name: body.name,
          description: body.description ?? null,
          agentDescription: body.agentDescription ?? null,
          path,
          ...(body.illustration ? illustrationValues(body.illustration, admin.id) : {}),
          createdAt: new Date(),
        })
        .run();
      void scanLocalSource(id);
      return reply.code(201).send(toAdminLocalSource(sourceOrThrow(id)));
    },
  );

  app.patch(
    '/api/admin/local-sources/:id',
    {
      schema: {
        tags: ['admin'],
        summary: 'Edit a local folder',
        description: 'Changes its name, description or illustration. Its path never changes.',
        params: idParams,
        response: { 200: sourceSchema },
      },
    },
    async (request) => {
      const admin = await requireAdmin(request);
      const row = sourceOrThrow(idOf(request));
      const body = parse(updateLocalSourceSchema, request.body ?? {});
      const illustration = body.illustration ? illustrationValues(body.illustration, admin.id) : undefined;
      db.update(localSources)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.agentDescription !== undefined ? { agentDescription: body.agentDescription } : {}),
          ...(illustration ?? {}),
        })
        .where(eq(localSources.id, row.id))
        .run();
      if (illustration && row.imageKey !== illustration.imageKey) await releaseImages([row.imageKey]);
      return toAdminLocalSource(sourceOrThrow(row.id));
    },
  );

  app.delete(
    '/api/admin/local-sources/:id',
    {
      schema: {
        tags: ['admin'],
        summary: 'Remove a local folder',
        description:
          'Stops offering the folder. The files stay on disk; sounds users saved from it stay in their libraries, shown as unavailable.',
        params: idParams,
        response: { 204: { type: 'null' } },
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const row = sourceOrThrow(idOf(request));
      // Its index goes with it (cascade); a scan still running finds the folder gone.
      db.delete(localSources).where(eq(localSources.id, row.id)).run();
      await releaseImages([row.imageKey]);
      await pruneCovers();
      return reply.code(204).send();
    },
  );

  app.post(
    '/api/admin/local-sources/:id/rescan',
    {
      schema: {
        tags: ['admin'],
        summary: 'Rescan a local folder',
        description: 'Reads the folder again in the background: new, changed and deleted files. Unchanged files are not read again.',
        params: idParams,
        response: { 202: sourceSchema },
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const row = sourceOrThrow(idOf(request));
      void scanLocalSource(row.id);
      return reply.code(202).send(toAdminLocalSource(row));
    },
  );

  app.put(
    '/api/admin/local-sources/:id/image',
    {
      schema: {
        tags: ['admin'],
        summary: 'Upload a local folder image',
        description: 'Sets the image a local folder is shown by. Multipart form with the image in the "file" field.',
        consumes: ['multipart/form-data'],
        params: idParams,
        response: { 200: sourceSchema },
      },
    },
    async (request) => {
      const admin = await requireAdmin(request);
      const row = sourceOrThrow(idOf(request));
      const limit = admin.limitImageFileBytes ?? 5 * 1024 * 1024;
      if (!request.isMultipart()) throw invalid('Expected multipart/form-data with a "file" part');
      const part = await request.file({ limits: { fileSize: limit, files: 1 } });
      if (!part) throw invalid('Expected multipart/form-data with a "file" part');
      const image = await storeImage(part.file, limit, admin.id);
      try {
        db.transaction(() => {
          db.insert(images)
            .values({ key: image.key, ownerId: admin.id, bytes: image.bytes, createdAt: new Date() })
            .run();
          db.update(localSources)
            .set({ illustrationType: 'image', iconId: null, iconSvg: null, imageKey: image.key, imageBytes: image.bytes })
            .where(eq(localSources.id, row.id))
            .run();
        });
      } catch (error) {
        await image.cleanup();
        throw error;
      }
      await releaseImages([row.imageKey]);
      return toAdminLocalSource(sourceOrThrow(row.id));
    },
  );

  app.get(
    '/api/admin/folders',
    {
      schema: {
        tags: ['admin'],
        summary: 'Browse the server folders',
        description:
          'One folder of the server (inside the container, under Docker): its subfolders and how many audio files it holds. Without a path, the top of the file system.',
        querystring: { type: 'object', properties: { path: { type: 'string' } } },
      },
    },
    async (request): Promise<FolderListing> => {
      await requireAdmin(request);
      const { path: asked } = parse(z.object({ path: z.string().max(4096).optional() }), request.query);
      const path = await folderPath(asked?.trim() || topFolder());
      let entries;
      try {
        entries = await readdir(path, { withFileTypes: true });
      } catch {
        throw new AppError(403, 'forbidden', 'The server cannot read this folder');
      }
      const folders = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => ({ name: e.name, path: join(path, e.name) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const parent = dirname(path);
      const root = parsePath(path).root;
      const roots = fileSystemRoots();
      return {
        path,
        parent: parent === path ? null : parent,
        folders,
        audioFiles: entries.filter((e) => e.isFile() && AUDIO_FILE.test(e.name)).length,
        roots: roots.includes(root) ? roots : [root, ...roots],
        root,
      };
    },
  );

  app.get(
    '/api/local/covers/:hash',
    {
      schema: {
        tags: ['downloaders'],
        summary: 'Cover of a local file',
        description: 'A cover read from the tags of a file of a local folder.',
        params: { type: 'object', required: ['hash'], properties: { hash: { type: 'string' } } },
      },
    },
    async (request, reply) => {
      await requireUser(request);
      const { hash } = parse(z.object({ hash: z.string() }), request.params);
      if (!isCoverHash(hash) || !existsSync(join(config.localCoversDir, `${hash}.webp`))) {
        throw notFound('Cover');
      }
      // Named by the hash of the picture: the same address always shows the same image.
      reply.header('cache-control', 'private, max-age=31536000, immutable');
      return reply.sendFile(`${hash}.webp`, config.localCoversDir, { cacheControl: false });
    },
  );
}
