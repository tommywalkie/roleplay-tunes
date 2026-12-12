import type { Sound } from '@dnd/shared';
import {
  Check,
  FunnelX,
  Grid3x3,
  LayoutGrid,
  LayoutList,
  Settings2,
  SquareStack,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useId, useState } from 'react';
import { useCategories } from '../api/hooks';
import { useI18n } from '../i18n';
import type { MessageKey } from '../i18n/translations/en';
import { STORAGE_PREFIX } from '../storageMigration';
import { CategoryFilter } from './Categories';
import { Menu } from './Menu';
import { Button, cx, EmptyState, Icon, IconButton, Segmented, Select, useMedia } from './ui';

/**
 * How a list page shows its items: tiles with their details, tiles with only their picture and
 * name, narrow tiles with no menu, or rows with every detail.
 */
export const LAYOUTS = ['classic', 'compact', 'tiny', 'list'] as const;
export type Layout = (typeof LAYOUTS)[number];

const LAYOUT_ITEMS: { value: Layout; label: MessageKey; hint: MessageKey; icon: LucideIcon }[] = [
  { value: 'classic', label: 'view.classic', hint: 'view.classic.hint', icon: LayoutGrid },
  { value: 'compact', label: 'view.compact', hint: 'view.compact.hint', icon: SquareStack },
  { value: 'tiny', label: 'view.tiny', hint: 'view.tiny.hint', icon: Grid3x3 },
  { value: 'list', label: 'view.list', hint: 'view.list.hint', icon: LayoutList },
];

/**
 * How many items one page holds: `auto` fits the screen (the tiles' own sizing), a fixed number,
 * or `all` on one page.
 */
export const PAGE_SIZES = ['auto', '4', '6', '9', '12', '16', 'all'] as const;
export type PageSizeChoice = (typeof PAGE_SIZES)[number];

/** The page size a choice gives: `auto` is the page's own fitted size; `all` holds every item. */
export function pageSizeOf(choice: PageSizeChoice, auto: number, total: number): number {
  if (choice === 'auto') return auto;
  if (choice === 'all') return Math.max(1, total);
  return Number(choice);
}

/** Which items a list page leaves out. The defaults show everything. */
export interface ListFilters {
  /** Only the items the reader uploaded or made, none added from Discover. */
  ownedOnly: boolean;
  /** Sounds marked as copyrighted. */
  hideCopyrighted: boolean;
}

export const DEFAULT_FILTERS: ListFilters = {
  ownedOnly: false,
  hideCopyrighted: false,
};

/**
 * The page a view belongs to: each keeps its own. `library` is the user's own sounds and mixes,
 * `discover` the public ones everybody shares.
 */
export type ListPage = 'library' | 'discover';

/** The filters each page offers: everything public is somebody's, so "mine only" means nothing there. */
const PAGE_FILTERS: Record<ListPage, (keyof ListFilters)[]> = {
  library: ['ownedOnly', 'hideCopyrighted'],
  discover: ['hideCopyrighted'],
};

/** Which kind of item a list shows: both together, sounds only, or mixes (and playlists) only. */
export const ITEM_KINDS = ['all', 'sounds', 'mixes'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

const KIND_LABELS: Record<ItemKind, MessageKey> = {
  all: 'view.kind.all',
  sounds: 'view.kind.sounds',
  mixes: 'view.kind.mixes',
};

/** The license code of copyrighted sounds. */
const COPYRIGHTED = 'private-use';

interface ListView {
  layout: Layout;
  filters: ListFilters;
  pageSize: PageSizeChoice;
  kind: ItemKind;
}

const storageKey = (page: ListPage) => `${STORAGE_PREFIX}view.${page}`;

/** The saved view, or the default one for anything missing or unreadable. */
export function readView(page: ListPage): ListView {
  const fallback: ListView = {
    layout: 'classic',
    filters: DEFAULT_FILTERS,
    pageSize: 'auto',
    kind: 'all',
  };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(page)) ?? 'null') as Partial<ListView> | null;
    if (!saved || typeof saved !== 'object') return fallback;
    const layout = LAYOUTS.includes(saved.layout as Layout) ? (saved.layout as Layout) : 'classic';
    const filters = { ...DEFAULT_FILTERS };
    for (const key of Object.keys(DEFAULT_FILTERS) as (keyof ListFilters)[]) {
      const value = saved.filters?.[key];
      if (typeof value === 'boolean') filters[key] = value;
    }
    const pageSize = PAGE_SIZES.includes(saved.pageSize as PageSizeChoice)
      ? (saved.pageSize as PageSizeChoice)
      : 'auto';
    const kind = ITEM_KINDS.includes(saved.kind as ItemKind) ? (saved.kind as ItemKind) : 'all';
    return { layout, filters, pageSize, kind };
  } catch {
    return fallback;
  }
}

/**
 * The display and filters of one list page, saved in this browser so they survive a reload.
 */
export function useListView(page: ListPage) {
  const [view, setView] = useState(() => readView(page));
  // The chosen categories hold for this visit only, as they always did.
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const save = useCallback(
    (next: ListView) => {
      setView(next);
      try {
        localStorage.setItem(storageKey(page), JSON.stringify(next));
      } catch {
        // Private browsing or a full storage: the choice still holds for this visit.
      }
    },
    [page],
  );
  const offered = PAGE_FILTERS[page];
  return {
    layout: view.layout,
    filters: view.filters,
    offered,
    categoryIds,
    setCategoryIds,
    /** The filters at work, the kind and the category choice counting as one each. */
    activeCount:
      activeFilterCount(view.filters, offered) +
      (categoryIds.length > 0 ? 1 : 0) +
      (view.kind !== 'all' ? 1 : 0),
    kind: view.kind,
    setKind: (kind: ItemKind) => save({ ...view, kind }),
    /** Whether the kind filter lets this kind of item through. */
    shows: (kind: 'sounds' | 'mixes') => view.kind === 'all' || view.kind === kind,
    pageSize: view.pageSize,
    setPageSize: (pageSize: PageSizeChoice) => save({ ...view, pageSize }),
    setLayout: (layout: Layout) => save({ ...view, layout }),
    setFilter: (key: keyof ListFilters, value: boolean) =>
      save({ ...view, filters: { ...view.filters, [key]: value } }),
    resetFilters: () => {
      save({ ...view, filters: DEFAULT_FILTERS, kind: 'all' });
      setCategoryIds([]);
    },
    /** Changes whenever what the list holds changes, for the pages' reset key. */
    key: `${view.layout}\n${view.pageSize}\n${view.kind}\n${JSON.stringify(view.filters)}\n${categoryIds.join()}`,
  };
}

export type ListViewState = ReturnType<typeof useListView>;

/** How many of the offered filters leave something out. */
export function activeFilterCount(filters: ListFilters, offered: (keyof ListFilters)[]): number {
  return offered.filter((key) => filters[key] !== DEFAULT_FILTERS[key]).length;
}

/** The items the filters keep. Sound-only filters read only what sounds carry. */
export function applyFilters<T extends { access: string } & Partial<Pick<Sound, 'license'>>>(
  items: T[],
  filters: ListFilters,
  offered: (keyof ListFilters)[],
): T[] {
  return items.filter((item) => {
    if (offered.includes('ownedOnly') && filters.ownedOnly && item.access !== 'owner') return false;
    if (offered.includes('hideCopyrighted') && filters.hideCopyrighted && item.license === COPYRIGHTED) {
      return false;
    }
    return true;
  });
}

const FILTER_ITEMS: Record<keyof ListFilters, { label: MessageKey; hint: MessageKey }> = {
  ownedOnly: { label: 'view.ownedOnly', hint: 'view.ownedOnly.hint' },
  hideCopyrighted: { label: 'view.hideCopyrighted', hint: 'view.hideCopyrighted.hint' },
};

/**
 * The gear beside the search field: how the list is shown, and what it leaves out. A badge
 * on the gear counts the filters at work, so a shorter list is never a mystery.
 */
export function ViewControl({ view }: { view: ListViewState }) {
  const { t } = useI18n();
  // Same breakpoint as the drop-down menus: below it the panel is a sheet, so the page size is a
  // select (a wheel on phones); from it up there is room for the segmented choices.
  const wide = useMedia('(min-width: 1332px)');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const displayId = useId();
  const hasCategories = (useCategories().data ?? []).length > 0;
  const label =
    view.activeCount > 0 ? t('view.labelActive', { n: view.activeCount }) : t('view.label');
  return (
    <>
      <span className="relative shrink-0">
        <IconButton
          icon={Settings2}
          label={label}
          aria-haspopup="dialog"
          aria-expanded={anchor !== null}
          onClick={(e) => setAnchor(e.currentTarget)}
          variant="secondary"
        />
        {view.activeCount > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 font-mono text-[11px] leading-none text-deep tabular-nums"
          >
            {view.activeCount}
          </span>
        )}
      </span>
      {anchor && (
        <Menu
          title={t('view.label')}
          anchor={anchor}
          onClose={close}
          width={420}
          onReset={view.resetFilters}
          resetDisabled={view.activeCount === 0}
        >
          <div className="flex flex-col gap-4 p-2">
            <section className="flex flex-col gap-1">
              <h3 id={displayId} className="text-[13px] leading-5 text-ink-2">
                {t('view.display')}
              </h3>
              {/* One full-width row per display, like the sort menu: every label has the
                  panel's whole width and wraps rather than being cut. */}
              <div role="radiogroup" aria-labelledby={displayId} className="flex flex-col gap-0.5">
                {LAYOUT_ITEMS.map((item) => {
                  const chosen = item.value === view.layout;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      onClick={() => view.setLayout(item.value)}
                      className={cx(
                        'flex min-h-11 w-full items-center gap-3 rounded-[8px] px-2 py-2 text-left transition-colors duration-150 hover:bg-raised',
                        chosen && 'bg-raised',
                      )}
                    >
                      <Icon icon={item.icon} className="text-ink-2" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-[14px] leading-5 text-ink">{t(item.label)}</span>
                        <span className="text-[12px] leading-4 text-ink-3">{t(item.hint)}</span>
                      </span>
                      {chosen && <Icon icon={Check} className="text-ink" />}
                    </button>
                  );
                })}
              </div>
            </section>
            <section className="flex flex-col gap-1">
              <h3 className="text-[13px] leading-5 text-ink-2">{t('view.pageSize')}</h3>
              {wide ? (
                <Segmented
                  label={t('view.pageSize')}
                  value={view.pageSize}
                  onChange={view.setPageSize}
                  options={PAGE_SIZES.map((size) => ({
                    value: size,
                    label:
                      size === 'auto' ? t('view.pageSize.auto') : size === 'all' ? t('view.pageSize.all') : size,
                  }))}
                />
              ) : (
                <Select
                  className="my-2"
                  aria-label={t('view.pageSize')}
                  value={view.pageSize}
                  onChange={(e) => view.setPageSize(e.target.value as PageSizeChoice)}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size === 'auto' ? t('view.pageSize.auto') : size === 'all' ? t('view.pageSize.all') : size}
                    </option>
                  ))}
                </Select>
              )}
              <p className="px-1 text-[12px] leading-4 text-ink-3">{t('view.pageSize.hint')}</p>
            </section>
            <section className="flex flex-col gap-1">
              <h3 className="text-[13px] leading-5 text-ink-2">{t('view.kind')}</h3>
              <Segmented
                label={t('view.kind')}
                value={view.kind}
                onChange={view.setKind}
                options={ITEM_KINDS.map((kind) => ({ value: kind, label: t(KIND_LABELS[kind]) }))}
              />
            </section>
            {hasCategories && (
              <section className="flex flex-col gap-1">
                <h3 className="text-[13px] leading-5 text-ink-2">{t('categories.label')}</h3>
                <CategoryFilter
                  value={view.categoryIds}
                  onChange={view.setCategoryIds}
                  layout="wrap"
                />
              </section>
            )}
            <section className="flex flex-col gap-1">
              <h3 className="text-[13px] leading-5 text-ink-2">{t('view.otherFilters')}</h3>
              {view.offered.map((key) => {
                return (
                  <Toggle
                    key={key}
                    label={t(FILTER_ITEMS[key].label)}
                    hint={t(FILTER_ITEMS[key].hint)}
                    on={view.filters[key]}
                    onChange={(on) => view.setFilter(key, on)}
                  />
                );
              })}
            </section>
          </div>
        </Menu>
      )}
    </>
  );
}

/** The filters left nothing: say so, with the way back. */
export function FilteredOut({ view }: { view: ListViewState }) {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={FunnelX}
      title={t('view.filteredOut')}
      action={<Button onClick={view.resetFilters}>{t('view.reset')}</Button>}
    />
  );
}

/** One yes-or-no setting: its name and what it does, with a switch at the end of the row. */
function Toggle({
  label,
  hint,
  on,
  disabled = false,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-11 w-full items-center gap-3 rounded-[8px] px-2 py-2 text-left transition-colors duration-150 hover:bg-raised disabled:opacity-45 disabled:hover:bg-transparent"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[14px] leading-5 text-ink">{label}</span>
        <span className="text-[12px] leading-4 text-ink-3">{hint}</span>
      </span>
      <span
        aria-hidden
        className={cx(
          'relative h-6 w-10 shrink-0 rounded-full border transition-colors duration-150',
          on ? 'border-ink bg-ink' : 'border-line-strong bg-deep',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 size-4.5 rounded-full transition-transform duration-150 ease-[var(--ease-out)]',
            on ? 'translate-x-[18px] bg-deep' : 'translate-x-0.5 bg-ink-3',
          )}
        />
      </span>
    </button>
  );
}
