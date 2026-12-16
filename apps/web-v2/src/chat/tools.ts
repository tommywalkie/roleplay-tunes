import {
  assistantTools,
  createCategorySchema,
  createMixSchema,
  createSceneSchema,
  updateCategorySchema,
  updateMixSchema,
  updateSceneSchema,
  updateSoundSchema,
  type AssistantTool,
  type Category,
  type DiscoverCatalog,
  type Downloader,
  type Mix,
  type Sound,
  type Scene,
} from '@dnd/shared';
import type { QueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { coverSrc, previewUrl } from '../api/downloaders';
import type { Previews } from '../audio/previews';
import { keys, invalidateItems } from '../api/hooks';
import { layersToMixItems, playlistIdOfLayer, playlistLayerId, type Player } from '../audio/player';
import { buildIndex, filterItems } from '../search';
import { matches } from '../components/Page';

import { sourceMode, type Preferences } from './AssistantSettings';

type Command = {
  [K in AssistantTool]: { name: K; args: ReturnType<(typeof assistantTools)[K]['parse']> };
}[AssistantTool];
export function parseCommand(name: string, raw: string): Command {
  if (!Object.hasOwn(assistantTools, name)) throw new Error(`Unknown tool: ${name}`);
  return {
    name,
    args: assistantTools[name as AssistantTool].parse(JSON.parse(raw || '{}')),
  } as Command;
}
export const writes = new Set<AssistantTool>([
  'addPublic',
  'downloadSource',
  'savePlayer',
  'createMix',
  'createPlaylist',
  'editMetadata',
  'editMix',
  'deleteMix',
  'setMixVolumes',
  'createCategory',
  'editCategory',
  'deleteCategory',
  'createScene',
  'editScene',
  'deleteScene',
]);
type Item = Sound | Mix | Scene;
function summary(item: Item) {
  const { id, name } = item;
  if ('defaultMode' in item)
    return {
      name,
      id,
      kind: 'sound',
      access: item.access,
      mode: item.defaultMode,
      artists: item.artists,
      album: item.album,
      year: item.year,
      movie: item.movie,
      tv: item.tv,
      game: item.game,
      duration: item.durationSec,
      description: item.description ?? null,
      agentDescription: item.agentDescription ?? null,
      aiGenerated: item.aiGenerated,
      synonyms: item.synonyms.map((s) => s.label),
    };
  if ('kind' in item)
    return {
      name,
      id,
      kind: item.kind,
      access: item.access,
      description: item.description ?? null,
      agentDescription: item.agentDescription ?? null,
      synonyms: item.synonyms.map((s) => s.label),
    };
  return { name, id, kind: 'scene', description: null, agentDescription: null, synonyms: item.synonyms.map((s) => s.label) };
}
function missing(id: string) {
  return new Error(
    `Unknown ID '${id}'. Library item IDs come from getLibrary, searchLibrary or getItem and play with listen (layer IDs from getPlayer only refer to what is already playing). Source track IDs come from searchSources and play with previewSource, or downloadSource to add them to the library; getPlayer never lists them.`,
  );
}

export async function executeTool(
  cmd: Command,
  player: Player,
  qc: QueryClient,
  signal: AbortSignal,
  previews: Previews,
  prefs: Preferences,
  locale: string,
): Promise<unknown> {
  const localized = (record?: Record<string, string>) =>
    record ? (record[locale] ?? record.en ?? Object.values(record)[0]) : undefined;
  const sourceAllowed = (sourceId: string) => sourceMode(prefs, sourceId) === 'auto';
  const refuse = (sourceId: string) => {
    throw new Error(
      `Source '${sourceId}' needs the user's approval or an "auto" permission in the assistant permissions.`,
    );
  };
  const current = () => player.currentSnapshot?.() ?? player.snapshot;
  const layers = () => current().mix?.layers ?? [];
  const state = () => ({
    status: current().status,
    layers: layers().map((l) => ({
      id: l.id,
      soundId: l.soundId,
      volume: l.volume,
      muted: l.muted,
      mode: l.mode.type,
      load: l.load,
    })),
    oneshots: current().activeOneshots.map((o) => o.soundId),
  });
  signal.throwIfAborted();
  switch (cmd.name) {
    case 'getPlayer':
      return state();
    case 'pause':
      if (current().status === 'playing') player.togglePause();
      return state();
    case 'stop':
      player.stopAll();
      return state();
    case 'setVolume':
    case 'muteEntry':
    case 'removeEntry': {
      const id = cmd.args.id;
      const layer =
        layers().find((l) => l.id === id) ??
        layers().find((l) => l.mode.type !== 'sequence' && l.soundId === id);
      if (!layer) throw missing(id);
      if (cmd.name === 'setVolume') player.setLayerVolume(layer.id, cmd.args.volume);
      else if (cmd.name === 'muteEntry') player.setLayerMuted(layer.id, cmd.args.muted ?? true);
      else player.removeLayer(layer.id);
      return state();
    }
  }
  const publicItems = () =>
    qc.fetchQuery({
      queryKey: keys.discover,
      queryFn: () => api<DiscoverCatalog>('/api/discover', { signal }),
      staleTime: 30000,
      retry: false,
    });
  const [sounds, mixes] = await Promise.all([
    qc.fetchQuery({
      queryKey: keys.sounds,
      queryFn: () => api<Sound[]>('/api/sounds', { signal }),
      staleTime: 30000,
      retry: false,
    }),
    qc.fetchQuery({
      queryKey: keys.mixes,
      queryFn: () => api<Mix[]>('/api/mixes', { signal }),
      staleTime: 30000,
      retry: false,
    }),
  ]);
  const scenes = () =>
    qc.fetchQuery({
      queryKey: keys.scenes,
      queryFn: () => api<Scene[]>('/api/scenes', { signal }),
      staleTime: 30000,
      retry: false,
    });
  const local = [...sounds, ...mixes];
  /** Waits until the target layers are ready (or the deadline passes); returns the failed ones. */
  const waitForLayers = async (target: string[], sig: AbortSignal) => {
    const deadline = Date.now() + 8000;
    while (
      target.length &&
      Date.now() < deadline &&
      layers().some((l) => target.includes(l.id) && ['pending', 'loading'].includes(l.load))
    ) {
      sig.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return target.filter((id) => layers().find((l) => l.id === id)?.load !== 'ready');
  };
  /** Whether an icon ID (`<library>:<slug>`) exists in the app's icon libraries. */
  const iconExists = async (iconId: string, sig: AbortSignal) => {
    const [libraryId, slug] = iconId.split(':');
    if (!libraryId || !slug) return false;
    const libraries = await api<{ id: string }[]>('/icons/index.json', { signal: sig });
    if (!libraries.some((lib) => lib.id === libraryId)) return false;
    const set = await api<{ icons: Record<string, unknown> }>(`/icons/${libraryId}.json`, {
      signal: sig,
    });
    return slug in (set.icons ?? {});
  };
  /** Exact and fuzzy matches for one query, deduplicated, in stream order. */
  const matching = (items: Item[], q: string) => {
    const exact = items.filter((i) =>
      matches(
        [
          i.name,
          ...i.synonyms.map((s) => s.label),
          'description' in i ? i.description : '',
          'agentDescription' in i ? (i.agentDescription ?? '') : '',
          'artists' in i
            ? [i.artists, i.movie, i.album, i.year, i.tv, i.game, i.license, i.ownerName].join('\n')
            : '',
        ].join('\n'),
        q,
      ),
    );
    const index = buildIndex(items);
    return [...new Set([...exact, ...filterItems(items, index, q)])];
  };
  const lookup = async (id: string) => {
    const own = local.find((i) => i.id === id);
    if (own) return own;
    const catalog = await publicItems();
    const item = [...catalog.sounds, ...catalog.mixes].find((i) => i.id === id);
    if (!item) throw missing(id);
    return item;
  };
  signal.throwIfAborted();
  switch (cmd.name) {
    case 'getLibrary':
    case 'searchLibrary':
    case 'searchPublic': {
      const catalog = cmd.name === 'searchPublic' ? await publicItems() : null;
      let items: Item[] = catalog
        ? [...catalog.sounds, ...catalog.mixes]
        : [...local, ...(await scenes())];
      if (cmd.name !== 'getLibrary') items = matching(items, cmd.args.query);
      const start = cmd.args.offset ?? 0;
      return {
        items: items.slice(start, start + 16).map(summary),
        total: items.length,
        nextOffset: start + 16 < items.length ? start + 16 : null,
      };
    }
    case 'batchSearchLibrary':
    case 'batchSearchPublic': {
      // Only the counts come back: this tool exists to decide where a real search is worth it.
      const catalog = cmd.name === 'batchSearchPublic' ? await publicItems() : null;
      const pool: Item[] = catalog
        ? [...catalog.sounds, ...catalog.mixes]
        : [...local, ...(await scenes())];
      return {
        results: cmd.args.queries.map((query) => ({
          query,
          total: matching(pool, query).length,
        })),
      };
    }
    case 'getSources': {
      const { downloaders } = await api<{ downloaders: Downloader[] }>('/api/downloaders', {
        signal,
      });
      return {
        sources: downloaders.map((d) => ({
          id: d.id,
          name: d.name,
          kind: d.kind,
          pages: (d.pages ?? []).map((p) => p.id),
          agentDescription: localized(d.agentDescription) ?? null,
          permission: sourceMode(prefs, d.id),
        })),
      };
    }
    case 'searchSources': {
      const { downloaders } = await api<{
        downloaders: { id: string; name: string; pages?: { id: string }[] }[];
      }>('/api/downloaders', { signal });
      const source = downloaders.find((d) => d.id === cmd.args.sourceId);
      if (!source)
        throw new Error(`Unknown source '${cmd.args.sourceId}'. Call getSources for valid IDs.`);
      if (!sourceAllowed(cmd.args.sourceId)) refuse(cmd.args.sourceId);
      const page = cmd.args.page ?? source.pages?.[0]?.id ?? 'all';
      const params = new URLSearchParams({ q: cmd.args.query });
      if (cmd.args.cursor) params.set('cursor', cmd.args.cursor);
      const result = await api<{ items: { id: string; name: string }[]; nextCursor?: string }>(
        `/api/downloaders/${encodeURIComponent(cmd.args.sourceId)}/pages/${encodeURIComponent(page)}/search?${params}`,
        { signal },
      );
      return {
        source: source.name,
        page,
        items: result.items,
        nextCursor: result.nextCursor ?? null,
      };
    }
    case 'previewSource': {
      const { downloaders } = await api<{ downloaders: Downloader[] }>('/api/downloaders', {
        signal,
      });
      const source = downloaders.find((d) => d.id === cmd.args.sourceId);
      if (!source)
        throw new Error(`Unknown source '${cmd.args.sourceId}'. Call getSources for valid IDs.`);
      if (!sourceAllowed(cmd.args.sourceId)) refuse(cmd.args.sourceId);
      const track = await api<{ id: string; title?: string; coverUrl?: string }>(
        `/api/downloaders/${encodeURIComponent(cmd.args.sourceId)}/tracks/${encodeURIComponent(cmd.args.trackId)}`,
        { signal },
      );
      // The preview's title is the track's own title, never its id (which may be a path).
      previews.toggle({
        key: `${cmd.args.sourceId}/${cmd.args.trackId}`,
        url: previewUrl(cmd.args.sourceId, cmd.args.trackId),
        title: cmd.args.title ?? track.title ?? 'Unknown track',
        coverUrl: coverSrc(source, track.coverUrl),
        from:
          source.illustration && source.illustration.type !== 'none'
            ? source.illustration
            : source.icon
              ? { type: 'image', url: source.icon }
              : { type: 'none' },
        fromKind: source.kind === 'local' ? 'local' : 'plugin',
      });
      return { previewing: `${cmd.args.sourceId}/${cmd.args.trackId}` };
    }
    case 'downloadSource': {
      signal.throwIfAborted();
      if (!sourceAllowed(cmd.args.sourceId)) refuse(cmd.args.sourceId);
      // Send the track's own details along, so its title/artists survive even if the
      // plugin's getTrack call fails server-side.
      const track = await api<Record<string, unknown>>(
        `/api/downloaders/${encodeURIComponent(cmd.args.sourceId)}/tracks/${encodeURIComponent(cmd.args.trackId)}`,
        { signal },
      );
      const sound = await api<Sound>(
        `/api/downloaders/${encodeURIComponent(cmd.args.sourceId)}/tracks/${encodeURIComponent(cmd.args.trackId)}/download`,
        { method: 'POST', json: { track }, signal },
      );
      invalidateItems(qc);
      return summary(sound);
    }
    case 'getItem':
    case 'getItems': {
      const ids = cmd.name === 'getItem' ? [cmd.args.id] : cmd.args.ids;
      const allScenes = await scenes();
      const found = await Promise.all(
        ids.map(async (id) => {
          try {
            return { id, item: allScenes.find((s) => s.id === id) ?? (await lookup(id)) };
          } catch {
            return { id, item: null };
          }
        }),
      );
      const detail = (item: Item) => ({
        ...summary(item),
        ...('artists' in item
          ? {
              album: item.album,
              year: item.year,
              movie: item.movie,
              tv: item.tv,
              game: item.game,
              license: item.license,
              volume: item.defaultVolume,
            }
          : {}),
        ...('kind' in item
          ? {
              items: item.items.map(({ soundId, mode, volume }) => ({ soundId, mode, volume })),
              playlists: item.playlists,
            }
          : {}),
      });
      if (cmd.name === 'getItem') {
        if (!found[0].item) throw missing(found[0].id);
        return detail(found[0].item);
      }
      return {
        items: found.map(({ id, item }) => (item ? detail(item) : { id, error: 'Unknown ID' })),
      };
    }
    case 'listen': {
      const item = await lookup(cmd.args.id);
      signal.throwIfAborted();
      if ('defaultMode' in item) {
        const mode = cmd.args.mode ?? item.defaultMode;
        player.playSoundAs(
          item,
          mode === 'recurring'
            ? { mode, intervalMinSec: item.intervalMinSec, intervalMaxSec: item.intervalMaxSec }
            : { mode },
          cmd.args.volume,
        );
        if (mode === 'oneshot') return { queued: item.name, mode, volume: cmd.args.volume };
      } else {
        if (!item.items.length && !item.playlists.length) throw new Error('Empty mix or playlist');
        if (item.access === 'available' && (item.kind === 'playlist' || item.playlists.length))
          throw new Error('Add this public playlist or mix to the library before playing it');
        if (
          current().mix?.id === item.id ||
          layers().some((l) => l.id === playlistLayerId(item.id))
        ) {
          if (current().status === 'paused') player.togglePause();
        } else player.toggleMix(item);
        // A mix or playlist play is a single id: it always starts with its own saved
        // per-sound settings. volume/mode in the arguments are for sounds only and are
        // never applied here, so the mix's stored levels are always respected.
      }
      const target = layers()
        .filter((l) =>
          'defaultMode' in item
            ? l.soundId === item.id
            : item.kind === 'playlist'
              ? l.id === playlistLayerId(item.id)
              : true,
        )
        .map((l) => l.id);
      const failed = await waitForLayers(target, signal);
      const expectedLayer =
        'defaultMode' in item ||
        item.kind === 'playlist' ||
        item.playlists.length ||
        item.items.some((i) => i.mode !== 'oneshot');
      if (
        (expectedLayer && !target.length) ||
        failed.length ||
        ['locked', 'interrupted'].includes(current().status)
      )
        return {
          error: 'Playback not confirmed. Check player before retrying.',
          failed,
          ...state(),
        };
      return { name: item.name, ...state() };
    }
    case 'batchListen': {
      const playing: string[] = [];
      const skipped: string[] = [];
      const targets: string[] = [];
      for (const entry of cmd.args.items) {
        const item = await lookup(entry.id);
        signal.throwIfAborted();
        // Mixes and playlists keep their saved settings and play one by one with listen.
        if (!('defaultMode' in item)) {
          skipped.push(item.name);
          continue;
        }
        const mode = entry.mode ?? item.defaultMode;
        player.playSoundAs(
          item,
          mode === 'recurring'
            ? { mode, intervalMinSec: item.intervalMinSec, intervalMaxSec: item.intervalMaxSec }
            : { mode },
          entry.volume,
        );
        playing.push(item.name);
        targets.push(...layers().filter((l) => l.soundId === item.id).map((l) => l.id));
      }
      const failed = await waitForLayers([...new Set(targets)], signal);
      if (failed.length || ['locked', 'interrupted'].includes(current().status))
        return { error: 'Playback not confirmed. Check player before retrying.', failed, playing, skipped, ...state() };
      return { playing, skipped, ...state() };
    }
    case 'searchIcons': {
      const limit = cmd.args.limit ?? 8;
      const libraries = await api<{ id: string; label: string }[]>('/icons/index.json', {
        signal,
      });
      const sets = await Promise.all(
        libraries.map(async (lib) => ({
          lib,
          set: await api<{ icons: Record<string, { l: string }> }>(`/icons/${lib.id}.json`, {
            signal,
          }),
        })),
      );
      const all = sets.flatMap(({ lib, set }) =>
        Object.entries(set.icons ?? {}).map(([slug, icon]) => ({
          id: `${lib.id}:${slug}`,
          name: icon.l,
          haystack: `${icon.l} ${slug} ${lib.label}`,
        })),
      );
      return {
        // The libraries come along on every call, so the model can pick the right one
        // (the emoji library for an emoji, …) before or after querying.
        libraries: sets.map(({ lib, set }) => ({
          id: lib.id,
          label: lib.label,
          count: Object.keys(set.icons ?? {}).length,
        })),
        results: cmd.args.queries.map((query) => ({
          query,
          icons: all
            .filter((entry) => matches(entry.haystack, query))
            .slice(0, limit)
            .map(({ id, name }) => ({ id, name })),
        })),
      };
    }
    case 'addPublic':
    case 'editMetadata': {
      const item = await lookup(cmd.args.id);
      const kind = 'defaultMode' in item ? 'sounds' : 'mixes';
      signal.throwIfAborted();
      if (cmd.name === 'addPublic') {
        if (item.access !== 'available') return summary(item);
        await api(`/api/library/${kind}/${item.id}`, { method: 'PUT', signal });
        invalidateItems(qc);
        return { added: item.name, id: item.id };
      }
      const { id, iconId, ...fields } = cmd.args;
      if (!Object.keys(fields).length && !iconId) throw new Error('Specify the fields to edit');
      // The illustration an agent may set is an icon of the app's libraries, nothing else.
      let illustration: { type: 'icon'; iconId: string } | undefined;
      if (iconId) {
        if (!(await iconExists(iconId, signal)))
          throw new Error(`Unknown icon '${iconId}'. Call searchIcons for valid icon IDs.`);
        illustration = { type: 'icon', iconId };
      }
      const json = (kind === 'sounds' ? updateSoundSchema : updateMixSchema).parse({
        ...fields,
        ...(illustration ? { illustration } : {}),
      });
      const result = await api<Sound | Mix>(`/api/${kind}/${id}`, {
        method: 'PATCH',
        json,
        signal,
      });
      invalidateItems(qc);
      return summary(result);
    }
    case 'savePlayer':
    case 'createMix':
    case 'createPlaylist': {
      const active = layers().filter((l) => !l.muted);
      const body = createMixSchema.parse(
        cmd.name === 'savePlayer'
          ? {
              name: cmd.args.name,
              items: layersToMixItems(active),
              playlists: active
                .filter((l) => l.mode.type === 'sequence')
                .map((l) => ({ playlistId: playlistIdOfLayer(l.id), volume: l.volume })),
            }
          : cmd.name === 'createPlaylist'
            ? {
                kind: 'playlist',
                name: cmd.args.name,
                items: cmd.args.soundIds.map((soundId) => ({ soundId })),
                crossfadeSec: cmd.args.crossfadeSec,
              }
            : cmd.args,
      );
      if (!body.items?.length && !body.playlists?.length)
        throw new Error('No active layers to save');
      const missingIds = (body.items ?? [])
        .map((i) => i.soundId)
        .filter((id) => !sounds.some((s) => s.id === id));
      if (missingIds.length)
        return {
          error: 'Missing library sounds. Verify public IDs and ask before adding them.',
          missingIds,
        };
      const mix = await api<Mix>('/api/mixes', { method: 'POST', json: body, signal });
      invalidateItems(qc);
      return summary(mix);
    }
    case 'editMix': {
      const { id, ...fields } = cmd.args;
      if (!Object.keys(fields).length) throw new Error('Specify the fields to edit');
      const mix = await api<Mix>(`/api/mixes/${id}`, {
        method: 'PATCH',
        json: updateMixSchema.parse(fields),
        signal,
      });
      invalidateItems(qc);
      return summary(mix);
    }
    case 'deleteMix': {
      await api(`/api/mixes/${cmd.args.id}`, { method: 'DELETE', signal });
      invalidateItems(qc);
      return { deleted: cmd.args.id };
    }
    case 'setMixVolumes': {
      const { id, ...body } = cmd.args;
      await api(`/api/mixes/${id}/volumes`, { method: 'PUT', json: body, signal });
      return { id, volumes: body.volumes };
    }
    case 'listCategories': {
      const categories = await qc.fetchQuery({
        queryKey: keys.categories,
        queryFn: () => api<Category[]>('/api/categories', { signal }),
        staleTime: 30000,
        retry: false,
      });
      return {
        categories: categories.map((c) => ({
          id: c.id,
          name: c.name,
          color: c.color,
          iconId: c.icon?.iconId ?? null,
        })),
      };
    }
    case 'createCategory': {
      const category = await api<Category>('/api/categories', {
        method: 'POST',
        json: createCategorySchema.parse(cmd.args),
        signal,
      });
      void qc.invalidateQueries({ queryKey: keys.categories });
      invalidateItems(qc);
      return { id: category.id, name: category.name, color: category.color };
    }
    case 'editCategory': {
      const { id, ...fields } = cmd.args;
      if (!Object.keys(fields).length) throw new Error('Specify the fields to edit');
      const category = await api<Category>(`/api/categories/${id}`, {
        method: 'PATCH',
        json: updateCategorySchema.parse(fields),
        signal,
      });
      void qc.invalidateQueries({ queryKey: keys.categories });
      invalidateItems(qc);
      return { id: category.id, name: category.name, color: category.color };
    }
    case 'deleteCategory': {
      await api(`/api/categories/${cmd.args.id}`, { method: 'DELETE', signal });
      void qc.invalidateQueries({ queryKey: keys.categories });
      invalidateItems(qc);
      return { deleted: cmd.args.id };
    }
    case 'listScenes': {
      const all = await scenes();
      return {
        scenes: all.map((s) => ({
          id: s.id,
          name: s.name,
          position: s.position,
          soundIds: s.soundIds,
          mixIds: s.mixIds,
        })),
      };
    }
    case 'getScene': {
      const all = await scenes();
      const scene = all.find((s) => s.id === cmd.args.id);
      if (!scene) throw missing(cmd.args.id);
      return {
        ...summary(scene),
        position: scene.position,
        soundIds: scene.soundIds,
        mixIds: scene.mixIds,
        categoryIds: scene.categoryIds,
      };
    }
    case 'createScene': {
      const scene = await api<Scene>('/api/scenes', {
        method: 'POST',
        json: createSceneSchema.parse(cmd.args),
        signal,
      });
      invalidateItems(qc);
      return { id: scene.id, name: scene.name, soundIds: scene.soundIds, mixIds: scene.mixIds };
    }
    case 'editScene': {
      const { id, ...fields } = cmd.args;
      if (!Object.keys(fields).length) throw new Error('Specify the fields to edit');
      const scene = await api<Scene>(`/api/scenes/${id}`, {
        method: 'PATCH',
        json: updateSceneSchema.parse(fields),
        signal,
      });
      invalidateItems(qc);
      return { id: scene.id, name: scene.name, soundIds: scene.soundIds, mixIds: scene.mixIds };
    }
    case 'deleteScene': {
      await api(`/api/scenes/${cmd.args.id}`, { method: 'DELETE', signal });
      invalidateItems(qc);
      return { deleted: cmd.args.id };
    }
  }
}
