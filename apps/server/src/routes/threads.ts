import { saveThreadSchema, type ThreadSummary } from '@dnd/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { db } from '../db/index.js';
import { assistantThreads as threads } from '../db/schema.js';
import { conflict, forbidden, notFound, parse } from '../errors.js';

const path = '/api/ai/threads';
const params = z.object({ id: z.uuid() });
const query = z.object({ q: z.string().trim().default('') });
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const owned = (owner: string, id: string) => and(eq(threads.owner, owner), eq(threads.id, id));

export function threadRoutes(app: FastifyInstance) {
  app.get(
    path,
    {
      schema: {
        tags: ['ai'],
        summary: 'Search my Assistant chats',
        querystring: { type: 'object', properties: { q: { type: 'string' } } },
      },
    },
    async (request, reply) => {
      const user = await requireUser(request);
      const { q } = parse(query, request.query);
      reply.header('cache-control', 'no-store');
      const rows: ThreadSummary[] = db
        .select({
          id: threads.id,
          title: threads.title,
          updatedAt: threads.updatedAt,
          revision: threads.revision,
        })
        .from(threads)
        .where(
          and(
            eq(threads.owner, user.id),
            q ? sql`instr(${threads.searchable}, ${fold(q)}) > 0` : undefined,
          ),
        )
        .orderBy(desc(threads.updatedAt), desc(threads.id))
        .all();
      return { threads: rows };
    },
  );
  app.get(
    `${path}/:id`,
    { schema: { tags: ['ai'], summary: 'Read one of my Assistant chats' } },
    async (request, reply) => {
      const user = await requireUser(request);
      const { id } = parse(params, request.params);
      const row = db
        .select({ content: threads.content, revision: threads.revision })
        .from(threads)
        .where(owned(user.id, id))
        .get();
      if (!row) throw notFound('Chat');
      reply.header('cache-control', 'no-store');
      return { id, revision: row.revision, ...JSON.parse(row.content) };
    },
  );
  app.put(
    `${path}/:id`,
    {
      bodyLimit: 16 * 1024 * 1024,
      schema: {
        tags: ['ai'],
        summary: 'Save a completed or stopped Assistant chat',
        body: {
          type: 'object',
          required: ['revision', 'turns', 'actions'],
          properties: {
            revision: { type: 'integer' },
            turns: { type: 'array', items: { type: 'object' } },
            actions: { type: 'array', items: { type: 'object' } },
          },
        },
      },
    },
    async (request) => {
      const user = await requireUser(request);
      if (!user.aiEnabled) throw forbidden('Assistant is disabled');
      const { id } = parse(params, request.params);
      const { revision, turns, actions } = parse(saveThreadSchema, request.body);
      const data = {
        title: turns[0].question.replace(/\s+/g, ' ').trim().slice(0, 100),
        updatedAt: Date.now(),
        revision: revision + 1,
        content: JSON.stringify({ turns, actions }),
        searchable: fold(
          turns
            .flatMap((t) => [
              t.question,
              t.provider,
              t.model,
              t.error,
              ...t.steps.map((s) =>
                s.kind === 'tool' ? `${s.name}\n${s.input}\n${s.output}` : s.text,
              ),
            ])
            .join('\n'),
        ),
      };
      // Never upsert a stale chat after another device cleared history.
      const write =
        revision === 0
          ? db
              .insert(threads)
              .values({ owner: user.id, id, ...data })
              .onConflictDoNothing()
              .run()
          : db
              .update(threads)
              .set(data)
              .where(and(owned(user.id, id), eq(threads.revision, revision)))
              .run();
      if (!write.changes) throw conflict('This chat was changed or cleared on another device');
      return { revision: data.revision };
    },
  );
  app.delete(
    `${path}/:id`,
    { schema: { tags: ['ai'], summary: 'Delete one of my Assistant chats' } },
    async (request, reply) => {
      const user = await requireUser(request);
      const { id } = parse(params, request.params);
      const removed = db.delete(threads).where(owned(user.id, id)).run();
      if (!removed.changes) throw notFound('Chat');
      return reply.code(204).send();
    },
  );
  app.delete(
    path,
    { schema: { tags: ['ai'], summary: 'Clear all my Assistant chats' } },
    async (request, reply) => {
      const user = await requireUser(request);
      db.delete(threads).where(eq(threads.owner, user.id)).run();
      return reply.code(204).send();
    },
  );
}
