import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { parseFile } from 'music-metadata';
import {
  DEFAULT_INTERVAL_MAX_SEC,
  DEFAULT_INTERVAL_MIN_SEC,
  DEFAULT_VOLUME,
  loopSettingsError,
  nameSchema,
  SOUND_META_MAX,
  updateSoundSchema,
  uploadSoundFieldsSchema,
  type Access,
  type ItemSynonym,
  type PlayMode,
  type Sound,
} from '@dnd/shared';
import { assertOwnCategories, setTags, tagsOf, tagsOfMany } from '../tags.js';
import { taggedBody, taggedResponse } from './tags.js';
import { requireUser, type UserRow } from '../auth.js';
import { db } from '../db/index.js';
import { images, scenes, soundLoops, soundVolumes, sounds } from '../db/schema.js';
import { AppError, forbidden, invalid, notFound, parse } from '../errors.js';
import { illustrationValues, toIllustration } from '../illustrations.js';
import {
  coverPath,
  forgetLocalFile,
  localFile,
  localFileIndexed,
  localFilePath,
  type LocalFileRow,
} from '../local.js';
import { effectiveLimits, storageUsed } from '../settings.js';
import {
  addedSoundIds,
  ownerAvatars,
  ownerNames,
  prune,
  releaseImages,
  soundColumns,
  soundLoopsOf,
  soundVolumesOf,
  usableSound,
  type CountedSound,
  type LoopFields,
} from '../sharing.js';
import {
  audioPath,
  detectAudioType,
  imagePath,
  receiveUpload,
  removeFile,
  storeAudio,
  storeImage,
  type TempFile,
} from '../storage.js';
import { assertOwned, sceneIdsBySound, setSoundScenes } from './common.js';

type SoundRow = typeof sounds.$inferSelect;

/** Files this short default to One-shot at upload, longer ones to Loop. */
const ONESHOT_MAX_SEC = 10;

/** The detail fields a sound may be created with, beyond its name. */
export const SOUND_DETAIL_KEYS = [
  'description',
  'license',
  'artists',
  'year',
  'movie',
  'game',
  'tv',
  'album',
  'url',
] as const;
/** Response shape of one sound, for the API documentation and the serializer. */
export const soundResponse = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string', nullable: true },
    license: { type: 'string', nullable: true },
    artists: { type: 'string', nullable: true },
    year: { type: 'string', nullable: true },
    movie: { type: 'string', nullable: true },
    game: { type: 'string', nullable: true },
    tv: { type: 'string', nullable: true },
    album: { type: 'string', nullable: true },
    url: { type: 'string', nullable: true },
    isPublic: { type: 'boolean' },
    access: { type: 'string', enum: ['owner', 'added', 'available'] },
    addedCount: { type: 'integer', description: 'How many users have it in their library' },
    ownerName: { type: 'string' },
    ownerAvatarUrl: { type: 'string', nullable: true, description: "The owner's profile picture" },
    audioUrl: { type: 'string' },
    mimeType: { type: 'string' },
    sizeBytes: { type: 'integer' },
    durationSec: { type: 'number' },
    defaultMode: { type: 'string', enum: ['loop', 'oneshot', 'recurring'] },
    defaultVolume: { type: 'number' },
    trackStartSec: { type: 'number', nullable: true },
    trackEndSec: { type: 'number', nullable: true },
    loopStartSec: { type: 'number', nullable: true },
    loopEndSec: { type: 'number', nullable: true },
    crossfadeSec: { type: 'number', nullable: true },
    intervalMinSec: { type: 'number' },
    intervalMaxSec: { type: 'number' },
    volumeVariation: { type: 'number' },
    illustration: { type: 'object', additionalProperties: true },
    sceneIds: { type: 'array', items: { type: 'string' } },
    ...taggedResponse,
    linked: { type: 'boolean', description: 'Its audio is a file of a local folder of the server, linked rather than copied' },
    unavailable: { type: 'boolean', description: 'Its linked file is gone: it cannot play' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;

const idParams = {
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string', description: 'Sound ID' },
  },
} as const;

export interface SoundView {
  access: Access;
  ownerName: string;
  ownerAvatarUrl: string | null;
  sceneIds: string[];
  /** The viewer's own volume, for a sound they did not upload. */
  volume?: number;
  /** The viewer's own loop settings, for a sound they did not upload; replace all six. */
  loop?: LoopFields;
  synonyms: ItemSynonym[];
  categoryIds: string[];
}

export function toSound(row: CountedSound, view: SoundView): Sound {
  const loop = view.loop ?? row;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    license: row.license,
    artists: row.artists,
    year: row.year,
    movie: row.movie,
    game: row.game,
    tv: row.tv,
    album: row.album,
    url: row.url,
    isPublic: row.isPublic,
    access: view.access,
    addedCount: row.addedCount,
    ownerName: view.ownerName,
    ownerAvatarUrl: view.ownerAvatarUrl,
    audioUrl: `/api/sounds/${row.id}/audio`,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    durationSec: row.durationSec,
    defaultMode: row.defaultMode,
    defaultVolume: view.volume ?? row.defaultVolume,
    trackStartSec: loop.trackStartSec,
    trackEndSec: loop.trackEndSec,
    loopStartSec: loop.loopStartSec,
    loopEndSec: loop.loopEndSec,
    crossfadeSec: loop.crossfadeSec,
    intervalMinSec: row.intervalMinSec,
    intervalMaxSec: row.intervalMaxSec,
    volumeVariation: row.volumeVariation,
    illustration: toIllustration(row),
    sceneIds: view.sceneIds,
    synonyms: view.synonyms,
    categoryIds: view.categoryIds,
    linked: row.localFileId !== null,
    unavailable: row.localFileId !== null && !localFileIndexed(row.localFileId),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** One sound as the user sees it. */
function soundFor(userId: string, row: CountedSound, access: Access): Sound {
  return toSound(row, {
    access,
    ownerName: ownerNames([row.ownerId]).get(row.ownerId) ?? '',
    ownerAvatarUrl: ownerAvatars([row.ownerId]).get(row.ownerId) ?? null,
    sceneIds: sceneIdsBySound(userId).get(row.id) ?? [],
    volume: access === 'owner' ? undefined : soundVolumesOf(userId).get(row.id),
    loop: access === 'owner' ? undefined : soundLoopsOf(userId).get(row.id),
    ...tagsOf('sound', userId, row.id, row.ownerId),
  });
}

/** Text of a multipart field (undefined for file parts and repeated fields). */
function fieldText(field: unknown): string | undefined {
  if (field && typeof field === 'object' && 'value' in field && typeof field.value === 'string') {
    return field.value;
  }
  return undefined;
}

/** A sound name derived from the uploaded file's name. */
function nameFromFilename(filename: string): string {
  const base = basename(filename, extname(filename))
    .replace(/[_]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 100);
  return nameSchema.safeParse(base).success ? base : 'Sound';
}

/**
 * Creates a sound row from a file already received into a temp path, enforcing the very same
 * rules as an upload: the container is sniffed from the bytes (never trusted from a header),
 * the duration measured, the size checked against the owner's storage. The caller owns the
 * temp file: it is moved into place on success, and left for the caller to remove on failure.
 *
 * `meta` fills the sound's details at creation, and `image` is an image already stored for this
 * user (its row is inserted here, with the sound); the caller removes that file on failure.
 */
export async function createSoundFromTemp(
  user: Awaited<ReturnType<typeof requireUser>>,
  temp: TempFile,
  name: string,
  options: {
    mode?: PlayMode;
    sceneIds?: string[];
    meta?: Partial<Pick<SoundRow, (typeof SOUND_DETAIL_KEYS)[number]>>;
    image?: { key: string; bytes: number };
  } = {},
): Promise<Sound> {
  const limits = effectiveLimits(user);
  const type = detectAudioType(temp.head);
  const durationSec = type ? await measureDuration(temp.path) : null;
  if (!type || durationSec === null) {
    throw new AppError(
      415,
      'unsupported_type',
      'Not a readable audio file. Accepted: MP3, M4A, AAC, OGG, WAV, FLAC, WebM',
    );
  }
  if (durationSec > limits.audioDurationSec) {
    throw new AppError(
      400,
      'duration_too_long',
      `Audio is longer than ${limits.audioDurationSec} seconds`,
    );
  }
  if (storageUsed(user.id) + temp.sizeBytes > limits.storageBytes) {
    throw new AppError(400, 'quota_exceeded', 'Storage limit reached');
  }

  const fileKey = await storeAudio(temp, user.id, type.ext);
  const defaultMode: PlayMode =
    options.mode ?? (durationSec <= ONESHOT_MAX_SEC ? 'oneshot' : 'loop');
  const now = new Date();
  let row: SoundRow;
  try {
    row = db.transaction(() => {
      if (options.image) {
        db.insert(images)
          .values({ key: options.image.key, ownerId: user.id, bytes: options.image.bytes, createdAt: now })
          .run();
      }
      const inserted = db
        .insert(sounds)
        .values({
          id: randomUUID(),
          ownerId: user.id,
          name,
          ...options.meta,
          fileKey,
          mimeType: type.mime,
          sizeBytes: temp.sizeBytes,
          durationSec,
          defaultMode,
          defaultVolume: DEFAULT_VOLUME,
          intervalMinSec: DEFAULT_INTERVAL_MIN_SEC,
          intervalMaxSec: DEFAULT_INTERVAL_MAX_SEC,
          ...(options.image
            ? {
                illustrationType: 'image' as const,
                imageKey: options.image.key,
                imageBytes: options.image.bytes,
              }
            : {}),
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (options.sceneIds) setSoundScenes(inserted.id, options.sceneIds);
      return inserted;
    });
  } catch (error) {
    await removeFile(audioPath(fileKey));
    throw error;
  }
  return soundFor(user.id, { ...row, addedCount: 0 }, 'owner');
}

/**
 * Creates a sound linked to a file of a local folder: no copy and no storage used, its audio
 * is served from the folder. Its name and details come from the file's tags, and its cover
 * becomes the user's image, stored once per user even across a whole album.
 */
export async function createLinkedSound(
  user: Awaited<ReturnType<typeof requireUser>>,
  file: LocalFileRow,
  name: string,
): Promise<Sound> {
  const where = localFilePath(file);
  if (!where || !existsSync(join(where.root, ...where.relPath.split('/')))) {
    forgetLocalFile(file.id);
    throw new AppError(404, 'file_missing', 'This file is gone from the server');
  }

  // The cover: the image of this user's already made from the same picture, else a new one.
  let image: { key: string; bytes: number; isNew: boolean; cleanup?: () => Promise<void> } | undefined;
  if (file.coverHash) {
    const reused = db
      .select({ key: images.key, bytes: images.bytes })
      .from(images)
      .where(and(eq(images.ownerId, user.id), eq(images.sourceHash, file.coverHash)))
      .get();
    if (reused) image = { ...reused, isNew: false };
    else if (existsSync(coverPath(file.coverHash))) {
      // Already a square webp of the image size: copied as is into the user's images.
      try {
        const key = randomUUID();
        const target = imagePath(user.id, key);
        await mkdir(dirname(target), { recursive: true });
        await copyFile(coverPath(file.coverHash), target);
        const { size } = await stat(target);
        image = { key, bytes: size, isNew: true, cleanup: () => removeFile(target) };
      } catch {
        // A cover is a bonus: the sound is saved without one.
      }
    }
  }

  const now = new Date();
  try {
    const row = db.transaction(() => {
      if (image?.isNew) {
        db.insert(images)
          .values({
            key: image.key,
            ownerId: user.id,
            bytes: image.bytes,
            sourceHash: file.coverHash,
            createdAt: now,
          })
          .run();
      }
      return db
        .insert(sounds)
        .values({
          id: randomUUID(),
          ownerId: user.id,
          name,
          artists: file.artists,
          album: file.album,
          year: file.year,
          fileKey: `local:${file.id}`,
          localFileId: file.id,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          durationSec: file.durationSec,
          defaultMode: file.durationSec <= ONESHOT_MAX_SEC ? 'oneshot' : 'loop',
          defaultVolume: DEFAULT_VOLUME,
          intervalMinSec: DEFAULT_INTERVAL_MIN_SEC,
          intervalMaxSec: DEFAULT_INTERVAL_MAX_SEC,
          ...(image
            ? { illustrationType: 'image' as const, imageKey: image.key, imageBytes: image.bytes }
            : {}),
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    });
    return soundFor(user.id, { ...row, addedCount: 0 }, 'owner');
  } catch (error) {
    await image?.cleanup?.();
    throw error;
  }
}

/**
 * What the file says about itself in its tags (ID3, Vorbis comments, MP4 atoms…): a title for
 * the name, the details a sound keeps, and the embedded cover. Nothing when the tags cannot be
 * read: the upload goes on with the file name, as before.
 */
async function readTags(path: string): Promise<{
  title?: string;
  meta: Partial<Record<'artists' | 'year' | 'album', string>>;
  cover?: Buffer;
}> {
  try {
    const { common } = await parseFile(path, { duration: false, skipCovers: false });
    const text = (value: string | number | undefined) => {
      const clean = String(value ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()
        .slice(0, SOUND_META_MAX)
        .trim();
      return clean || undefined;
    };
    const artists = text((common.artists ?? (common.artist ? [common.artist] : [])).join(', '));
    const year = text(common.year);
    const album = text(common.album);
    const title = text(common.title)?.slice(0, 100).trim();
    const picture = common.picture?.find((p) => p.type === 'Cover (front)') ?? common.picture?.[0];
    return {
      title: title && nameSchema.safeParse(title).success ? title : undefined,
      meta: {
        ...(artists ? { artists } : {}),
        ...(year ? { year } : {}),
        ...(album ? { album } : {}),
      },
      cover: picture?.data ? Buffer.from(picture.data) : undefined,
    };
  } catch {
    return { meta: {} };
  }
}

/** Duration in seconds measured from the file itself, or null if it is not readable audio. */
async function measureDuration(path: string): Promise<number | null> {
  try {
    const { format } = await parseFile(path, { duration: true, skipCovers: true });
    const duration = format.duration;
    return typeof duration === 'number' && Number.isFinite(duration) && duration > 0
      ? duration
      : null;
  } catch {
    return null;
  }
}

/** The loop fields of a sound, which a user who added it may set for themselves. */
const LOOP_KEYS = [
  'trackStartSec',
  'trackEndSec',
  'loopStartSec',
  'loopEndSec',
  'crossfadeSec',
] as const;

/** Fields a user who added the sound from the library may change. */
const ADDED_FIELDS = new Set([
  'defaultVolume',
  'sceneIds',
  'synonyms',
  'categoryIds',
  ...LOOP_KEYS,
]);

/** The sounds the user owns or added, as GET /api/sounds returns them. Reused by the AI chat tools. */
export function listSounds(user: UserRow): Sound[] {
  const added = addedSoundIds(user.id);
  const rows = db
    .select(soundColumns)
    .from(sounds)
    .where(or(eq(sounds.ownerId, user.id), inArray(sounds.id, [...added])))
    .orderBy(sounds.name)
    .all();
  const sceneIds = sceneIdsBySound(user.id);
  const names = ownerNames(rows.map((r) => r.ownerId));
  const avatars = ownerAvatars(rows.map((r) => r.ownerId));
  const volumes = soundVolumesOf(user.id);
  const loops = soundLoopsOf(user.id);
  const tags = tagsOfMany('sound', user.id, new Map(rows.map((r) => [r.id, r.ownerId])));
  return rows.map((row) => {
    const access: Access = row.ownerId === user.id ? 'owner' : 'added';
    return toSound(row, {
      access,
      ownerName: names.get(row.ownerId) ?? '',
      ownerAvatarUrl: avatars.get(row.ownerId) ?? null,
      sceneIds: sceneIds.get(row.id) ?? [],
      volume: access === 'owner' ? undefined : volumes.get(row.id),
      loop: access === 'owner' ? undefined : loops.get(row.id),
      ...tags(row.id),
    });
  });
}

export function soundsRoutes(app: FastifyInstance) {
  app.get('/api/sounds', {
    schema: {
      tags: ['sounds'],
      summary: 'List sounds',
      description:
        'Returns the sounds the user owns and the public sounds they added from the library, directly or through a mix.',
      response: {
        200: { type: 'array', items: soundResponse },
      },
    },
  }, async (request) => {
    const user = await requireUser(request);
    return listSounds(user);
  });

  app.get('/api/sounds/:id', {
    schema: {
      tags: ['sounds'],
      summary: 'Get sound',
      description: 'Returns a single sound the user owns or added.',
      params: idParams,
      response: { 200: soundResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const { row, access } = usableSound(user.id, id);
    return soundFor(user.id, row, access);
  });

  /**
   * Upload one audio file: multipart with optional text fields `name`, `defaultMode` and
   * `sceneIds` (JSON array) placed before the `file` part.
   */
  app.post(
    '/api/sounds',
    {
      schema: {
        tags: ['sounds'],
        summary: 'Upload sound',
        description:
          'Uploads an audio file as a new sound. Multipart form with the audio in the "file" field. The file tags fill the name (unless given), artists, album and year, and an embedded cover becomes the sound image.',
        consumes: ['multipart/form-data'],
        body: {
          type: 'object',
          required: ['file'],
          properties: {
            file: { type: 'string', format: 'binary', description: 'Audio file (MP3, M4A, AAC, OGG, WAV, FLAC, WebM)' },
            name: { type: 'string', description: 'Optional display name (defaults to the tag title, else the filename)' },
            defaultMode: { type: 'string', enum: ['loop', 'oneshot', 'recurring'], description: 'Optional play mode override' },
            sceneIds: { type: 'string', description: 'Optional JSON array of scene IDs, e.g. ["id1","id2"]' },
          },
        },
        response: {
          201: soundResponse,
          415: { description: 'Unsupported audio type' },
        },
      },
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const user = await requireUser(request);
      const limits = effectiveLimits(user);

      if (!request.isMultipart()) throw invalid('Expected multipart/form-data with a "file" part');
      const part = await request.file({ limits: { fileSize: limits.audioFileBytes, files: 1 } });
      if (!part) throw invalid('Expected multipart/form-data with a "file" part');

      const temp = await receiveUpload(part.file, limits.audioFileBytes);
      let image: Awaited<ReturnType<typeof storeImage>> | undefined;
      try {
        const rawSceneIds = fieldText(part.fields.sceneIds);
        let sceneIdsInput: unknown;
        try {
          sceneIdsInput = rawSceneIds === undefined ? undefined : JSON.parse(rawSceneIds);
        } catch {
          throw invalid('Invalid request', { sceneIds: 'Expected a JSON array' });
        }
        const fields = parse(uploadSoundFieldsSchema, {
          name: fieldText(part.fields.name),
          defaultMode: fieldText(part.fields.defaultMode),
          sceneIds: sceneIdsInput,
        });
        if (fields.sceneIds) assertOwned(scenes, user.id, fields.sceneIds, 'sceneIds');

        // The file's own tags fill the name and details, and its cover becomes the sound's
        // image, stored exactly like an image upload. The cover is a bonus: a sound is saved
        // without one when it is not a readable image.
        const tags = await readTags(temp.path);
        if (tags.cover) {
          try {
            image = await storeImage(
              Readable.from([tags.cover]),
              user.limitImageFileBytes ?? 5 * 1024 * 1024,
              user.id,
            );
          } catch (error) {
            request.log.warn({ err: error }, 'Embedded cover not saved');
          }
        }

        const sound = await createSoundFromTemp(
          user,
          temp,
          fields.name ?? tags.title ?? nameFromFilename(part.filename),
          {
            mode: fields.defaultMode,
            sceneIds: fields.sceneIds,
            meta: tags.meta,
            ...(image ? { image: { key: image.key, bytes: image.bytes } } : {}),
          },
        );
        return reply.code(201).send(sound);
      } catch (error) {
        await image?.cleanup();
        throw error;
      } finally {
        // Already moved on success; this only cleans up after a rejection.
        await removeFile(temp.path);
      }
    },
  );

  app.patch('/api/sounds/:id', {
    schema: {
      tags: ['sounds'],
      summary: 'Update sound',
      description:
        "Updates a sound. The owner may change every field. A user who added the sound from the library may change only `defaultVolume` (their own volume, the owner's is kept), the loop fields (`trackStartSec`, `trackEndSec`, `loopStartSec`, `loopEndSec`, `crossfadeSec`: their own loop settings, the owner's are kept) and `sceneIds` (their own scenes).",
      params: idParams,
      body: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string', nullable: true, maxLength: 500 },
          license: { type: 'string', nullable: true, maxLength: 200 },
          artists: { type: 'string', nullable: true, maxLength: 200 },
          year: { type: 'string', nullable: true, maxLength: 200 },
          movie: { type: 'string', nullable: true, maxLength: 200 },
          game: { type: 'string', nullable: true, maxLength: 200 },
          tv: { type: 'string', nullable: true, maxLength: 200 },
          album: { type: 'string', nullable: true, maxLength: 200 },
          url: { type: 'string', nullable: true, maxLength: 200 },
          isPublic: { type: 'boolean' },
          defaultMode: { type: 'string', enum: ['loop', 'oneshot', 'recurring'] },
          defaultVolume: { type: 'number', minimum: 0, maximum: 1 },
          trackStartSec: { type: 'number', minimum: 0, nullable: true },
          trackEndSec: { type: 'number', minimum: 0, nullable: true },
          loopStartSec: { type: 'number', minimum: 0, nullable: true },
          loopEndSec: { type: 'number', minimum: 0, nullable: true },
          crossfadeSec: { type: 'number', minimum: 0, maximum: 10, nullable: true },
          intervalMinSec: { type: 'number', minimum: 1, maximum: 3600 },
          intervalMaxSec: { type: 'number', minimum: 1, maximum: 3600 },
          volumeVariation: { type: 'number', minimum: 0, maximum: 1 },
          illustration: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['none', 'icon', 'image'] },
              iconId: { type: 'string' },
              imageKey: { type: 'string' },
            },
          },
          sceneIds: { type: 'array', items: { type: 'string' } },
          ...taggedBody,
        },
      },
      response: { 200: soundResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const { row: current, access } = usableSound(user.id, id);
    const {
      sceneIds,
      illustration,
      synonyms: synonymList,
      categoryIds,
      ...changes
    } = parse(updateSoundSchema, request.body);
    if (categoryIds) assertOwnCategories(user.id, categoryIds);
    const tags = { synonyms: synonymList, categoryIds };

    if (access !== 'owner') {
      const sent = Object.keys(request.body as object);
      if (sent.some((key) => !ADDED_FIELDS.has(key))) {
        throw forbidden('Only the owner of this sound can change it');
      }
      if (sceneIds) assertOwned(scenes, user.id, sceneIds, 'sceneIds');
      // Their own loop settings: the fields sent, over the ones they already set, over the owner's.
      const sentLoop = LOOP_KEYS.some((key) => key in (request.body as object));
      const base: LoopFields = soundLoopsOf(user.id).get(current.id) ?? current;
      const ownLoop: LoopFields = {
        trackStartSec: changes.trackStartSec !== undefined ? changes.trackStartSec : base.trackStartSec,
        trackEndSec: changes.trackEndSec !== undefined ? changes.trackEndSec : base.trackEndSec,
        loopStartSec: changes.loopStartSec !== undefined ? changes.loopStartSec : base.loopStartSec,
        loopEndSec: changes.loopEndSec !== undefined ? changes.loopEndSec : base.loopEndSec,
        crossfadeSec: changes.crossfadeSec !== undefined ? changes.crossfadeSec : base.crossfadeSec,
      };
      if (sentLoop) {
        const ownError = loopSettingsError({ durationSec: current.durationSec, ...ownLoop });
        if (ownError) throw invalid('Invalid request', { [ownError.field]: ownError.message });
      }
      db.transaction(() => {
        if (sentLoop) {
          db.insert(soundLoops)
            .values({ userId: user.id, soundId: current.id, ...ownLoop })
            .onConflictDoUpdate({ target: [soundLoops.userId, soundLoops.soundId], set: ownLoop })
            .run();
        }
        setTags('sound', user.id, current.id, tags);
        if (sceneIds) setSoundScenes(current.id, sceneIds);
        if (changes.defaultVolume !== undefined) {
          db.insert(soundVolumes)
            .values({ userId: user.id, soundId: current.id, volume: changes.defaultVolume })
            .onConflictDoUpdate({
              target: [soundVolumes.userId, soundVolumes.soundId],
              set: { volume: changes.defaultVolume },
            })
            .run();
        }
      });
      return soundFor(user.id, current, access);
    }

    const loopStart = changes.loopStartSec !== undefined ? changes.loopStartSec : current.loopStartSec;
    const loopEnd = changes.loopEndSec !== undefined ? changes.loopEndSec : current.loopEndSec;
    if ((loopStart === null) !== (loopEnd === null)) {
      throw invalid('Invalid request', { loopEndSec: 'Set both loop points or neither' });
    }
    const loopError = loopSettingsError(
      {
        durationSec: current.durationSec,
        trackStartSec: changes.trackStartSec ?? undefined,
        trackEndSec: changes.trackEndSec ?? undefined,
        loopStartSec: changes.loopStartSec ?? undefined,
        loopEndSec: changes.loopEndSec ?? undefined,
        crossfadeSec: changes.crossfadeSec ?? undefined,
      },
      {
        durationSec: current.durationSec,
        trackStartSec: current.trackStartSec,
        trackEndSec: current.trackEndSec,
        loopStartSec: current.loopStartSec,
        loopEndSec: current.loopEndSec,
        crossfadeSec: current.crossfadeSec,
      },
    );
    if (loopError) {
      throw invalid('Invalid request', { [loopError.field]: loopError.message });
    }
    const intervalMin = changes.intervalMinSec ?? current.intervalMinSec;
    const intervalMax = changes.intervalMaxSec ?? current.intervalMaxSec;
    if (intervalMin > intervalMax) {
      throw invalid('Invalid request', { intervalMaxSec: 'Must not be below the minimum' });
    }
    // Unpublishing takes the sound out of every public mix that holds it, the owner's own
    // included; those mixes stay public (prune). Its private status is never passed on.
    const unpublishing = changes.isPublic === false && current.isPublic;
    if (sceneIds) assertOwned(scenes, user.id, sceneIds, 'sceneIds');
    const illustrationChange = illustration ? illustrationValues(illustration, user.id) : undefined;

    const row = db.transaction(() => {
      setTags('sound', user.id, current.id, tags);
      if (sceneIds) setSoundScenes(current.id, sceneIds);
      return db
        .update(sounds)
        .set({ ...changes, ...illustrationChange, updatedAt: new Date() })
        .where(eq(sounds.id, current.id))
        .returning()
        .get();
    });
    if (unpublishing) prune();
    if (illustrationChange && current.imageKey !== row.imageKey) {
      await releaseImages([current.imageKey]);
    }
    // Unpublishing takes the sound out of everyone's library, so what it reports is 0.
    return soundFor(
      user.id,
      { ...row, addedCount: unpublishing ? 0 : current.addedCount },
      'owner',
    );
  });

  /**
   * Deletes the sound, its files, and its items in mixes. A public sound is also taken
   * out of the libraries, mixes and scenes of everyone who added it.
   */
  app.delete('/api/sounds/:id', {
    schema: {
      tags: ['sounds'],
      summary: 'Delete sound',
      description: 'Permanently deletes a sound and its audio file. Only its owner can.',
      params: idParams,
      response: {
        204: { type: 'null', description: 'Sound deleted' },
      },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const { row, access } = usableSound(user.id, id);
    if (access !== 'owner') throw forbidden('Only the owner of this sound can delete it');
    db.delete(sounds).where(eq(sounds.id, row.id)).run();
    prune();
    // A linked sound's audio is a file of a local folder: it stays where it is.
    if (row.localFileId === null) await removeFile(audioPath(row.fileKey));
    await releaseImages([row.imageKey]);
    return reply.code(204).send();
  });

  /** The audio file, to its owner and, for a public sound, to everyone, with Range support. */
  app.get('/api/sounds/:id/audio', {
    schema: {
      tags: ['sounds'],
      summary: 'Get audio file',
      description:
        'Streams the audio file of a sound the user owns, or of any public sound. Supports Range requests for seeking.',
      params: idParams,
      response: {
        200: {
          description: 'Audio file stream',
        },
      },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const row = db.select().from(sounds).where(eq(sounds.id, id)).get();
    if (!row || (row.ownerId !== user.id && !row.isPublic)) throw notFound('Sound');
    if (row.localFileId !== null) {
      // A linked file is served from its folder. One found gone is dropped from the index
      // at once, so the sound shows as unavailable without waiting for the next scan.
      const file = localFile(row.localFileId);
      const where = file ? localFilePath(file) : null;
      if (!file || !where || !existsSync(join(where.root, ...where.relPath.split('/')))) {
        if (file) forgetLocalFile(file.id);
        throw new AppError(404, 'file_missing', 'The file of this sound is gone from the server');
      }
      // The file may change on disk: the browser checks it again instead of keeping it a year.
      reply.header('cache-control', 'private, no-cache');
      reply.type(row.mimeType);
      return reply.sendFile(where.relPath, where.root, { cacheControl: false });
    }
    reply.header('cache-control', 'private, max-age=31536000, immutable');
    reply.type(row.mimeType);
    return reply.sendFile(row.fileKey, { cacheControl: false });
  });
}
