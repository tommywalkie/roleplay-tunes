import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { Pagination, usePages } from './Page';

const ITEMS = Array.from({ length: 45 }, (_, i) => i);

function Harness({ items, pinned }: { items: number[]; pinned: boolean }) {
  const pages = usePages(items, 'key');
  return (
    <>
      <Pagination pages={pages} pinned={pinned} toTop />
      <output aria-label="page">{pages.page + 1}</output>
    </>
  );
}

const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
let now = 1_000;

beforeEach(() => {
  sessionStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 400 });
  now = 1_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
  if (originalInnerWidth) Object.defineProperty(window, 'innerWidth', originalInnerWidth);
  vi.restoreAllMocks();
});

function setup({ items = ITEMS, pinned = true }: { items?: number[]; pinned?: boolean } = {}) {
  const main = document.createElement('main');
  const scrollTo = vi.fn();
  main.scrollTo = scrollTo as unknown as typeof main.scrollTo;
  document.body.appendChild(main);
  const result = render(
    <I18nProvider initial="en">
      <Harness items={items} pinned={pinned} />
    </I18nProvider>,
    { container: main },
  );
  const page = () => Number(screen.getByRole('status', { hidden: true }).textContent);
  return { main, scrollTo, page, ...result };
}

/** One finger down at `from`, up at `to`, `ms` later. */
function swipe(
  target: Element,
  from: { x: number; y: number },
  to: { x: number; y: number },
  ms = 100,
) {
  fireEvent.touchStart(target, { touches: [{ clientX: from.x, clientY: from.y }] });
  now += ms;
  fireEvent.touchEnd(target, { changedTouches: [{ clientX: to.x, clientY: to.y }] });
}

const next = (target: Element) => swipe(target, { x: 300, y: 200 }, { x: 150, y: 210 });
const previous = (target: Element) => swipe(target, { x: 100, y: 200 }, { x: 250, y: 210 });

describe('Pagination swipe', () => {
  it('turns to the next page on a right-to-left swipe and scrolls to the top', () => {
    const { main, scrollTo, page } = setup();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    next(main);
    expect(page()).toBe(2);
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
  });

  it('goes back a page on a left-to-right swipe, and does nothing on the first page', () => {
    const { main, scrollTo, page } = setup();
    previous(main);
    expect(page()).toBe(1);
    expect(scrollTo).not.toHaveBeenCalled();
    next(main);
    expect(page()).toBe(2);
    previous(main);
    expect(page()).toBe(1);
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  });

  it('does not go past the last page', () => {
    const { main, scrollTo, page } = setup();
    next(main);
    next(main);
    expect(page()).toBe(3);
    scrollTo.mockClear();
    next(main);
    expect(page()).toBe(3);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('ignores a swipe that is too short, too vertical or too slow', () => {
    const { main, scrollTo, page } = setup();
    swipe(main, { x: 300, y: 200 }, { x: 260, y: 200 });
    expect(page()).toBe(1);
    swipe(main, { x: 100, y: 200 }, { x: 180, y: 300 });
    expect(page()).toBe(1);
    swipe(main, { x: 300, y: 200 }, { x: 150, y: 210 }, 801);
    expect(page()).toBe(1);
    expect(scrollTo).not.toHaveBeenCalled();
    // The same swipe within the time limit does turn the page.
    swipe(main, { x: 300, y: 200 }, { x: 150, y: 210 }, 800);
    expect(page()).toBe(2);
  });

  it('ignores a swipe that starts within 24px of either screen edge', () => {
    const { main, page } = setup();
    swipe(main, { x: 10, y: 200 }, { x: 200, y: 200 });
    expect(page()).toBe(1);
    swipe(main, { x: 390, y: 200 }, { x: 200, y: 200 });
    expect(page()).toBe(1);
  });

  it('ignores a swipe that starts on a slider or in a row that scrolls sideways', () => {
    const { main, page } = setup();
    const slider = document.createElement('input');
    slider.type = 'range';
    main.appendChild(slider);
    next(slider);
    expect(page()).toBe(1);

    const row = document.createElement('div');
    row.style.overflowX = 'auto';
    Object.defineProperty(row, 'scrollWidth', { configurable: true, value: 800 });
    Object.defineProperty(row, 'clientWidth', { configurable: true, value: 300 });
    const tile = document.createElement('span');
    row.appendChild(tile);
    main.appendChild(row);
    next(tile);
    expect(page()).toBe(1);
  });

  it('ignores a two-finger touch', () => {
    const { main, page } = setup();
    fireEvent.touchStart(main, {
      touches: [
        { clientX: 300, clientY: 200 },
        { clientX: 320, clientY: 220 },
      ],
    });
    now += 100;
    fireEvent.touchEnd(main, { changedTouches: [{ clientX: 150, clientY: 210 }] });
    expect(page()).toBe(1);
  });

  it('does nothing when the pager is not pinned', () => {
    const { main, scrollTo, page } = setup({ pinned: false });
    next(main);
    expect(page()).toBe(1);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does nothing when the list fits on one page', () => {
    const { main, scrollTo, page } = setup({ items: ITEMS.slice(0, 10) });
    next(main);
    previous(main);
    expect(page()).toBe(1);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('removes its listeners on unmount', () => {
    const { main, scrollTo, unmount } = setup();
    const remove = vi.spyOn(main, 'removeEventListener');
    act(() => unmount());
    const removed = remove.mock.calls.map(([type]) => type);
    expect(removed).toEqual(expect.arrayContaining(['touchstart', 'touchend', 'touchcancel']));
    expect(() => next(main)).not.toThrow();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
