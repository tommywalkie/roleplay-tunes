/**
 * Discover, the public catalog: every public sound and mix, from any account, with how the
 * caller relates to each. Adding one to your own library is `library.ts`.
 */
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Access, DiscoverCatalog } from '@dnd/shared';
import { requireUser } from '../auth.js';
import { db } from '../db/index.js';
import { mixes, sounds } from '../db/schema.js';
import {
  addedMixIds,
  addedSoundIds,
  mixColumns,
  mixVolumesOf,
  ownerAvatars,
  ownerNames,
  soundColumns,
  soundLoopsOf,
  soundVolumesOf,
} from '../sharing.js';
import { tagsOfMany } from '../tags.js';
import { sceneIdsByMix, sceneIdsBySound } from './common.js';
import { itemsByMix, mixResponse, playlistsByMix, toMix } from './mixes.js';
import { soundResponse, toSound } from './sounds.js';

export function discoverRoutes(app: FastifyInstance) {
  app.get('/api/discover', {
    schema: {
      tags: ['discover'],
      summary: 'Public catalog',
      description:
        'Every public sound and mix, with how the user relates to each: owner, added, or available to add.',
      response: {
        200: {
          type: 'object',
          properties: {
            sounds: { type: 'array', items: soundResponse },
            mixes: { type: 'array', items: mixResponse },
          },
        },
      },
    },
  }, async (request): Promise<DiscoverCatalog> => {
    const user = await requireUser(request);
    const soundRows = db
      .select(soundColumns)
      .from(sounds)
      .where(eq(sounds.isPublic, true))
      .orderBy(sounds.name)
      .all();
    const mixRows = db
      .select(mixColumns)
      .from(mixes)
      .where(eq(mixes.isPublic, true))
      .orderBy(mixes.name)
      .all();
    const names = ownerNames([...soundRows, ...mixRows].map((r) => r.ownerId));
    const avatars = ownerAvatars([...soundRows, ...mixRows].map((r) => r.ownerId));
    const usedSounds = addedSoundIds(user.id);
    const usedMixes = addedMixIds(user.id);
    const soundScenes = sceneIdsBySound(user.id);
    const mixScenes = sceneIdsByMix(user.id);
    const soundVolumes = soundVolumesOf(user.id);
    const soundLoops = soundLoopsOf(user.id);
    const mixVolumes = mixVolumesOf(user.id);
    const items = itemsByMix(mixRows.map((r) => r.id));
    const playlists = playlistsByMix(mixRows.map((r) => r.id));
    const soundTags = tagsOfMany('sound', user.id, new Map(soundRows.map((r) => [r.id, r.ownerId])));
    const mixTags = tagsOfMany('mix', user.id, new Map(mixRows.map((r) => [r.id, r.ownerId])));

    const accessOf = (ownerId: string, added: boolean): Access =>
      ownerId === user.id ? 'owner' : added ? 'added' : 'available';

    return {
      sounds: soundRows.map((row) => {
        const access = accessOf(row.ownerId, usedSounds.has(row.id));
        return toSound(row, {
          access,
          ownerName: names.get(row.ownerId) ?? '',
          ownerAvatarUrl: avatars.get(row.ownerId) ?? null,
          sceneIds: soundScenes.get(row.id) ?? [],
          volume: access === 'owner' ? undefined : soundVolumes.get(row.id),
          loop: access === 'owner' ? undefined : soundLoops.get(row.id),
          ...soundTags(row.id),
        });
      }),
      mixes: mixRows.map((row) => {
        const access = accessOf(row.ownerId, usedMixes.has(row.id));
        return toMix(row, items.get(row.id) ?? [], {
          access,
          ownerName: names.get(row.ownerId) ?? '',
          ownerAvatarUrl: avatars.get(row.ownerId) ?? null,
          sceneIds: mixScenes.get(row.id) ?? [],
          volumes: access === 'owner' ? undefined : mixVolumes.get(row.id),
          playlists: playlists.get(row.id),
          ...mixTags(row.id),
        });
      }),
    };
  });
}
