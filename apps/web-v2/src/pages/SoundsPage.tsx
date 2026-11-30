import type { Me } from '@dnd/shared';
import { Upload } from 'lucide-react';
import { useState } from 'react';
import { useMixes, useScenes, useSounds } from '../api/hooks';
import { SoundTile } from '../board/tiles';
import { FALLBACK_ICONS } from '../components/kinds';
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
import { TileGrid } from '../components/Tile';
import { sorted, type Sort } from '../components/Sort';
import { Button, cx, EmptyState } from '../components/ui';
import { SoundEditor } from '../editors/SoundEditor';
import { UploadDialog } from '../editors/UploadDialog';
import { useI18n } from '../i18n';

export function SoundsPage({ me }: { me: Me }) {
  const { t, tn } = useI18n();
  const sounds = useSounds();
  const scenes = useScenes();
  const mixes = useMixes();
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('name-asc');

  const view = useListView('sounds');

  const all = sounds.data ?? [];
  const found = applyFilters(all, view.filters, view.offered).filter(
    (s) => matches(searchText(s), query) && inCategories(s, categoryIds),
  );
  const [grid, setGrid] = useState<HTMLUListElement | null>(null);
  const fitted = useFittedPageSize(grid);
  const pages = usePages(
    sorted(found, sort),
    `${query}\n${categoryIds.join()}\n${sort}\n${view.key}`,
    view.layout === 'list' ? PAGE_SIZE : fitted,
  );
  const editing = all.find((s) => s.id === editingId);
  const uploadButton = (
    <Button variant="primary" icon={Upload} onClick={() => setUploading(true)}>
      {t('sounds.upload')}
    </Button>
  );

  return (
    <Page
      title={t('sounds.title')}
      description={t('sounds.description')}
      meta={sounds.data ? String(all.length) : undefined}
      action={uploadButton}
      search={{ value: query, onChange: setQuery }}
      filters={<CategoryFilter value={categoryIds} onChange={setCategoryIds} />}
      sort={{ value: sort, onChange: setSort }}
      tools={<ViewControl view={view} />}
      bar={<Pagination pages={pages} toTop={false} pinned />}
    >
      <QueryGate loading={sounds.isLoading} error={sounds.error} onRetry={() => void sounds.refetch()}>
        {all.length === 0 ? (
          <EmptyState
            icon={FALLBACK_ICONS.sound}
            title={t('sounds.empty.title')}
            body={t('sounds.empty.body')}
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
            <TileGrid ref={setGrid} label={tn('count.sounds', found.length)} layout={view.layout}>
              {pages.shown.map((sound) => (
                <SoundTile
                  key={sound.id}
                  sound={sound}
                  layout={view.layout}
                  onEdit={() => setEditingId(sound.id)}
                />
              ))}
            </TileGrid>
          </div>
        )}
      </QueryGate>

      {editing && (
        <SoundEditor
          sound={editing}
          scenes={scenes.data ?? []}
          mixes={mixes.data}
          me={me}
          onClose={() => setEditingId(null)}
        />
      )}
      {uploading && <UploadDialog me={me} onClose={() => setUploading(false)} />}
    </Page>
  );
}
