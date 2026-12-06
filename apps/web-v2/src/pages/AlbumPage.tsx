import type { Downloader } from '@dnd/shared';
import { useLocation, useParams } from 'react-router';
import { coverSrc, useDownloaderAlbum } from '../api/downloaders';
import {
  albumOriginOf,
  Cover,
  Listing,
  ListingPager,
  sourcePath,
  useListing,
  useSource,
  useTrackRows,
} from '../components/Discover';
import { FALLBACK_ICONS } from '../components/kinds';
import { pageSizeOf, useListView } from '../components/ListView';
import { PAGE_SIZE, Page, QueryGate } from '../components/Page';
import { EmptyState } from '../components/ui';
import { useI18n } from '../i18n';

/** One album of a source: its tracks, page after page, each to preview or save. */
export function AlbumPage() {
  const { t } = useI18n();
  const { id, albumId } = useParams();
  const found = useSource(id);
  if (!found.source || !albumId) {
    return (
      <Page title={t('discover.album')} parent={{ label: t('discover.title'), to: '/discover' }}>
        <QueryGate
          loading={found.isLoading}
          error={found.error}
          onRetry={() => void found.refetch()}
        >
          <EmptyState icon={FALLBACK_ICONS.sound} title={t('discover.sourceMissing')} />
        </QueryGate>
      </Page>
    );
  }
  return (
    <AlbumTracks key={`${found.source.id}:${albumId}`} source={found.source} albumId={albumId} />
  );
}

function AlbumTracks({ source, albumId }: { source: Downloader; albumId: string }) {
  const { t, tn } = useI18n();
  const album = useDownloaderAlbum(source.id, albumId);
  // Back to the list it was opened from (latest, albums, a search), else to its source.
  const origin = albumOriginOf(useLocation().state) ?? {
    label: source.name,
    to: sourcePath(source.id),
  };
  const opened = album.data?.pages[0]?.album;
  const rows = useTrackRows(source, opened?.title ?? t('discover.album'));
  const tracks = album.data?.pages.flatMap((page) => page.tracks.items) ?? [];
  // In auto, the page fits the screen but never exceeds what a full cursor holds (a first
  // cursor with a nextCursor is full).
  const perCursor = album.hasNextPage ? (album.data?.pages[0]?.tracks.items.length ?? 0) : 0;
  const autoCap = perCursor > 0 ? Math.min(PAGE_SIZE, perCursor) : PAGE_SIZE;
  const choice = useListView('discover').pageSize;
  const listing = useListing(
    tracks,
    `album:${albumId}`,
    album,
    choice === 'auto' ? 'auto' : pageSizeOf(choice, PAGE_SIZE, tracks.length),
    autoCap,
  );

  return (
    <Page
      bar={<ListingPager listing={listing} />}
      title={opened?.title ?? t('discover.album')}
      longTitle
      parent={origin}
    >
      <div className="flex max-w-[1040px] flex-col gap-5 pb-16 lg:pb-0">
        {opened && (opened.coverUrl || opened.artists || opened.year || opened.trackCount) && (
          // The album's head: the page title already names it, so this is cover and details.
          <div className="flex items-center gap-4">
            <Cover src={coverSrc(source, opened.coverUrl)} fallback={FALLBACK_ICONS.mix} large />
            <div className="flex min-w-0 flex-col gap-1">
              {opened.artists && (
                <span className="truncate text-[15px] leading-5 font-medium text-ink">
                  {opened.artists}
                </span>
              )}
              {(opened.year || opened.trackCount) && (
                <span className="truncate text-[13px] leading-5 text-ink-2">
                  {[opened.year, opened.trackCount ? tn('discover.tracks', opened.trackCount) : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </div>
          </div>
        )}
        <Listing listing={listing} renderItem={(track) => rows.row(track, true)} />
      </div>
      {rows.dialog}
    </Page>
  );
}
