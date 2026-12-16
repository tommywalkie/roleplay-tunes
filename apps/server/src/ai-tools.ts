import { assistantTools, type AssistantTool } from '@dnd/shared';
import { z } from 'zod';

export const SYSTEM_PROMPT = `You are the Roleplay Tunes soundboard assistant for tabletop game masters. Answer briefly in the user's language.
Aim to find usable sounds in 3 search calls and complete typical requests in about 8 tool calls. These are targets, not limits. Reuse prior results, batch independent calls in one turn and stop searching once you have a good match. When several keywords come to mind, call batchSearchLibrary or batchSearchPublic first and run the real search only where the counts are non-zero. One batch call per library is enough; do not run several. Track names in any library are not systematically in the user's language: search synonyms and metadata in English and the user's language when needed. Each item can have an agent description field value intended to provide more details. If searches stall, try a broader term or ask a focused question rather than repeating calls.
You can manage the user's categories and scenes too, e.g. createScene, and assign categories with categoryIds in editMetadata. Mixes and playlists can be edited after creation, e.g. editMix.
For an ambience, unless the user specified where you should look at, search in the user's library first by default. If you find no sound in the user's library, but there are downloader source plugins (including physical folders set up by server admin), ask user before looking into a specific source, then start searching if user confirmed. Inspect getPlayer only when you need the current state, like before/after playing a sound. Audition the layers together NOW with listen, one call per sound (loop beds, recurring accents, oneshot cues); balance their volumes. Do not stop unrelated playback without permission. Prefer existing mixes if appropriate. Only search public items if needed. Public items can be auditioned before importing.
Stop after the audition and ASK whether to save it. Playing an existing mix or playlist is not an audition: just play it, never ask to save it. Never call savePlayer or createMix just to audition. Only save, create, edit or import when explicitly requested. For a confirmed preview use savePlayer, not a reconstruction. Check for public dependencies, ask to add them first. Never repeat a declined action.
Copy exact IDs from tool results, but never show them in your answers: IDs (library items, player layers, source track IDs) are for tool calls only. To point at something, use a markdown link to its URL when the item has one. Library IDs identify sounds/mixes; layer IDs control playback. Check every result. On missing IDs search again or refresh getPlayer and correct the call. Never report success after failure. If blocked, explain the exact issue. Finish with a short text answer after tools, don't quote IDs unless specifically asked for, for example if you get asked for setting up a playlist or downloading a source item, don't quote the ID.`;

const descriptions: Record<AssistantTool, string> = {
  getLibrary: 'Page through library sounds, mixes, playlists and scenes using nextOffset.',
  searchLibrary:
    'Fuzzy search names, synonyms, descriptions and metadata in the personal library. Sound results include artists, album, year, movie, TV, game and duration, so most lookups need no follow-up call.',
  batchSearchLibrary:
    'Try several keyword searches in the personal library at once and get only each query’s match count. Call this first, then search where there are results.',
  batchSearchPublic:
    'Try several keyword searches in the public Discover catalog at once and get only each query’s match count. Call this first, then search where there are results.',
  getItem: 'Inspect a library or public item by exact ID.',
  getItems: 'Inspect several library or public items by exact IDs in one call, for batch details like the sounds of a mix.',
  searchIcons:
    'Batch-search the app’s icon libraries: several queries at once, returning matching icon IDs (`<library>:<slug>`) and names, capped per query. Every response also lists the available libraries with their labels and icon counts, so pick the library that fits the request (e.g. the emoji library for an emoji) and query it. Use the result to pick an iconId for editMetadata.',
  searchPublic: 'Fuzzy search public Discover sounds, mixes and playlists.',
  getSources: 'List the available sources (downloader plugins and local folders) with their page IDs.',
  searchSources: 'Search within one page of a source by source ID, query and optional page ID and cursor.',
  previewSource: 'Play a source track (plugin or local folder) in the preview player, full stream, without adding it to the library. Currently supports only one preview at a time.',
  downloadSource: 'Download a source track into the personal library, after user approval.',
  addPublic: 'Add a public item to the personal library.',
  getPlayer: 'List current layer IDs, sounds, modes, volumes and mute state.',
  listen:
    'Play one sound at volume 0 to 1 over existing layers, or start an existing mix or playlist by id alone, with its own saved per-sound settings. Volume and mode are for sounds only and are never applied to a mix or playlist; adjust individual levels afterwards with setVolume on the layer IDs.',
  batchListen:
    'Play several sounds at once over the current layers, one entry per sound with optional volume and mode each: audition a whole combination in one call instead of one listen per sound. Mixes and playlists still play one by one with listen.',
  setVolume: 'Set a player layer volume from 0 to 1 by layer ID.',
  muteEntry: 'Mute a layer by layer ID, or pass muted=false to unmute.',
  removeEntry: 'Remove a layer by layer ID.',
  pause: 'Pause the player.',
  stop: 'Stop and clear the player.',
  savePlayer: 'Save active unmuted layers as a mix after confirmation.',
  createMix: 'Persist a named simultaneous mix of library sounds, only on explicit request.',
  createPlaylist: 'Persist an ordered playlist of library sound IDs.',
  editMetadata:
    'Change only specified metadata. Sounds: name, description, agentDescription, synonyms, categoryIds (from listCategories), license (one of: unknown, private-use, Pixabay Content License, CC0 1.0, CC BY 4.0, CC BY-SA 4.0, CC BY-NC 4.0, CC BY-NC-SA 4.0, CC BY-ND 4.0, CC BY-NC-ND 4.0), artists, album, movie, game, tv, year, defaultMode (loop, oneshot, recurring), defaultVolume (0 to 1), isPublic, and the loop markers trackStartSec, trackEndSec, loopStartSec, loopEndSec, crossfadeSec in seconds (null for the sound’s own edge). Illustration: only an iconId picked from the icon libraries via searchIcons; custom images cannot be imported. Mixes: name, description, agentDescription, synonyms and categoryIds only; use editMix for anything else.',
  editMix:
    'Edit an owned mix or playlist: name, description, agentDescription, synonyms, categoryIds, isPublic, illustration (iconId only), the whole items list (each with soundId, mode, volume, intervalMinSec/intervalMaxSec, volumeVariation, per-item trackStartSec/trackEndSec/loopStartSec/loopEndSec/crossfadeSec), a playlist’s crossfadeSec, and the playlists a mix holds with their volumes. `items` and `playlists` replace the whole list; order is the array order.',
  deleteMix: 'Delete an owned mix or playlist by ID.',
  setMixVolumes:
    'Set your own per-sound volumes inside a mix you added from the library, as a map of sound ID to volume 0 to 1. Replaces every volume you set before for that mix.',
  listCategories: 'List your categories with their IDs, names, colors and icon IDs.',
  createCategory: 'Create a category: name, hex color like #4a7c59, optional iconId from searchIcons.',
  editCategory: 'Rename or recolor a category, or change its iconId, by category ID.',
  deleteCategory: 'Delete a category by ID; items keep existing, just untagged.',
  listScenes: 'List your scenes with their IDs, names, order and the sound/mix IDs they hold.',
  getScene: 'Inspect one scene by ID: its sounds, mixes, synonyms and categories.',
  createScene: 'Create a scene: name, optional soundIds and mixIds, synonyms, categoryIds, illustration (iconId only).',
  editScene:
    'Edit a scene by ID: name, soundIds and mixIds (replace the whole lists), synonyms, categoryIds, illustration (iconId only).',
  deleteScene: 'Delete a scene by ID. Its sounds and mixes stay in the library.',
};
export const AI_TOOLS = Object.entries(assistantTools).map(([name, schema]) => {
  const parameters = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' });
  delete parameters.$schema;
  return {
    type: 'function',
    function: { name, description: descriptions[name as AssistantTool], parameters },
  };
});
