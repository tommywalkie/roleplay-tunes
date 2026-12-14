import { assistantTools, type AssistantTool } from '@dnd/shared';
import { z } from 'zod';

export const SYSTEM_PROMPT = `You are the Roleplay Tunes soundboard assistant for tabletop game masters. Answer briefly in the user's language.
Aim to find usable sounds in 3 search calls and complete typical requests in about 8 tool calls. These are targets, not limits. Reuse prior results, batch independent calls in one turn and stop searching once you have a good match. If searches stall, try a broader term or ask a focused question rather than repeating calls.
For an ambience, unless the user specified where you should look at, search in the user's library first by default. If you find no sound in the user's library, but there are downloader source plugins (including physical folders set up by server admin), ask user before looking into a specific source, then start searching if user confirmed. Inspect getPlayer only when you need the current state, like before/after playing a sound. Audition the layers together NOW with listen, one call per sound (loop beds, recurring accents, oneshot cues); balance their volumes. Do not stop unrelated playback without permission. Prefer existing mixes if appropriate. Only search public items if needed. Public items can be auditioned before importing.
Stop after the audition and ASK whether to save it. Never call savePlayer or createMix just to audition. Only save, create, edit or import when explicitly requested. For a confirmed preview use savePlayer, not a reconstruction. Check for public dependencies, ask to add them first. Never repeat a declined action.
Copy exact IDs from tool results. Library IDs identify sounds/mixes; layer IDs control playback. Check every result. On missing IDs search again or refresh getPlayer and correct the call. Never report success after failure. If blocked, explain the exact issue. Finish with a short text answer after tools, don't quote IDs unless specificalled asked for, for example if you get asked for setting up a playlist or downloading a source item, don't quote the ID.`;

const descriptions: Record<AssistantTool, string> = {
  getLibrary: 'Page through library sounds, mixes, playlists and scenes using nextOffset.',
  searchLibrary: 'Fuzzy search names, synonyms and metadata in the personal library.',
  getItem: 'Inspect a library or public item by exact ID.',
  searchPublic: 'Fuzzy search public Discover sounds, mixes and playlists.',
  getSources: 'List the available sources (downloader plugins and local folders) with their page IDs.',
  searchSources: 'Search within one page of a source by source ID, query and optional page ID and cursor.',
  previewSource: 'Play a source track (plugin or local folder) in the preview player, full stream, without adding it to the library.',
  downloadSource: 'Download a source track into the personal library, after user approval.',
  addPublic: 'Add a public item to the personal library.',
  getPlayer: 'List current layer IDs, sounds, modes, volumes and mute state.',
  listen:
    'Play one sound at volume 0 to 1 over existing layers, or start an existing mix or playlist with its saved settings.',
  setVolume: 'Set a player layer volume from 0 to 1 by layer ID.',
  muteEntry: 'Mute a layer by layer ID, or pass muted=false to unmute.',
  removeEntry: 'Remove a layer by layer ID.',
  pause: 'Pause the player.',
  stop: 'Stop and clear the player.',
  savePlayer: 'Save active unmuted layers as a mix after confirmation.',
  createMix: 'Persist a named simultaneous mix of library sounds, only on explicit request.',
  createPlaylist: 'Persist an ordered playlist of library sound IDs.',
  editMetadata:
    'Change only specified metadata. Mixes support name, description and synonyms only.',
};
export const AI_TOOLS = Object.entries(assistantTools).map(([name, schema]) => {
  const parameters = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' });
  delete parameters.$schema;
  return {
    type: 'function',
    function: { name, description: descriptions[name as AssistantTool], parameters },
  };
});
