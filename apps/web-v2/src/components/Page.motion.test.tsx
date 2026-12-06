import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import { Pagination, usePages } from './Page';

const ITEMS = Array.from({ length: 45 }, (_, i) => `Item ${i + 1}`);

function Harness({
  onFirst,
  onSecond,
}: {
  onFirst?: () => void;
  onSecond?: () => void;
}) {
  const pages = usePages(ITEMS, 'key');
  return (
    <>
      <Pagination pages={pages} pinned toTop />
      <button type="button" onClick={() => pages.setPage(2, onFirst)}>
        to-3
      </button>
      <button type="button" onClick={() => pages.setPage(1, onSecond)}>
        to-2
      </button>
      <ul data-testid="list" className={pages.motion}>
        {pages.shown.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </>
  );
}

function stubMatchMedia(matches: boolean | null) {
  if (matches === null) {
    vi.stubGlobal('matchMedia', undefined);
    return;
  }
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    })),
  );
}

function setup(props: { onFirst?: () => void; onSecond?: () => void } = {}) {
  const main = document.createElement('main');
  const scrollTo = vi.fn();
  main.scrollTo = scrollTo as unknown as typeof main.scrollTo;
  document.body.appendChild(main);
  const result = render(
    <I18nProvider initial="en">
      <Harness {...props} />
    </I18nProvider>,
    { container: main },
  );
  const list = () => screen.getByTestId('list');
  const nextButton = () => screen.getByRole('button', { name: 'Next page', hidden: true });
  const previousButton = () => screen.getByRole('button', { name: 'Previous page', hidden: true });
  return { main, scrollTo, list, nextButton, previousButton, ...result };
}

const onPage1 = () => {
  expect(screen.getByText('Item 1')).toBeInTheDocument();
  expect(screen.getByText('Item 20')).toBeInTheDocument();
  expect(screen.queryByText('Item 21')).not.toBeInTheDocument();
};
const onPage2 = () => {
  expect(screen.getByText('Item 21')).toBeInTheDocument();
  expect(screen.getByText('Item 40')).toBeInTheDocument();
  expect(screen.queryByText('Item 1')).not.toBeInTheDocument();
  expect(screen.queryByText('Item 41')).not.toBeInTheDocument();
};

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  document.querySelectorAll('main').forEach((m) => m.remove());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('usePages motion', () => {
  it.each([
    ['matchMedia is missing', null],
    ['the reader prefers reduced motion', true],
  ] as const)('turns the page at once when %s', (_, matches) => {
    stubMatchMedia(matches);
    const { scrollTo, list, nextButton } = setup();
    onPage1();
    fireEvent.click(nextButton());
    onPage2();
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(list().className).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('commits at once and slides the new page in: no blank flash', () => {
    stubMatchMedia(false);
    const { scrollTo, list, nextButton } = setup();
    expect(list().className).toBe('');
    fireEvent.click(nextButton());
    // The new page is committed immediately; the old one is never blanked out.
    onPage2();
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(list()).toHaveClass('animate-page-next');
    expect(list()).not.toHaveClass('opacity-0');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('slides in from the other side when going back', () => {
    stubMatchMedia(false);
    const { scrollTo, list, nextButton, previousButton } = setup();
    fireEvent.click(nextButton());
    onPage2();

    fireEvent.click(previousButton());
    onPage1();
    expect(list()).toHaveClass('animate-page-previous');
    expect(list()).not.toHaveClass('animate-page-next');
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('two quick setPage calls commit the last target at once', () => {
    stubMatchMedia(false);
    const onFirst = vi.fn();
    const onSecond = vi.fn();
    setup({ onFirst, onSecond });
    fireEvent.click(screen.getByRole('button', { name: 'to-3', hidden: true }));
    fireEvent.click(screen.getByRole('button', { name: 'to-2', hidden: true }));
    onPage2();
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(onSecond).toHaveBeenCalledTimes(1);
    // Each turn commits at once, so each callback fires once.
    expect(onFirst).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Item 41')).not.toBeInTheDocument();
  });

});
