import type { Me } from '@dnd/shared';
import { Plus, Upload } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useMixes, useScenes, useSounds } from '../api/hooks';
import { MixTile, SoundTile } from '../board/tiles';
import { inCategories } from '../components/Categories';
import { FALLBACK_ICONS, KIND_ICONS } from '../components/kinds';
import {
  applyFilters,
  FilteredOut,
  pageSizeOf,
  useListView,
  ViewControl,
} from '../components/ListView';
import { Menu } from '../components/Menu';
import {
  DiscoverButton,
  NoMatch,
  Page,
  PageAction,
  PAGE_SIZE,
  Pagination,
  QueryGate,
  useFittedPageSize,
  usePages,
} from '../components/Page';
import { buildIndex, filterItems } from '../search';
import { sorted, type Sort } from '../components/Sort';
import { TileGrid } from '../components/Tile';
import { cx, EmptyState } from '../components/ui';
import { MixEditor } from '../editors/MixEditor';
import { SoundEditor } from '../editors/SoundEditor';
import { UploadDialog } from '../editors/UploadDialog';
import { useI18n } from '../i18n';

type Editing =
  { kind: 'sound' | 'mix'; id: string } | { kind: 'new-mix' | 'new-playlist' | 'upload' } | null;

/**
 * The user's own library: their sounds, mixes and playlists in one list, uploaded, made, or
 * added from Discover. The view's filters narrow it to one kind.
 */
export function LibraryPage({ me }: { me: Me }) {
  const { t, tn } = useI18n();
  const sounds = useSounds();
  const mixes = useMixes();
  const scenes = useScenes();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('name-asc');
  const [editing, setEditing] = useState<Editing>(null);
  const view = useListView('library');
  const [newAnchor, setNewAnchor] = useState<HTMLElement | null>(null);
  const closeNew = useCallback(() => setNewAnchor(null), []);

  const allSounds = useMemo(() => sounds.data ?? [], [sounds.data]);
  const allMixes = useMemo(() => mixes.data ?? [], [mixes.data]);
  const soundsById = useMemo(() => new Map(allSounds.map((s) => [s.id, s])), [allSounds]);
  const soundIndex = useMemo(() => buildIndex(allSounds), [allSounds]);
  const mixIndex = useMemo(() => buildIndex(allMixes), [allMixes]);
  const keepSound = (item: (typeof allSounds)[number]) => inCategories(item, view.categoryIds);
  const keepMix = (item: (typeof allMixes)[number]) => inCategories(item, view.categoryIds);
  const foundSounds = view.shows('sounds')
    ? filterItems(applyFilters(allSounds, view.filters, view.offered), soundIndex, query).filter(keepSound)
    : [];
  const foundMixes = view.shows('mixes')
    ? filterItems(applyFilters(allMixes, view.filters, view.offered), mixIndex, query).filter(keepMix)
    : [];
  // One list, not two: mixes and sounds are ordered together, which is why a mix tile carries
  // the mix icon and its word.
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

  const editedSound =
    editing?.kind === 'sound' ? allSounds.find((s) => s.id === editing.id) : undefined;
  const editedMix = editing?.kind === 'mix' ? allMixes.find((m) => m.id === editing.id) : undefined;
  const creatingMix = editing?.kind === 'new-mix' || editing?.kind === 'new-playlist';
  const close = () => setEditing(null);
  const total = allSounds.length + allMixes.length;

  return (
    <Page
      title={t('library.title')}
      description={t('library.description')}
      action={
        <>
          {/* One button for everything new: an upload, a mix or a playlist, from its menu. */}
          <PageAction
            variant="primary"
            icon={Plus}
            label={t('library.new')}
            aria-haspopup="menu"
            aria-expanded={newAnchor !== null}
            onClick={(e) => setNewAnchor(e.currentTarget)}
          />
          {newAnchor && (
            <Menu
              title={t('library.new')}
              anchor={newAnchor}
              onClose={closeNew}
              items={[
                {
                  label: t('sounds.upload'),
                  hint: t('library.upload.hint'),
                  icon: Upload,
                  onSelect: () => setEditing({ kind: 'upload' }),
                },
                {
                  label: t('mixes.new'),
                  hint: t('mixes.new.hint'),
                  icon: KIND_ICONS.mix,
                  onSelect: () => setEditing({ kind: 'new-mix' }),
                },
                {
                  label: t('mixes.newPlaylist'),
                  hint: t('mixes.newPlaylist.hint'),
                  icon: KIND_ICONS.playlist,
                  onSelect: () => setEditing({ kind: 'new-playlist' }),
                },
              ]}
            />
          )}
        </>
      }
      search={{ value: query, onChange: setQuery }}
      sort={{ value: sort, onChange: setSort }}
      tools={<ViewControl view={view} />}
      // Everything on one page: nothing to turn, so no pager.
      bar={view.pageSize !== 'all' && <Pagination pages={pages} toTop pinned />}
    >
      <QueryGate
        loading={sounds.isLoading || mixes.isLoading}
        error={sounds.error ?? mixes.error}
        onRetry={() => void Promise.all([sounds.refetch(), mixes.refetch()])}
      >
        {total === 0 ? (
          <EmptyState
            icon={FALLBACK_ICONS.sound}
            title={t('library.empty.title')}
            body={t('library.empty.body')}
            action={<DiscoverButton />}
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
                    soundsById={soundsById}
                    onEdit={() => setEditing({ kind: 'mix', id: entry.mix.id })}
                  />
                ) : (
                  <SoundTile
                    key={`sound:${entry.sound.id}`}
                    sound={entry.sound}
                    layout={view.layout}
                    onEdit={() => setEditing({ kind: 'sound', id: entry.sound.id })}
                  />
                ),
              )}
            </TileGrid>
          </div>
        )}
      </QueryGate>

      {editedSound && (
        <SoundEditor
          sound={editedSound}
          scenes={scenes.data ?? []}
          mixes={mixes.data}
          me={me}
          onClose={close}
        />
      )}
      {(editedMix || creatingMix) && (
        <MixEditor
          mix={editedMix ?? null}
          kind={editing?.kind === 'new-playlist' ? 'playlist' : undefined}
          mixes={allMixes}
          sounds={allSounds}
          scenes={scenes.data ?? []}
          me={me}
          onClose={close}
        />
      )}
      {editing?.kind === 'upload' && <UploadDialog me={me} onClose={close} />}
    </Page>
  );
}
