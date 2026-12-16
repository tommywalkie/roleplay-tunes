/**
 * API contract shared by the server and the web app. Vocabulary follows.
 * Dates travel as ISO 8601 strings.
 */
import { z } from 'zod';

// Play modes

export const PLAY_MODES = ['loop', 'oneshot', 'recurring'] as const;
export const playModeSchema = z.enum(PLAY_MODES);
export type PlayMode = z.infer<typeof playModeSchema>;

/** Recurring wait bounds, in seconds (minimum wait 1 s). */
export const MIN_INTERVAL_SEC = 1;
export const MAX_INTERVAL_SEC = 3600;
export const DEFAULT_INTERVAL_MIN_SEC = 20;
export const DEFAULT_INTERVAL_MAX_SEC = 90;
export const DEFAULT_VOLUME = 0.8;

// Loop points and crossfading

/** Longest crossfade a loop may ask for, in seconds. */
export const MAX_CROSSFADE_SEC = 10;

/** A loop shorter than this is never offered a crossfade: it is too short to blend. */
export const MIN_CROSSFADE_LOOP_SEC = 1;

export const crossfadeSecSchema = z.number().min(0).max(MAX_CROSSFADE_SEC);

/** The four markers of a sound's playback, in seconds. Null means "the usual edge". */
export interface LoopSettingsInput {
  durationSec: number;
  trackStartSec?: number | null;
  trackEndSec?: number | null;
  loopStartSec?: number | null;
  loopEndSec?: number | null;
  crossfadeSec?: number | null;
}

/** The same four markers, resolved: every field concrete and ordered. */
export interface LoopSettings {
  trackStartSec: number;
  trackEndSec: number;
  loopStartSec: number;
  loopEndSec: number;
  crossfadeSec: number;
}

const clampNum = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Resolves loop markers against a track length: a null marker falls back to the usual edge
 * (track start 0, track end the duration, loop points the track edges), and everything is
 * clamped into 0 <= trackStart <= loopStart < loopEnd <= trackEnd <= duration. The crossfade
 * never exceeds half the loop, or `MAX_CROSSFADE_SEC`.
 */
export function resolveLoopSettings(input: LoopSettingsInput): LoopSettings {
  const duration = Math.max(0, input.durationSec);
  const trackStartSec = clampNum(input.trackStartSec ?? 0, 0, duration);
  const trackEndSec = clampNum(input.trackEndSec ?? duration, trackStartSec, duration);
  const loopStartSec = clampNum(input.loopStartSec ?? trackStartSec, trackStartSec, trackEndSec);
  const loopEndSec = clampNum(
    input.loopEndSec ?? trackEndSec,
    loopStartSec + Math.min(0.1, trackEndSec - loopStartSec),
    trackEndSec,
  );
  const maxCrossfade = Math.min(MAX_CROSSFADE_SEC, (loopEndSec - loopStartSec) / 2);
  const crossfadeSec = clampNum(input.crossfadeSec ?? 0, 0, maxCrossfade);
  return { trackStartSec, trackEndSec, loopStartSec, loopEndSec, crossfadeSec };
}

/**
 * Field-level check of raw loop markers before they are saved: returns the offending field
 * and a message, or null when the values are sound. `current` supplies the values a patch
 * does not change.
 */
export function loopSettingsError(
  input: LoopSettingsInput,
  current: LoopSettingsInput = input,
): { field: string; message: string } | null {
  const merged = { ...current, ...input, durationSec: input.durationSec };
  const duration = merged.durationSec;
  const num = (v: number | null | undefined) => v ?? null;
  const ts =
    num(input.trackStartSec) === null ? num(current.trackStartSec) : num(input.trackStartSec);
  const te = num(input.trackEndSec) === null ? num(current.trackEndSec) : num(input.trackEndSec);
  const ls = num(input.loopStartSec) === null ? num(current.loopStartSec) : num(input.loopStartSec);
  const le = num(input.loopEndSec) === null ? num(current.loopEndSec) : num(input.loopEndSec);
  if (ts !== null && ts < 0) return { field: 'trackStartSec', message: 'Must not be below 0' };
  if (te !== null && te > duration + 0.05)
    return { field: 'trackEndSec', message: 'Is past the end of the sound' };
  if (le !== null && le > duration + 0.05)
    return { field: 'loopEndSec', message: 'Is past the end of the sound' };
  if (ls !== null && le !== null && ls >= le)
    return { field: 'loopEndSec', message: 'Must be after the loop start' };
  if (ts !== null && ls !== null && ts > ls)
    return { field: 'loopStartSec', message: 'Must not be before the track start' };
  if (te !== null && le !== null && le > te)
    return { field: 'trackEndSec', message: 'Must not be before the loop end' };
  if (ts !== null && te !== null && ts > te)
    return { field: 'trackEndSec', message: 'Must be after the track start' };
  const cf = input.crossfadeSec ?? current.crossfadeSec;
  if (cf !== null && cf !== undefined) {
    if (cf < 0 || cf > MAX_CROSSFADE_SEC) {
      return { field: 'crossfadeSec', message: `Must be between 0 and ${MAX_CROSSFADE_SEC}` };
    }
    const resolved = resolveLoopSettings(merged);
    if (cf > (resolved.loopEndSec - resolved.loopStartSec) / 2 + 0.05) {
      return { field: 'crossfadeSec', message: 'Must not exceed half the loop length' };
    }
  }
  return null;
}

// Limits

export const LIMIT_KEYS = [
  'storageBytes',
  'audioFileBytes',
  'audioDurationSec',
  'imageFileBytes',
  'mixItems',
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export const limitsSchema = z.object({
  storageBytes: z.number().int().min(0),
  audioFileBytes: z.number().int().min(0),
  audioDurationSec: z.number().int().min(0),
  imageFileBytes: z.number().int().min(0),
  mixItems: z.number().int().min(0),
});
export type Limits = z.infer<typeof limitsSchema>;

const MB = 1024 * 1024;
export const DEFAULT_LIMITS: Limits = {
  storageBytes: 500 * MB,
  audioFileBytes: 30 * MB,
  audioDurationSec: 600,
  imageFileBytes: 5 * MB,
  mixItems: 50,
};

/** Hard ceilings no admin setting can exceed (protects the server itself). */
export const MAX_LIMITS: Limits = {
  storageBytes: 1024 * 1024 * MB,
  audioFileBytes: 200 * MB,
  audioDurationSec: 3600,
  imageFileBytes: 20 * MB,
  mixItems: 200,
};

// Common fields

/** A display name: 1 to 100 characters, no control characters. */
export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'Control characters are not allowed');

/**
 * The license values the app accepts on a sound: a code (`unknown`, `private-use`) or a named
 * license. A downloader source declares which of these its tracks carry in `trackLicenses`.
 */
export const LICENSE_KINDS = [
  'unknown',
  'private-use',
  'Pixabay Content License',
  'CC0 1.0',
  'CC BY 4.0',
  'CC BY-SA 4.0',
  'CC BY-NC 4.0',
  'CC BY-NC-SA 4.0',
  'CC BY-ND 4.0',
  'CC BY-NC-ND 4.0',
] as const;
export type LicenseKind = (typeof LICENSE_KINDS)[number];
export const licenseKindSchema = z.enum(LICENSE_KINDS);

export const volumeSchema = z.number().min(0).max(1);
export const intervalSecSchema = z.number().min(MIN_INTERVAL_SEC).max(MAX_INTERVAL_SEC);
const idSchema = z.string().min(1).max(64);
const idListSchema = z.array(idSchema).max(1000);

// Illustrations

export const ICON_SETS = ['tabler', 'material', 'lucide', 'healthicons', 'twemoji'] as const;
export type IconSet = (typeof ICON_SETS)[number];

/** `<set>:<slug>`, for example `tabler:door`. */
export const iconIdSchema = z
  .string()
  .max(120)
  .regex(/^(tabler|material|lucide|healthicons|twemoji):[a-z0-9][a-z0-9-]*$/);

export const illustrationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('icon'), iconId: iconIdSchema, svg: z.string() }),
  z.object({ type: z.literal('image'), url: z.string() }),
]);
export type Illustration = z.infer<typeof illustrationSchema>;

/**
 * What a client may send to set an illustration. A new image is set through the dedicated
 * upload route; `image` reuses an image already shown on an item the user can see, by its
 * key. SVG markup is never accepted from a client.
 */
export const illustrationInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('icon'), iconId: iconIdSchema }),
  z.object({ type: z.literal('image'), imageKey: z.string().uuid() }),
]);
export type IllustrationInput = z.infer<typeof illustrationInputSchema>;

/** An image the user can put on their own items, from `GET /api/images`. */
export const reusableImageSchema = z.object({
  key: z.string(),
  url: z.string(),
});
export type ReusableImage = z.infer<typeof reusableImageSchema>;

// Sharing

/**
 * How the caller relates to a sound or mix: they own it, they added it from the public
 * library, or it is public and not added yet (library listing only).
 */
export const ACCESS_KINDS = ['owner', 'added', 'available'] as const;
export const accessSchema = z.enum(ACCESS_KINDS);
export type Access = z.infer<typeof accessSchema>;

export const DESCRIPTION_MAX = 500;
export const LICENSE_MAX = 200;

/** Optional free text: trimmed, an empty string is stored as no value. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

/**
 * How long each of a sound's detail fields may be: who made it, and which film, game, series
 * or album it comes from. Long light-novel and anime titles run to about 185 characters, so
 * 200 leaves room for the worst of them.
 */
export const SOUND_META_MAX = 200;

/** Optional address of the work a sound comes from: http(s) only, empty is no address. */
const optionalHttpUrl = z
  .string()
  .trim()
  .max(SOUND_META_MAX)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Must start with http:// or https://')
  .transform((v) => (v === '' ? null : v))
  .nullable();

/**
 * Where a sound comes from, beyond its own name: who made it, and which film, game, series
 * or album it belongs to, with a link to that work. All optional and free text; they show
 * on a sound's card in the library, and the description stays a field of its own.
 */
export const soundMetaFields = {
  artists: z.string().nullable(),
  year: z.string().nullable(),
  movie: z.string().nullable(),
  game: z.string().nullable(),
  tv: z.string().nullable(),
  album: z.string().nullable(),
  url: z.string().nullable(),
};

/** The same fields as they arrive on an update. */
const soundMetaInput = {
  artists: optionalText(SOUND_META_MAX),
  year: optionalText(SOUND_META_MAX),
  movie: optionalText(SOUND_META_MAX),
  game: optionalText(SOUND_META_MAX),
  tv: optionalText(SOUND_META_MAX),
  album: optionalText(SOUND_META_MAX),
  url: optionalHttpUrl,
};

// Synonyms and categories

/**
 * Other words for an item, used by search. Each user keeps their own: on an item they see
 * the owner's and their own, and remove only their own. The same text twice on one item
 * is kept once; an exact match counts as the same synonym.
 */
export const SYNONYM_MAX = 40;
export const SYNONYMS_PER_ITEM = 30;
export const synonymSchema = z
  .string()
  .trim()
  .min(1)
  .max(SYNONYM_MAX)
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'Control characters are not allowed');
export const synonymsSchema = z.array(synonymSchema).max(SYNONYMS_PER_ITEM);

/** A synonym on an item, as the caller sees it. `mine`: the caller added it and may remove it. */
export const itemSynonymSchema = z.object({ label: z.string(), mine: z.boolean() });
export type ItemSynonym = z.infer<typeof itemSynonymSchema>;

/**
 * A user's own label for sorting their items. Names are unique per user (exact text).
 * The text color is not stored: clients derive it from the background.
 */
export const CATEGORY_NAME_MAX = 40;
export const CATEGORIES_PER_USER = 100;
export const categoryColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'A color such as #4a7c59');

export const categorySchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  icon: z.object({ iconId: z.string(), svg: z.string() }).nullable(),
  createdAt: z.string(),
});
export type Category = z.infer<typeof categorySchema>;

const categoryBody = z
  .object({
    name: nameSchema.pipe(z.string().max(CATEGORY_NAME_MAX)),
    color: categoryColorSchema,
    iconId: iconIdSchema.nullable(),
  })
  .strict();
export const createCategorySchema = categoryBody.partial({ iconId: true });
export type CreateCategoryRequest = z.infer<typeof createCategorySchema>;
export const updateCategorySchema = categoryBody.partial();
export type UpdateCategoryRequest = z.infer<typeof updateCategorySchema>;

/** Fields every sound, mix and scene response carries for the caller. */
const taggedFields = {
  synonyms: z.array(itemSynonymSchema),
  /** The caller's own categories on the item. */
  categoryIds: z.array(z.string()),
};

/**
 * Fields every user who has the item may send, owner or not: their own synonyms and
 * categories on it, each list replacing what they had set before.
 */
const taggingFields = {
  synonyms: synonymsSchema,
  categoryIds: idListSchema,
};

// Sounds

export const soundSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** A description written for AI assistants, telling them what the sound is for. */
  agentDescription: z.string().nullable(),
  /** Whether the audio was generated by an AI. */
  aiGenerated: z.boolean(),
  license: z.string().nullable(),
  ...soundMetaFields,
  isPublic: z.boolean(),
  access: accessSchema,
  /** How many users have it in their library. */
  addedCount: z.number(),
  ownerName: z.string(),
  /** The owner's profile picture (`/api/images/<key>`), or null when they have none. */
  ownerAvatarUrl: z.string().nullable(),
  audioUrl: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number(),
  durationSec: z.number(),
  defaultMode: playModeSchema,
  defaultVolume: volumeSchema,
  /** Playback markers in seconds; null is the usual edge (0, duration, or the track edge). */
  trackStartSec: z.number().nullable(),
  trackEndSec: z.number().nullable(),
  loopStartSec: z.number().nullable(),
  loopEndSec: z.number().nullable(),
  crossfadeSec: z.number().nullable(),
  intervalMinSec: z.number(),
  intervalMaxSec: z.number(),
  volumeVariation: z.number(),
  illustration: illustrationSchema,
  sceneIds: z.array(z.string()),
  ...taggedFields,
  /** Its audio is a file of a server folder, linked rather than copied. */
  linked: z.boolean(),
  /** A linked file that is gone (deleted, or its folder removed): the sound cannot play. */
  unavailable: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Sound = z.infer<typeof soundSchema>;

/** Text fields sent next to the file in the multipart upload (all optional). */
export const uploadSoundFieldsSchema = z.object({
  name: nameSchema.optional(),
  defaultMode: playModeSchema.optional(),
  sceneIds: idListSchema.optional(),
});
export type UploadSoundFields = z.infer<typeof uploadSoundFieldsSchema>;

/**
 * A sound's owner may send every field. A user who added the sound from the library may
 * send `defaultVolume` (kept as their own volume), `sceneIds` (their own scenes),
 * `synonyms` and `categoryIds` (their own) only.
 */
export const updateSoundSchema = z
  .object({
    name: nameSchema,
    description: optionalText(DESCRIPTION_MAX),
    agentDescription: optionalText(DESCRIPTION_MAX),
    aiGenerated: z.boolean(),
    license: optionalText(LICENSE_MAX),
    ...soundMetaInput,
    isPublic: z.boolean(),
    defaultMode: playModeSchema,
    defaultVolume: volumeSchema,
    trackStartSec: z.number().min(0).nullable(),
    trackEndSec: z.number().min(0).nullable(),
    loopStartSec: z.number().min(0).nullable(),
    loopEndSec: z.number().min(0).nullable(),
    crossfadeSec: crossfadeSecSchema.nullable(),
    intervalMinSec: intervalSecSchema,
    intervalMaxSec: intervalSecSchema,
    volumeVariation: z.number().min(0).max(1),
    illustration: illustrationInputSchema,
    sceneIds: idListSchema,
    ...taggingFields,
  })
  .partial()
  .strict();
export type UpdateSoundRequest = z.infer<typeof updateSoundSchema>;

// Mixes

export const mixItemSchema = z.object({
  id: z.string(),
  soundId: z.string(),
  mode: playModeSchema,
  volume: volumeSchema,
  intervalMinSec: z.number(),
  intervalMaxSec: z.number(),
  volumeVariation: z.number(),
  /**
   * This item's own loop markers, in seconds. Null means the sound's own values are used,
   * so one sound can loop differently in two mixes without changing its defaults.
   */
  trackStartSec: z.number().nullable(),
  trackEndSec: z.number().nullable(),
  loopStartSec: z.number().nullable(),
  loopEndSec: z.number().nullable(),
  crossfadeSec: z.number().nullable(),
});
export type MixItem = z.infer<typeof mixItemSchema>;

/** One item of a create or update body. Missing settings fall back to the sound's defaults. */
export const mixItemInputSchema = z
  .object({
    soundId: idSchema,
    mode: playModeSchema.optional(),
    volume: volumeSchema.optional(),
    intervalMinSec: intervalSecSchema.optional(),
    intervalMaxSec: intervalSecSchema.optional(),
    volumeVariation: z.number().min(0).max(1).optional(),
    trackStartSec: z.number().min(0).nullable().optional(),
    trackEndSec: z.number().min(0).nullable().optional(),
    loopStartSec: z.number().min(0).nullable().optional(),
    loopEndSec: z.number().min(0).nullable().optional(),
    crossfadeSec: crossfadeSecSchema.nullable().optional(),
  })
  .strict();
export type MixItemInput = z.infer<typeof mixItemInputSchema>;

/**
 * What a mix object is. A 'mix' plays its sounds together, as one bed. A 'playlist' plays
 * them one after another, each from its track start to its track end, starting over after
 * the last; it plays on top of whatever mix is playing.
 */
export const MIX_KINDS = ['mix', 'playlist'] as const;

export const mixKindSchema = z.enum(MIX_KINDS);

export type MixKind = z.infer<typeof mixKindSchema>;

/** A playlist inside a mix: it plays as one more layer of the mix, at its own volume. */
export const mixPlaylistSchema = z.object({ playlistId: z.string(), volume: volumeSchema });
export type MixPlaylist = z.infer<typeof mixPlaylistSchema>;

export const mixSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** A description written for AI assistants, telling them what the mix is for. */
  agentDescription: z.string().nullable(),
  isPublic: z.boolean(),
  kind: mixKindSchema,
  /**
   * For a playlist: how long each sound blends into the next, the last into the first
   * included. 0 plays them back to back. Always 0 for a mix.
   */
  crossfadeSec: z.number(),
  /** Playlists the mix holds beside its sounds, in order. Always empty for a playlist. */
  playlists: z.array(mixPlaylistSchema),
  access: accessSchema,
  /** How many users have it in their library. */
  addedCount: z.number(),
  ownerName: z.string(),
  /** The owner's profile picture (`/api/images/<key>`), or null when they have none. */
  ownerAvatarUrl: z.string().nullable(),
  illustration: illustrationSchema,
  items: z.array(mixItemSchema),
  sceneIds: z.array(z.string()),
  ...taggedFields,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Mix = z.infer<typeof mixSchema>;

const mixBody = z
  .object({
    name: nameSchema,
    description: optionalText(DESCRIPTION_MAX),
    agentDescription: optionalText(DESCRIPTION_MAX),
    isPublic: z.boolean(),
    illustration: illustrationInputSchema,
    /** Order of the array is the order of the items. A sound may appear once per mix. */
    items: z.array(mixItemInputSchema).max(MAX_LIMITS.mixItems),
    /** A playlist's crossfade between its sounds, in seconds; 0 = back to back. */
    crossfadeSec: crossfadeSecSchema,
    /** Playlists the mix holds, replacing every one before. A playlist holds none. */
    playlists: z
      .array(z.object({ playlistId: idSchema, volume: volumeSchema }).strict())
      .max(MAX_LIMITS.mixItems),
    sceneIds: idListSchema,
    ...taggingFields,
  })
  .strict();

/** The kind is chosen once, at creation; it never changes afterwards. */
export const createMixSchema = mixBody
  .extend({ kind: mixKindSchema.optional() })
  .partial()
  .required({ name: true });
export type CreateMixRequest = z.infer<typeof createMixSchema>;

export const updateMixSchema = mixBody.partial();
export type UpdateMixRequest = z.infer<typeof updateMixSchema>;

/**
 * The caller's own volume for sounds of a mix they added from the library, by sound id.
 * Replaces every volume they set before for that mix.
 */
export const mixVolumesSchema = z.object({ volumes: z.record(idSchema, volumeSchema) }).strict();
export type MixVolumesRequest = z.infer<typeof mixVolumesSchema>;

// Discover

/** The public catalog: every public sound and mix, from any account, with the caller's access to each. */
export const discoverCatalogSchema = z.object({
  sounds: z.array(soundSchema),
  mixes: z.array(mixSchema),
});
export type DiscoverCatalog = z.infer<typeof discoverCatalogSchema>;

// Scenes

export const sceneSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number(),
  illustration: illustrationSchema,
  soundIds: z.array(z.string()),
  mixIds: z.array(z.string()),
  ...taggedFields,
  createdAt: z.string(),
});
export type Scene = z.infer<typeof sceneSchema>;

const sceneBody = z
  .object({
    name: nameSchema,
    illustration: illustrationInputSchema,
    soundIds: idListSchema,
    mixIds: idListSchema,
    ...taggingFields,
  })
  .strict();

export const createSceneSchema = sceneBody.partial().required({ name: true });
export type CreateSceneRequest = z.infer<typeof createSceneSchema>;

export const updateSceneSchema = sceneBody.partial();
export type UpdateSceneRequest = z.infer<typeof updateSceneSchema>;

/** Full list of the caller's scene ids, in the wanted order. */
export const orderScenesSchema = z.object({ ids: idListSchema }).strict();
export type OrderScenesRequest = z.infer<typeof orderScenesSchema>;

// Account

export const ROLES = ['user', 'admin'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const usageSchema = z.object({
  storageBytes: z.number(),
  sounds: z.number(),
  mixes: z.number(),
  scenes: z.number(),
});
export type Usage = z.infer<typeof usageSchema>;

/** What the assistant may do without asking: run it, ask first, or refuse it. */
export const permissionModeSchema = z.enum(['auto', 'ask', 'deny']);
export type PermissionMode = z.infer<typeof permissionModeSchema>;

/** The assistant's permissions for one user, persisted on their account. */
export const assistantPreferencesSchema = z
  .object({
    thoughts: z.boolean(),
    tools: z.boolean(),
    ask: z.record(z.string(), permissionModeSchema),
    /** Per source (plugin or local folder), what the assistant may do with it. */
    sources: z.record(z.string(), permissionModeSchema),
  })
  .strict();
export type AssistantPreferences = z.infer<typeof assistantPreferencesSchema>;

export const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role: roleSchema,
  limits: limitsSchema,
  usage: usageSchema,
  /** When the user last accepted the server rules. Null while they never did. */
  termsAcceptedAt: z.string().nullable(),
  /** The server has release notes newer than the last ones this user saw. */
  changelogUnseen: z.boolean(),
  /** The user's profile picture (`/api/images/<key>`), or null when they have none. */
  avatarUrl: z.string().nullable(),
  /** Whether the user turned on the AI features (the chatbot). Off by default. */
  aiEnabled: z.boolean(),
  /** The AI provider this user picks as default for the chatbot, or null. */
  aiDefaultProvider: z.string().nullable(),
  /** The assistant's permissions for this user; null until they change something. */
  aiPreferences: assistantPreferencesSchema.nullable(),
});

export type Me = z.infer<typeof meSchema>;

/** One release of the app: its notes in one language, as sanitized HTML. */
export const releaseSchema = z.object({
  /** `major.minor.patch`, as the manifests write it. */
  version: z.string(),
  /** `YYYY-MM-DD`, or empty when the file gives none. */
  date: z.string(),
  html: z.string(),
});
export type Release = z.infer<typeof releaseSchema>;

/** Every release, newest first, and what is planned next when the server has a roadmap. */
export const changelogSchema = z.object({
  latest: z.string().nullable(),
  releases: z.array(releaseSchema),
  /** Sanitized HTML of the roadmap in one language, or null when there is none. */
  roadmap: z.string().nullable(),
});
export type Changelog = z.infer<typeof changelogSchema>;

/**
 * What a line of the release notes or the roadmap is about. A list item opening with one in
 * braces — `- {feature} Playlists` — shows a coloured badge with its name in the reader's
 * language.
 */
export const NOTE_KINDS = [
  'feature',
  'quality-of-life',
  'bug-fix',
  'design',
  'system',
  'security',
  'administration',
  'misc',
] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

/** Each kind's badge text, per language. */
/** Each kind's badge text, per language; `en` is always there and the others fall back to it. */
export const NOTE_KIND_LABELS: { en: Record<NoteKind, string> } & Partial<
  Record<Locale, Record<NoteKind, string>>
> = {
  en: {
    feature: 'Feature',
    'quality-of-life': 'Quality of life',
    'bug-fix': 'Bug fix',
    design: 'Design',
    system: 'System',
    security: 'Security',
    administration: 'Administration',
    misc: 'Misc',
  },
  es: {
    feature: 'Función',
    'quality-of-life': 'Calidad de vida',
    'bug-fix': 'Corrección',
    design: 'Diseño',
    system: 'Sistema',
    security: 'Seguridad',
    administration: 'Administración',
    misc: 'Varios',
  },
  it: {
    feature: 'Funzionalità',
    'quality-of-life': 'Qualità della vita',
    'bug-fix': 'Correzione',
    design: 'Design',
    system: 'Sistema',
    security: 'Sicurezza',
    administration: 'Amministrazione',
    misc: 'Varie',
  },
  fr: {
    feature: 'Fonctionnalité',
    'quality-of-life': 'Confort',
    'bug-fix': 'Correction',
    design: 'Design',
    system: 'Système',
    security: 'Sécurité',
    administration: 'Administration',
    misc: 'Divers',
  },
};

/** Orders two `major.minor.patch` versions: negative when `a` comes first. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Deleting your own account requires typing its email. */
export const deleteMeSchema = z.object({ email: z.string().min(1) }).strict();

/** What a user may change about their own account: the name others see. */
export const updateMeSchema = z.object({ name: nameSchema }).strict();
export type UpdateMeRequest = z.infer<typeof updateMeSchema>;

/** Toggles the user's own AI features and picks the default integration. Nothing runs until providers are set up. */
export const setAiEnabledSchema = z.object({
  enabled: z.boolean(),
  /** The provider to use by default; null clears it. */
  defaultProvider: z.string().nullable().optional(),
  /** The assistant's permissions; null clears them back to defaults. */
  preferences: assistantPreferencesSchema.nullable().optional(),
}).strict();

export type SetAiEnabledRequest = z.infer<typeof setAiEnabledSchema>;

// Personal Assistant integrations

/** The AI providers the app knows how to talk to. */
export const AI_PROVIDERS = ['openrouter', 'mistral', 'anthropic', 'openai'] as const;

export const aiProviderId = z.string().regex(/^(openrouter|mistral|anthropic|openai|custom-[a-f0-9-]{36})$/);

/** The official base URLs each built-in provider can be reached at (e.g. regional endpoints). */
export const AI_PROVIDER_ENDPOINTS: Record<string, string[]> = {
  openrouter: [
    'https://openrouter.ai/api/v1',
    'https://eu.openrouter.ai/api/v1',
    'https://us.openrouter.ai/api/v1',
  ],
  mistral: ['https://api.mistral.ai/v1'],
  anthropic: ['https://api.anthropic.com/v1'],
  openai: ['https://api.openai.com/v1'],
};
export type AiProvider = z.infer<typeof aiProviderId>;

/** One model a provider lists as accessible with the configured API key. */
export const aiModelSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export type AiModel = z.infer<typeof aiModelSchema>;

/** A custom endpoint is immutable after creation, so an existing key cannot be redirected. */
export const setAiProviderSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    baseUrl: z.string().url().max(512).optional(),
    /** For built-in providers, one of AI_PROVIDER_ENDPOINTS[provider]; ignored for custom ones. */
    endpoint: z.string().url().max(512).optional(),
    apiKey: z
      .string()
      .trim()
      .max(500)
      .regex(/^[\x21-\x7e]*$/)
      .optional(),
    defaultModel: z.string().max(200).nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export type SetAiProviderRequest = z.infer<typeof setAiProviderSchema>;

/** Personal settings, including the outcome of the non-generating connection test. */
export const aiProviderSettingsSchema = z.object({
  provider: aiProviderId,
  name: z.string(),
  baseUrl: z.string(),
  models: z.array(aiModelSchema),
  error: z.string().optional(),
  /** True when an API key is stored. The key itself is never returned. */
  hasApiKey: z.boolean(),
  defaultModel: z.string().nullable(),
  /** Whether this provider is enabled. Independent of the user's own AI toggle. */
  enabled: z.boolean(),
});

export type AiProviderSettings = z.infer<typeof aiProviderSettingsSchema>;

/** Every integration belonging to this account. */
export const aiProvidersSchema = z.object({
  providers: z.array(aiProviderSettingsSchema),
});

export type AiProviders = z.infer<typeof aiProvidersSchema>;

const itemId = z.string().min(1).max(200);
const page = { offset: z.number().int().nonnegative().optional() };
const queryPage = z.strictObject({ query: z.string().trim().min(1), ...page });
const title = { name: nameSchema };
const changes = {
  name: nameSchema.optional(),
  description: z.string().optional(),
  agentDescription: z.string().optional(),
  synonyms: z.array(z.string()).optional(),
  /** The caller's own categories on the item, replacing the previous list. */
  categoryIds: idListSchema.optional(),
};
export const assistantTools = {
  getLibrary: z.strictObject(page),
  searchLibrary: queryPage,
  batchSearchLibrary: z.strictObject({
    queries: z.array(z.string().trim().min(1)).min(1).max(10),
  }),
  batchSearchPublic: z.strictObject({
    queries: z.array(z.string().trim().min(1)).min(1).max(10),
  }),
  getItem: z.strictObject({ id: itemId }),
  getItems: z.strictObject({ ids: z.array(itemId).min(1).max(50) }),
  searchIcons: z.strictObject({
    queries: z.array(z.string().trim().min(1)).min(1).max(10),
    /** Matches returned per query. */
    limit: z.number().int().min(1).max(20).optional(),
  }),
  searchPublic: queryPage,
  getSources: z.strictObject({}),
  searchSources: z.strictObject({
    sourceId: z.string().min(1),
    query: z.string().trim().min(1),
    page: z.string().min(1).optional(),
    cursor: z.string().optional(),
  }),
  previewSource: z.strictObject({
    sourceId: z.string().min(1),
    trackId: z.string().min(1),
    title: z.string().optional(),
  }),
  downloadSource: z.strictObject({ sourceId: z.string().min(1), trackId: z.string().min(1) }),
  addPublic: z.strictObject({ id: itemId }),
  getPlayer: z.strictObject({}),
  listen: z.strictObject({
    id: itemId,
    volume: volumeSchema.optional(),
    mode: playModeSchema.optional(),
  }),
  batchListen: z.strictObject({
    items: z
      .array(
        z.strictObject({
          id: itemId,
          volume: volumeSchema.optional(),
          mode: playModeSchema.optional(),
        }),
      )
      .min(1)
      .max(20),
  }),
  setVolume: z.strictObject({ id: itemId, volume: volumeSchema }),
  muteEntry: z.strictObject({ id: itemId, muted: z.boolean().optional() }),
  removeEntry: z.strictObject({ id: itemId }),
  pause: z.strictObject({}),
  stop: z.strictObject({}),
  savePlayer: z.strictObject(title),
  createMix: z.strictObject({
    ...title,
    items: z
      .array(
        z.strictObject({
          soundId: itemId,
          volume: volumeSchema.optional(),
          mode: playModeSchema.optional(),
        }),
      )
      .min(1),
  }),
  createPlaylist: z.strictObject({
    ...title,
    soundIds: z.array(itemId).min(1),
    crossfadeSec: crossfadeSecSchema.optional(),
  }),
  editMetadata: z.strictObject({
    id: itemId,
    ...changes,
    artists: z.string().optional(),
    album: z.string().optional(),
    movie: z.string().optional(),
    game: z.string().optional(),
    tv: z.string().optional(),
    year: z.string().optional(),
    license: z.string().optional(),
    defaultMode: playModeSchema.optional(),
    defaultVolume: volumeSchema.optional(),
    isPublic: z.boolean().optional(),
    /** Loop markers in seconds; null is the sound's own edge. */
    trackStartSec: z.number().min(0).nullable().optional(),
    trackEndSec: z.number().min(0).nullable().optional(),
    loopStartSec: z.number().min(0).nullable().optional(),
    loopEndSec: z.number().min(0).nullable().optional(),
    crossfadeSec: crossfadeSecSchema.nullable().optional(),
    /** An icon of the app's icon libraries, as `<library>:<slug>`; custom images cannot be set. */
    iconId: z.string().trim().min(1).max(100).optional(),
  }),
  editMix: z.strictObject({ id: itemId, ...updateMixSchema.shape }),
  deleteMix: z.strictObject({ id: itemId }),
  setMixVolumes: z.strictObject({ id: itemId, ...mixVolumesSchema.shape }),
  listCategories: z.strictObject({}),
  createCategory: createCategorySchema,
  editCategory: z.strictObject({ id: idSchema, ...updateCategorySchema.shape }),
  deleteCategory: z.strictObject({ id: idSchema }),
  listScenes: z.strictObject({}),
  getScene: z.strictObject({ id: itemId }),
  createScene: createSceneSchema,
  editScene: z.strictObject({ id: itemId, ...updateSceneSchema.shape }),
  deleteScene: z.strictObject({ id: itemId }),
};
export type AssistantTool = keyof typeof assistantTools;
export const assistantCallSchema = z.object({
  id: z.string().min(1),
  type: z.literal('function'),
  function: z.object({ name: z.string(), arguments: z.string() }),
});
export type AssistantCall = z.infer<typeof assistantCallSchema>;
export const assistantMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.string().min(1).max(4000) }),
  z.object({
    role: z.literal('assistant'),
    content: z.string(),
    tool_calls: z.array(assistantCallSchema).optional(),
    reasoning_details: z.array(z.unknown()).optional(),
  }),
  z.object({
    role: z.literal('tool'),
    content: z.string(),
    tool_call_id: z.string(),
    name: z.string(),
  }),
]);
export type AssistantMessage = z.infer<typeof assistantMessageSchema>;
export type AssistantReply = Extract<AssistantMessage, { role: 'assistant' }>;

const threadStep = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['reasoning', 'text']), text: z.string() }),
  z.object({
    kind: z.literal('tool'),
    id: z.string(),
    name: z.string(),
    input: z.string(),
    output: z.string(),
    failed: z.boolean().optional(),
  }),
]);
const modelChoice = z.object({ provider: aiProviderId, model: z.string().min(1).max(200) });
const position = { at: z.iso.datetime(), turn: z.number().int().nonnegative() };
const threadAction = z.discriminatedUnion('kind', [
  modelChoice.extend({ ...position, kind: z.literal('model'), from: modelChoice.optional() }),
  /** Marks the start of a thread; carries the chosen provider/model when there is one. */
  z.object({ ...position, kind: z.literal('start'), ...modelChoice.partial().shape }),
  z.object({ ...position, kind: z.literal('stop') }),
  z.object({
    ...position,
    kind: z.enum(['approve', 'decline']),
    step: z.number().int().nonnegative(),
  }),
]);
export const saveThreadSchema = z.object({
  revision: z.number().int().nonnegative(),
  turns: z
    .array(
      modelChoice.extend({
        question: z.string().min(1).max(4000),
        busy: z.literal(false),
        steps: z.array(threadStep),
        stopped: z.boolean().optional(),
        error: z.string().optional(),
      }),
    )
    .min(1),
  actions: z.array(threadAction),
});
export type ThreadAction = z.infer<typeof threadAction>;
export type SavedThread = z.infer<typeof saveThreadSchema> & { id: string };
export type ThreadSummary = { id: string; revision: number; title: string; updatedAt: number };

/** The models a provider lists for the stored API key, fetched live by the server. */
export const aiModelsSchema = z.object({
  models: z.array(aiModelSchema),
});

export type AiModels = z.infer<typeof aiModelsSchema>;

export const publicSettingsSchema = z.object({ signupsOpen: z.boolean() });
export type PublicSettings = z.infer<typeof publicSettingsSchema>;

// Locales and terms of service

// The server only needs to know which languages exist: the translation manifests themselves
// are web-only content and live in `apps/web-v2/src/i18n/manifests/`.

/** Every language the app knows about, supported or only planned. */
export const KNOWN_LANGUAGES = ['en', 'fr', 'es', 'it', 'zh', 'ja', 'pt', 'ru', 'ko'] as const;

export const localeSchema = z.enum(KNOWN_LANGUAGES);
export type Locale = (typeof KNOWN_LANGUAGES)[number];

/** What an administrator saves as the server's rule languages: at least one, each a known language. */
export const setLanguagesSchema = z
  .object({ languages: z.array(localeSchema).min(1) })
  .strict();

export type SetLanguagesRequest = z.infer<typeof setLanguagesSchema>;

/**
 * What the server rules may contain. The editor's toolbar and the server's sanitizer both
 * read these lists, so one place decides what is possible: add a tag here and it becomes
 * an editable, storable and renderable format; remove it and the sanitizer drops it from
 * anything saved after. `href` is the only attribute kept, on links only.
 */
export const TERMS_TAGS = [
  'p',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'strong',
  'em',
  'u',
  's',
  'a',
  'br',
] as const;
export const TERMS_ATTRIBUTES = { a: ['href'] } as const;
export const TERMS_SCHEMES = ['http', 'https', 'mailto'] as const;

/** Sanitized HTML of one language, held in one settings row. */
export const TERMS_RULES_MAX = 20_000;
export const termsRulesSchema = z.partialRecord(localeSchema, z.string().max(TERMS_RULES_MAX));

/** The rules as an administrator edits them: every language at once. */
export const termsAdminSchema = z.object({
  enabled: z.boolean(),
  updatedAt: z.string().nullable(),
  rules: termsRulesSchema,
});
export type TermsAdmin = z.infer<typeof termsAdminSchema>;

/** The rules as one visitor sees them: the sanitized text of the language they asked for. */
export const termsSchema = z.object({
  enabled: z.boolean(),
  updatedAt: z.string().nullable(),
  html: z.string(),
});
export type Terms = z.infer<typeof termsSchema>;

/**
 * Draft rules to run through the sanitizer without saving, so the admin's preview shows
 * what readers would get rather than what was typed.
 */
export const termsPreviewSchema = z
  .object({ locale: localeSchema, html: z.string().max(TERMS_RULES_MAX) })
  .strict();
export type TermsPreviewRequest = z.infer<typeof termsPreviewSchema>;

/** What an administrator saves. A language left out keeps what it had. */
export const setTermsSchema = z.object({ enabled: z.boolean(), rules: termsRulesSchema }).strict();
export type SetTermsRequest = z.infer<typeof setTermsSchema>;

/**
 * True when the rules stand between this user and the app: they are on, they say something,
 * and the acceptance on record is not for the version they now stand in. `acceptedAt` is
 * the user's stamp, null while they never accepted one — never equal to any version.
 */
export function termsAwait(
  terms: Pick<Terms, 'enabled' | 'updatedAt' | 'html'>,
  acceptedAt: string | null | undefined,
): boolean {
  return terms.enabled && terms.html !== '' && acceptedAt !== terms.updatedAt;
}

// Contact

export const CONTACT_NAME_MAX = 100;
export const CONTACT_EMAIL_MAX = 254;
export const CONTACT_MESSAGE_MAX = 5000;

/** A message left through the contact form; kept by the server in `local` mode. */
export const contactMessageSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  message: z.string(),
  createdAt: z.string(),
  /** When an administrator marked it read. Null while it is new. */
  readAt: z.string().nullable(),
});
export type ContactMessage = z.infer<typeof contactMessageSchema>;

/**
 * What the contact form sends in `local` mode. `_honeypot` is the bot trap: a real visitor
 * leaves it empty, and the server quietly drops a message that fills it.
 */
export const contactSubmissionSchema = z
  .object({
    name: nameSchema,
    email: z.string().trim().min(1).max(CONTACT_EMAIL_MAX).pipe(z.email()),
    message: z.string().trim().min(1).max(CONTACT_MESSAGE_MAX),
    _honeypot: z.string().max(200).default(''),
  })
  .strict();
export type ContactSubmission = z.infer<typeof contactSubmissionSchema>;

/** An administrator marks a message read or unread. */
export const setContactReadSchema = z.object({ read: z.boolean() }).strict();
export type SetContactReadRequest = z.infer<typeof setContactReadSchema>;

// Downloaders

/** Where a plugin's code lives. */
export interface PluginRepository {
  type: string;
  url: string;
}

/**
 * One page a source offers as a navigation option (the manifest's `pages`, feature `pages`).
 * Mirrors the plugin SDK's manifest page; the server package keeps the two in sync with a test.
 */
export interface SourcePageInfo {
  id: string;
  /** The page's name, per language (`{ "en": "…", "fr": "…" }`). */
  name: Record<string, string>;
  description?: Record<string, string>;
  features: string[];
  metadataFields: string[];
  illustration?: Illustration;
}

/** A downloader plugin that loaded, as every signed-in user sees it. */
export interface Downloader {
  id: string;
  name: string;
  version: string;
  developer: string;
  source: string | null;
  /** A small image for the source, or null. */
  icon: string | null;
  /** Where the plugin's code lives, or null. */
  repository: PluginRepository | null;
  /** A short, generalist line about the source, per language (`{ "en": "…", "fr": "…" }`). */
  description: Record<string, string>;
  /** A longer, practical guide for someone choosing a source, per language (Markdown). */
  guide: Record<string, string>;
  /** What the source is for, written for AI assistants, per language. */
  agentDescription?: Record<string, string>;
  /** How long a response of each request type may be cached, in seconds. */
  cachePolicy: Record<string, number>;
  /** What the plugin says it offers (its manifest). */
  features: string[];
  /** The functions it actually exports: what the app can ask of it. */
  functions: string[];
  /** The pages it offers as navigation options; empty unless it has the `pages` feature. */
  pages: SourcePageInfo[];
  /** The license kinds its tracks carry (`trackLicenses` of the manifest). */
  trackLicenses: string[];
  /**
   * `local` for a folder of the server an administrator added: saving one of its tracks links
   * the file instead of downloading it. Absent for a plugin.
   */
  kind?: 'plugin' | 'local';
  /** A local folder's icon or image, set by the administrator. */
  illustration?: Illustration;
}

// Local folders

/** How a local folder is described: by the administrator who adds or edits it. */
export const localSourceFieldsSchema = z
  .object({
    name: nameSchema,
    description: optionalText(DESCRIPTION_MAX).optional(),
    /** What the folder is for, written for AI assistants. */
    agentDescription: optionalText(DESCRIPTION_MAX).optional(),
    illustration: illustrationInputSchema.optional(),
  })
  .strict();

/** Add a local folder: its details, and the absolute path of the folder on the server. */
export const createLocalSourceSchema = localSourceFieldsSchema.extend({
  path: z.string().trim().min(1).max(4096),
});
export type CreateLocalSourceRequest = z.infer<typeof createLocalSourceSchema>;

/** Edit a local folder: its details only; its path never changes. */
export const updateLocalSourceSchema = localSourceFieldsSchema.partial().strict();
export type UpdateLocalSourceRequest = z.infer<typeof updateLocalSourceSchema>;

/** A local folder, as an administrator sees it. */
export interface AdminLocalSource {
  id: string;
  name: string;
  description: string | null;
  /** What the folder is for, written for AI assistants. */
  agentDescription: string | null;
  path: string;
  illustration: Illustration;
  /** Readable audio files the last scan found. */
  fileCount: number;
  /** A scan is running now. */
  scanning: boolean;
  scannedAt: string | null;
  /** What stopped the last scan (the folder is gone, unreadable…), or null. */
  scanError: string | null;
}

/** One folder of the server, for the folder picker: its subfolders and its audio files. */
export interface FolderListing {
  path: string;
  /** The folder above, or null at the top. */
  parent: string | null;
  folders: { name: string; path: string }[];
  /** Audio files directly inside it (not in subfolders). */
  audioFiles: number;
  /** The tops of the server's file systems: its drives on Windows, `/` elsewhere. */
  roots: string[];
  /** The one of `roots` this folder is on. */
  root: string;
}

/**
 * One entry from a downloader: an album to open, or a track to preview and download. Every
 * field but `id`, `kind` and `title` is optional: some sources give little more than a name.
 * `id` is the plugin's own; the server hands it back as it is. The fields mirror the plugin
 * SDK's `Entry`; the server package keeps the two in sync with a test.
 */
export interface DownloaderItem {
  id: string;
  /** Always set once the server tidied the plugin's answer. */
  kind: 'album' | 'track';
  title: string;
  albumId?: string;
  album?: string;
  artists?: string;
  year?: string;
  description?: string;
  license?: string;
  /** The page of the work at the source. */
  url?: string;
  movie?: string;
  game?: string;
  tv?: string;
  durationSec?: number;
  sizeBytes?: number;
  trackCount?: number;
  coverUrl?: string;
}

/** A page of entries; `nextCursor` asks for the next one. */
export interface DownloaderPage {
  items: DownloaderItem[];
  nextCursor?: string;
}

/** One album and a page of its tracks. */
export interface DownloaderAlbum {
  album: DownloaderItem;
  tracks: DownloaderPage;
}

/** Download a track as a new sound: an optional name, and the entry as it was listed. */
export const downloadTrackSchema = z
  .object({
    name: z.string().optional(),
    track: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type DownloadTrackRequest = z.infer<typeof downloadTrackSchema>;

/** A plugin folder, as an administrator sees it. */
export interface AdminPlugin {
  id: string;
  folder: string;
  status: 'loaded' | 'failed';
  /** Why it did not load, or its last start error. */
  error: string | null;
  name: string | null;
  version: string | null;
  developer: string | null;
  source: string | null;
  icon: string | null;
  repository: PluginRepository | null;
  description: Record<string, string>;
  guide: Record<string, string>;
  /** What the source is for, written for AI assistants, per language (its manifest). */
  agentDescription?: Record<string, string>;
  cachePolicy: Record<string, number>;
  features: string[];
  needs: string[];
  functions: string[];
  /** The pages it offers as navigation options; empty unless it has the `pages` feature. */
  pages: SourcePageInfo[];
  /** The license kinds its tracks carry (`trackLicenses` of the manifest). */
  trackLicenses: string[];
  /** The variables the plugin declares (`envFields` of the manifest). */
  envFields: SourceEnvField[];
  /** Whether an administrator enabled it (a server setting; the plugin folder is untouched). */
  enabled: boolean;
  /** Whether every required variable is set; true when the plugin declares none. */
  ready: boolean;
  /** The variables the plugin reads as `ctx.env`. */
  env: Record<string, string>;
}

/** One variable a plugin declares in its manifest (`envFields`). */
export interface SourceEnvField {
  name: string;
  /** `text`, or `password` for a key: shown masked. */
  type: 'text' | 'password';
  description: Record<string, string>;
  placeholder?: Record<string, string>;
  required: boolean;
}

/** An administrator sets a plugin's variables (the whole set at once). */
export const setPluginEnvSchema = z
  .object({
    env: z
      .record(
        z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, 'Letters, digits and "_" only'),
        z.string().max(2000),
      )
      .refine((env) => Object.keys(env).length <= 50, 'At most 50 variables'),
  })
  .strict();
export type SetPluginEnvRequest = z.infer<typeof setPluginEnvSchema>;

// Errors

export const ERROR_CODES = [
  'unauthorized',
  'forbidden',
  'not_found',
  'validation',
  'file_too_large',
  'unsupported_type',
  'duration_too_long',
  'quota_exceeded',
  'mix_items_limit',
  'signups_closed',
  'conflict',
  'rate_limited',
  /** The mail server refused or could not be reached: the contact message was not sent. */
  'mail_failed',
  /** A downloader plugin failed, timed out or its provider answered with an error. */
  'provider_error',
  /** A sound's file of a local folder is gone from the server (deleted, or the folder removed). */
  'file_missing',
  'internal',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    /** Field path to message, present for `validation` errors. */
    fields: z.record(z.string(), z.string()).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
