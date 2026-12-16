import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  assistantPreferencesSchema,
  deleteMeSchema,
  roleSchema,
  setAiEnabledSchema,
  updateMeSchema,
  type AssistantPreferences,
  type Me,
  type PublicSettings,
} from '@dnd/shared';
import { requireUser, type UserRow } from '../auth.js';
import { removeIntegrations } from '../ai.js';
import { changelogUnseen, markChangelogSeen } from '../changelog.js';
import { db } from '../db/index.js';
import { images, users } from '../db/schema.js';
import { invalid, parse } from '../errors.js';
import { effectiveLimits, signupsOpen, usageOf } from '../settings.js';
import { avatarUrl, detachImagesOf, prune, releaseImages } from '../sharing.js';
import { removeUserFiles, storeImage } from '../storage.js';

export function toMe(user: UserRow): Me {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: roleSchema.catch('user').parse(user.role),
    limits: effectiveLimits(user),
    usage: usageOf(user.id),
    termsAcceptedAt: user.termsAcceptedAt?.toISOString() ?? null,
    changelogUnseen: changelogUnseen(user.changelogSeenVersion ?? null),
    avatarUrl: avatarUrl(user.avatarKey),
    aiEnabled: user.aiEnabled ?? false,
    aiDefaultProvider: user.aiDefaultProvider ?? null,
    aiPreferences: user.aiPreferences
      ? (assistantPreferencesSchema.parse(JSON.parse(user.aiPreferences)) as AssistantPreferences)
      : null,
  };
}

/** What `/api/me` returns. Every key must be named, or the serializer strips it. */
const meResponse = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    email: { type: 'string' },
    name: { type: 'string' },
    role: { type: 'string', enum: ['user', 'admin'] },
    limits: { type: 'object', additionalProperties: true },
    usage: { type: 'object', additionalProperties: true },
    // Stripped, the rules dialog would never close: the client would read the
    // acceptance as missing forever. The same goes for the changelog.
    termsAcceptedAt: { type: 'string', format: 'date-time', nullable: true },
    changelogUnseen: { type: 'boolean' },
    avatarUrl: { type: 'string', nullable: true, description: 'The profile picture, or null' },
    aiEnabled: { type: 'boolean', description: 'Whether the user turned on the AI features' },
    aiDefaultProvider: { type: 'string', nullable: true, description: 'The default AI integration' },
    aiPreferences: { type: ['object', 'null'], additionalProperties: true, description: 'The assistant permissions, or null' },
  },
} as const;

/** Removes a user, every row they own (by cascade) and every file they own. */
export async function deleteUser(userId: string): Promise<void> {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (user?.role === 'admin') {
    const adminCount = db
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(eq(users.role, 'admin'))
      .get()?.count ?? 0;
    if (adminCount <= 1) {
      throw new Error('Cannot delete the last admin');
    }
  }
  detachImagesOf(userId);
  db.delete(users).where(eq(users.id, userId)).run();
  removeIntegrations(userId);
  prune();
  await removeUserFiles(userId);
}

export function accountRoutes(app: FastifyInstance) {
  /** What the sign-in screen needs before anyone is signed in. */
  app.get('/api/settings/public', {
    schema: {
      tags: ['account'],
      summary: 'Public settings',
      description: 'Returns public settings such as whether sign-ups are open.',
      response: {
        200: {
          type: 'object',
          properties: {
            signupsOpen: { type: 'boolean' },
          },
        },
      },
    },
  }, async (): Promise<PublicSettings> => {
    return { signupsOpen: signupsOpen() };
  });

  app.get('/api/me', {
    schema: {
      tags: ['account'],
      summary: 'Current user',
      description: 'Returns the authenticated user profile and limits.',
      response: { 200: meResponse },
    },
  }, async (request) => toMe(await requireUser(request)));

  app.post('/api/me/changelog-seen', {
    schema: {
      tags: ['account'],
      summary: 'Mark the changelog as seen',
      description:
        'Records that the user has seen every release note this server has now. The server ' +
        'decides which version that is, so a client that has not reloaded cannot set an old one.',
      response: { 200: meResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    markChangelogSeen(user.id);
    return toMe(db.select().from(users).where(eq(users.id, user.id)).get() ?? user);
  });

  app.patch('/api/me', {
    schema: {
      tags: ['account'],
      summary: 'Update my account',
      description:
        'Changes the name the user goes by: the one shown on their shared sounds and mixes. 1 to 100 characters, no control characters.',
      body: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string', maxLength: 100 } },
      },
      response: { 200: meResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const { name } = parse(updateMeSchema, request.body);
    const row = db
      .update(users)
      .set({ name, updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning()
      .get();
    return toMe(row);
  });

  app.patch('/api/me/ai', {
    schema: {
      tags: ['account'],
      summary: 'Toggle AI features',
      description:
        'Toggle Assistant and choose a personal integration.',
      body: {
        type: 'object',
        required: ['enabled'],
        properties: {
          enabled: { type: 'boolean' },
          defaultProvider: { type: 'string', nullable: true },
          preferences: { type: ['object', 'null'], additionalProperties: true },
        },
      },
      response: { 200: meResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const { enabled, defaultProvider, preferences } = parse(setAiEnabledSchema, request.body);
    const row = db
      .update(users)
      .set({
        aiEnabled: enabled,
        ...(defaultProvider !== undefined ? { aiDefaultProvider: defaultProvider } : {}),
        ...(preferences !== undefined
          ? { aiPreferences: preferences === null ? null : JSON.stringify(preferences) }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning()
      .get();
    return toMe(row);
  });

  app.delete('/api/me', {
    schema: {
      tags: ['account'],
      summary: 'Delete account',
      description: 'Deletes the authenticated user account after confirming the email.',
      body: {
        type: 'object',
        required: ['email'],
        properties: {
          email: { type: 'string', description: 'Account email to confirm deletion' },
        },
      },
      response: {
        204: { type: 'null', description: 'Account deleted' },
      },
    },
  }, async (request, reply) => {
    const user = await requireUser(request);
    const { email } = parse(deleteMeSchema, request.body);
    if (email.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw invalid('Invalid request', { email: 'Does not match the account email' });
    }
    await deleteUser(user.id);
    return reply.code(204).send();
  });

  app.put('/api/me/avatar', {
    schema: {
      tags: ['account'],
      summary: 'Upload my profile picture',
      description:
        'Sets the profile picture shown on the Profile page and beside everything the user ' +
        'shares. Multipart form with the image in the "file" field (JPEG, PNG or WebP), ' +
        're-encoded like item images. Replaces any previous picture.',
      consumes: ['multipart/form-data'],
      body: {
        type: 'object',
        required: ['file'],
        properties: {
          file: { type: 'string', format: 'binary', description: 'Image file (JPEG, PNG, WebP)' },
        },
      },
      response: { 200: meResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const limit = effectiveLimits(user).imageFileBytes;
    if (!request.isMultipart()) throw invalid('Expected multipart/form-data with a "file" part');
    const part = await request.file({ limits: { fileSize: limit, files: 1 } });
    if (!part) throw invalid('Expected multipart/form-data with a "file" part');

    const image = await storeImage(part.file, limit, user.id);
    let row: UserRow;
    try {
      row = db.transaction(() => {
        db.insert(images)
          .values({ key: image.key, ownerId: user.id, bytes: image.bytes, createdAt: new Date() })
          .run();
        return db
          .update(users)
          .set({ avatarKey: image.key, updatedAt: new Date() })
          .where(eq(users.id, user.id))
          .returning()
          .get();
      });
    } catch (error) {
      await image.cleanup();
      throw error;
    }
    await releaseImages([user.avatarKey]);
    return toMe(row);
  });

  app.delete('/api/me/avatar', {
    schema: {
      tags: ['account'],
      summary: 'Remove my profile picture',
      description: 'Goes back to the initials. The file is deleted unless an item still shows it.',
      response: { 200: meResponse },
    },
  }, async (request) => {
    const user = await requireUser(request);
    const row = db
      .update(users)
      .set({ avatarKey: null, updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning()
      .get();
    await releaseImages([user.avatarKey]);
    return toMe(row);
  });
}
