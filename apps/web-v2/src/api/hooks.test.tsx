import type { DiscoverCatalog, Mix, Scene, Sound } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMix, makeSound } from '../test/fixtures';
import { keys, useLibraryEntry } from './hooks';

afterEach(() => vi.unstubAllGlobals());

const market = makeMix({ id: 'pm1', name: 'Market day', isPublic: true, access: 'available' });
const watch = makeMix({
  id: 'pm2',
  name: 'Night watch',
  isPublic: true,
  access: 'added',
  addedCount: 2,
});
const bells = makeSound({ id: 'pub1', name: 'Harbor bells', isPublic: true, access: 'available' });
const scene: Scene = {
  id: 'sc1',
  name: 'Chapter four',
  position: 0,
  illustration: { type: 'none' },
  soundIds: [],
  mixIds: ['pm2'],
  synonyms: [],
  categoryIds: [],
  createdAt: '2026-11-01T10:00:00.000Z',
};

/**
 * Runs the hook against a client whose caches are seeded but watched by nobody, so an
 * invalidated query stays marked as such instead of being refetched at once.
 */
function setup(status: number) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => new Response(status === 204 ? null : '{}', { status }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData<Sound[]>(keys.sounds, [bells]);
  client.setQueryData<Mix[]>(keys.mixes, [watch]);
  client.setQueryData<Scene[]>(keys.scenes, [scene]);
  client.setQueryData<DiscoverCatalog>(keys.discover, { sounds: [bells], mixes: [market, watch] });
  client.setQueryData(keys.me, null);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useLibraryEntry('mixes'), { wrapper });
  return { client, fetchMock, invalidate, result };
}

const invalidated = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryState(key)?.isInvalidated;

function expectRefetchedLists(client: QueryClient, invalidate: ReturnType<typeof vi.spyOn>) {
  for (const key of [keys.sounds, keys.mixes, keys.scenes, keys.discover]) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey: key });
    expect(invalidated(client, key)).toBe(true);
  }
  // Nothing beyond those four: the user and their storage are not touched by this.
  expect(invalidated(client, keys.me)).toBe(false);
}

describe('useLibraryEntry', () => {
  it('adding a mix bumps its count in place and refetches the lists it joins', async () => {
    const { client, fetchMock, invalidate, result } = setup(204);
    await act(() => result.current.mutateAsync({ id: 'pm1', add: true }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/library/mixes/pm1',
      expect.objectContaining({ method: 'PUT' }),
    );
    // The count moved at once, in the cached library, before any refetch.
    const library = client.getQueryData<DiscoverCatalog>(keys.discover)!;
    expect(library.mixes.find((m) => m.id === 'pm1')).toMatchObject({
      addedCount: 1,
      access: 'added',
    });
    expect(library.mixes.find((m) => m.id === 'pm2')).toMatchObject({ addedCount: 2 });
    expectRefetchedLists(client, invalidate);
  });

  it('removing a mix lowers its count in place and refetches the lists it leaves', async () => {
    const { client, fetchMock, invalidate, result } = setup(200);
    await act(() => result.current.mutateAsync({ id: 'pm2', add: false }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/library/mixes/pm2',
      expect.objectContaining({ method: 'DELETE' }),
    );
    const library = client.getQueryData<DiscoverCatalog>(keys.discover)!;
    expect(library.mixes.find((m) => m.id === 'pm2')).toMatchObject({
      addedCount: 1,
      access: 'available',
    });
    // The user's own Mixes list carried it too, and moved with it.
    expect(client.getQueryData<Mix[]>(keys.mixes)![0]).toMatchObject({
      addedCount: 1,
      access: 'available',
    });
    expectRefetchedLists(client, invalidate);
  });

  it('a refused call moves nothing and refetches nothing', async () => {
    const { client, invalidate, result } = setup(403);
    await act(async () => {
      await expect(result.current.mutateAsync({ id: 'pm1', add: true })).rejects.toThrow();
    });
    const library = client.getQueryData<DiscoverCatalog>(keys.discover)!;
    expect(library.mixes.find((m) => m.id === 'pm1')).toMatchObject({
      addedCount: 0,
      access: 'available',
    });
    expect(invalidate).not.toHaveBeenCalled();
    expect(invalidated(client, keys.discover)).toBe(false);
  });
});
