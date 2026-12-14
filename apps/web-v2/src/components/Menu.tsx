import type { LucideIcon } from 'lucide-react';
import { RotateCcw } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { Button, cx, Icon, useMedia } from './ui';

export interface MenuItem {
  label: string;
  icon: LucideIcon;
  /** A second, quieter line under the label. */
  hint?: string;
  onSelect: () => void;
}

const DESKTOP = '(min-width: 1332px)';
/** The tallest a desktop drop-down grows before it scrolls inside. */
const MAX_HEIGHT = 400;
const MENU_WIDTH = 264;
const GAP = 4;

/**
 * A list of actions opened from a button. From the desktop breakpoint up (`lg`) it drops
 * down from that button; below it, it is a centered panel over a dimmed page, out of the
 * thumb's way. Given `children` instead of `items`, it holds settings the same way: they
 * stay open while the reader changes them.
 */
export function Menu({
  title,
  items = [],
  children,
  width = MENU_WIDTH,
  anchor,
  onClose,
  onReset,
  resetDisabled = false,
}: {
  /** Names what the actions apply to; shown as the panel's heading. */
  title: string;
  items?: MenuItem[];
  /** Settings shown in place of the actions. */
  children?: ReactNode;
  /** Drop-down width from tablet up. */
  width?: number;
  anchor: HTMLElement;
  onClose: () => void;
  /** A settings panel offers a reset; the icon-only button shows when this is given. */
  onReset?: () => void;
  resetDisabled?: boolean;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const list = useRef<HTMLDivElement>(null);
  const wide = useMedia(DESKTOP);
  const panel = children !== undefined;
  const [place, setPlace] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    maxHeight: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!wide) return;
    const measure = () => {
      const box = anchor.getBoundingClientRect();
      const left = Math.min(Math.max(8, box.right - width), window.innerWidth - width - 8);
      const below = box.bottom + GAP;
      const roomBelow = window.innerHeight - below - 8;
      const roomAbove = box.top - GAP - 8;
      // Never taller than MAX_HEIGHT, nor than the room on the side it opens to.
      const cap = Math.min(MAX_HEIGHT, Math.round(window.innerHeight * 0.9));
      // Stay anchored to the button and scroll inside, rather than jumping across the screen
      // when the panel is tall. Above, the panel is pinned by its bottom edge instead.
      if (roomBelow >= roomAbove) {
        setPlace({ top: below, left, maxHeight: Math.min(cap, Math.max(0, roomBelow)) });
      } else {
        setPlace({
          bottom: window.innerHeight - (box.top - GAP),
          left,
          maxHeight: Math.min(cap, Math.max(0, roomAbove)),
        });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [anchor, wide, width]);

  useEffect(() => {
    list.current?.querySelector<HTMLButtonElement>('[role="menuitem"], button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchor.focus();
        return;
      }
      if (panel || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      buttons[(at + step + buttons.length) % buttons.length]?.focus();
    };
    // The page under a drop-down may scroll; the menu would then float away from its button.
    const onScroll = (e: Event) => {
      if (wide && !list.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [anchor, onClose, wide, panel]);

  const choose = (item: MenuItem) => {
    onClose();
    item.onSelect();
  };

  const entries = items.map((item) => (
    <button
      key={item.label}
      type="button"
      role="menuitem"
      onClick={() => choose(item)}
      className="flex min-h-11 w-full items-center gap-3 rounded-[8px] px-3 py-2 text-left text-[14px] leading-5 text-ink outline-none transition-colors duration-150 hover:bg-raised focus-visible:bg-raised"
    >
      <Icon icon={item.icon} className="text-ink-2" />
      <span className="flex min-w-0 flex-col">
        {/* Wrapped, never cut: a long name or a French hint keeps every word. */}
        <span className="break-words">{item.label}</span>
        {item.hint && <span className="break-words text-[12px] leading-4 text-ink-3">{item.hint}</span>}
      </span>
    </button>
  ));

  return createPortal(
    <div className={cx('fixed inset-0 z-50', !wide && 'flex items-center justify-center p-4')}>
      <div
        className={cx('absolute inset-0', !wide && 'animate-fade bg-black/60')}
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={list}
        role={panel ? 'dialog' : 'menu'}
        aria-labelledby={wide ? undefined : titleId}
        aria-label={wide ? title : undefined}
        style={
          wide
            ? place
              ? { top: place.top, bottom: place.bottom, left: place.left, width, maxHeight: place.maxHeight }
              : { top: -9999, left: -9999, width }
            : undefined
        }
        className={cx(
          'flex flex-col gap-0.5 border border-line-strong bg-card p-1.5',
          wide
            ? 'absolute animate-fade rounded-[14px] shadow-[0_12px_32px_rgb(0_0_0/0.45)]'
            : 'relative max-h-[90dvh] w-full max-w-[420px] animate-sheet rounded-[20px] p-2',
        )}
      >
        {!wide && (
          <h2 id={titleId} className="shrink-0 whitespace-nowrap px-3 pb-2 pt-2 text-[15px] leading-6 font-medium">
            {title}
          </h2>
        )}
        <div className="scroll-quiet flex min-h-0 flex-col gap-0.5 overflow-y-auto">
          {panel ? children : entries}
        </div>
        {panel && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line pt-1.5">
            {onReset && (
              <Button
                variant="secondary"
                size="small"
                icon={RotateCcw}
                disabled={resetDisabled}
                onClick={onReset}
              >
                {t('view.reset')}
              </Button>
            )}
            <Button variant="primary" size="small" onClick={onClose}>
              {t('common.ok')}
            </Button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
