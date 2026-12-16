import { randomUUID } from 'node:crypto';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  createMixSchema,
  loopSettingsError,
  mixVolumesSchema,
  resolveLoopSettings,
  updateMixSchema,
  type Access,
  type CreateMixRequest,
  type Mix,
  type MixItem,
  type MixPlaylist,
  type ItemSynonym,
  type MixItemInput,
} from '@dnd/shared';
import { assertOwnCategories, setTags, tagsOf, tagsOfMany } from '../tags.js';
import { taggedBody, taggedResponse } from './tags.js';
import { requireUser, type UserRow } from '../auth.js';
import { db } from '../db/index.js';
import { mixItems, mixPlaylists, mixVolumes, mixes, scenes, sounds } from '../db/schema.js';
import { AppError, forbidden, invalid, parse } from '../errors.js';
import { illustrationValues, toIllustration } from '../illustrations.js';
import { effectiveLimits } from '../settings.js';
import {
  addedMixIds,
  assertAllPublic,
  assertPublicPlaylists,
  assertUsablePlaylists,
  assertUsableSounds,
  mixColumns,
  mixVolumesOf,
  ownerLoopsOf,
  ownerAvatars,
  ownerNames,
  soundLoopsOf,
  prune,
  releaseImages,
  soundVolumesOf,
  usableMix,
  type CountedMix,
} from '../sharing.js';
import { assertOwned, sceneIdsByMix, setMixScenes } from './common.js';

type ItemRow = typeof mixItems.$inferSelect;

const itemResponse = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    soundId: { type: 'string' },
    mode: { type: 'string', enum: ['loop', 'oneshot', 'recurring'] },
    volume: { type: 'number' },
    intervalMinSec: { type: 'number' },
    intervalMaxSec: { type: 'number' },
    volumeVariation: { type: 'number' },
    trackStartSec: { type: 'number', nullable: true },
    trackEndSec: { type: 'number', nullable: true },
    loopStartSec: { type: 'number', nullable: true },
    loopEndSec: { type: 'number', nullable: true },
    crossfadeSec: { type: 'number', nullable: true },
  },
} as const;

/** A playlist inside a mix: plays as one more layer of it, at its own volume. */
const playlistEntry = {
  type: 'object',
  properties: {
    playlistId: { type: 'string' },
    volume: { type: 'number', minimum: 0, maximum: 1 },
  },
} as const;

/** Response shape of one mix, for the API documentation and the serializer. */
export const mixResponse = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string', nullable: true },
    agentDescription: { type: 'string', nullable: true, description: 'A description written for AI assistants' },
    isPublic: { type: 'boolean' },
    kind: {
      type: 'string',
      enum: ['mix', 'playlist'],
      description: "'mix': sounds play together. 'playlist': one after another, on top of the mix",
    },
    crossfadeSec: {
      type: 'number',
      description: 'Playlist only: crossfade between its sounds, in seconds; 0 = back to back',
    },
    access: { type: 'string', enum: ['owner', 'added', 'available'] },
    addedCount: { type: 'integer', description: 'How many users have it in their library' },
    ownerName: { type: 'string' },
    ownerAvatarUrl: { type: 'string', nullable: true, description: "The owner's profile picture" },
    illustration: { type: 'object', additionalProperties: true },
    items: { type: 'array', items: itemResponse },
    playlists: { type: 'array', items: playlistEntry },
    sceneIds: { type: 'array', items: { type: 'string' } },
    ...taggedResponse,
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;

const itemBody = {
  type: 'object',
  properties: {
    soundId: { type: 'string' },
    mode: { type: 'string', enum: ['loop', 'oneshot', 'recurring'] },
    volume: { type: 'number', minimum: 0, maximum: 1 },
    intervalMinSec: { type: 'number', minimum: 1, maximum: 3600 },
    intervalMaxSec: { type: 'number', minimum: 1, maximum: 3600 },
    volumeVariation: { type: 'number', minimum: 0, maximum: 1 },
    trackStartSec: { type: 'number', minimum: 0, nullable: true },
    trackEndSec: { type: 'number', minimum: 0, nullable: true },
    loopStartSec: { type: 'number', minimum: 0, nullable: true },
    loopEndSec: { type: 'number', minimum: 0, nullable: true },
    crossfadeSec: { type: 'number', minimum: 0, maximum: 10, nullable: true },
  },
} as const;

const mixBody = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    description: { type: 'string', nullable: true, maxLength: 500 },
    agentDescription: { type: 'string', nullable: true, maxLength: 500 },
    isPublic: { type: 'boolean' },
    illustration: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['none', 'icon', 'image'] },
        iconId: { type: 'string' },
        imageKey: { type: 'string' },
      },
    },
    items: { type: 'array', items: itemBody },
    crossfadeSec: {
      type: 'number',
      minimum: 0,
      maximum: 10,
      description: 'Playlist only: crossfade between its sounds, in seconds; 0 = back to back',
    },
    playlists: {
      type: 'array',
      items: playlistEntry,
      description: 'Playlists a mix holds (not a playlist); a public mix holds public ones only',
    },
    sceneIds: { type: 'array', items: { type: 'string' } },
    ...taggedBody,
  },
} as const;

const idParams = {
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string', description: 'Mix ID' },
  },
} as const;

export interface MixView {
  access: Access;
  ownerName: string;
  ownerAvatarUrl: string | null;
  sceneIds: string[];
  /** The viewer's own volumes by sound id, for a mix they did not create. */
  volumes?: Map<string, number>;
  /** Playlists the mix holds, in order. */
  playlists?: MixPlaylist[];
  synonyms: ItemSynonym[];
  categoryIds: string[];
}

/** Playlists held by several mixes, grouped by mix, in order. */
export function playlistsByMix(mixIds: string[]): Map<string, MixPlaylist[]> {
  const map = new Map<string, MixPlaylist[]>();
  if (mixIds.length === 0) return map;
  const rows = db
    .select()
    .from(mixPlaylists)
    .where(inArray(mixPlaylists.mixId, mixIds))
    .orderBy(mixPlaylists.position)
    .all();
  for (const row of rows) {
    const entry = { playlistId: row.playlistId, volume: row.volume };
    const list = map.get(row.mixId);
    if (list) list.push(entry);
    else map.set(row.mixId, [entry]);
  }
  return map;
}

/**
 * Checks the playlists a mix is to hold: only a mix holds playlists, each must be a
 * playlist the user can use, and a public mix holds public ones only.
 */
function checkPlaylists(
  userId: string,
  kind: 'mix' | 'playlist',
  isPublic: boolean,
  list: MixPlaylist[],
) {
  if (list.length === 0) return;
  if (kind === 'playlist') {
    throw invalid('Invalid request', { playlists: 'A playlist cannot hold playlists' });
  }
  const ids = list.map((p) => p.playlistId);
  assertUsablePlaylists(userId, ids, 'playlists');
  if (isPublic) assertPublicPlaylists(ids, 'playlists');
}

function replacePlaylists(mixId: string, list: MixPlaylist[]) {
  db.delete(mixPlaylists).where(eq(mixPlaylists.mixId, mixId)).run();
  if (list.length > 0) {
    db.insert(mixPlaylists)
      .values(list.map((p, position) => ({ mixId, position, ...p })))
      .run();
  }
}

/** Fields a user who added the mix from the library may change. */
const ADDED_FIELDS = new Set(['sceneIds', 'synonyms', 'categoryIds']);

function toItem(row: ItemRow, volume: number | undefined): MixItem {
  return {
    id: row.id,
    soundId: row.soundId,
    mode: row.mode,
    volume: volume ?? row.volume,
    intervalMinSec: row.intervalMinSec,
    intervalMaxSec: row.intervalMaxSec,
    volumeVariation: row.volumeVariation,
    trackStartSec: row.trackStartSec,
    trackEndSec: row.trackEndSec,
    loopStartSec: row.loopStartSec,
    loopEndSec: row.loopEndSec,
    crossfadeSec: row.crossfadeSec,
  };
}

/**
 * Items of a mix the viewer did not create play with the mix owner's loop settings: the
 * item's own, over the sound owner's, never the viewer's own settings for the sound. They are
 * sent resolved, so no null is left for the app to fill from the viewer's copy of the sound.
 */
function withOwnerLoops(items: ItemRow[]): ItemRow[] {
  const owners = ownerLoopsOf([...new Set(items.map((i) => i.soundId))]);
  return items.map((item) => {
    const owner = owners.get(item.soundId);
    if (!owner) return item;
    const loop = resolveLoopSettings({
      durationSec: owner.durationSec,
      trackStartSec: item.trackStartSec ?? owner.trackStartSec,
      trackEndSec: item.trackEndSec ?? owner.trackEndSec,
      loopStartSec: item.loopStartSec ?? owner.loopStartSec,
      loopEndSec: item.loopEndSec ?? owner.loopEndSec,
      crossfadeSec: item.crossfadeSec ?? owner.crossfadeSec,
    });
    return { ...item, ...loop };
  });
}

export function toMix(row: CountedMix, items: ItemRow[], view: MixView): Mix {
  if (view.access !== 'owner') items = withOwnerLoops(items);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    agentDescription: row.agentDescription,
    isPublic: row.isPublic,
    kind: row.kind,
    crossfadeSec: row.kind === 'playlist' ? (row.crossfadeSec ?? 0) : 0,
    access: view.access,
    addedCount: row.addedCount,
    ownerName: view.ownerName,
    ownerAvatarUrl: view.ownerAvatarUrl,
    illustration: toIllustration(row),
    items: items.map((item) => toItem(item, view.volumes?.get(item.soundId))),
    playlists: view.playlists ?? [],
    sceneIds: view.sceneIds,
    synonyms: view.synonyms,
    categoryIds: view.categoryIds,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function itemsOf(mixId: string): ItemRow[] {
  return db.select().from(mixItems).where(eq(mixItems.mixId, mixId)).orderBy(mixItems.position).all();
}

/** Items of several mixes, grouped by mix, in order. */
export function itemsByMix(mixIds: string[]): Map<string, ItemRow[]> {
  const map = new Map<string, ItemRow[]>();
  if (mixIds.length === 0) return map;
  const rows = db
    .select()
    .from(mixItems)
    .where(inArray(mixItems.mixId, mixIds))
    .orderBy(mixItems.position)
    .all();
  for (const item of rows) {
    const list = map.get(item.mixId);
    if (list) list.push(item);
    else map.set(item.mixId, [item]);
  }
  return map;
}

/** One mix as the user sees it. */
function mixFor(userId: string, row: CountedMix, access: Access): Mix {
  return toMix(row, itemsOf(row.id), {
    access,
    ownerName: ownerNames([row.ownerId]).get(row.ownerId) ?? '',
    ownerAvatarUrl: ownerAvatars([row.ownerId]).get(row.ownerId) ?? null,
    sceneIds: sceneIdsByMix(userId).get(row.id) ?? [],
    volumes: access === 'owner' ? undefined : mixVolumesOf(userId).get(row.id),
    playlists: playlistsByMix([row.id]).get(row.id),
    ...tagsOf('mix', userId, row.id, row.ownerId),
  });
}

/**
 * Turns the items of a request into rows: checks the limit, that the user can use each
 * sound and that it appears once, and fills missing settings from the sound's defaults.
 */
export function buildItems(user: UserRow, mixId: string, inputs: MixItemInput[]): ItemRow[] {
  const limit = effectiveLimits(user).mixItems;
  if (inputs.length > limit) {
    throw new AppError(400, 'mix_items_limit', `A mix can hold at most ${limit} sounds`);
  }
  const soundIds = inputs.map((item) => item.soundId);
  if (new Set(soundIds).size !== soundIds.length) {
    throw invalid('Invalid request', { items: 'A sound can appear only once in a mix' });
  }
  assertUsableSounds(user.id, soundIds, 'items');
  const bySoundId = new Map(
    soundIds.length === 0
      ? []
      : db
          .select()
          .from(sounds)
          .where(inArray(sounds.id, soundIds))
          .all()
          .map((sound) => [sound.id, sound]),
  );

  const ownVolumes = soundVolumesOf(user.id);
  const ownLoops = soundLoopsOf(user.id);

  return inputs.map((input, position) => {
    const row = bySoundId.get(input.soundId)!;
    // Items left without loop markers follow the user's own settings for an added sound.
    const own = row.ownerId === user.id ? undefined : ownLoops.get(row.id);
    const sound = own ? { ...row, ...own } : row;
    const intervalMinSec = input.intervalMinSec ?? sound.intervalMinSec;
    const intervalMaxSec = input.intervalMaxSec ?? sound.intervalMaxSec;
    if (intervalMinSec > intervalMaxSec) {
      throw invalid('Invalid request', {
        [`items.${position}.intervalMaxSec`]: 'Must not be below the minimum',
      });
    }
    // Loop markers left out stay null: the item then follows the sound's own values.
    const loopError = loopSettingsError(
      {
        durationSec: sound.durationSec,
        trackStartSec: input.trackStartSec ?? undefined,
        trackEndSec: input.trackEndSec ?? undefined,
        loopStartSec: input.loopStartSec ?? undefined,
        loopEndSec: input.loopEndSec ?? undefined,
        crossfadeSec: input.crossfadeSec ?? undefined,
      },
      {
        durationSec: sound.durationSec,
        trackStartSec: sound.trackStartSec,
        trackEndSec: sound.trackEndSec,
        loopStartSec: sound.loopStartSec,
        loopEndSec: sound.loopEndSec,
        crossfadeSec: sound.crossfadeSec,
      },
    );
    if (loopError) {
      throw invalid('Invalid request', {
        [`items.${position}.${loopError.field}`]: loopError.message,
      });
    }
    return {
      id: randomUUID(),
      mixId,
      soundId: sound.id,
      position,
      mode: input.mode ?? sound.defaultMode,
      volume: input.volume ?? ownVolumes.get(sound.id) ?? sound.defaultVolume,
      intervalMinSec,
      intervalMaxSec,
      volumeVariation: input.volumeVariation ?? sound.volumeVariation,
      trackStartSec: input.trackStartSec ?? null,
      trackEndSec: input.trackEndSec ?? null,
      loopStartSec: input.loopStartSec ?? null,
      loopEndSec: input.loopEndSec ?? null,
      crossfadeSec: input.crossfadeSec ?? null,
    };
  });
}

export function replaceItems(mixId: string, rows: ItemRow[]) {
  db.delete(mixItems).where(eq(mixItems.mixId, mixId)).run();
  if (rows.length > 0) db.insert(mixItems).values(rows).run();
}

/** The mixes the user owns or added, as GET /api/mixes returns them. Reused by the AI chat tools. */
export function listMixes(user: UserRow): Mix[] {
  const added = addedMixIds(user.id);
  const rows = db
    .select(mixColumns)
    .from(mixes)
    .where(or(eq(mixes.ownerId, user.id), inArray(mixes.id, [...added])))
    .orderBy(mixes.name)
    .all();
  const items = itemsByMix(rows.map((r) => r.id));
  const playlists = playlistsByMix(rows.map((r) => r.id));
  const sceneIds = sceneIdsByMix(user.id);
  const names = ownerNames(rows.map((r) => r.ownerId));
  const avatars = ownerAvatars(rows.map((r) => r.ownerId));
  const volumes = mixVolumesOf(user.id);
  const tags = tagsOfMany('mix', user.id, new Map(rows.map((r) => [r.id, r.ownerId])));
  return rows.map((row) => {
    const access: Access = row.ownerId === user.id ? 'owner' : 'added';
    return toMix(row, items.get(row.id) ?? [], {
      access,
      ownerName: names.get(row.ownerId) ?? '',
      ownerAvatarUrl: avatars.get(row.ownerId) ?? null,
      sceneIds: sceneIds.get(row.id) ?? [],
      volumes: access === 'owner' ? undefined : volumes.get(row.id),
      playlists: playlists.get(row.id),
      ...tags(row.id),
    });
  });
}

/** Creates a mix for the user, as POST /api/mixes does. Reused by the AI chat tools. */
export function createMix(user: UserRow, body: CreateMixRequest): Mix {
  const id = randomUUID();
  const items = buildItems(user, id, body.items ?? []);
  if (body.isPublic) assertAllPublic(items.map((i) => i.soundId), 'items');
  const playlists = body.playlists ?? [];
  checkPlaylists(user.id, body.kind ?? 'mix', body.isPublic ?? false, playlists);
  if (body.sceneIds) assertOwned(scenes, user.id, body.sceneIds, 'sceneIds');
  if (body.categoryIds) assertOwnCategories(user.id, body.categoryIds);
  const illustration = body.illustration ? illustrationValues(body.illustration, user.id) : undefined;

  const now = new Date();
  const row = db.transaction(() => {
    const inserted = db
      .insert(mixes)
      .values({
        id,
        ownerId: user.id,
        name: body.name,
        description: body.description ?? null,
        isPublic: body.isPublic ?? false,
        kind: body.kind ?? 'mix',
        crossfadeSec: body.kind === 'playlist' ? (body.crossfadeSec ?? 0) : null,
        ...illustration,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    replaceItems(id, items);
    replacePlaylists(id, playlists);
    if (body.sceneIds) setMixScenes(id, body.sceneIds);
    setTags('mix', user.id, id, body);
    return inserted;
  });
  return mixFor(user.id, { ...row, addedCount: 0 }, 'owner');
}

export function mixesRoutes(app: FastifyInstance) {
  app.get('/api/mixes', {
    schema: {
      tags: ['mixes'],
      summary: 'List mixes',
      description: 'Returns the mixes the user owns and the public mixes they added from the library.',
      response: {
        200: { type: 'array', items: mixResponse },
      },
    },
  }, async (request) => {
    const user = await requireUser(request);
    return listMixes(user);
  });

  app.get('/api/mixes/:id', {
    schema: {
      tags: ['mixes'],
      summary: 'Get mix',
      description: 'Returns a single mix the user owns or added, with its items.',
      params: idParams,
      response: { 200: mixResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const { row, access } = usableMix(user.id, id);
    return mixFor(user.id, row, access);
  });

  app.post('/api/mixes', {
    schema: {
      tags: ['mixes'],
      summary: 'Create mix',
      description:
        'Creates a mix. Its sounds may be the user\'s own or added from the library; a public mix may only hold public sounds.',
      body: {
        ...mixBody,
        properties: {
          ...mixBody.properties,
          kind: { type: 'string', enum: ['mix', 'playlist'], description: 'Set once; default mix' },
        },
        required: ['name'],
      },
      response: { 201: mixResponse },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const body = parse(createMixSchema, request.body);
    return reply.code(201).send(createMix(user, body));
  });

  /**
   * `items`, when present, replaces the whole list. A user who added the mix from the
   * library may only send `sceneIds`.
   */
  app.patch('/api/mixes/:id', {
    schema: {
      tags: ['mixes'],
      summary: 'Update mix',
      description:
        'Updates a mix. The owner may change every field; `items` replaces the whole list. A user who added the mix from the library may only change `sceneIds` (their own scenes), `synonyms` and `categoryIds` (their own).',
      params: idParams,
      body: mixBody,
      response: { 200: mixResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const { row: current, access } = usableMix(user.id, id);
    const body = parse(updateMixSchema, request.body);
    if (body.categoryIds) assertOwnCategories(user.id, body.categoryIds);

    if (access !== 'owner') {
      const sent = Object.keys(request.body as object);
      if (sent.some((key) => !ADDED_FIELDS.has(key))) {
        throw forbidden('Only the owner of this mix can change it');
      }
      if (body.sceneIds) assertOwned(scenes, user.id, body.sceneIds, 'sceneIds');
      db.transaction(() => {
        if (body.sceneIds) setMixScenes(current.id, body.sceneIds);
        setTags('mix', user.id, current.id, body);
      });
      return mixFor(user.id, current, access);
    }

    const items = body.items ? buildItems(user, current.id, body.items) : undefined;
    const willBePublic = body.isPublic ?? current.isPublic;
    // Unpublishing a playlist takes it out of every public mix that holds it, the owner's own
    // included; those mixes stay public (prune). Its private status is never passed on.
    if (willBePublic) {
      assertAllPublic((items ?? itemsOf(current.id)).map((i) => i.soundId), 'items');
    }
    const playlists = body.playlists;
    checkPlaylists(
      user.id,
      current.kind,
      willBePublic,
      playlists ?? playlistsByMix([current.id]).get(current.id) ?? [],
    );
    if (body.sceneIds) assertOwned(scenes, user.id, body.sceneIds, 'sceneIds');
    const illustration = body.illustration ? illustrationValues(body.illustration, user.id) : undefined;

    const row = db.transaction(() => {
      if (items) replaceItems(current.id, items);
      if (playlists) replacePlaylists(current.id, playlists);
      if (body.sceneIds) setMixScenes(current.id, body.sceneIds);
      setTags('mix', user.id, current.id, body);
      return db
        .update(mixes)
        .set({
          ...(body.name ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.agentDescription !== undefined ? { agentDescription: body.agentDescription } : {}),
          ...(body.isPublic !== undefined ? { isPublic: body.isPublic } : {}),
          ...(body.crossfadeSec !== undefined && current.kind === 'playlist'
            ? { crossfadeSec: body.crossfadeSec }
            : {}),
          ...illustration,
          updatedAt: new Date(),
        })
        .where(eq(mixes.id, current.id))
        .returning()
        .get();
    });
    // Unpublishing, or dropping sounds or playlists others only reached through this mix.
    if ((current.isPublic && !row.isPublic) || items || playlists) prune();
    if (illustration && current.imageKey !== row.imageKey) await releaseImages([current.imageKey]);
    // Unpublishing takes the mix out of everyone's library, so what it reports is 0.
    return mixFor(
      user.id,
      { ...row, addedCount: current.isPublic && !row.isPublic ? 0 : current.addedCount },
      'owner',
    );
  });

  app.put('/api/mixes/:id/volumes', {
    schema: {
      tags: ['mixes'],
      summary: 'Set my volumes in a mix',
      description:
        "For a mix added from the library: the user's own volume of each of its sounds, by sound id. The owner's volumes are kept. Replaces the volumes set before.",
      params: idParams,
      body: {
        type: 'object',
        required: ['volumes'],
        properties: {
          volumes: { type: 'object', additionalProperties: { type: 'number', minimum: 0, maximum: 1 } },
        },
      },
      response: { 200: mixResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const { row, access } = usableMix(user.id, id);
    if (access === 'owner') throw invalid('The owner sets volumes on the mix itself');
    const { volumes } = parse(mixVolumesSchema, request.body);
    const inMix = new Set(itemsOf(row.id).map((i) => i.soundId));
    const unknown = Object.keys(volumes).filter((soundId) => !inMix.has(soundId));
    if (unknown.length > 0) {
      throw invalid('Unknown id', { volumes: 'Contains a sound that is not in this mix' });
    }
    db.transaction(() => {
      db.delete(mixVolumes)
        .where(and(eq(mixVolumes.userId, user.id), eq(mixVolumes.mixId, row.id)))
        .run();
      const values = Object.entries(volumes).map(([soundId, volume]) => ({
        userId: user.id,
        mixId: row.id,
        soundId,
        volume,
      }));
      if (values.length > 0) db.insert(mixVolumes).values(values).run();
    });
    return mixFor(user.id, row, access);
  });

  /** Deletes the mix. A public mix is also taken out of every library that added it. */
  app.delete('/api/mixes/:id', {
    schema: {
      tags: ['mixes'],
      summary: 'Delete mix',
      description: 'Permanently deletes a mix. Its sounds are kept. Only its owner can.',
      params: idParams,
      response: {
        204: { type: 'null', description: 'Mix deleted' },
      },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const { row, access } = usableMix(user.id, id);
    if (access !== 'owner') throw forbidden('Only the owner of this mix can delete it');
    db.delete(mixes).where(eq(mixes.id, row.id)).run();
    prune();
    await releaseImages([row.imageKey]);
    return reply.code(204).send();
  });
}
