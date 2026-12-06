import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { Pagination, usePages } from './Page';

type Pages = ReturnType<typeof usePages>;

/** The `usePages` state the row reads, without the list it pages. */
function makePages(over: Partial<Pages> = {}): Pages {
  return { page: 0, pageCount: 3, setPage: vi.fn(), size: 20, shown: [], motion: '', ...over };
}

function setup(pages: Partial<Pages> = {}, pinned?: boolean, canLoadMore?: boolean, loadingMore?: boolean) {
  const state = makePages(pages);
  render(
    <I18nProvider initial="en">
      <Pagination pages={state} pinned={pinned} canLoadMore={canLoadMore} loadingMore={loadingMore} />
    </I18nProvider>,
  );
  return { pages: state, user: userEvent.setup() };
}

describe('Pagination', () => {
  it('pinned, holds at the foot of the screen and turns the page', async () => {
    const { pages, user } = setup({}, true);
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    expect(nav).toHaveClass('fixed');
    expect(nav).toHaveClass('bg-page');

    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(pages.setPage).toHaveBeenCalledWith(1);
  });

  it('unpinned, stays in the flow with the list it pages', () => {
    setup();
    expect(screen.getByRole('navigation', { name: 'Pages' })).not.toHaveClass('fixed');
  });

  it('renders nothing for a list that fits on one page', () => {
    setup({ pageCount: 1 });
    expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  });

  it('disables Next on the last page when nothing more can load', () => {
    setup({ page: 2, pageCount: 3 }, true);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('keeps Next enabled on the last loaded page while the source can load more, and turns past it', async () => {
    const { pages, user } = setup({ page: 2, pageCount: 3 }, true, true);
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(next).toBeEnabled();
    await user.click(next);
    expect(pages.setPage).toHaveBeenCalledWith(3);
  });

  it('spins and disables Next while the next cursor is being fetched', () => {
    setup({ page: 2, pageCount: 3 }, true, true, true);
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(next).toBeDisabled();
    expect(next.querySelector('svg.lucide-loader-circle.animate-spin')).not.toBeNull();
  });

  it('disables Last too while the next cursor is being fetched', () => {
    setup({ page: 2, pageCount: 3 }, true, false, true);
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled();
  });

  it('jumps to the first and last page, each disabled where it would do nothing', async () => {
    const { pages, user } = setup({ page: 1, pageCount: 3 }, true);
    const first = screen.getByRole('button', { name: 'First page' });
    const last = screen.getByRole('button', { name: 'Last page' });
    expect(first).toBeEnabled();
    expect(last).toBeEnabled();
    await user.click(first);
    expect(pages.setPage).toHaveBeenCalledWith(0);
    await user.click(last);
    expect(pages.setPage).toHaveBeenCalledWith(2);
  });

  it('disables Last on the real last page', () => {
    setup({ page: 2, pageCount: 3 }, true);
    expect(screen.getByRole('button', { name: 'First page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled();
  });

  it('disables First on the first page', () => {
    setup({ page: 0, pageCount: 3 }, true);
    expect(screen.getByRole('button', { name: 'First page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Last page' })).toBeEnabled();
  });

  it('makes Last unavailable while the source can load more: no true last page exists yet', () => {
    setup({ page: 0, pageCount: 3 }, true, true);
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled();
  });

  it('shows a greyed "?" instead of the count while the true last page is not known', () => {
    setup({ page: 2, pageCount: 3 }, true, true);
    expect(screen.getByRole('navigation', { name: 'Pages' })).toHaveTextContent('Page 3 of ?');
    expect(screen.getByText('?')).toHaveClass('text-ink-3');
  });

  it('shows the real count once the last page is reached', () => {
    setup({ page: 2, pageCount: 3 }, true, false);
    const label = screen.getByText('Page 3 of 3');
    expect(label).toHaveClass('text-ink-2');
    expect(screen.queryByText('?')).not.toBeInTheDocument();
  });
});
describe('usePages session memory', () => {
  const ITEMS = Array.from({ length: 45 }, (_, i) => i);

  function Harness({ items, resetKey, size }: { items: number[]; resetKey: string; size?: number }) {
    const pages = usePages(items, resetKey, size);
    return (
      <>
        <output aria-label="page">{pages.page}</output>
        <output aria-label="pageCount">{pages.pageCount}</output>
        <button type="button" onClick={() => pages.setPage(2)}>
          to-page-3
        </button>
        <ul data-testid="shown">
          {pages.shown.map((n) => (
            <li key={n}>Item {n + 1}</li>
          ))}
        </ul>
      </>
    );
  }

  function setup(items: number[] = ITEMS, resetKey = 'key', size?: number) {
    const rendered = render(
      <I18nProvider initial="en">
        <Harness items={items} resetKey={resetKey} size={size} />
      </I18nProvider>,
    );
    const page = () => Number(screen.getByRole('status', { hidden: true, name: 'page' }).textContent);
    const shown = () => within(screen.getByTestId('shown')).queryAllByRole('listitem').map((li) => li.textContent);
    const toPage3 = () => screen.getByRole('button', { name: 'to-page-3' });
    return { page, shown, toPage3, rerenderWith: (nextKey: string, nextItems = items) =>
      rendered.rerender(
        <I18nProvider initial="en">
          <Harness items={nextItems} resetKey={nextKey} />
        </I18nProvider>,
      ), ...rendered };
  }

  beforeEach(() => {
    sessionStorage.clear();
  });

  it('remembers the page per resetKey across an unmount and remount', async () => {
    const user = userEvent.setup();
    const first = setup();
    expect(first.page()).toBe(0);
    await user.click(first.toPage3());
    expect(first.page()).toBe(2);
    expect(sessionStorage.getItem('listing-page:key')).toBe('2');
    first.unmount();

    // Mounted again under the same resetKey, the reader lands on the remembered page.
    const second = setup();
    expect(second.page()).toBe(2);
  });

  it('starts at page 0 under a different resetKey', async () => {
    const user = userEvent.setup();
    const first = setup();
    await user.click(first.toPage3());
    first.unmount();

    const other = setup(ITEMS, 'another-search');
    expect(other.page()).toBe(0);
    expect(sessionStorage.getItem('listing-page:another-search')).toBeNull();
  });

  it('changing resetKey on a mounted listing resets to page 0', async () => {
    const user = userEvent.setup();
    const { page, toPage3, rerenderWith } = setup();
    await user.click(toPage3());
    expect(page()).toBe(2);
    rerenderWith('another-search');
    expect(page()).toBe(0);
  });

  it('caps a remembered page when the list shrinks under it', async () => {
    const user = userEvent.setup();
    const first = setup(ITEMS, 'key');
    await user.click(first.toPage3());
    first.unmount();

    // 25 items make 2 pages: the remembered third page is capped to the last one.
    const shrunk = setup(Array.from({ length: 25 }, (_, i) => i), 'key');
    expect(shrunk.page()).toBe(1);
    shrunk.unmount();

    // 10 items fit on one page: capped to the only page.
    const tiny = setup(Array.from({ length: 10 }, (_, i) => i), 'key');
    expect(tiny.page()).toBe(0);
  });

  it('pages by its size: 40 items at 15 a page make 3 pages, the last one holding the 10 remaining', async () => {
    const user = userEvent.setup();
    const forty = Array.from({ length: 40 }, (_, i) => i);
    const { page, shown, toPage3 } = setup(forty, 'key', 15);
    expect(screen.getByRole('status', { hidden: true, name: 'pageCount' }).textContent).toBe('3');
    expect(shown()).toEqual(Array.from({ length: 15 }, (_, i) => `Item ${i + 1}`));

    await user.click(toPage3());
    expect(page()).toBe(2);
    expect(shown()).toEqual(Array.from({ length: 10 }, (_, i) => `Item ${i + 31}`));
  });
});
