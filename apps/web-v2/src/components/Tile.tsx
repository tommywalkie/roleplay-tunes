import type { Illustration as IllustrationData } from '@dnd/shared';
import { Ellipsis, type LucideIcon } from 'lucide-react';
import { useCallback, useState, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import { AddedBadge } from './AddedBadge';
import { Illustration } from './Illustration';
import { Menu, type MenuItem } from './Menu';
import { cx, Icon, Lamp } from './ui';

export interface TileProgress {
  /** Changes for every new run, so the bar restarts. */
  id: string;
  startedAt: number;
  durationSec: number;
}

interface TileProps {
  name: string;
  illustration: IllustrationData;
  fallback: LucideIcon;
  /** One quiet line under the name: mode, duration, counts. */
  meta: ReactNode;
  /** Lit while this item makes sound. */
  active?: boolean;
  /** A one-shot in flight: a bar fills over its duration. */
  progress?: TileProgress;
  /** How many other users have it in their library; shown on the meta line above one. */
  addedCount?: number;
  /** Tap action. Give `to` instead for a tile that opens a page. */
  onPress?: () => void;
  to?: string;
  onEdit?: () => void;
  editLabel?: string;
  /** When set, the corner button opens these actions instead of calling onEdit. */
  menu?: MenuItem[];
  /** Picture and name only: no meta line. */
  compact?: boolean;
  /** A narrow tile, as tall as a compact one: picture and name only, and no corner button. */
  tiny?: boolean;
  /** A dead link (its file is gone): greyed out, details kept. */
  unavailable?: boolean;
}

const SURFACE =
  'group/tile relative block w-full overflow-hidden rounded-[14px] border bg-card text-left ' +
  'transition-[background-color,border-color,transform] duration-150 ease-out ' +
  'has-[.tile-tap:hover]:bg-raised has-[.tile-tap:active]:scale-[0.98]';

/**
 * One item of the board. The whole tile is the tap target; the edit button sits beside
 * it in the corner (never inside it), always visible, so touch needs no hover.
 */
export function Tile({
  name,
  illustration,
  fallback,
  meta,
  addedCount,
  active = false,
  onPress,
  to,
  onEdit,
  editLabel,
  menu,
  compact = false,
  tiny = false,
  unavailable = false,
}: TileProps) {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const closeMenu = useCallback(() => setMenuAnchor(null), []);
  const hasImage = illustration.type === 'image';
  // A 70px band on phones, so more tiles fit; 4:3 from tablet width. Every display shares it,
  // so a tiny tile is exactly as tall as a compact one, only narrower.
  const picture = (
    <span
      className={cx(
        'relative block h-[70px] overflow-hidden bg-deep/40 md:h-auto md:aspect-[4/3]',
        unavailable && 'opacity-45 grayscale',
      )}
    >
      <Illustration value={illustration} fallback={fallback} lit={active} tile />
      {hasImage && active && <span className="absolute inset-0 bg-lamp/10" aria-hidden />}
    </span>
  );
  const tap = tiny ? (
    <>
      {picture}
      {/* One line, cut if long, on the same 20px line as the other tiles' names. */}
      <span className="flex items-center gap-1.5 px-2 pt-1 pb-1.5">
        <Lamp on={active} />
        <span
          className={cx(
            'min-w-0 flex-1 truncate text-[12px] leading-5 font-medium',
            unavailable ? 'text-ink-3' : 'text-ink',
          )}
        >
          {name}
        </span>
      </span>
    </>
  ) : (
    <>
      {picture}
      <span className={cx('flex items-center gap-2 px-3 pt-1', compact && 'pb-1.5')}>
        <Lamp on={active} />
        <span
          className={cx(
            'truncate text-[14px] leading-5 font-medium',
            unavailable ? 'text-ink-3' : 'text-ink',
          )}
        >
          {name}
        </span>
      </span>
    </>
  );
  const surface = cx(SURFACE, active ? 'border-lamp/70' : 'border-line');

  return (
    <li className="relative">
      <div className={surface}>
        {to ? (
          <Link to={to} className="tile-tap block w-full">
            {tap}
          </Link>
        ) : (
          <button
            type="button"
            aria-pressed={active}
            onClick={onPress}
            className="tile-tap block w-full text-left"
          >
            {tap}
          </button>
        )}
        {!compact && !tiny && (
          <div className="flex items-center gap-1.5 px-3 pb-1.5 text-[12px] leading-4 text-ink-3 tabular-nums">
            {meta}
            {/* Any number means someone else has it; at 0 the tile hides the mark. */}
            {addedCount !== undefined && addedCount > 0 && <AddedBadge count={addedCount} />}
          </div>
        )}
      </div>
      {!tiny && (onEdit || menu) && (
        <button
          type="button"
          onClick={(e) => (menu ? setMenuAnchor(e.currentTarget) : onEdit?.())}
          aria-haspopup={menu ? 'menu' : undefined}
          aria-expanded={menu ? menuAnchor !== null : undefined}
          aria-label={editLabel}
          title={editLabel}
          className="absolute right-1 top-1 flex size-10 items-center justify-center rounded-[10px] text-ink-2 transition-colors duration-150 hover:text-ink"
        >
          <span className="flex size-8 items-center justify-center rounded-[8px] bg-deep/80">
            <Icon icon={Ellipsis} />
          </span>
        </button>
      )}
      {menu && menuAnchor && (
        <Menu title={name} items={menu} anchor={menuAnchor} onClose={closeMenu} />
      )}
    </li>
  );
}

/**
 * The mosaic: tiles as wide as fits, never narrower than a thumb can hit. `tiny` packs
 * narrow tiles (three to a row from a 340px-wide phone); `list` holds rows in one card
 * instead, like the Library's.
 */
export function TileGrid({
  children,
  label,
  ref,
  layout = 'classic',
}: {
  children: ReactNode;
  label: string;
  /** The grid itself, for whoever sizes pages to it (`useFittedPageSize`). */
  ref?: Ref<HTMLUListElement>;
  layout?: 'classic' | 'compact' | 'tiny' | 'list';
}) {
  return (
    <ul
      ref={ref}
      aria-label={label}
      className={
        layout === 'list'
          ? 'flex flex-col rounded-[16px] border border-line bg-card'
          : layout === 'tiny'
            ? 'grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(112px,1fr))]'
            : 'grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(164px,1fr))]'
      }
    >
      {children}
    </ul>
  );
}
