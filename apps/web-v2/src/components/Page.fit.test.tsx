import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFittedPageSize } from './Page';

function Harness({ count, pager }: { count: number; pager: boolean }) {
  const [grid, setGrid] = useState<HTMLUListElement | null>(null);
  const size = useFittedPageSize(grid);
  return (
    <>
      <ul ref={setGrid}>
        {Array.from({ length: count }, (_, i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
      <output aria-label="size">{size}</output>
      {pager && <nav data-pager="" />}
    </>
  );
}

/** The layout jsdom does not have, read by the stubs below. */
let layout: {
  mainBottom: number;
  gridTop: number;
  pagerTop: number;
  scrollTop: number;
  columns: string;
  rowGap: string;
  tileHeight: number;
};

/** Every ResizeObserver the hook made, with its callback, so a test can fire it. */
let observers: { callback: ResizeObserverCallback; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[];

const FOUR_COLUMNS = '100px 100px 100px 100px';

beforeEach(() => {
  // Tile 120px, gap 8, grid top 50, pager top 600: room 600 - 50 - 12 = 538 → 4 rows.
  layout = {
    mainBottom: 700,
    gridTop: 50,
    pagerTop: 600,
    scrollTop: 0,
    columns: FOUR_COLUMNS,
    rowGap: '8px',
    tileHeight: 120,
  };
  observers = [];

  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element,
  ) {
    switch (this.tagName) {
      case 'MAIN':
        return new DOMRect(0, 0, 400, layout.mainBottom);
      case 'UL':
        return new DOMRect(0, layout.gridTop, 400, 0);
      case 'NAV':
        return new DOMRect(0, layout.pagerTop, 400, 40);
      default:
        return new DOMRect();
    }
  });

  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === 'LI' ? layout.tileHeight : 0;
  });

  const realGetComputedStyle = window.getComputedStyle.bind(window);
  vi.stubGlobal('getComputedStyle', (element: Element, pseudo?: string | null) =>
    element.tagName === 'UL'
      ? ({ gridTemplateColumns: layout.columns, rowGap: layout.rowGap } as CSSStyleDeclaration)
      : realGetComputedStyle(element, pseudo),
  );

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(callback: ResizeObserverCallback) {
        observers.push({ callback, observe: this.observe, disconnect: this.disconnect });
      }
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup({ count = 30, pager = true }: { count?: number; pager?: boolean } = {}) {
  const main = document.createElement('main');
  Object.defineProperty(main, 'scrollTop', {
    configurable: true,
    get: () => layout.scrollTop,
  });
  document.body.appendChild(main);
  const result = render(<Harness count={count} pager={pager} />, { container: main });
  const size = () => Number(screen.getByRole('status', { name: 'size' }).textContent);
  return { main, size, ...result };
}

/** Fire every observer's callback, as a resize would. */
function resize() {
  act(() => {
    for (const { callback } of observers) callback([], {} as ResizeObserver);
  });
}

describe('useFittedPageSize', () => {
  it('fills as many whole rows as fit above the pager, times the columns', () => {
    const { size, unmount } = setup();
    expect(size()).toBe(16);
    unmount();

    layout.columns = '100px 100px';
    const second = setup();
    expect(second.size()).toBe(8);
  });

  it('keeps one row when there is room for less than one', () => {
    layout.pagerTop = 100;
    const { size } = setup();
    expect(size()).toBe(4);
  });

  it("fills down to main's bottom when there is no pager", () => {
    layout.mainBottom = 600;
    const { size } = setup({ pager: false });
    expect(size()).toBe(16);
  });

  it('measures the grid as if main were scrolled to the top', () => {
    layout.scrollTop = 300;
    layout.gridTop = 50 - 300;
    const { size } = setup();
    expect(size()).toBe(16);
  });

  it('stays at 20 until there is something to measure', () => {
    const empty = setup({ count: 0 });
    expect(empty.size()).toBe(20);
    empty.unmount();

    layout.columns = 'none';
    const noColumns = setup();
    expect(noColumns.size()).toBe(20);
    noColumns.unmount();

    layout.columns = FOUR_COLUMNS;
    layout.tileHeight = 0;
    const flat = setup();
    expect(flat.size()).toBe(20);
  });

  it('sizes the page again when the observer reports a resize', () => {
    layout.mainBottom = 600;
    const { main, size } = setup({ pager: false });
    expect(size()).toBe(16);
    expect(observers).toHaveLength(1);
    const observed = observers[0]!.observe.mock.calls.map(([target]) => target);
    expect(observed).toEqual([main, main.querySelector('ul')]);

    // Room 344 - 50 - 12 = 282 → 2 rows.
    layout.mainBottom = 344;
    resize();
    expect(size()).toBe(8);
  });

  it('disconnects the observer on unmount', () => {
    const { unmount } = setup();
    expect(observers).toHaveLength(1);
    expect(observers[0]!.disconnect).not.toHaveBeenCalled();
    act(() => unmount());
    expect(observers[0]!.disconnect).toHaveBeenCalledTimes(1);
  });
});
