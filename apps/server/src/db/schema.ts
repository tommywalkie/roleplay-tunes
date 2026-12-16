/**
 * Data model. Every sound, mix and scene belongs to exactly one user; public sounds and
 * mixes can also be added to the library of other users.
 */
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });

// Auth tables. Field names match Better Auth's core schema and its admin plugin.

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').unique().notNull(),
  emailVerified: integer('emailVerified', { mode: 'boolean' }).notNull(),
  image: text('image'),
  createdAt: timestamp('createdAt').notNull(),
  updatedAt: timestamp('updatedAt').notNull(),
  // Admin plugin. `banned` is what the product calls "disabled".
  role: text('role').notNull().default('user'),
  banned: integer('banned', { mode: 'boolean' }).notNull().default(false),
  banReason: text('banReason'),
  banExpires: timestamp('banExpires'),
  // Product fields.
  lastActiveAt: timestamp('lastActiveAt'),
  /** When the user accepted the server rules. Null while they never did, or accepted an
   * older version: the current version is a server setting, not a copy of this. */
  termsAcceptedAt: timestamp('termsAcceptedAt'),
  /** The newest changelog version the user has seen. Only moves forward. */
  changelogSeenVersion: text('changelogSeenVersion'),
  /**
   * Key of the user's profile picture in `images`, or null. Not Better Auth's own `image`
   * field: its update and sign-up endpoints let a client write that one, and a picture must
   * only ever be one the server stored for this user.
   */
  avatarKey: text('avatarKey'),
  /**
   * Whether the user turned on the AI features. Nullable on purpose: drizzle-kit push empties a
   * table when it adds a NOT NULL column whose default is falsy (0), so a new column on a table
   * with data is never NOT NULL 0. Null reads as false.
   */
  aiEnabled: integer('aiEnabled', { mode: 'boolean' }),
  /** The AI provider this user picks as the default integration; null is none. */
  aiDefaultProvider: text('aiDefaultProvider'),
  /**
   * The assistant's permissions for this user, as JSON (`AssistantPreferences`): what each
   * tool and each plugin may do without asking. Null until they change something; null reads
   * as every default. Nullable on purpose, like every new column on a table with data.
   */
  aiPreferences: text('aiPreferences'),
  // Per-user limit overrides. Null means "use the server default".
  limitStorageBytes: integer('limitStorageBytes'),
  limitAudioFileBytes: integer('limitAudioFileBytes'),
  limitAudioDurationSec: integer('limitAudioDurationSec'),
  limitImageFileBytes: integer('limitImageFileBytes'),
  limitMixItems: integer('limitMixItems'),
});

export const assistantThreads = sqliteTable('assistant_threads', {
  owner: text('owner').notNull().references(() => users.id, { onDelete: 'cascade' }),
  id: text('id').notNull(),
  title: text('title').notNull(),
  revision: integer('revision').notNull(),
  updatedAt: integer('updatedAt').notNull(),
  content: text('content').notNull(),
  searchable: text('searchable').notNull(),
}, (t) => [primaryKey({ columns: [t.owner, t.id] }), index('assistant_recent').on(t.owner, t.updatedAt)]);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expiresAt').notNull(),
    token: text('token').unique().notNull(),
    createdAt: timestamp('createdAt').notNull(),
    updatedAt: timestamp('updatedAt').notNull(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonatedBy'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const accounts = sqliteTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('accountId').notNull(),
    providerId: text('providerId').notNull(),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: timestamp('accessTokenExpiresAt'),
    refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('createdAt').notNull(),
    updatedAt: timestamp('updatedAt').notNull(),
  },
  (t) => [index('accounts_user_idx').on(t.userId)],
);

export const verifications = sqliteTable(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expiresAt').notNull(),
    createdAt: timestamp('createdAt').notNull(),
    updatedAt: timestamp('updatedAt').notNull(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
);

// Domain tables

/** Illustration columns shared by sounds, mixes and scenes. */
const illustrationColumns = {
  illustrationType: text('illustrationType', { enum: ['none', 'icon', 'image'] })
    .notNull()
    .default('none'),
  iconId: text('iconId'),
  iconSvg: text('iconSvg'),
  imageKey: text('imageKey'),
  imageBytes: integer('imageBytes').notNull().default(0),
};

const PLAY_MODES = ['loop', 'oneshot', 'recurring'] as const;

export const sounds = sqliteTable(
  'sounds',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    /** A description written for AI assistants, telling them what the sound is for. */
    agentDescription: text('agentDescription'),
    /**
     * Whether the audio was generated by an AI. Nullable on purpose, like every new column on
     * a table with data: a NOT NULL boolean defaulting to false is a falsy default, and
     * drizzle-kit push empties a table to add one (see crossfadeSec above).
     */
    aiGenerated: integer('aiGenerated', { mode: 'boolean' }),
    license: text('license'),
    artists: text('artists'),
    year: text('year'),
    movie: text('movie'),
    game: text('game'),
    tv: text('tv'),
    album: text('album'),
    url: text('url'),
    isPublic: integer('isPublic', { mode: 'boolean' }).notNull().default(false),
    fileKey: text('fileKey').notNull(),
    mimeType: text('mimeType').notNull(),
    sizeBytes: integer('sizeBytes').notNull(),
    durationSec: real('durationSec').notNull(),
    defaultMode: text('defaultMode', { enum: PLAY_MODES }).notNull(),
    defaultVolume: real('defaultVolume').notNull(),
    /** Playback markers in seconds; null is the usual edge (0, duration, or the track edge). */
    trackStartSec: real('trackStartSec'),
    trackEndSec: real('trackEndSec'),
    loopStartSec: real('loopStartSec'),
    loopEndSec: real('loopEndSec'),
    crossfadeSec: real('crossfadeSec'),
    intervalMinSec: real('intervalMinSec').notNull(),
    intervalMaxSec: real('intervalMaxSec').notNull(),
    volumeVariation: real('volumeVariation').notNull().default(0),
    ...illustrationColumns,
    /**
     * Set for a sound linked to a file of a local folder (`local_files.id`): its audio is that
     * file, never copied, and `fileKey` is `local:<id>`. No foreign key: the sound outlives the
     * file and the folder, and shows as unavailable once they are gone.
     */
    localFileId: text('localFileId'),
    createdAt: timestamp('createdAt').notNull(),
    updatedAt: timestamp('updatedAt').notNull(),
  },
  (t) => [
    index('sounds_owner_idx').on(t.ownerId),
    index('sounds_public_idx').on(t.isPublic),
    index('sounds_local_file_idx').on(t.localFileId),
  ],
);

export const mixes = sqliteTable(
  'mixes',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    /** A description written for AI assistants, telling them what the mix is for. */
    agentDescription: text('agentDescription'),
    isPublic: integer('isPublic', { mode: 'boolean' }).notNull().default(false),
    /** 'mix': its sounds play together. 'playlist': its sounds play one after another. */
    kind: text('kind', { enum: ['mix', 'playlist'] })
      .notNull()
      .default('mix'),
    /**
     * For a playlist: crossfade between its sounds, in seconds; null or 0 = back to back.
     * Nullable on purpose: drizzle-kit push empties a table when it adds a NOT NULL column
     * whose default is falsy (0), so a new column on a table with data is never NOT NULL 0.
     */
    crossfadeSec: real('crossfadeSec'),
    ...illustrationColumns,
    createdAt: timestamp('createdAt').notNull(),
    updatedAt: timestamp('updatedAt').notNull(),
  },
  (t) => [index('mixes_owner_idx').on(t.ownerId), index('mixes_public_idx').on(t.isPublic)],
);

export const mixItems = sqliteTable(
  'mix_items',
  {
    id: text('id').primaryKey(),
    mixId: text('mixId')
      .notNull()
      .references(() => mixes.id, { onDelete: 'cascade' }),
    soundId: text('soundId')
      .notNull()
      .references(() => sounds.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    mode: text('mode', { enum: PLAY_MODES }).notNull(),
    volume: real('volume').notNull(),
    intervalMinSec: real('intervalMinSec').notNull(),
    intervalMaxSec: real('intervalMaxSec').notNull(),
    volumeVariation: real('volumeVariation').notNull().default(0),
    /** This item's own loop markers; null means the sound's own values are used. */
    trackStartSec: real('trackStartSec'),
    trackEndSec: real('trackEndSec'),
    loopStartSec: real('loopStartSec'),
    loopEndSec: real('loopEndSec'),
    crossfadeSec: real('crossfadeSec'),
  },
  (t) => [
    uniqueIndex('mix_items_position_idx').on(t.mixId, t.position),
    uniqueIndex('mix_items_sound_idx').on(t.mixId, t.soundId),
    index('mix_items_by_sound_idx').on(t.soundId),
  ],
);

export const scenes = sqliteTable(
  'scenes',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    ...illustrationColumns,
    createdAt: timestamp('createdAt').notNull(),
  },
  (t) => [index('scenes_owner_idx').on(t.ownerId)],
);

export const sceneSounds = sqliteTable(
  'scene_sounds',
  {
    sceneId: text('sceneId')
      .notNull()
      .references(() => scenes.id, { onDelete: 'cascade' }),
    soundId: text('soundId')
      .notNull()
      .references(() => sounds.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.sceneId, t.soundId] }),
    index('scene_sounds_by_sound_idx').on(t.soundId),
  ],
);

export const sceneMixes = sqliteTable(
  'scene_mixes',
  {
    sceneId: text('sceneId')
      .notNull()
      .references(() => scenes.id, { onDelete: 'cascade' }),
    mixId: text('mixId')
      .notNull()
      .references(() => mixes.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.sceneId, t.mixId] }),
    index('scene_mixes_by_mix_idx').on(t.mixId),
  ],
);

/**
 * Uploaded illustration files. Several items, of several accounts, may show the same
 * image: the file stays while any item uses it, and counts against the storage of the
 * account that uploaded it.
 */
export const images = sqliteTable(
  'images',
  {
    key: text('key').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bytes: integer('bytes').notNull(),
    /**
     * For a cover taken from a local folder's file: the hash of that picture, so saving more
     * tracks of the same album reuses the user's one copy instead of storing it again.
     */
    sourceHash: text('sourceHash'),
    createdAt: timestamp('createdAt').notNull(),
  },
  (t) => [
    index('images_owner_idx').on(t.ownerId),
    index('images_owner_source_idx').on(t.ownerId, t.sourceHash),
  ],
);

/**
 * A folder of the server an administrator offers as a source in Discover. Its files are used
 * where they are: a sound saved from it links to the file.
 */
export const localSources = sqliteTable('local_sources', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  /** What the folder is for, written for AI assistants. */
  agentDescription: text('agentDescription'),
  /** Absolute path on the server (inside the container, under Docker). Never changes. */
  path: text('path').notNull(),
  ...illustrationColumns,
  /** When the last scan finished, and what stopped it if it failed. */
  scannedAt: timestamp('scannedAt'),
  scanError: text('scanError'),
  createdAt: timestamp('createdAt').notNull(),
});

/**
 * The scan index of a local folder: one row per readable audio file, with what its tags say.
 * A rescan reads a file again only when its size or modification time changed. The id is
 * derived from the folder and the path, so a file put back where it was links up again.
 */
export const localFiles = sqliteTable(
  'local_files',
  {
    id: text('id').primaryKey(),
    sourceId: text('sourceId')
      .notNull()
      .references(() => localSources.id, { onDelete: 'cascade' }),
    /** Path inside the folder, with `/` separators. */
    relPath: text('relPath').notNull(),
    sizeBytes: integer('sizeBytes').notNull(),
    mtimeMs: real('mtimeMs').notNull(),
    mimeType: text('mimeType').notNull(),
    durationSec: real('durationSec').notNull(),
    title: text('title').notNull(),
    artists: text('artists'),
    album: text('album'),
    year: text('year'),
    trackNo: integer('trackNo'),
    /** Hash of the embedded cover, stored once under `localCoversDir`; null without one. */
    coverHash: text('coverHash'),
    /** When the scan first found the file: the order of "Latest". */
    addedAt: timestamp('addedAt').notNull(),
  },
  (t) => [
    index('local_files_source_idx').on(t.sourceId, t.addedAt),
    index('local_files_album_idx').on(t.sourceId, t.album),
  ],
);

/** Public sounds a user added to their own library. */
export const librarySounds = sqliteTable(
  'library_sounds',
  {
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    soundId: text('soundId')
      .notNull()
      .references(() => sounds.id, { onDelete: 'cascade' }),
    createdAt: timestamp('createdAt').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.soundId] }),
    index('library_sounds_by_sound_idx').on(t.soundId),
  ],
);

/** Public mixes a user added to their own library. */
export const libraryMixes = sqliteTable(
  'library_mixes',
  {
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mixId: text('mixId')
      .notNull()
      .references(() => mixes.id, { onDelete: 'cascade' }),
    createdAt: timestamp('createdAt').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.mixId] }),
    index('library_mixes_by_mix_idx').on(t.mixId),
  ],
);

/** A user's own volume for a sound they did not upload. */
export const soundVolumes = sqliteTable(
  'sound_volumes',
  {
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    soundId: text('soundId')
      .notNull()
      .references(() => sounds.id, { onDelete: 'cascade' }),
    volume: real('volume').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.soundId] }),
    index('sound_volumes_by_sound_idx').on(t.soundId),
  ],
);

/**
 * Playlists a mix holds, beside its sounds: each plays as one more layer of the mix, its
 * sounds one after another. Only a mix ('mix' kind) holds playlists, never a playlist.
 */
export const mixPlaylists = sqliteTable(
  'mix_playlists',
  {
    mixId: text('mixId')
      .notNull()
      .references(() => mixes.id, { onDelete: 'cascade' }),
    playlistId: text('playlistId')
      .notNull()
      .references(() => mixes.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    volume: real('volume').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.mixId, t.playlistId] }),
    index('mix_playlists_by_playlist_idx').on(t.playlistId),
  ],
);

/**
 * A user's own loop settings for a sound they did not upload. Null fields follow the
 * owner's values. Used wherever they play the sound, except inside mixes they did not create.
 */
export const soundLoops = sqliteTable(
  'sound_loops',
  {
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    soundId: text('soundId')
      .notNull()
      .references(() => sounds.id, { onDelete: 'cascade' }),
    trackStartSec: real('trackStartSec'),
    trackEndSec: real('trackEndSec'),
    loopStartSec: real('loopStartSec'),
    loopEndSec: real('loopEndSec'),
    crossfadeSec: real('crossfadeSec'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.soundId] }),
    index('sound_loops_by_sound_idx').on(t.soundId),
  ],
);

/**
 * A user's own volume for one sound of a mix they did not create. Keyed by sound rather
 * than by mix item, since every edit of the mix recreates its items.
 */
export const mixVolumes = sqliteTable(
  'mix_volumes',
  {
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mixId: text('mixId')
      .notNull()
      .references(() => mixes.id, { onDelete: 'cascade' }),
    soundId: text('soundId')
      .notNull()
      .references(() => sounds.id, { onDelete: 'cascade' }),
    volume: real('volume').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.mixId, t.soundId] }),
    index('mix_volumes_by_mix_idx').on(t.mixId),
    index('mix_volumes_by_sound_idx').on(t.soundId),
  ],
);

// Synonyms and categories. Each belongs to the user who wrote it, and a user may put
// theirs on any sound, mix or scene they own or added. A link names no user: the
// synonym's or category's owner is the one who set it.

/** A user's synonyms, each text once per user. Deleted once no item carries it. */
export const synonyms = sqliteTable(
  'synonyms',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
  },
  (t) => [uniqueIndex('synonyms_owner_label_idx').on(t.ownerId, t.label)],
);

/** A user's categories, each name once per user. */
export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull(),
    iconId: text('iconId'),
    iconSvg: text('iconSvg'),
    createdAt: timestamp('createdAt').notNull(),
  },
  (t) => [uniqueIndex('categories_owner_name_idx').on(t.ownerId, t.name)],
);

/** Links from a synonym or category to one kind of item, removed with either end. */
function itemLinks<T extends typeof synonyms | typeof categories>(
  table: string,
  tagColumn: 'synonymId' | 'categoryId',
  tags: () => T,
  itemColumn: 'soundId' | 'mixId' | 'sceneId',
  items: () => typeof sounds | typeof mixes | typeof scenes,
) {
  return sqliteTable(
    table,
    {
      tagId: text(tagColumn)
        .notNull()
        .references(() => tags().id, { onDelete: 'cascade' }),
      itemId: text(itemColumn)
        .notNull()
        .references(() => items().id, { onDelete: 'cascade' }),
    },
    (t) => [
      primaryKey({ columns: [t.tagId, t.itemId] }),
      index(`${table}_by_item_idx`).on(t.itemId),
    ],
  );
}

export const soundSynonyms = itemLinks(
  'sound_synonyms',
  'synonymId',
  () => synonyms,
  'soundId',
  () => sounds,
);
export const mixSynonyms = itemLinks(
  'mix_synonyms',
  'synonymId',
  () => synonyms,
  'mixId',
  () => mixes,
);
export const sceneSynonyms = itemLinks(
  'scene_synonyms',
  'synonymId',
  () => synonyms,
  'sceneId',
  () => scenes,
);
export const soundCategories = itemLinks(
  'sound_categories',
  'categoryId',
  () => categories,
  'soundId',
  () => sounds,
);
export const mixCategories = itemLinks(
  'mix_categories',
  'categoryId',
  () => categories,
  'mixId',
  () => mixes,
);
export const sceneCategories = itemLinks(
  'scene_categories',
  'categoryId',
  () => categories,
  'sceneId',
  () => scenes,
);

/** Server-wide settings: `signupsOpen`, and `limit.<key>` for each default limit. */
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/** One measurement per day, for the admin disk usage chart. */
export const storageSnapshots = sqliteTable('storage_snapshots', {
  day: text('day').primaryKey(),
  audioBytes: integer('audioBytes').notNull(),
  imageBytes: integer('imageBytes').notNull(),
  databaseBytes: integer('databaseBytes').notNull(),
  freeBytes: integer('freeBytes').notNull(),
});

/** A message left through the contact form, kept in `local` mode. */
export const contactMessages = sqliteTable(
  'contact_messages',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    message: text('message').notNull(),
    createdAt: timestamp('createdAt').notNull(),
    /** When an administrator marked it read. Null while it is new. */
    readAt: timestamp('readAt'),
  },
  (t) => [index('contact_messages_created_idx').on(t.createdAt)],
);
