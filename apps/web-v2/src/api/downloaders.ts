/** Downloaders: the server's plugins, what they list, previews and downloads; and their admin side. */
import type {
  AdminLocalSource,
  AdminPlugin,
  CreateLocalSourceRequest,
  Downloader,
  DownloaderAlbum,
  DownloaderItem,
  DownloaderPage,
  FolderListing,
  Sound,
  UpdateLocalSourceRequest,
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
    refetchOnWindowFocus: false,
  });
}

/** What one page of a source lists (its `pages` entry `page`). */
export const useDownloaderPage = (id: string | null, page: string | null, enabled: boolean) =>
  usePagedList(
    ['downloaders', id, 'page', page],
    id && page && enabled ? `${base(id)}/pages/${encodeURIComponent(page)}` : null,
  );

/** A search within one page of a source. Runs only once there is a query. */
export const useDownloaderPageSearch = (id: string | null, page: string | null, query: string) =>
  usePagedList(
    ['downloaders', id, 'page', page, 'search', query],
    id && page && query.trim()
      ? `${base(id)}/pages/${encodeURIComponent(page)}/search?q=${encodeURIComponent(query.trim())}`
      : null,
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
    refetchOnWindowFocus: false,
  });
}

/** Everything the source knows about one track, for a plugin that exports `getTrack`. */
export const useDownloaderTrack = (id: string | null, trackId: string | null) =>
  useQuery({
    queryKey: ['downloaders', id, 'track', trackId],
    queryFn: () => api<DownloaderItem>(`${base(id!)}/tracks/${encodeURIComponent(trackId!)}`),
    enabled: Boolean(id && trackId),
    refetchOnWindowFocus: false,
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

/** Enables or disables a plugin (a server setting; the plugin folder is untouched). */
export function useSetPluginEnabled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) =>
      api<void>(`/api/admin/plugins/${encodeURIComponent(input.id)}/enabled`, {
        method: 'PUT',
        json: { enabled: input.enabled },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKey });
      void qc.invalidateQueries({ queryKey: ['downloaders'] });
    },
  });
}

// Local folders: folders of the server offered as sources.

const localKey = ['admin', 'local-sources'] as const;
const localBase = (id: string) => `/api/admin/local-sources/${encodeURIComponent(id)}`;

/** The local folders, asked again every few seconds while one of them is being scanned. */
export const useLocalSources = () =>
  useQuery({
    queryKey: localKey,
    queryFn: () => api<{ sources: AdminLocalSource[] }>('/api/admin/local-sources'),
    refetchInterval: (query) =>
      query.state.data?.sources.some((s) => s.scanning) ? 2000 : false,
  });

/** After any change: the Admin list, and Discover's sources and listings. */
function useLocalChanged() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: localKey });
    void qc.invalidateQueries({ queryKey: ['downloaders'] });
  };
}

/**
 * Adds a folder (with `path`) or edits one (with `id`). A picked image is a separate upload,
 * sent once the folder exists.
 */
export function useSaveLocalSource() {
  const changed = useLocalChanged();
  return useMutation({
    mutationFn: async (input: {
      id?: string;
      body: CreateLocalSourceRequest | UpdateLocalSourceRequest;
      image?: File | null;
    }) => {
      const saved = input.id
        ? await api<AdminLocalSource>(localBase(input.id), { method: 'PATCH', json: input.body })
        : await api<AdminLocalSource>('/api/admin/local-sources', { method: 'POST', json: input.body });
      if (!input.image) return saved;
      const form = new FormData();
      form.append('file', input.image);
      return api<AdminLocalSource>(`${localBase(saved.id)}/image`, { method: 'PUT', form });
    },
    // Also on error: the folder may have been saved before its image was refused.
    onSettled: changed,
  });
}

/** Stops offering a folder; its files stay on disk. */
export function useDeleteLocalSource() {
  const changed = useLocalChanged();
  return useMutation({
    mutationFn: (id: string) => api<void>(localBase(id), { method: 'DELETE' }),
    onSuccess: changed,
  });
}

/** Reads a folder again in the background. */
export function useRescanLocalSource() {
  const changed = useLocalChanged();
  return useMutation({
    mutationFn: (id: string) => api<AdminLocalSource>(`${localBase(id)}/rescan`, { method: 'POST' }),
    onSuccess: changed,
  });
}

/** One folder of the server, for the folder picker; without a path, the top of it. */
export const useFolder = (path: string | null) =>
  useQuery({
    queryKey: ['admin', 'folders', path],
    queryFn: () =>
      api<FolderListing>(
        path ? `/api/admin/folders?path=${encodeURIComponent(path)}` : '/api/admin/folders',
      ),
  });
