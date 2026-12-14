import {
  assistantTools,
  createMixSchema,
  updateSoundSchema,
  updateMixSchema,
  type AssistantTool,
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
      duration: item.durationSec,
    };
  if ('kind' in item) return { name, id, kind: item.kind, access: item.access };
  return { name, id, kind: 'scene' };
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
): Promise<unknown> {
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
      if (cmd.name !== 'getLibrary') {
        const q = cmd.args.query;
        const exact = items.filter((i) =>
          matches(
            [
              i.name,
              ...i.synonyms.map((s) => s.label),
              'description' in i ? i.description : '',
              'artists' in i
                ? [i.artists, i.movie, i.album, i.year, i.tv, i.game, i.license, i.ownerName].join(
                    '\n',
                  )
                : '',
            ].join('\n'),
            q,
          ),
        );
        const index = buildIndex(items);
        items = [...new Set([...exact, ...filterItems(items, index, q)])];
      }
      const start = cmd.args.offset ?? 0;
      return {
        items: items.slice(start, start + 16).map(summary),
        total: items.length,
        nextOffset: start + 16 < items.length ? start + 16 : null,
      };
    }
    case 'getSources': {
      const { downloaders } = await api<{
        downloaders: { id: string; name: string; kind: string; pages?: { id: string }[] }[];
      }>('/api/downloaders', { signal });
      return {
        sources: downloaders.map((d) => ({
          id: d.id,
          name: d.name,
          kind: d.kind,
          pages: (d.pages ?? []).map((p) => p.id),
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
      const track = await api<{ id: string; coverUrl?: string }>(
        `/api/downloaders/${encodeURIComponent(cmd.args.sourceId)}/tracks/${encodeURIComponent(cmd.args.trackId)}`,
        { signal },
      );
      previews.toggle({
        key: `${cmd.args.sourceId}/${cmd.args.trackId}`,
        url: previewUrl(cmd.args.sourceId, cmd.args.trackId),
        title: cmd.args.title ?? cmd.args.trackId,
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
      const sound = await api<Sound>(
        `/api/downloaders/${encodeURIComponent(cmd.args.sourceId)}/tracks/${encodeURIComponent(cmd.args.trackId)}/download`,
        { method: 'POST', json: { track: {} }, signal },
      );
      invalidateItems(qc);
      return summary(sound);
    }
    case 'getItem': {
      const id = cmd.args.id;
      const item = (await scenes()).find((s) => s.id === id) ?? (await lookup(id));
      return {
        ...summary(item),
        description: 'description' in item ? item.description : null,
        synonyms: item.synonyms.map((s) => s.label),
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
        if (cmd.args.volume !== undefined || cmd.args.mode)
          throw new Error('Play mixes with saved settings, then adjust individual layers');
        if (!item.items.length && !item.playlists.length) throw new Error('Empty mix or playlist');
        if (item.access === 'available' && (item.kind === 'playlist' || item.playlists.length))
          throw new Error('Add this public playlist or mix to the library before playing it');
        if (
          current().mix?.id === item.id ||
          layers().some((l) => l.id === playlistLayerId(item.id))
        ) {
          if (current().status === 'paused') player.togglePause();
        } else player.toggleMix(item);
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
      const deadline = Date.now() + 8000;
      while (
        target.length &&
        Date.now() < deadline &&
        layers().some((l) => target.includes(l.id) && ['pending', 'loading'].includes(l.load))
      ) {
        signal.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const failed = target.filter((id) => layers().find((l) => l.id === id)?.load !== 'ready');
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
      const { id, ...fields } = cmd.args;
      if (!Object.keys(fields).length) throw new Error('Specify the fields to edit');
      const json = (kind === 'sounds' ? updateSoundSchema : updateMixSchema).parse(fields);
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
  }
}
