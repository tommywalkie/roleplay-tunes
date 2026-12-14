import type { Mix, Sound } from '@dnd/shared';
import { Check, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDiscoverCatalog, useLibraryEntry, useMixes, useScenes, useSounds } from '../api/hooks';
import { MixTile, SoundTile } from '../board/tiles';
import { inCategories } from '../components/Categories';
import { FALLBACK_ICONS } from '../components/kinds';
import {
  applyFilters,
  FilteredOut,
  pageSizeOf,
  useListView,
  ViewControl,
} from '../components/ListView';
import { AddMixDialog, RemoveMixDialog } from '../components/MixLibraryDialogs';
import {
  NoMatch,
  Page,
  PAGE_SIZE,
  Pagination,
  QueryGate,
  useFittedPageSize,
  usePages,
} from '../components/Page';
import { RemoveSoundDialog, soundUsage } from '../components/RemoveSoundDialog';
import { sorted, type Sort } from '../components/Sort';
import { TileGrid } from '../components/Tile';
import { useToast } from '../components/Toasts';
import { Button, cx, EmptyState } from '../components/ui';
import { useI18n } from '../i18n';
import { buildIndex, filterItems } from '../search';

/**
 * Discover's first source: every public sound and mix, one list of both. Listen first, then add
 * what you like to your own library, or take back out what you added.
 */
export function PublicSourcePage() {
  const { t, tn } = useI18n();
  const catalog = useDiscoverCatalog();
  const own = useSounds();
  const ownMixes = useMixes();
  const ownScenes = useScenes();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const view = useListView('discover');
  // A mix being added or taken out opens a dialog over the list: what it holds decides
  // what happens to its sounds, and that is not a one-tap answer.
  const [adding, setAdding] = useState<Mix | null>(null);
  const [removing, setRemoving] = useState<Mix | null>(null);
  const [removingSound, setRemovingSound] = useState<Sound | null>(null);

  const sounds = useMemo(() => catalog.data?.sounds ?? [], [catalog.data?.sounds]);
  const mixes = useMemo(() => catalog.data?.mixes ?? [], [catalog.data?.mixes]);
  // A public mix may use public sounds or the user's own: either can draw its stack.
  const byId = useMemo(
    () => new Map([...(own.data ?? []), ...sounds].map((s) => [s.id, s])),
    [own.data, sounds],
  );
  /** Sounds the user can use already: their own, added outright, or inside a mix of theirs. */
  const heldIds = useMemo(() => {
    const ids = new Set<string>((own.data ?? []).map((s) => s.id));
    for (const sound of sounds) if (sound.access !== 'available') ids.add(sound.id);
    for (const mix of ownMixes.data ?? []) for (const item of mix.items) ids.add(item.soundId);
    // Only a mix the user actually added brings its sounds to them: a public mix of
    // somebody else that holds the same sound proves nothing.
    for (const mix of mixes) {
      if (mix.access === 'available') continue;
      for (const item of mix.items) ids.add(item.soundId);
    }
    return ids;
  }, [own.data, sounds, ownMixes.data, mixes]);

  // One hook for the whole list: a removal in flight greys every sound's button, not just its own.
  const soundsEntry = useLibraryEntry('sounds');
  const toast = useToast();
  /** What the user owns, to say where an added sound sits before it goes. */
  const board = useMemo(
    () => ({ mixes: ownMixes.data ?? [], scenes: ownScenes.data ?? [] }),
    [ownMixes.data, ownScenes.data],
  );

  const soundIndex = useMemo(() => buildIndex(sounds), [sounds]);
  const mixIndex = useMemo(() => buildIndex(mixes), [mixes]);
  const foundSounds = view.shows('sounds')
    ? filterItems(applyFilters(sounds, view.filters, view.offered), soundIndex, query).filter((i) => inCategories(i, view.categoryIds))
    : [];
  const foundMixes = view.shows('mixes')
    ? filterItems(applyFilters(mixes, view.filters, view.offered), mixIndex, query).filter((i) => inCategories(i, view.categoryIds))
    : [];
  const found = sorted(
    [
      ...foundMixes.map((mix) => ({ name: mix.name, createdAt: mix.createdAt, mix })),
      ...foundSounds.map((sound) => ({ name: sound.name, createdAt: sound.createdAt, sound })),
    ],
    sort,
  );
  const [grid, setGrid] = useState<HTMLUListElement | null>(null);
  const fitted = useFittedPageSize(grid);
  const pages = usePages(
    found,
    `${query}\n${sort}\n${view.key}`,
    pageSizeOf(view.pageSize, view.layout === 'list' ? PAGE_SIZE : fitted, found.length),
  );

  const removeSound = (sound: Sound) => {
    const usage = soundUsage(sound.id, board);
    // Used somewhere on the board, or stuck inside a borrowed mix: say so before it goes.
    // Otherwise there is nothing to warn about.
    const used =
      usage.mixes.length +
        usage.scenes.length +
        usage.scenesViaMix.length +
        usage.blockingMixes.length >
      0;
    if (used) setRemovingSound(sound);
    else
      soundsEntry.mutate(
        { id: sound.id, add: false },
        { onSuccess: () => toast(t('toast.libraryRemoved', { name: sound.name }), 'success') },
      );
  };

  /**
   * An item's add or remove: a button at the end of its row, an option of its tile's menu (none
   * for one's own item).
   */
  const actionsOf = (props: Parameters<typeof ActionButton>[0]) => ({
    rowAction: <ActionButton {...props} />,
    actions:
      props.access === 'available'
        ? [{ label: t('library.addItem', { name: props.name }), icon: Plus, onSelect: props.onAdd }]
        : props.access === 'added' && props.onRemove
          ? [
              {
                label: t('library.removeItem', { name: props.name }),
                icon: Trash2,
                onSelect: props.onRemove,
              },
            ]
          : [],
  });

  const total = sounds.length + mixes.length;

  return (
    <Page
      title={t('discover.public.title')}
      description={t('discover.public.description')}
      parent={{ label: t('discover.title'), to: '/discover' }}
      search={{ value: query, onChange: setQuery }}
      sort={{ value: sort, onChange: setSort }}
      tools={<ViewControl view={view} />}
      // Everything on one page: nothing to turn, so no pager.
      bar={view.pageSize !== 'all' && <Pagination pages={pages} toTop pinned />}
    >
      <QueryGate
        loading={catalog.isLoading}
        error={catalog.error}
        onRetry={() => void catalog.refetch()}
      >
        {total === 0 ? (
          <EmptyState
            icon={FALLBACK_ICONS.sound}
            title={t('discover.public.empty.title')}
            body={t('discover.public.empty.body')}
          />
        ) : found.length === 0 ? (
          query.trim() || view.activeCount === 0 ? (
            <NoMatch query={query.trim()} />
          ) : (
            <FilteredOut view={view} />
          )
        ) : (
          <div className={cx('pb-16 lg:pb-0', pages.motion)}>
            <TileGrid
              ref={setGrid}
              label={`${tn('count.mixes', foundMixes.length)} ${tn('count.sounds', foundSounds.length)}`}
              layout={view.layout}
            >
              {pages.shown.map((entry) =>
                'mix' in entry ? (
                  <MixTile
                    key={`mix:${entry.mix.id}`}
                    mix={entry.mix}
                    layout={view.layout}
                    soundsById={byId}
                    {...actionsOf({
                      name: entry.mix.name,
                      access: entry.mix.access,
                      busy: false,
                      active: entry.mix.id === removing?.id,
                      onAdd: () => setAdding(entry.mix),
                      onRemove: () => setRemoving(entry.mix),
                    })}
                  />
                ) : (
                  <SoundTile
                    key={`sound:${entry.sound.id}`}
                    sound={entry.sound}
                    layout={view.layout}
                    {...actionsOf({
                      name: entry.sound.name,
                      access: entry.sound.access,
                      busy: soundsEntry.isPending,
                      active: entry.sound.id === removingSound?.id,
                      onAdd: () =>
                        soundsEntry.mutate(
                          { id: entry.sound.id, add: true },
                          {
                            onSuccess: () =>
                              toast(t('toast.libraryAdded', { name: entry.sound.name }), 'success'),
                          },
                        ),
                      onRemove: () => removeSound(entry.sound),
                    })}
                  />
                ),
              )}
            </TileGrid>
          </div>
        )}
      </QueryGate>

      {adding && (
        <AddMixDialog mix={adding} byId={byId} heldIds={heldIds} onClose={() => setAdding(null)} />
      )}
      {removing && (
        <RemoveMixDialog
          mix={removing}
          byId={byId}
          heldIds={heldIds}
          fate={removableWith(removing, {
            own: own.data ?? [],
            ownMixes: ownMixes.data ?? [],
            scenes: ownScenes.data ?? [],
            libraryMixes: mixes,
            addedSoundIds: new Set(sounds.filter((s) => s.access === 'added').map((s) => s.id)),
          })}
          onClose={() => setRemoving(null)}
        />
      )}
      {removingSound && (
        <RemoveSoundDialog
          sound={removingSound}
          usage={soundUsage(removingSound.id, board)}
          onClose={() => setRemovingSound(null)}
        />
      )}
    </Page>
  );
}

/**
 * What happens to the sounds of `mix` when it leaves the library.
 * - `removable`: added rather than owned, and used by no other mix or scene of theirs. They
 *   may go with it.
 * - `used`: added rather than owned, but another mix or scene of theirs still uses them.
 *   They stay, because removing them would break something the user kept.
 * The mix itself never counts as a use: it is the thing leaving.
 */
function removableWith(
  mix: Mix,
  board: {
    own: Sound[];
    ownMixes: Mix[];
    scenes: { soundIds: string[]; mixIds: string[] }[];
    libraryMixes: Mix[];
    addedSoundIds: Set<string>;
  },
): { removable: Set<string>; used: Set<string> } {
  const ownIds = new Set(board.own.map((s) => s.id));
  const usedElsewhere = new Set<string>();
  // Only the mixes the user actually holds protect a sound: a public mix of somebody else
  // that happens to use the same sound says nothing about what this user would lose.
  const heldMixes = [
    ...board.ownMixes,
    ...board.libraryMixes.filter((other) => other.access !== 'available'),
  ];
  for (const other of heldMixes) {
    if (other.id === mix.id) continue;
    for (const item of other.items) usedElsewhere.add(item.soundId);
  }
  // A scene holding another mix of theirs holds its sounds too.
  const keptMixIds = new Set<string>();
  for (const scene of board.scenes) for (const id of scene.mixIds) keptMixIds.add(id);
  for (const other of heldMixes) {
    if (other.id === mix.id || !keptMixIds.has(other.id)) continue;
    for (const item of other.items) usedElsewhere.add(item.soundId);
  }
  for (const scene of board.scenes) for (const id of scene.soundIds) usedElsewhere.add(id);

  const added = mix.items
    .map((item) => item.soundId)
    .filter((id) => board.addedSoundIds.has(id) && !ownIds.has(id));
  return {
    removable: new Set(added.filter((id) => !usedElsewhere.has(id))),
    used: new Set(added.filter((id) => usedElsewhere.has(id))),
  };
}

/**
 * The one thing you can do with this item, at the end of its row, always the same 44px box, so
 * Play holds one line down the whole list. What you can do depends on the state: add it, take
 * it back out if it is already yours to use, or nothing at all when you own it, which shows the
 * button greyed out rather than hiding the slot.
 */
function ActionButton({
  name,
  access,
  busy,
  active = false,
  onAdd,
  onRemove,
}: {
  name: string;
  access: Sound['access'];
  busy: boolean;
  /** This item's own dialog is open, so the button reads as held down. */
  active?: boolean;
  onAdd: () => void;
  onRemove?: () => void;
}) {
  const { t } = useI18n();
  if (access === 'owner') {
    return (
      <Button
        variant="secondary"
        icon={Plus}
        disabled
        aria-label={t('library.yoursItem', { name })}
        title={t('library.yoursItem', { name })}
        className="size-11 shrink-0 px-0"
      />
    );
  }
  if (access === 'added' && onRemove) {
    return (
      <Button
        variant="secondary"
        icon={Trash2}
        disabled={busy}
        onClick={onRemove}
        aria-label={t('library.removeItem', { name })}
        title={t('library.removeItem', { name })}
        aria-expanded={active}
        className={cx(
          'size-11 shrink-0 px-0 text-ink-2 hover:text-danger',
          active && 'bg-raised-hover text-danger',
        )}
      />
    );
  }
  // An added item with nothing wired to take it back out: the state, said honestly.
  if (access === 'added') {
    return (
      <Button
        variant="secondary"
        icon={Check}
        disabled
        aria-label={t('library.addedItem', { name })}
        title={t('library.addedItem', { name })}
        className="size-11 shrink-0 px-0"
      />
    );
  }
  return (
    <Button
      variant="secondary"
      icon={Plus}
      busy={busy}
      disabled={busy}
      onClick={onAdd}
      aria-label={t('library.addItem', { name })}
      title={t('library.addItem', { name })}
      className="size-11 shrink-0 px-0"
    />
  );
}
