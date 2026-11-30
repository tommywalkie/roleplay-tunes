import type { Me } from '@dnd/shared';
import { Plus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useMixes, useScenes, useSounds } from '../api/hooks';
import { MixTile } from '../board/tiles';
import { FALLBACK_ICONS, KIND_ICONS } from '../components/kinds';
import { CategoryFilter, inCategories } from '../components/Categories';
import {
  LibraryButton,
  matches,
  NoMatch,
  Page,
  PAGE_SIZE,
  Pagination,
  QueryGate,
  searchText,
  useFittedPageSize,
  usePages,
} from '../components/Page';
import { applyFilters, FilteredOut, useListView, ViewControl } from '../components/ListView';
import { Menu } from '../components/Menu';
import { TileGrid } from '../components/Tile';
import { sorted, type Sort } from '../components/Sort';
import { Button, cx, EmptyState } from '../components/ui';
import { MixEditor } from '../editors/MixEditor';
import { useI18n } from '../i18n';

export function MixesPage({ me }: { me: Me }) {
  const { t, tn } = useI18n();
  const mixes = useMixes();
  const sounds = useSounds();
  const scenes = useScenes();
  const [query, setQuery] = useState('');
  /** A mix id, `'new'` / `'new-playlist'` for one being created, or nothing. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const creating = editingId === 'new' || editingId === 'new-playlist';
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('name-asc');

  const view = useListView('mixes');
  const [newAnchor, setNewAnchor] = useState<HTMLElement | null>(null);
  const closeNew = useCallback(() => setNewAnchor(null), []);
  const soundsById = useMemo(() => new Map((sounds.data ?? []).map((s) => [s.id, s])), [sounds.data]);

  const all = mixes.data ?? [];
  const found = applyFilters(all, view.filters, view.offered).filter(
    (m) => matches(searchText(m), query) && inCategories(m, categoryIds),
  );
  const [grid, setGrid] = useState<HTMLUListElement | null>(null);
  const fitted = useFittedPageSize(grid);
  const pages = usePages(
    sorted(found, sort),
    `${query}\n${categoryIds.join()}\n${sort}\n${view.key}`,
    view.layout === 'list' ? PAGE_SIZE : fitted,
  );
  const editing = all.find((m) => m.id === editingId);

  return (
    <Page
      title={t('mixes.title')}
      description={t('mixes.description')}
      meta={mixes.data ? String(all.length) : undefined}
      action={
        <>
          {/* One button for both kinds: a mix or a playlist is picked from its menu. */}
          <Button
            variant="primary"
            icon={Plus}
            aria-haspopup="menu"
            aria-expanded={newAnchor !== null}
            onClick={(e) => setNewAnchor(e.currentTarget)}
          >
            {t('mixes.create')}
          </Button>
          {newAnchor && (
            <Menu
              title={t('mixes.create')}
              anchor={newAnchor}
              onClose={closeNew}
              items={[
                {
                  label: t('mixes.new'),
                  hint: t('mixes.new.hint'),
                  icon: KIND_ICONS.mix,
                  onSelect: () => setEditingId('new'),
                },
                {
                  label: t('mixes.newPlaylist'),
                  hint: t('mixes.newPlaylist.hint'),
                  icon: KIND_ICONS.playlist,
                  onSelect: () => setEditingId('new-playlist'),
                },
              ]}
            />
          )}
        </>
      }
      search={{ value: query, onChange: setQuery }}
      filters={<CategoryFilter value={categoryIds} onChange={setCategoryIds} />}
      sort={{ value: sort, onChange: setSort }}
      tools={<ViewControl view={view} />}
      bar={<Pagination pages={pages} toTop pinned />}
    >
      <QueryGate loading={mixes.isLoading} error={mixes.error} onRetry={() => void mixes.refetch()}>
        {all.length === 0 ? (
          <EmptyState
            icon={FALLBACK_ICONS.mix}
            title={t('mixes.empty.title')}
            body={t('mixes.empty.body')}
            action={<LibraryButton />}
          />
        ) : found.length === 0 ? (
          query.trim() || view.activeCount === 0 ? (
            <NoMatch query={query.trim()} />
          ) : (
            <FilteredOut view={view} />
          )
        ) : (
          <div className={cx('pb-16 lg:pb-0', pages.motion)}>
            <TileGrid ref={setGrid} label={tn('count.mixes', found.length)} layout={view.layout}>
              {pages.shown.map((mix) => (
                <MixTile
                  key={mix.id}
                  mix={mix}
                  layout={view.layout}
                  soundsById={soundsById}
                  onEdit={() => setEditingId(mix.id)}
                />
              ))}
            </TileGrid>
          </div>
        )}
      </QueryGate>

      {(editing || creating) && (
        <MixEditor
          mix={editing ?? null}
          kind={editingId === 'new-playlist' ? 'playlist' : undefined}
          mixes={all}
          sounds={sounds.data ?? []}
          scenes={scenes.data ?? []}
          me={me}
          onClose={() => setEditingId(null)}
        />
      )}
    </Page>
  );
}
