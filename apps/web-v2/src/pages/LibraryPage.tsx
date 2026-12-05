import type { Mix, Sound } from '@dnd/shared';
import { Check, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLibrary, useLibraryEntry, useMixes, useScenes, useSounds } from '../api/hooks';
import { usePlayer } from '../audio/player';
import { ItemRow, MixSummary, SoundSummary } from '../components/ItemRow';
import { SoundDetails } from '../components/SoundDetails';
import { AddMixDialog, RemoveMixDialog } from '../components/MixLibraryDialogs';
import { RemoveSoundDialog, soundUsage } from '../components/RemoveSoundDialog';
import { sorted, type Sort } from '../components/Sort';
import { FALLBACK_ICONS } from '../components/kinds';
import { CategoryFilter, inCategories } from '../components/Categories';
import { Discover } from '../components/Discover';
import {
  matches,
  NoMatch,
  Page,
  Pagination,
  QueryGate,
  searchText,
  usePages,
} from '../components/Page';
import { Button, EmptyState, Segmented, cx } from '../components/ui';
import { useI18n } from '../i18n';

type Tab = 'sounds' | 'mixes' | 'discover';

/** The Discover tab browses the server's downloader plugins: still in progress, so it shows in development builds only. */
const SHOW_DISCOVER = import.meta.env.DEV;

/** Every public sound and mix: listen first, then add what you like to your own library. */
export function LibraryPage() {
  const { t, tn } = useI18n();
  const library = useLibrary();
  const own = useSounds();
  const ownMixes = useMixes();
  const ownScenes = useScenes();
  const [tab, setTab] = useState<Tab>('sounds');
  const [query, setQuery] = useState('');
  // A mix being added or taken out opens a dialog over the list: what it holds decides
  // what happens to its sounds, and that is not a one-tap answer.
  const [adding, setAdding] = useState<Mix | null>(null);
  const [removing, setRemoving] = useState<Mix | null>(null);
  const [removingSound, setRemovingSound] = useState<Sound | null>(null);
  const [sort, setSort] = useState<Sort>('newest');

  const sounds = useMemo(() => library.data?.sounds ?? [], [library.data?.sounds]);
  const mixes = useMemo(() => library.data?.mixes ?? [], [library.data?.mixes]);
  // A public mix may use public sounds or the user's own: either can draw its stack.
  const byId = useMemo(
    () => new Map([...(own.data ?? []), ...(library.data?.sounds ?? [])].map((s) => [s.id, s])),
    [own.data, library.data?.sounds],
  );
  /** Sounds the user can use already: their own, added outright, or inside a mix of theirs. */
  const heldIds = useMemo(() => {
    const ids = new Set<string>((own.data ?? []).map((s) => s.id));
    for (const sound of library.data?.sounds ?? [])
      if (sound.access !== 'available') ids.add(sound.id);
    for (const mix of ownMixes.data ?? []) for (const item of mix.items) ids.add(item.soundId);
    // Only a mix the user actually added brings its sounds to them: a public mix of
    // somebody else that holds the same sound proves nothing.
    for (const mix of library.data?.mixes ?? []) {
      if (mix.access === 'available') continue;
      for (const item of mix.items) ids.add(item.soundId);
    }
    return ids;
  }, [own.data, library.data?.sounds, ownMixes.data, library.data?.mixes]);

  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  // One hook for the whole list: a removal in flight greys every row's button, not just its own.
  const soundsEntry = useLibraryEntry('sounds');
  /** What the user owns, to say where an added sound sits before it goes. */
  const board = useMemo(
    () => ({ mixes: ownMixes.data ?? [], scenes: ownScenes.data ?? [] }),
    [ownMixes.data, ownScenes.data],
  );
  const searchable = (item: Sound | Mix) =>
    `${searchText(item)}\n${item.ownerName}\n${item.description ?? ''}`;
  const keep = (item: Sound | Mix) =>
    matches(searchable(item), query) && inCategories(item, categoryIds);
  const shownSounds = sorted(sounds.filter(keep), sort);
  const shownMixes = sorted(mixes.filter(keep), sort);
  const empty = sounds.length + mixes.length === 0;
  const filterKey = `${tab}\n${query}\n${categoryIds.join()}\n${sort}`;
  const soundPages = usePages(shownSounds, filterKey);
  const mixPages = usePages(shownMixes, filterKey);
  const pages = tab === 'sounds' ? soundPages : mixPages;

  return (
    <Page
      title={t('library.title')}
      description={t('library.description')}
      meta={library.data ? String(sounds.length + mixes.length) : undefined}
      {...(tab === 'discover'
        ? {}
        : {
            search: { value: query, onChange: setQuery },
            filters: <CategoryFilter value={categoryIds} onChange={setCategoryIds} />,
            sort: { value: sort, onChange: setSort },
            bar: <Pagination pages={pages} toTop pinned />,
          })}
    >
      <div className="max-w-[360px]">
        <Segmented
          label={t('library.title')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'sounds', label: tn('count.sounds', shownSounds.length) },
            { value: 'mixes', label: tn('count.mixes', shownMixes.length) },
            ...(SHOW_DISCOVER ? [{ value: 'discover' as const, label: t('discover.title') }] : []),
          ]}
        />
      </div>

      {SHOW_DISCOVER && tab === 'discover' ? (
        <Discover />
      ) : (
      <QueryGate
        loading={library.isLoading}
        error={library.error}
        onRetry={() => void library.refetch()}
      >
        {empty ? (
          <EmptyState
            icon={FALLBACK_ICONS.sound}
            title={t('library.empty.title')}
            body={t('library.empty.body')}
          />
        ) : (
          <div className="flex max-w-[1040px] flex-col gap-4 pb-16 lg:pb-0">
            {tab === 'sounds' ? (
              sounds.length === 0 ? (
                <EmptyState
                  icon={FALLBACK_ICONS.sound}
                  title={t('library.noSounds.title')}
                  body={t('library.noSounds.body')}
                />
              ) : shownSounds.length === 0 ? (
                <NoMatch query={query.trim()} />
              ) : (
                <ul
                  className={cx(
                    'flex flex-col rounded-[16px] border border-line bg-card',
                    soundPages.motion,
                  )}
                >
                  {soundPages.shown.map((sound) => (
                    <SoundRow
                      key={sound.id}
                      sound={sound}
                      removing={sound.id === removingSound?.id}
                      busy={soundsEntry.isPending}
                      onAdd={() => soundsEntry.mutate({ id: sound.id, add: true })}
                      onRemove={() => {
                        const usage = soundUsage(sound.id, board);
                        // Used somewhere on the board, or stuck inside a borrowed mix: say
                        // so before it goes. Otherwise there is nothing to warn about.
                        const used =
                          usage.mixes.length +
                            usage.scenes.length +
                            usage.scenesViaMix.length +
                            usage.blockingMixes.length >
                          0;
                        if (used) setRemovingSound(sound);
                        else soundsEntry.mutate({ id: sound.id, add: false });
                      }}
                    />
                  ))}
                </ul>
              )
            ) : mixes.length === 0 ? (
              <EmptyState
                icon={FALLBACK_ICONS.mix}
                title={t('library.noMixes.title')}
                body={t('library.noMixes.body')}
              />
            ) : shownMixes.length === 0 ? (
              <NoMatch query={query.trim()} />
            ) : (
              <ul
                className={cx('flex flex-col rounded-[16px] border border-line bg-card', mixPages.motion)}
              >
                {mixPages.shown.map((mix) => (
                  <MixRow
                    key={mix.id}
                    mix={mix}
                    byId={byId}
                    onAdd={() => setAdding(mix)}
                    onRemove={() => setRemoving(mix)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </QueryGate>
      )}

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
            libraryMixes: library.data?.mixes ?? [],
            addedSoundIds: new Set(
              (library.data?.sounds ?? []).filter((s) => s.access === 'added').map((s) => s.id),
            ),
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

function SoundRow({
  sound,
  removing,
  busy,
  onAdd,
  onRemove,
}: {
  sound: Sound;
  /** Its removal dialog is open. */
  removing: boolean;
  busy: boolean;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const player = usePlayer();
  return (
    <ItemRow
      name={sound.name}
      illustration={sound.illustration}
      fallback={FALLBACK_ICONS.sound}
      what={<SoundSummary sound={sound} />}
      owner={sound.ownerName}
      ownerAvatarUrl={sound.ownerAvatarUrl}
      description={sound.description}
      details={<SoundDetails sound={sound} />}
      license={sound.license}
      addedCount={sound.addedCount}
      playing={player.isSoundPlaying(sound.id)}
      onPlay={() => player.toggleSound(sound)}
      action={
        <ActionButton
          name={sound.name}
          access={sound.access}
          busy={busy}
          active={removing}
          onAdd={onAdd}
          onRemove={sound.access === 'added' ? onRemove : undefined}
        />
      }
    />
  );
}

function MixRow({
  mix,
  byId,
  onAdd,
  onRemove,
}: {
  mix: Mix;
  byId: Map<string, Sound>;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const player = usePlayer();
  return (
    <ItemRow
      name={mix.name}
      illustration={mix.illustration}
      fallback={FALLBACK_ICONS.mix}
      what={<MixSummary mix={mix} byId={byId} />}
      owner={mix.ownerName}
      ownerAvatarUrl={mix.ownerAvatarUrl}
      description={mix.description}
      addedCount={mix.addedCount}
      playing={player.isMixPlaying(mix.id)}
      onPlay={() => player.toggleMix(mix)}
      action={
        <ActionButton
          name={mix.name}
          access={mix.access}
          busy={false}
          onAdd={onAdd}
          onRemove={mix.access === 'added' ? onRemove : undefined}
        />
      }
    />
  );
}

/**
 * The one thing you can do with this item, always the same 44px box, so Play holds one
 * line down the whole list. What you can do depends on the state: add it, take it back out
 * if it is already yours to use, or nothing at all when you own it, which shows the button
 * greyed out rather than hiding the slot.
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
  /** Only a mix needs a dialog before it comes out; a sound removes at once. */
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
