import type { Downloader, DownloaderItem, Illustration } from '@dnd/shared';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { Check, Download, Play, Square, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { usePreviews } from '../audio/previews';
import {
  coverSrc,
  previewUrl,
  useDownloaders,
  useDownloaderTrack,
  useDownloadTrack,
} from '../api/downloaders';
import { Dialog } from './Dialog';
import { Thumb } from './Illustration';
import { FALLBACK_ICONS } from './kinds';
import { LicenseBadge } from './LicenseBadge';
import { Marquee } from './Marquee';
import { Pagination, useFittedRows, usePages } from './Page';
import { SoundDetails } from './SoundDetails';
import { useToast } from './Toasts';
import { Button, cx, ErrorNote, Icon, IconButton, Spinner } from './ui';
import { useI18n, type I18n } from '../i18n';

/** A cover: through the plugin when it serves its own, straight from the source otherwise. */
export function Cover({
  src,
  fallback,
  fit = 'cover',
  large = false,
}: {
  src?: string;
  fallback: LucideIcon;
  /**
   * `cover` fills the box (album art); `icon` draws the picture whole at the size of the line
   * icons beside it (a source's favicon), so a list mixing both reads as one.
   */
  fit?: 'cover' | 'icon';
  /** The head of an album page, rather than a row's picture. */
  large?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span
      className={cx(
        'flex shrink-0 items-center justify-center overflow-hidden bg-deep text-ink-3',
        large ? 'size-24 rounded-[12px]' : 'size-11 rounded-[8px]',
      )}
    >
      {src && !broken ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className={fit === 'icon' ? 'size-5 object-contain' : 'size-full object-cover'}
        />
      ) : (
        <Icon icon={fallback} />
      )}
    </span>
  );
}

/** A track's length and file size, when the source tells them before it is played or saved. */
function fileFacts(item: DownloaderItem, i18n: Pick<I18n, 'duration' | 'bytes'>) {
  return [
    item.durationSec ? i18n.duration(item.durationSec) : undefined,
    item.sizeBytes ? i18n.bytes(item.sizeBytes) : undefined,
  ];
}

/** What a row says under its title: who, from which album, which year, how long, how big. */
function subtitleOf(item: DownloaderItem, inAlbum: boolean, i18n: Pick<I18n, 'duration' | 'bytes'>) {
  return [item.artists, inAlbum ? undefined : item.album, item.year, ...fileFacts(item, i18n)]
    .filter(Boolean)
    .join(' · ');
}

/**
 * What a download will save, before it starts: the name, cover and details the sound will get,
 * completed by the plugin's own when it has them. Confirming hands the download to the
 * background.
 */
function DownloadPreviewDialog({
  source,
  track,
  onConfirm,
  onClose,
}: {
  source: Downloader;
  track: DownloaderItem;
  onConfirm: (track: DownloaderItem) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const full = useDownloaderTrack(
    source.id,
    source.functions.includes('getTrack') ? track.id : null,
  );
  // The listed details, with the plugin's fuller ones over them once they arrive. The title stays
  // the one the user picked from the list.
  const shown: DownloaderItem = {
    ...track,
    ...full.data,
    title: track.title,
    coverUrl: full.data?.coverUrl ?? track.coverUrl,
  };
  const facts = fileFacts(shown, i18n).filter(Boolean).join(' · ');
  const meta = {
    artists: shown.artists ?? null,
    year: shown.year ?? null,
    movie: shown.movie ?? null,
    game: shown.game ?? null,
    tv: shown.tv ?? null,
    album: shown.album ?? null,
    url: shown.url ?? null,
  };

  return (
    <Dialog
      title={t('discover.preview.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="ml-auto">
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon={Download} onClick={() => onConfirm(shown)}>
            {t('discover.preview.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex items-center gap-3">
        <Cover src={coverSrc(source, shown.coverUrl)} fallback={FALLBACK_ICONS.sound} />
        <div className="flex min-w-0 flex-col">
          <span className="text-[15px] leading-5 font-medium break-words">{shown.title}</span>
          <span className="text-[12px] leading-4 text-ink-3">
            {[source.name, facts].filter(Boolean).join(' · ')}
          </span>
        </div>
      </div>
      <SoundDetails sound={meta} />
      {shown.license && (
        <div className="flex items-center gap-2 text-[13px] leading-5 text-ink-2">
          <span className="text-ink-3">{t('sounds.license')}</span>
          <LicenseBadge value={shown.license} />
        </div>
      )}
      {shown.description && (
        <p className="text-[13px] leading-5 whitespace-pre-line text-ink-2">{shown.description}</p>
      )}
      {full.isLoading && <Spinner label={t('discover.loading')} />}
      {!shown.coverUrl && !full.isLoading && (
        <p className="text-[13px] leading-5 text-ink-3">{t('discover.preview.noCover')}</p>
      )}
      <p className="text-[13px] leading-5 text-ink-3">
        {t(source.kind === 'local' ? 'discover.preview.localHint' : 'discover.preview.hint')}
      </p>
    </Dialog>
  );
}

/** The pages of a listing, flattened. */
export function itemsOf(query: UseInfiniteQueryResult<InfiniteData<{ items: DownloaderItem[] }>>) {
  return query.data?.pages.flatMap((page) => page.items) ?? [];
}

/** The bits of an infinite query a listing reads. */
interface ListingQuery {
  isLoading: boolean;
  isSuccess: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  error: unknown;
  fetchNextPage: () => Promise<unknown>;
}

/**
 * A plugin listing, paged: one page of the results loaded so far at a time, so a long listing
 * stays light. A page holds as many rows as fit on screen, so it never needs scrolling into and
 * the pinned pager is always in reach.
 *
 * The page shows the rows with `Listing` and gives `ListingPager` to its `bar`: a pinned pager
 * must sit outside the page's entrance animation, whose transform would otherwise pin it to the
 * page instead of the screen — and the rows, measured against it on a return to a cached
 * listing, would be fitted to the wrong room.
 */
export function useListing(items: DownloaderItem[], resetKey: string, query: ListingQuery) {
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const rows = useFittedRows(list);
  const pages = usePages(items, resetKey, rows);
  return { items, query, pages, setList };
}

export type ListingState = ReturnType<typeof useListing>;

/**
 * The pager of a listing, and a button that loads the next page from the source — shown only on
 * the last page loaded, so it never offers more while the reader still has pages in hand.
 */
export function ListingPager({ listing: { pages, query } }: { listing: ListingState }) {
  const { t } = useI18n();
  const atEnd = pages.page >= pages.pageCount - 1;
  return (
    <Pagination
      pages={pages}
      pinned
      action={
        query.hasNextPage && atEnd ? (
          <Button
            variant="secondary"
            busy={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('discover.more')}
          </Button>
        ) : undefined
      }
    />
  );
}

/** The rows of a listing's current page, or why there are none. */
export function Listing({
  listing: { items, query, pages, setList },
  renderItem,
}: {
  listing: ListingState;
  renderItem: (item: DownloaderItem) => ReactNode;
}) {
  const { t, errorText } = useI18n();
  return (
    <div className="flex flex-col gap-2">
      {query.error ? <ErrorNote>{errorText(query.error)}</ErrorNote> : null}
      {query.isLoading && <Spinner label={t('discover.loading')} />}
      {query.isSuccess && items.length === 0 && (
        <p className="text-[14px] leading-5 text-ink-3">{t('discover.noResults')}</p>
      )}
      {items.length > 0 && (
        <ul ref={setList} className={cx('flex flex-col gap-0.5', pages.motion)}>
          {pages.shown.map((item) => renderItem(item))}
        </ul>
      )}
    </div>
  );
}

/** Where an album of a source opens. */
export const albumPath = (sourceId: string, albumId: string) =>
  `/discover/sources/${encodeURIComponent(sourceId)}/albums/${encodeURIComponent(albumId)}`;

/** Where a source opens: the list of what it offers. */
export const sourcePath = (sourceId: string) => `/discover/sources/${encodeURIComponent(sourceId)}`;

/** What a source offers to browse, each on its own page under the source. */
export const SOURCE_FEATURES = ['latest', 'albums', 'search'] as const;
export type SourceFeature = (typeof SOURCE_FEATURES)[number];

/** The plugin function each feature needs. */
export const FEATURE_FUNCTIONS: Record<SourceFeature, string> = {
  latest: 'latest',
  albums: 'listAlbums',
  search: 'search',
};

/** Where one feature of a source opens. */
export const featurePath = (sourceId: string, feature: SourceFeature) =>
  `${sourcePath(sourceId)}/${feature}`;

/** The page an album was opened from, which its back link returns to. */
export interface AlbumOrigin {
  label: string;
  to: string;
}

/** The origin an album page was given, when it is a well-formed one. */
export function albumOriginOf(state: unknown): AlbumOrigin | null {
  const origin = (state as { origin?: Partial<AlbumOrigin> } | null)?.origin;
  return typeof origin?.label === 'string' && typeof origin.to === 'string'
    ? { label: origin.label, to: origin.to }
    : null;
}

/**
 * One row of a list of places to go into (Discover's sources, a source's features): its
 * picture, its name and what it holds, and a Browse button.
 */
export function BrowseRow({
  name,
  description,
  icon,
  illustration,
  fallback,
  to,
}: {
  name: string;
  description?: string;
  /** A picture's address; `fallback` shows without one. */
  icon?: string;
  /** An icon or image of the app's own (a local folder's), in place of `icon`. */
  illustration?: Illustration;
  fallback: LucideIcon;
  to: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <li className="flex min-h-16 items-center gap-3 border-t border-line px-4 py-3 first:border-t-0 md:px-6">
      {illustration && illustration.type !== 'none' ? (
        <Thumb value={illustration} fallback={fallback} size="size-11" className="shrink-0" />
      ) : (
        <Cover src={icon} fallback={fallback} fit="icon" />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] leading-5 font-medium text-ink">{name}</span>
        {description && (
          <span className="line-clamp-2 text-[13px] leading-5 text-ink-2">{description}</span>
        )}
      </div>
      <Button
        variant="secondary"
        onClick={() => void navigate(to)}
        aria-label={t('discover.browseSource', { name })}
        className="shrink-0"
      >
        {t('discover.browse')}
      </Button>
    </li>
  );
}

/** The source's own short line, in the reader's language, else in English, else its first. */
export function describeSource(source: Downloader, locale: string): string | undefined {
  return (
    source.description[locale] ?? source.description.en ?? Object.values(source.description)[0]
  );
}

/**
 * A source of Discover by its address, among the plugins this server loaded: loading, failed,
 * missing, or found.
 */
export function useSource(id: string | undefined) {
  const downloaders = useDownloaders();
  return {
    ...downloaders,
    source: downloaders.data?.downloaders.find((d) => d.id === id) ?? null,
  };
}

/**
 * The rows of a source's listing, each with its preview and save buttons, and the dialog that
 * confirms a save. Downloads run in the background, several at once; each reports its own end.
 */
export function useTrackRows(source: Downloader, pageLabel: string) {
  const i18n = useI18n();
  const { t, errorText } = i18n;
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  // An album opened from here comes back here, search included.
  const origin: AlbumOrigin = { label: pageLabel, to: `${location.pathname}${location.search}` };
  const has = (fn: string) => source.functions.includes(fn);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState<DownloaderItem | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const download = useDownloadTrack();
  // Previews live above the pages: one goes on while the user browses, and shows in the player.
  const previews = usePreviews();

  const save = (track: DownloaderItem) => {
    const key = `${source.id}:${track.id}`;
    setBusyIds((ids) => new Set(ids).add(key));
    // Each download handles its own end: mutate()'s per-call callbacks only fire for the latest call.
    download
      .mutateAsync({ id: source.id, track })
      .then(
        (sound) => {
          setSavedIds((ids) => new Set(ids).add(key));
          toast(t('discover.savedToast', { name: sound.name }), 'success');
        },
        // A refusal (quota, type, duration, source) happens nowhere on screen: say it.
        (error: unknown) =>
          toast(t('discover.saveFailed', { name: track.title, reason: errorText(error) }), 'error'),
      )
      .finally(() =>
        setBusyIds((ids) => {
          const next = new Set(ids);
          next.delete(key);
          return next;
        }),
      );
  };

  const row = (item: DownloaderItem, inAlbum = false) => {
    const key = `${source.id}:${item.id}`;
    const subtitle = subtitleOf(item, inAlbum, i18n);
    const heard = previews.previews.find((p) => p.key === key);
    const playing = heard?.phase === 'playing';
    const loading = heard?.phase === 'loading';
    const saved = savedIds.has(key);
    return (
      <li key={item.id} className="flex min-h-16 items-center gap-3">
        <Cover
          src={coverSrc(source, item.coverUrl)}
          fallback={item.kind === 'album' ? FALLBACK_ICONS.mix : FALLBACK_ICONS.sound}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Marquee className="text-[14px] leading-5 text-ink">{item.title}</Marquee>
          {subtitle && <span className="truncate text-[12px] leading-4 text-ink-3">{subtitle}</span>}
        </div>
        {item.kind === 'album' ? (
          has('getAlbum') && (
            <Button
              onClick={() => void navigate(albumPath(source.id, item.id), { state: { origin } })}
              variant="secondary"
            >
              {t('discover.open')}
            </Button>
          )
        ) : (
          <>
            {has('preview') && (
              <IconButton
                icon={playing ? Square : Play}
                busy={loading}
                label={t(playing || loading ? 'discover.stop' : 'discover.listen', { name: item.title })}
                onClick={() =>
                  previews.toggle({
                    key,
                    url: previewUrl(source.id, item.id),
                    title: item.title,
                    coverUrl: coverSrc(source, item.coverUrl),
                    // A local folder's own picture, else the plugin's icon, else none.
                    from:
                      source.illustration && source.illustration.type !== 'none'
                        ? source.illustration
                        : source.icon
                          ? { type: 'image', url: source.icon }
                          : { type: 'none' },
                    fromKind: source.kind === 'local' ? 'local' : 'plugin',
                  })
                }
                className="w-10"
              />
            )}
            {has('download') &&
              (saved ? (
                <IconButton
                  icon={Check}
                  label={t('discover.saved', { name: item.title })}
                  disabled
                  className="w-10"
                />
              ) : (
                <IconButton
                  icon={Download}
                  busy={busyIds.has(key)}
                  label={t('discover.save', { name: item.title })}
                  onClick={() => setConfirming(item)}
                  disabled={busyIds.has(key)}
                  className="w-10"
                />
              ))}
          </>
        )}
      </li>
    );
  };

  const dialog = confirming && (
    <DownloadPreviewDialog
      source={source}
      track={confirming}
      onClose={() => setConfirming(null)}
      onConfirm={(track) => {
        setConfirming(null);
        save(track);
      }}
    />
  );

  return { row, dialog };
}
