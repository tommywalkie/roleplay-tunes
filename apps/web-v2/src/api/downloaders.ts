/** Downloaders: the server's plugins, what they list, previews and downloads; and their admin side. */
import type {
  AdminPlugin,
  Downloader,
  DownloaderAlbum,
  DownloaderItem,
  DownloaderPage,
  Sound,
} from '@dnd/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { keys } from './hooks';

const base = (id: string) => `/api/downloaders/${encodeURIComponent(id)}`;
const withCursor = (url: string, cursor?: string) =>
  cursor ? `${url}${url.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}` : url;

/** The plugins this server loaded. */
export const useDownloaders = () =>
  useQuery({
    queryKey: ['downloaders'],
    queryFn: () => api<{ downloaders: Downloader[] }>('/api/downloaders'),
  });

/** A paged listing of a plugin: `more` asks for the next page when there is one. */
function usePagedList(key: unknown[], url: string | null) {
  return useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => api<DownloaderPage>(withCursor(url!, pageParam)),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    enabled: url !== null,
  });
}

/** What the source added last. */
export const useDownloaderLatest = (id: string | null, enabled: boolean) =>
  usePagedList(['downloaders', id, 'latest'], id && enabled ? `${base(id)}/latest` : null);

/** The source's albums. */
export const useDownloaderAlbums = (id: string | null, enabled: boolean) =>
  usePagedList(['downloaders', id, 'albums'], id && enabled ? `${base(id)}/albums` : null);

/** A search of the source. Runs only once there is a query: the server paces the source. */
export const useDownloaderSearch = (id: string | null, query: string) =>
  usePagedList(
    ['downloaders', id, 'search', query],
    id && query.trim() ? `${base(id)}/search?q=${encodeURIComponent(query.trim())}` : null,
  );

/** One album and its tracks, page after page. */
export function useDownloaderAlbum(id: string | null, albumId: string | null) {
  return useInfiniteQuery({
    queryKey: ['downloaders', id, 'album', albumId],
    queryFn: ({ pageParam }) =>
      api<DownloaderAlbum>(
        withCursor(`${base(id!)}/albums/${encodeURIComponent(albumId!)}`, pageParam),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.tracks.nextCursor,
    enabled: Boolean(id && albumId),
  });
}

/** Everything the source knows about one track, for a plugin that exports `getTrack`. */
export const useDownloaderTrack = (id: string | null, trackId: string | null) =>
  useQuery({
    queryKey: ['downloaders', id, 'track', trackId],
    queryFn: () => api<DownloaderItem>(`${base(id!)}/tracks/${encodeURIComponent(trackId!)}`),
    enabled: Boolean(id && trackId),
  });

/** Saves a track as a new sound of the caller, exactly like an upload. */
export function useDownloadTrack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; track: DownloaderItem; name?: string }) =>
      api<Sound>(`${base(input.id)}/tracks/${encodeURIComponent(input.track.id)}/download`, {
        method: 'POST',
        json: { name: input.name, track: input.track },
      }),
    onSuccess: () => {
      // A new sound is an upload: storage, the library and the board all move.
      for (const key of [keys.sounds, keys.mixes, keys.scenes, keys.me, keys.discover]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** The address the app plays to preview one track, through the server. */
export const previewUrl = (id: string, trackId: string) =>
  `${base(id)}/tracks/${encodeURIComponent(trackId)}/preview`;

/**
 * The address the app shows for a cover: through the plugin when it exports `cover` (a source
 * that does not let the app load its images), straight from the source otherwise.
 */
export const coverSrc = (downloader: Downloader, coverUrl?: string) =>
  !coverUrl
    ? undefined
    : downloader.functions.includes('cover')
      ? `${base(downloader.id)}/cover?url=${encodeURIComponent(coverUrl)}`
      : coverUrl;

// Administration.

const adminKey = ['admin', 'plugins'] as const;

/** Every plugin folder, loaded or not, with its variables. */
export const useAdminPlugins = () =>
  useQuery({
    queryKey: adminKey,
    queryFn: () => api<{ plugins: AdminPlugin[] }>('/api/admin/plugins'),
  });

/** Reads the plugins folder again and restarts every plugin. */
export function useReloadPlugins() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ plugins: AdminPlugin[] }>('/api/admin/plugins/reload', { method: 'POST' }),
    onSuccess: (data) => {
      qc.setQueryData(adminKey, data);
      void qc.invalidateQueries({ queryKey: ['downloaders'] });
    },
  });
}

/** Replaces a plugin's variables. */
export function useSetPluginEnv() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; env: Record<string, string> }) =>
      api<void>(`/api/admin/plugins/${encodeURIComponent(input.id)}/env`, {
        method: 'PUT',
        json: { env: input.env },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: adminKey }),
  });
}
