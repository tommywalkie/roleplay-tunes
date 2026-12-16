import type {
  Access,
  Category,
  Changelog,
  CreateCategoryRequest,
  CreateMixRequest,
  UpdateCategoryRequest,
  UpdateMeRequest,
  CreateSceneRequest,
  DiscoverCatalog,
  Locale,
  Me,
  Mix,
  PlayMode,
  PublicSettings,
  ReusableImage,
  Scene,
  SetAiEnabledRequest,
  Sound,
  Terms,
  UpdateMixRequest,
  UpdateSceneRequest,
  UpdateSoundRequest,
} from '@dnd/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client';

export const keys = {
  me: ['me'] as const,
  publicSettings: ['settings', 'public'] as const,
  sounds: ['sounds'] as const,
  mixes: ['mixes'] as const,
  scenes: ['scenes'] as const,
  discover: ['discover'] as const,
  images: ['images'] as const,
  synonyms: ['synonyms'] as const,
  categories: ['categories'] as const,
  terms: ['terms'] as const,
  changelog: ['changelog'] as const,
};

export type Kind = 'sounds' | 'mixes' | 'scenes';

/**
 * Sounds, mixes and scenes reference each other, Discover's public catalog shows them, and
 * every file counts against storage.
 */
export function invalidateItems(qc: QueryClient) {
  for (const key of [
    keys.sounds,
    keys.mixes,
    keys.scenes,
    keys.me,
    keys.discover,
    keys.images,
    keys.synonyms,
    keys.categories,
  ]) {
    void qc.invalidateQueries({ queryKey: key });
  }
}

/**
 * Moves one item's added count by one library, and with it who has it, without refetching
 * anything: taking an item in or out of a library changes nothing else about it. Every list
 * that already carries the item is written in place, so the number on screen is the number
 * the user's own action produced. An item the user owns is left alone: its access is not
 * theirs to hand out.
 */
function bumpAddedCount(qc: QueryClient, kind: 'sounds' | 'mixes', id: string, step: number) {
  const access: Access = step > 0 ? 'added' : 'available';
  const moved = <T extends { id: string; addedCount: number; access: Access }>(
    items: T[] | undefined,
  ): T[] | undefined =>
    items?.map((item) =>
      item.id === id
        ? {
            ...item,
            addedCount: Math.max(0, item.addedCount + step),
            ...(item.access === 'owner' ? {} : { access }),
          }
        : item,
    );

  qc.setQueryData<Sound[]>(keys.sounds, moved);
  qc.setQueryData<Mix[]>(keys.mixes, moved);
  qc.setQueryData<DiscoverCatalog>(keys.discover, (catalog) =>
    catalog ? { sounds: moved(catalog.sounds)!, mixes: moved(catalog.mixes)! } : catalog,
  );
}

// undefined

/** The signed-in user, or `null` when nobody is signed in. */
export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await api<Me>('/api/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 30_000,
  });
}

export function usePublicSettings() {
  return useQuery({
    queryKey: keys.publicSettings,
    queryFn: () => api<PublicSettings>('/api/settings/public'),
  });
}

/** The server rules in one language, sanitized on the server. Readable signed out. */
export function useTerms(locale: Locale, enabled = true) {
  return useQuery({
    queryKey: [...keys.terms, locale],
    queryFn: () => api<Terms>(`/api/terms/${locale}`),
    staleTime: Infinity,
    enabled,
  });
}

/** Records that the user accepted the rules as they stand now. */
export function useAcceptTerms() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('/api/terms/accept', { method: 'POST', json: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.me }),
  });
}

/** The release notes in one language, newest first. They change only with a deploy. */
export function useChangelog(locale: Locale) {
  return useQuery({
    queryKey: [...keys.changelog, locale],
    queryFn: () => api<Changelog>(`/api/changelog/${locale}`),
    staleTime: Infinity,
  });
}

/** Records that the user has seen every release note the server has. */
export function useChangelogSeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<Me>('/api/me/changelog-seen', { method: 'POST', json: {} }),
    onSuccess: (me) => qc.setQueryData(keys.me, me),
  });
}

export function useSignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api('/api/auth/sign-in/email', { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.me }),
  });
}

export function useSignUp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; email: string; password: string }) =>
      api('/api/auth/sign-up/email', { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.me }),
  });
}

/** Changes the name the user goes by. Their shared items show it, so those reload too. */
export function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateMeRequest) => api<Me>('/api/me', { method: 'PATCH', json: body }),
    onSuccess: (me) => {
      qc.setQueryData(keys.me, me);
      for (const key of [keys.sounds, keys.mixes, keys.discover]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/**
 * Sets the user's profile picture from a file, or removes it with `null`. It shows beside
 * everything they share, so those lists are fetched again with it.
 */
export function useSetAvatar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File | null) => {
      if (!file) return api<Me>('/api/me/avatar', { method: 'DELETE' });
      const form = new FormData();
      form.append('file', file);
      return api<Me>('/api/me/avatar', { method: 'PUT', form });
    },
    onSuccess: (me) => {
      qc.setQueryData(keys.me, me);
      for (const key of [keys.sounds, keys.mixes, keys.discover, keys.images]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** Turns the user's own AI features on or off. Nothing runs until providers are configured. */
export function useSetAiEnabled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SetAiEnabledRequest) =>
      api<Me>('/api/me/ai', { method: 'PATCH', json: body }),
    onSuccess: (me) => qc.setQueryData(keys.me, me),
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('/api/auth/sign-out', { method: 'POST', json: {} }),
    onSuccess: () => {
      // Set "nobody" on the live query so the app switches to the sign-in page at once
      // (clearing the whole cache would detach it and leave the board on screen), then
      // drop everything the account had loaded.
      qc.setQueryData(keys.me, null);
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== keys.me[0] });
    },
  });
}

// undefined

export const useSounds = () =>
  useQuery({ queryKey: keys.sounds, queryFn: () => api<Sound[]>('/api/sounds') });
export const useMixes = () =>
  useQuery({ queryKey: keys.mixes, queryFn: () => api<Mix[]>('/api/mixes') });
export const useScenes = () =>
  useQuery({ queryKey: keys.scenes, queryFn: () => api<Scene[]>('/api/scenes') });

/** Every synonym the user put on an item, for suggestions while typing a new one. */
export const useSynonyms = () =>
  useQuery({ queryKey: keys.synonyms, queryFn: () => api<string[]>('/api/synonyms') });

/** The user's own categories, sorted by name. */
export const useCategories = () =>
  useQuery({ queryKey: keys.categories, queryFn: () => api<Category[]>('/api/categories') });

export function useSaveCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id?: string;
      body: CreateCategoryRequest | UpdateCategoryRequest;
    }) =>
      id
        ? api<Category>(`/api/categories/${id}`, { method: 'PATCH', json: body })
        : api<Category>('/api/categories', { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.categories }),
  });
}

/** Deleting a category takes it off every item, so the item lists change too. */
export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/categories/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.categories });
      invalidateItems(qc);
    },
  });
}

export interface UploadSoundInput {
  file: File;
  name?: string;
  defaultMode?: PlayMode;
  sceneIds?: string[];
}

export function useUploadSound() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, name, defaultMode, sceneIds }: UploadSoundInput) => {
      // Text fields must come before the file part.
      const form = new FormData();
      if (name) form.append('name', name);
      if (defaultMode) form.append('defaultMode', defaultMode);
      if (sceneIds?.length) form.append('sceneIds', JSON.stringify(sceneIds));
      form.append('file', file);
      return api<Sound>('/api/sounds', { method: 'POST', form });
    },
    onSuccess: () => invalidateItems(qc),
  });
}

/**
 * What an editor saves in one go. An image is a separate upload on the server, so it
 * travels as `image` next to the JSON body: a file to set, `null` to leave untouched.
 */
export interface SaveInput<Body> {
  id?: string;
  body: Body;
  image?: File | null;
}

function useSave<Body, Result extends { id: string }>(kind: Kind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body, image }: SaveInput<Body>): Promise<Result> => {
      const saved = id
        ? await api<Result>(`/api/${kind}/${id}`, { method: 'PATCH', json: body })
        : await api<Result>(`/api/${kind}`, { method: 'POST', json: body });
      if (image) {
        const form = new FormData();
        form.append('file', image);
        await api(`/api/${kind}/${saved.id}/image`, { method: 'PUT', form });
      }
      return saved;
    },
    // Also on error: the JSON part may have been saved before the image was refused.
    onSettled: () => invalidateItems(qc),
  });
}

export const useSaveSound = () => useSave<UpdateSoundRequest, Sound>('sounds');
export const useSaveMix = () => useSave<CreateMixRequest | UpdateMixRequest, Mix>('mixes');
export const useSaveScene = () => useSave<CreateSceneRequest | UpdateSceneRequest, Scene>('scenes');

export function useDelete(kind: Kind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/${kind}/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidateItems(qc),
  });
}

/** Discover's public catalog: every public sound and mix, with the caller's access to each. */
export const useDiscoverCatalog = () =>
  useQuery({ queryKey: keys.discover, queryFn: () => api<DiscoverCatalog>('/api/discover') });

/** Images the user can put on their own items. */
export const useReusableImages = (enabled: boolean) =>
  useQuery({
    queryKey: keys.images,
    queryFn: () => api<ReusableImage[]>('/api/images'),
    enabled,
  });

/** Adds a public sound or mix of another account to the user's library, or removes it. */
export function useLibraryEntry(kind: 'sounds' | 'mixes') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, add }: { id: string; add: boolean }) =>
      api(`/api/library/${kind}/${id}`, { method: add ? 'PUT' : 'DELETE' }),
    onSuccess: (_data, { id, add }) => {
      // The count moves at once, in every list that already shows the item.
      bumpAddedCount(qc, kind, id, add ? 1 : -1);
      // The user's own lists change shape too: an added item (and a mix's sounds and
      // playlists) appears in their Library, a removed one leaves it and its scenes, and
      // Discover's access marks follow. Fetched again in the background.
      for (const key of [keys.sounds, keys.mixes, keys.scenes, keys.discover]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** The user's own volumes for the sounds of a mix they added. */
export function useSetMixVolumes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, volumes }: { id: string; volumes: Record<string, number> }) =>
      api<Mix>(`/api/mixes/${id}/volumes`, { method: 'PUT', json: { volumes } }),
    onSettled: () => invalidateItems(qc),
  });
}
