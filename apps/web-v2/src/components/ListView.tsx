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
import { useI18n } from '../i18n';
import type { MessageKey } from '../i18n/en';
import { Menu } from './Menu';
import { Button, cx, EmptyState, Icon, IconButton } from './ui';

/**
 * How a list page shows its items: tiles with their details, tiles with only their picture and
 * name, small square tiles with no menu, or rows like the Library's.
 */
export const LAYOUTS = ['classic', 'compact', 'tiny', 'list'] as const;
export type Layout = (typeof LAYOUTS)[number];

const LAYOUT_ITEMS: { value: Layout; label: MessageKey; hint: MessageKey; icon: LucideIcon }[] = [
  { value: 'classic', label: 'view.classic', hint: 'view.classic.hint', icon: LayoutGrid },
  { value: 'compact', label: 'view.compact', hint: 'view.compact.hint', icon: SquareStack },
  { value: 'tiny', label: 'view.tiny', hint: 'view.tiny.hint', icon: Grid3x3 },
  { value: 'list', label: 'view.list', hint: 'view.list.hint', icon: LayoutList },
];

/** Which items a list page leaves out. The defaults show everything. */
export interface ListFilters {
  /** Only the items the reader uploaded or made, none added from the Library. */
  ownedOnly: boolean;
  /** Sounds marked as copyrighted. */
  hideCopyrighted: boolean;
}

export const DEFAULT_FILTERS: ListFilters = {
  ownedOnly: false,
  hideCopyrighted: false,
};

/** The page a view belongs to: each keeps its own. */
export type ListPage = 'sounds' | 'mixes';

/** The filters each page offers: the sound-only ones mean nothing for mixes. */
const PAGE_FILTERS: Record<ListPage, (keyof ListFilters)[]> = {
  sounds: ['ownedOnly', 'hideCopyrighted'],
  mixes: ['ownedOnly'],
};

/** The license code of copyrighted sounds. */
const COPYRIGHTED = 'private-use';

interface ListView {
  layout: Layout;
  filters: ListFilters;
}

const storageKey = (page: ListPage) => `ambiance.view.${page}`;

/** The saved view, or the default one for anything missing or unreadable. */
export function readView(page: ListPage): ListView {
  const fallback: ListView = { layout: 'classic', filters: DEFAULT_FILTERS };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(page)) ?? 'null') as Partial<ListView> | null;
    if (!saved || typeof saved !== 'object') return fallback;
    const layout = LAYOUTS.includes(saved.layout as Layout) ? (saved.layout as Layout) : 'classic';
    const filters = { ...DEFAULT_FILTERS };
    for (const key of Object.keys(DEFAULT_FILTERS) as (keyof ListFilters)[]) {
      const value = saved.filters?.[key];
      if (typeof value === 'boolean') filters[key] = value;
    }
    return { layout, filters };
  } catch {
    return fallback;
  }
}

/**
 * The display and filters of one list page, saved in this browser so they survive a reload.
 */
export function useListView(page: ListPage) {
  const [view, setView] = useState(() => readView(page));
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
    activeCount: activeFilterCount(view.filters, offered),
    setLayout: (layout: Layout) => save({ ...view, layout }),
    setFilter: (key: keyof ListFilters, value: boolean) =>
      save({ ...view, filters: { ...view.filters, [key]: value } }),
    resetFilters: () => save({ ...view, filters: DEFAULT_FILTERS }),
    /** Changes whenever what the list holds changes, for the pages' reset key. */
    key: `${view.layout}\n${JSON.stringify(view.filters)}`,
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
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const displayId = useId();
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
        <Menu title={t('view.label')} anchor={anchor} onClose={close} width={320}>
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
              <h3 className="text-[13px] leading-5 text-ink-2">{t('view.filters')}</h3>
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
              <Button
                variant="ghost"
                disabled={view.activeCount === 0}
                onClick={view.resetFilters}
                className="mt-1 self-start"
              >
                {t('view.reset')}
              </Button>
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
