/**
 * The user's own library, for what other accounts made public (found through Discover, see
 * `discover.ts`): adding one lets you use it without copying it. It stays its owner's, and does
 * not count against your storage.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth.js';
import { db } from '../db/index.js';
import { libraryMixes, librarySounds, mixItems, mixes, sounds } from '../db/schema.js';
import { conflict, notFound } from '../errors.js';
import { addedMixIds, directlyAddedSoundIds, prune } from '../sharing.js';

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** A public item that someone else owns, or "not found". */
function othersPublic(table: typeof sounds | typeof mixes, userId: string, id: string, what: string) {
  const row = db
    .select({ id: table.id, ownerId: table.ownerId })
    .from(table)
    .where(and(eq(table.id, id), eq(table.isPublic, true)))
    .get();
  if (!row) throw notFound(what);
  if (row.ownerId === userId) throw conflict(`This ${what.toLowerCase()} is already yours`);
  return row;
}

export function libraryRoutes(app: FastifyInstance) {
  app.put('/api/library/sounds/:id', {
    schema: {
      tags: ['library'],
      summary: 'Add a sound to my library',
      description: 'Adds a public sound of another account to the user\'s library.',
      params: idParams,
      response: { 204: { type: 'null', description: 'Added' } },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    othersPublic(sounds, user.id, id, 'Sound');
    db.insert(librarySounds)
      .values({ userId: user.id, soundId: id, createdAt: new Date() })
      .onConflictDoNothing()
      .run();
    return reply.code(204).send();
  });

  app.delete('/api/library/sounds/:id', {
    schema: {
      tags: ['library'],
      summary: 'Remove a sound from my library',
      description:
        'Removes an added sound from the user\'s library, mixes and scenes. Refused while a mix of the library holds it.',
      params: idParams,
      response: { 204: { type: 'null', description: 'Removed' } },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    if (!directlyAddedSoundIds(user.id).has(id)) throw notFound('Sound');
    // All or nothing: while a mix the user added (or a playlist that came with one) holds the
    // sound, nothing changes. Those mixes are not theirs and need it.
    const added = [...addedMixIds(user.id)];
    const viaMix =
      added.length === 0
        ? undefined
        : db
            .select({ name: mixes.name })
            .from(mixItems)
            .innerJoin(mixes, eq(mixes.id, mixItems.mixId))
            .where(and(inArray(mixItems.mixId, added), eq(mixItems.soundId, id)))
            .get();
    if (viaMix) {
      throw conflict('A mix in your library uses this sound', {
        sound: `Remove "${viaMix.name}" from your library first`,
      });
    }
    db.delete(librarySounds)
      .where(and(eq(librarySounds.userId, user.id), eq(librarySounds.soundId, id)))
      .run();
    prune();
    return reply.code(204).send();
  });

  app.put('/api/library/mixes/:id', {
    schema: {
      tags: ['library'],
      summary: 'Add a mix to my library',
      description:
        'Adds a public mix of another account to the user\'s library. Its sounds come with it.',
      params: idParams,
      response: { 204: { type: 'null', description: 'Added' } },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    othersPublic(mixes, user.id, id, 'Mix');
    db.insert(libraryMixes)
      .values({ userId: user.id, mixId: id, createdAt: new Date() })
      .onConflictDoNothing()
      .run();
    return reply.code(204).send();
  });

  app.delete('/api/library/mixes/:id', {
    schema: {
      tags: ['library'],
      summary: 'Remove a mix from my library',
      description:
        'Removes an added mix from the user\'s library and scenes, with the sounds that came only through it.',
      params: idParams,
      response: { 204: { type: 'null', description: 'Removed' } },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { id } = request.params as { id: string };
    const removed = db
      .delete(libraryMixes)
      .where(and(eq(libraryMixes.userId, user.id), eq(libraryMixes.mixId, id)))
      .run();
    if (removed.changes === 0) throw notFound('Mix');
    prune();
    return reply.code(204).send();
  });
}
