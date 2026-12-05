import type { Downloader, DownloaderItem } from '@dnd/shared';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { ArrowLeft, Check, Download, Play, Square, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  coverSrc,
  previewUrl,
  useDownloaderAlbum,
  useDownloaderAlbums,
  useDownloaderLatest,
  useDownloaders,
  useDownloaderSearch,
  useDownloaderTrack,
  useDownloadTrack,
} from '../api/downloaders';
import { Dialog } from './Dialog';
import { FALLBACK_ICONS } from './kinds';
import { LicenseBadge } from './LicenseBadge';
import { Marquee } from './Marquee';
import { Pagination, useFittedRows, usePages } from './Page';
import { SoundDetails } from './SoundDetails';
import { useToast } from './Toasts';
import {
  Button,
  cx,
  EmptyState,
  ErrorNote,
  Icon,
  IconButton,
  SearchField,
  Segmented,
  Spinner,
} from './ui';
import { useI18n, type I18n } from '../i18n';

/** A cover: through the plugin when it serves its own, straight from the source otherwise. */
function Cover({ src, fallback }: { src?: string; fallback: LucideIcon }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-deep text-ink-3">
      {src && !broken ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      ) : (
        <Icon icon={fallback} />
      )}
    </span>
  );
}

/**
 * One track plays at a time, through the server; nothing is kept in the library. The server
 * paces its requests to the source, so a preview is `loading` until the sound actually starts.
 */
function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<{ key: string; phase: 'loading' | 'playing' } | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  const toggle = (key: string, url: string) => {
    // The same key again stops it, whether it is still loading or already playing.
    if (state?.key === key) {
      audio.current?.pause();
      audio.current = null;
      setState(null);
      return;
    }
    audio.current?.pause();
    audio.current = null;
    if (typeof Audio === 'undefined') return;

    const next = new Audio(url);
    const only = (update: () => void) => () => {
      if (audio.current === next) update();
    };
    next.addEventListener('playing', only(() => setState({ key, phase: 'playing' })));
    next.addEventListener('ended', only(() => setState(null)));
    next.addEventListener('error', only(() => setState(null)));
    audio.current = next;
    setState({ key, phase: 'loading' });
    void next.play().catch(only(() => setState(null)));
  };

  return {
    playing: state?.phase === 'playing' ? state.key : null,
    loading: state?.phase === 'loading' ? state.key : null,
    toggle,
  };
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
      <p className="text-[13px] leading-5 text-ink-3">{t('discover.preview.hint')}</p>
    </Dialog>
  );
}

/** The pages of a listing, flattened. */
function itemsOf(query: UseInfiniteQueryResult<InfiniteData<{ items: DownloaderItem[] }>>) {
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
 * A plugin listing: one page of the results loaded so far, a pager to move between those pages,
 * and a button that loads the next page from the source — shown only on the last page loaded,
 * so it never offers more while the reader still has pages in hand. Only the current page is
 * rendered, so a long listing stays light.
 */
function Listing({
  items,
  resetKey,
  query,
  renderItem,
  heading,
}: {
  items: DownloaderItem[];
  resetKey: string;
  query: ListingQuery;
  renderItem: (item: DownloaderItem) => ReactNode;
  heading?: string;
}) {
  const { t, errorText } = useI18n();
  // Fit the page to the screen: as many rows as it holds, so a page never needs scrolling into
  // and the pinned pager is always in reach.
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const rows = useFittedRows(list);
  const pages = usePages(items, resetKey, rows);
  const atEnd = pages.page >= pages.pageCount - 1;
  return (
    <div className="flex flex-col gap-2">
      {heading && items.length > 0 && <h2 className="text-[13px] leading-5 text-ink-2">{heading}</h2>}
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
    </div>
  );
}

/** The Discover tab: browse a source through its plugin, open an album, preview, or save a track. */
export function Discover() {
  const i18n = useI18n();
  const { t, tn, errorText } = i18n;
  const toast = useToast();
  const downloaders = useDownloaders();
  const list = downloaders.data?.downloaders ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const source: Downloader | null = list.find((d) => d.id === chosen) ?? list[0] ?? null;
  const id = source?.id ?? null;
  const has = (fn: string) => Boolean(source?.functions.includes(fn));

  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [openAlbum, setOpenAlbum] = useState<string | null>(null);
  const [view, setView] = useState<'latest' | 'albums'>('latest');
  // Downloads run in the background, several at once.
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState<DownloaderItem | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());

  const browseView = has('latest') && (view === 'latest' || !has('listAlbums')) ? 'latest' : 'albums';
  const latest = useDownloaderLatest(id, !query && !openAlbum && browseView === 'latest' && has('latest'));
  const albums = useDownloaderAlbums(id, !query && !openAlbum && browseView === 'albums' && has('listAlbums'));
  const search = useDownloaderSearch(id, openAlbum ? '' : query);
  const album = useDownloaderAlbum(id, openAlbum);
  const download = useDownloadTrack();
  const preview = usePreview();

  if (downloaders.isLoading) return <Spinner label={t('discover.loading')} />;
  if (downloaders.error) return <ErrorNote>{errorText(downloaders.error)}</ErrorNote>;
  if (!source) {
    return (
      <EmptyState
        icon={FALLBACK_ICONS.sound}
        title={t('discover.empty.title')}
        body={t('discover.empty.body')}
      />
    );
  }

  const pick = (next: string) => {
    setChosen(next);
    setOpenAlbum(null);
    setQuery('');
    setText('');
  };

  const save = (track: DownloaderItem) => {
    const key = `${source.id}:${track.id}`;
    setBusyIds((ids) => new Set(ids).add(key));
    // Each download handles its own end: mutate()'s per-call callbacks only fire for the latest call.
    download
      .mutateAsync({ id: source.id, track })
      .then(
        (sound) => {
          setSavedIds((ids) => new Set(ids).add(key));
          toast(t('discover.savedToast', { name: sound.name }));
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
    const playing = preview.playing === key;
    const loading = preview.loading === key;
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
            <Button onClick={() => setOpenAlbum(item.id)} variant="secondary">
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
                onClick={() => preview.toggle(key, previewUrl(source.id, item.id))}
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

  const opened = album.data?.pages[0]?.album;
  const tracks = album.data?.pages.flatMap((page) => page.tracks.items) ?? [];

  return (
    <div className="flex max-w-[1040px] flex-col gap-5 pb-16 lg:pb-0">
      <div className="flex flex-col gap-3">
        {list.length > 1 && (
          <Segmented
            label={t('discover.provider')}
            value={source.id}
            onChange={pick}
            options={list.map((d) => ({ value: d.id, label: d.name }))}
          />
        )}
        {has('search') && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setOpenAlbum(null);
              setQuery(text.trim());
            }}
          >
            <SearchField
              value={text}
              onChange={(next) => {
                setText(next);
                // Emptying the field goes back to what the source lists by itself.
                if (!next.trim()) setQuery('');
              }}
              label={t('discover.searchPlaceholder')}
              className="min-w-0 flex-1 md:max-w-[420px]"
            />
            <Button type="submit" variant="primary" disabled={!text.trim()}>
              {t('discover.search')}
            </Button>
          </form>
        )}
      </div>

      {openAlbum ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <IconButton
              icon={ArrowLeft}
              label={t('discover.back')}
              onClick={() => setOpenAlbum(null)}
              className="w-10"
            />
            {opened && (
              <>
                <Cover src={coverSrc(source, opened.coverUrl)} fallback={FALLBACK_ICONS.mix} />
                <div className="flex min-w-0 flex-col">
                  <Marquee className="text-[15px] leading-5 text-ink">{opened.title}</Marquee>
                  <span className="text-[12px] leading-4 text-ink-3">
                    {tn('discover.tracks', tracks.length)}
                  </span>
                </div>
              </>
            )}
          </div>
          <Listing
            items={tracks}
            resetKey={`album:${openAlbum}`}
            query={album}
            renderItem={(track) => row(track, true)}
          />
        </div>
      ) : query ? (
        <Listing
          items={itemsOf(search)}
          resetKey={`search:${source.id}:${query}`}
          query={search}
          renderItem={(item) => row(item)}
        />
      ) : (
        <>
          {has('latest') && has('listAlbums') && (
            <div className="max-w-[360px]">
              <Segmented
                label={t('discover.provider')}
                value={browseView}
                onChange={setView}
                options={[
                  { value: 'latest', label: t('discover.view.latest') },
                  { value: 'albums', label: t('discover.view.albums') },
                ]}
              />
            </div>
          )}
          {browseView === 'latest' && has('latest') && (
            <Listing
              items={itemsOf(latest)}
              resetKey={`latest:${source.id}`}
              query={latest}
              heading={t('discover.latest')}
              renderItem={(item) => row(item)}
            />
          )}
          {browseView === 'albums' && has('listAlbums') && (
            <Listing
              items={itemsOf(albums)}
              resetKey={`albums:${source.id}`}
              query={albums}
              renderItem={(item) => row(item)}
            />
          )}
        </>
      )}

      {confirming && (
        <DownloadPreviewDialog
          source={source}
          track={confirming}
          onClose={() => setConfirming(null)}
          onConfirm={(track) => {
            setConfirming(null);
            save(track);
          }}
        />
      )}
    </div>
  );
}
