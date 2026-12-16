import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  SearchX,
  type LucideIcon,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { useI18n } from '../i18n';
import { Popover } from './Popover';
import { SortControl, type Sort } from './Sort';
import {
  Button,
  cx,
  EmptyState,
  ErrorNote,
  Icon,
  IconButton,
  SearchField,
  Spinner,
  useMedia,
} from './ui';

/**
 * A page's own action in its title row: the icon and its words where there is room (tablets
 * and up), the icon alone on phones, its words then shown as the app's note on hover and
 * keyboard focus. The words stay its accessible name either way.
 */
export function PageAction({
  icon,
  label,
  variant = 'secondary',
  ...rest
}: {
  icon: LucideIcon;
  label: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title'>) {
  const wide = useMedia(WIDE_ACTIONS);
  if (wide) {
    return (
      <Button variant={variant} icon={icon} {...rest}>
        {label}
      </Button>
    );
  }
  return (
    <Popover wrap label={label} note={label}>
      <IconButton icon={icon} variant={variant} label={label} title={undefined} {...rest} />
    </Popover>
  );
}

/** From this width, page actions show their words. */
const WIDE_ACTIONS = '(min-width: 768px)';

/**
 * Frame shared by every page: a title row whose action never moves, an optional search
 * field under it that stays at the top while the list scrolls, then the content.
 *
 * A page under another (a scene, a source, an album) names its `parent`: a back arrow to it,
 * and its name as a quiet line above the title. One page holds one list: a page never mixes
 * navigation between places with the list of one of them.
 */
export function Page({
  title,
  meta,
  description,
  action,
  parent,
  search,
  filters,
  bar,
  sort,
  tools,
  longTitle = false,
  fill = false,
  children,
}: {
  /** The page's heading; a page without one (the Assistant) still keeps its action row. */
  title?: string;
  /** Quiet count next to the title. */
  meta?: string;
  /** One line under the title on what the page holds. */
  description?: string;
  action?: ReactNode;
  /** The page this one sits under: back arrow, and its name above the title. */
  parent?: { label: string; to: string };
  search?: { value: string; onChange: (value: string) => void };
  /** Shown under the search field, and stays on screen with it. */
  filters?: ReactNode;
  /** What the page keeps on screen at its foot (the pinned pagination). */
  bar?: ReactNode;
  /** How the list is ordered, shown as a button beside the search field. */
  sort?: { value: Sort; onChange: (sort: Sort) => void };
  /** More buttons after the sort control, beside the search field (display and filters). */
  tools?: ReactNode;
  /**
   * A title expected to run long (a scene's name): it wraps onto a second line and is then
   * cut. Two lines are set to fill exactly the header's own height (`min-h-11`), so a title
   * that wraps never pushes the search field down.
   */
  longTitle?: boolean;
  /** The page fills the whole visible main area (a chat anchored to its bottom). */
  fill?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      <div
        className={cx(
          'mx-auto flex w-full max-w-[1280px] animate-enter flex-col gap-6 px-4 pb-10 pt-6 md:px-8 md:pt-8',
          fill && 'min-h-full',
        )}
      >
        <header className="flex flex-col gap-4">
          <div className="flex min-h-11 items-center gap-3">
            {parent && (
              <Link
                to={parent.to}
                aria-label={t('common.backTo', { name: parent.label })}
                className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink"
              >
                <Icon icon={ArrowLeft} />
              </Link>
            )}
            {(title || parent) && (
              <div className="flex min-w-0 flex-col">
                {parent && (
                  <Link
                    to={parent.to}
                    className="w-fit max-w-full truncate text-[12px] leading-4 text-ink-3 transition-colors duration-150 hover:text-ink"
                  >
                    {parent.label}
                  </Link>
                )}
                {title && (
                  <h1
                    className={cx(
                      'min-w-0 font-medium',
                      longTitle
                        ? 'line-clamp-2 text-[20px] leading-[22px]'
                        : parent
                          ? 'truncate text-[22px] leading-7'
                          : 'truncate text-[28px] leading-8',
                    )}
                  >
                    {title}
                  </h1>
                )}
              </div>
            )}
            {meta && (
              <span className="shrink-0 pt-1.5 font-mono text-[12px] leading-4 text-ink-3 tabular-nums">
                {meta}
              </span>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div>
          </div>
          {description && (
            <p className="-mt-2 max-w-[60ch] text-[14px] leading-5 text-ink-2">{description}</p>
          )}
        </header>
        {search && (
          // A child of the whole page, not of the header, so it stays at the top of the
          // scrolling area while the list moves under it. The band covers the list edge to edge.
          <div className="sticky top-0 z-10 -mx-4 -my-3 flex flex-col gap-3 bg-page px-4 py-3 md:-mx-8 md:px-8">
            <div className="flex items-center gap-2">
              <SearchField
                value={search.value}
                onChange={search.onChange}
                label={t('common.search')}
                className="min-w-0 flex-1 md:max-w-[360px]"
              />
              {sort && <SortControl value={sort.value} onChange={sort.onChange} />}
              {tools}
            </div>
            {filters}
          </div>
        )}
        {children}
      </div>
      {/* The page's own bar, outside the container above: it must not fade in with the page's
          entrance animation, nor go away while the list is still loading. */}
      {bar}
    </>
  );
}

/** Loading, failure, then content: one behavior for every list. */
export function QueryGate({
  loading,
  error,
  onRetry,
  children,
}: {
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  children: ReactNode;
}) {
  const { t, errorText } = useI18n();
  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) {
    return (
      <div className="flex flex-col items-start gap-4">
        <ErrorNote>
          {t('common.loadFailed')}: {errorText(error)}
        </ErrorNote>
        <Button onClick={onRetry}>{t('common.retry')}</Button>
      </div>
    );
  }
  return <>{children}</>;
}

/** How many items one page of a list shows. */
export const PAGE_SIZE = 20;

/** Room kept between the last row of tiles and the pinned pager. */
const FIT_MARGIN = 12;

/**
 * How many tiles one page of a grid holds: as many whole rows as fit on screen, from the top
 * of the grid down to the pinned pager (or the foot of the scrolling area), never fewer than
 * one row. CSS lays the columns out (`auto-fill`), so they are read back from the grid, and a
 * row is as tall as its first tile. Measured again whenever the window, the grid or the tiles
 * change size. `PAGE_SIZE` until there is a grid with a tile to measure.
 *
 * Pass the grid element itself (a callback ref), so the measuring starts when it appears.
 */
export function useFittedPageSize(grid: HTMLElement | null): number {
  const [size, setSize] = useState(PAGE_SIZE);
  useEffect(() => {
    const main = grid?.closest('main');
    if (!grid || !main || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const tracks = getComputedStyle(grid).gridTemplateColumns;
      const tile = grid.firstElementChild as HTMLElement | null;
      if (!tracks || tracks === 'none' || !tile || tile.offsetHeight === 0) return;
      const columns = tracks.split(' ').filter(Boolean).length;
      const gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
      const box = main.getBoundingClientRect();
      const pager = document.querySelector<HTMLElement>('[data-pager]');
      const bottom = pager ? Math.min(box.bottom, pager.getBoundingClientRect().top) : box.bottom;
      // Where the grid starts with the page scrolled to its top.
      const top = grid.getBoundingClientRect().top + main.scrollTop;
      const room = bottom - top - FIT_MARGIN;
      const rows = Math.max(1, Math.floor((room + gap) / (tile.offsetHeight + gap)));
      setSize(columns * rows);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid]);
  return size;
}

/**
 * How many rows of a vertical list fit on screen: as many whole rows as fit between the top of
 * the list and the pinned pager (or the foot of the scrolling area), never fewer than one. A row
 * is as tall as its first child. Measured again whenever the window, the list or its rows change
 * size. `null` until there is a list with a row to measure, so a caller can hold the list back
 * instead of flashing it at `PAGE_SIZE` before the first measurement.
 *
 * Pass the list element itself (a callback ref), so the measuring starts when it appears.
 */
export function useFittedRows(list: HTMLElement | null): number | null {
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    const main = list?.closest('main');
    if (!list || !main || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const row = list.firstElementChild as HTMLElement | null;
      if (!row || row.offsetHeight === 0) return;
      const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
      const box = main.getBoundingClientRect();
      const pager = document.querySelector<HTMLElement>('[data-pager]');
      const bottom = pager ? Math.min(box.bottom, pager.getBoundingClientRect().top) : box.bottom;
      // Where the list starts with the page scrolled to its top.
      const top = list.getBoundingClientRect().top + main.scrollTop;
      const room = bottom - top - FIT_MARGIN;
      setSize(Math.max(1, Math.floor((room + gap) / (row.offsetHeight + gap))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    observer.observe(list);
    return () => observer.disconnect();
  }, [list]);
  return size;
}

/**
 * One page of `items` at a time. Back to the first page whenever `resetKey` changes (a new
 * search, other categories, another tab), and never past the last page when the list
 * shrinks under the reader. The page is remembered per `resetKey` for the tab's session, so
 * coming back from an item (an album, a sound) lands where the reader left, not at the top.
 */
export function usePages<T>(items: T[], resetKey: string, size = PAGE_SIZE) {
  const [state, setState] = useState(() => {
    const saved = Number(sessionStorage.getItem(`listing-page:${resetKey}`));
    return { key: resetKey, page: Number.isFinite(saved) && saved > 0 ? saved : 0 };
  });
  const [turn, setTurn] = useState<PageTurn>({ phase: 'idle', direction: 1 });
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(state.key === resetKey ? state.page : 0, pageCount - 1);
  const setPage = useCallback(
    (next: number, onTurned?: () => void) => {
      const commit = () => {
        setState({ key: resetKey, page: next });
        sessionStorage.setItem(`listing-page:${resetKey}`, String(next));
        onTurned?.();
      };
      // Commit at once, then slide the new page in: the old one stays visible until the swap,
      // so there is never a blank flash between pages.
      commit();
      if (!animatePages()) return;
      setTurn({ phase: 'in', direction: next >= page ? 1 : -1 });
    },
    [resetKey, page],
  );
  return {
    page,
    pageCount,
    setPage,
    size,
    shown: items.slice(page * size, (page + 1) * size),
    /** Put on the element holding the list: the old page fades out, the new one slides in. */
    motion: pageMotion(turn),
  };
}

interface PageTurn {
  phase: 'idle' | 'in';
  direction: 1 | -1;
}

/** Off when the reader asked for less motion, and where the browser cannot tell (tests). */
function animatePages(): boolean {
  if (typeof window.matchMedia !== 'function') return false;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function pageMotion({ phase, direction }: PageTurn): string {
  if (phase === 'in') return direction > 0 ? 'animate-page-next' : 'animate-page-previous';
  return '';
}

/** How far a finger must travel sideways for a swipe to turn the page. */
const SWIPE_MIN_PX = 60;
/** A swipe must be clearly sideways: this many times wider than it is tall. */
const SWIPE_RATIO = 1.5;
/** A slower drag is not a swipe. */
const SWIPE_MAX_MS = 800;
/** Touches this close to the screen's sides belong to the system's back and forward gestures. */
const SWIPE_EDGE_PX = 24;

/** True when the touch started on something that moves sideways itself: a slider, a scroll row. */
function handlesSideways(target: EventTarget | null, root: HTMLElement): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== root; el = el.parentElement) {
    if (el instanceof HTMLInputElement && el.type === 'range') return true;
    if (el.scrollWidth > el.clientWidth) {
      const overflow = getComputedStyle(el).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
  }
  return false;
}

/**
 * Turns the page on a sideways swipe across the scrolling area: right to left for the next
 * page, left to right for the previous one. Vertical scrolling, sliders, rows that scroll
 * sideways and the system's edge gestures are left alone.
 */
function useSwipePages(enabled: boolean, onSwipe: (direction: 1 | -1) => void) {
  useEffect(() => {
    const main = document.querySelector('main');
    if (!enabled || !main) return;
    let start: { x: number; y: number; at: number } | null = null;
    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      start = null;
      if (e.touches.length !== 1 || !touch) return;
      if (touch.clientX < SWIPE_EDGE_PX || touch.clientX > window.innerWidth - SWIPE_EDGE_PX) return;
      if (handlesSideways(e.target, main)) return;
      start = { x: touch.clientX, y: touch.clientY, at: Date.now() };
    };
    const onEnd = (e: TouchEvent) => {
      const touch = e.changedTouches[0];
      const from = start;
      start = null;
      if (!from || !touch) return;
      const dx = touch.clientX - from.x;
      const dy = touch.clientY - from.y;
      if (Date.now() - from.at > SWIPE_MAX_MS) return;
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * SWIPE_RATIO) return;
      onSwipe(dx < 0 ? 1 : -1);
    };
    const onCancel = () => {
      start = null;
    };
    main.addEventListener('touchstart', onStart, { passive: true });
    main.addEventListener('touchend', onEnd, { passive: true });
    main.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      main.removeEventListener('touchstart', onStart);
      main.removeEventListener('touchend', onEnd);
      main.removeEventListener('touchcancel', onCancel);
    };
  }, [enabled, onSwipe]);
}

/**
 * Previous and next around "page n of m", under the list it pages. Renders nothing for a
 * list that fits on one page. With `toTop`, a new page starts the page's scroll over, so
 * the reader lands on its first item rather than at the foot where they clicked. With
 * `pinned`, the row stays on screen while the list scrolls: above the docked player and the
 * tab bar on phones and tablets, at the foot of the window on wider screens. A pinned pager
 * belongs to a list page, so a sideways swipe across that page turns it too.
 */
export function Pagination({
  pages: { page, pageCount, setPage, size },
  toTop = false,
  pinned = false,
  className,
  action,
  canLoadMore = false,
  loadingMore = false,
}: {
  pages: ReturnType<typeof usePages>;
  toTop?: boolean;
  pinned?: boolean;
  className?: string;
  /** An extra control at the end of the pager row (e.g. a "load more" button). */
  action?: ReactNode;
  /** The source has more than the loaded pages: "next" stays usable on the last loaded page. */
  canLoadMore?: boolean;
  /** The next cursor is being fetched: "next" spins instead of turning. */
  loadingMore?: boolean;
}) {
  const { t, tn } = useI18n();
  const onChange = useCallback(
    (next: number) => {
      // The scroll waits for the new page, so the old one does not jump while it fades out.
      if (toTop) setPage(next, () => document.querySelector('main')?.scrollTo({ top: 0 }));
      else setPage(next);
    },
    [setPage, toTop],
  );
  const onSwipe = useCallback(
    (direction: 1 | -1) => {
      const next = page + direction;
      if (next >= 0 && next < pageCount) onChange(next);
    },
    [page, pageCount, onChange],
  );
  useSwipePages(pinned && pageCount > 1, onSwipe);
  // A pinned bar holds its place even with nothing to page through, so the list below never
  // jumps as pages appear and disappear.
  if (pageCount <= 1 && !pinned && !action) return null;
  return (
    <nav
      aria-label={t('pages.label')}
      // The foot a page of tiles fills down to (`useFittedPageSize`).
      data-pager={pinned ? '' : undefined}
      className={cx(
        'flex items-center gap-1',
        // The docked player stands 122px above the safe area — its own 65px bar over the
        // 57px tab bar — so the row keeps that clearance and holds its place when the player
        // opens over it. `-mb-10` swallows the page's own bottom padding, so the row's
        // resting place is the foot of the page and it never drifts up at the end. Below
        // `lg` the bar is kept low (40px, with 36px-tall buttons), leaving tiles the room.
        pinned &&
          'fixed inset-x-0 bottom-[calc(120px+var(--safe-bottom))] z-20 justify-center bg-page py-0.5 lg:bottom-0 lg:py-3',
        className,
      )}
    >
      <IconButton
        icon={ChevronsLeft}
        label={t('pages.first')}
        disabled={page === 0}
        onClick={() => onChange(0)}
        className={cx('disabled:opacity-40', pinned && 'max-lg:h-9')}
      />
      <IconButton
        icon={ChevronLeft}
        label={t('pages.previous')}
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
        className={cx('disabled:opacity-40', pinned && 'max-lg:h-9')}
      />
      <span className="min-w-[88px] text-center text-[13px] leading-5 text-ink-2 tabular-nums">
        <Popover
          label={`${tn('pages.loaded', pageCount)}, ${t('pages.perPage', { size })}`}
          note={`${tn('pages.loaded', pageCount)}, ${t('pages.perPage', { size })}`}
          triggerClassName="hover:text-ink focus-visible:text-ink"
        >
          {canLoadMore ? (
            // More pages may exist past the last loaded one: the count is not final yet.
            <>
              {t('pages.currentUnknown', { page: page + 1 })}{' '}
              <span className="ml-1 text-ink-3">?</span>
            </>
          ) : (
            t('pages.current', { page: page + 1, count: pageCount })
          )}
        </Popover>
      </span>
      <IconButton
        icon={ChevronRight}
        label={t('pages.next')}
        busy={loadingMore}
        disabled={(page >= pageCount - 1 && !canLoadMore) || loadingMore}
        onClick={() => onChange(page + 1)}
        className={cx('disabled:opacity-40', pinned && 'max-lg:h-9')}
      />
      <IconButton
        icon={ChevronsRight}
        label={t('pages.last')}
        // No known last page while the source can load more: Last is not available then.
        disabled={canLoadMore || page >= pageCount - 1 || loadingMore}
        onClick={() => onChange(pageCount - 1)}
        className={cx('disabled:opacity-40', pinned && 'max-lg:h-9')}
      />
      {action}
    </nav>
  );
}

/** For an empty list of sounds or mixes: other people's public ones wait in Discover. */
export function DiscoverButton() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Button icon={Compass} onClick={() => void navigate(PUBLIC_SOURCE_PATH)}>
      {t('discover.browsePublic')}
    </Button>
  );
}

/** Where Discover's public catalog lives: one source among the others. */
export const PUBLIC_SOURCE_PATH = '/discover/public';

export function NoMatch({ query }: { query: string }) {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={SearchX}
      title={query ? t('common.noMatch', { query }) : t('discover.noResults')}
    />
  );
}

/** What search looks through on an item: its name and the synonyms the user sees on it. */
export function searchText(item: { name: string; synonyms?: { label: string }[] }): string {
  return [item.name, ...(item.synonyms ?? []).map((s) => s.label)].join('\n');
}

/** Case- and accent-insensitive "contains", so `foret` finds `Forêt`. */
export function matches(name: string, query: string): boolean {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  return norm(name).includes(norm(query.trim()));
}
