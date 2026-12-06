import type { DownloaderItem } from '@dnd/shared';

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { useState } from 'react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';

import { Listing, ListingPager, useListing } from './Discover';

// Page size 15 for these tests, instead of the 20 the list fits to in a real browser.
vi.mock('./Page', async (importOriginal) => {
  const mod = await importOriginal<typeof import('./Page')>();
  return { ...mod, useFittedRows: () => 15 };
});

const item = (n: number): DownloaderItem => ({ id: `t${n}`, kind: 'track', title: `Item ${n}` });

type Query = Parameters<typeof useListing>[2];

/**
 * A listing of `first` loaded items whose source has one more cursor of `second` items:
 * `fetchNextPage` appends them and ends the source (no third cursor).
 */
function setup({
  first = 40,
  second = 40,
  hasMore = true,
  deferred = false,
  loading = false,
}: {
  first?: number;
  second?: number;
  hasMore?: boolean;
  /** Hold the fetch until `release()` is called, to observe the pager while it loads. */
  deferred?: boolean;
  /** The first page has not arrived yet. */
  loading?: boolean;
} = {}) {
  const fetchNextPage = vi.fn();
  let releaseFetch: (() => void) | undefined;
  function Harness() {
    const [items, setItems] = useState(() => Array.from({ length: first }, (_, i) => item(i + 1)));
    const [hasNextPage, setHasNextPage] = useState(hasMore);
    const [fetching, setFetching] = useState(false);
    fetchNextPage.mockImplementation(() => {
      const arrive = () => {
        setItems((current) => [...current, ...Array.from({ length: second }, (_, i) => item(current.length + i + 1))]);
        setHasNextPage(false);
        setFetching(false);
      };
      if (!deferred) {
        arrive();
        return Promise.resolve();
      }
      setFetching(true);
      return new Promise<void>((resolve) => {
        releaseFetch = () => {
          arrive();
          resolve();
        };
      });
    });
    const query: Query = {
      isLoading: loading,
      isSuccess: true,
      isFetchingNextPage: fetching,
      hasNextPage,
      error: null,
      fetchNextPage,
    };
    const listing = useListing(items, 'paged-listing', query);
    return (
      <>
        <ListingPager listing={listing} />
        <Listing listing={listing} renderItem={(entry) => <li key={entry.id}>{entry.title}</li>} />
      </>
    );
  }
  render(
    <I18nProvider initial="en">
      <Harness />
    </I18nProvider>,
  );
  const next = () => screen.getByRole('button', { name: 'Next page' });
  const previous = () => screen.getByRole('button', { name: 'Previous page' });
  const fetches = () => fetchNextPage.mock.calls.length;
  const release = () => releaseFetch?.();
  // The pager's label is split across nodes when the count is unknown ("Page 1 of ?").
  const pageLabel = (text: string) =>
    expect(screen.getByRole('navigation', { name: 'Pages' })).toHaveTextContent(text);
  return { next, previous, fetches, release, pageLabel, user: userEvent.setup() };
}

beforeEach(() => {
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
});

describe('infinite listing pagination', () => {
  it('turning right into a page the loaded items do not cover loads the next cursor first, then shows the full page', async () => {
    const { next, fetches, pageLabel, user } = setup({ first: 40, second: 40 });
    // 40 items at 15 a page: 3 loaded pages, page 1 showing items 1-15. The source has more,
    // so the count is not final: a greyed "?" instead of the last page number.
    pageLabel('Page 1 of ?');
    expect(screen.getByText('Item 1')).toBeInTheDocument();
    expect(screen.queryByText('Item 16')).not.toBeInTheDocument();

    // Page 2 is fully covered by what loaded: no fetch.
    await user.click(next());
    pageLabel('Page 2 of ?');
    expect(screen.getByText('Item 16')).toBeInTheDocument();
    expect(screen.queryByText('Item 1')).not.toBeInTheDocument();
    expect(fetches()).toBe(0);

    // Page 3 would need items 31-45, but only 31-40 are loaded: fetch the next cursor first.
    await user.click(next());
    expect(fetches()).toBe(1);
    // Once the 40 more arrived and the source ended, the real count is back: page 3 of 6.
    await waitFor(() => pageLabel('Page 3 of 6'));
    expect(screen.getByText('Item 31')).toBeInTheDocument();
    expect(screen.getByText('Item 45')).toBeInTheDocument();
    expect(screen.queryByText('Item 46')).not.toBeInTheDocument();
    expect(screen.queryByText('Item 30')).not.toBeInTheDocument();
  });

  it('keeps Next enabled on the last loaded page while the source has more, and disables it at the real end', async () => {
    const { next, fetches, pageLabel, user } = setup({ first: 30, second: 40 });
    // 30 items make exactly 2 loaded pages; page 2 is the last loaded one, count unknown.
    await user.click(next());
    pageLabel('Page 2 of ?');
    expect(fetches()).toBe(0);
    // The source has more: Next stays usable there (and there is no separate load-more button).
    expect(next()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();

    // Turning past the loaded pages loads first: 70 items make 5 pages, page 3 shows 31-45.
    await user.click(next());
    expect(fetches()).toBe(1);
    await waitFor(() => pageLabel('Page 3 of 5'));
    expect(screen.getByText('Item 31')).toBeInTheDocument();
    expect(screen.getByText('Item 45')).toBeInTheDocument();

    // The source is exhausted now: paging within what loaded never fetches again, and Next
    // disables on the real last page.
    await user.click(next());
    await user.click(next());
    await waitFor(() => pageLabel('Page 5 of 5'));
    expect(fetches()).toBe(1);
    expect(next()).toBeDisabled();
  });

  it('spins and disables Next while the next cursor is being fetched, then turns once it arrives', async () => {
    const { next, fetches, release, pageLabel, user } = setup({ first: 30, second: 40, deferred: true });
    // To the last loaded page: fully covered, no fetch, Next usable, count still unknown.
    await user.click(next());
    pageLabel('Page 2 of ?');
    expect(fetches()).toBe(0);
    expect(next()).toBeEnabled();

    // Turning right into the partial page 3 starts the fetch; the page has not turned yet.
    await user.click(next());
    expect(fetches()).toBe(1);
    await waitFor(() => expect(next()).toBeDisabled());
    expect(next().querySelector('svg.lucide-loader-circle.animate-spin')).not.toBeNull();
    pageLabel('Page 2 of ?');
    expect(screen.queryByText('Item 31')).not.toBeInTheDocument();

    // The cursor arrives: the page turns to 3 of 5, old tail plus what loaded.
    release();
    await waitFor(() => pageLabel('Page 3 of 5'));
    expect(screen.getByText('Item 31')).toBeInTheDocument();
    expect(screen.getByText('Item 45')).toBeInTheDocument();
    expect(screen.queryByText('Item 30')).not.toBeInTheDocument();
    // Not the true end (page 3 of 5, source exhausted): Next is usable again, not spinning.
    expect(next()).toBeEnabled();
    expect(next().querySelector('svg.lucide-loader-circle')).toBeNull();
  });

  it('shows no pager at all while the first page has not arrived', () => {
    setup({ first: 0, loading: true });
    expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  });

  it('does not fetch when paging within fully loaded pages, in either direction', async () => {
    const { next, previous, fetches, user } = setup({ first: 80, hasMore: false });
    // No cursor left: 80 items make 6 full pages, none of them partial.
    expect(screen.getByText('Page 1 of 6')).toBeInTheDocument();
    await user.click(next());
    await user.click(next());
    expect(screen.getByText('Page 3 of 6')).toBeInTheDocument();
    await user.click(previous());
    expect(screen.getByText('Page 2 of 6')).toBeInTheDocument();
    await user.click(next());
    await user.click(next());
    await user.click(next());
    await user.click(next());
    expect(await screen.findByText('Page 6 of 6')).toBeInTheDocument();
    expect(fetches()).toBe(0);
    expect(next()).toBeDisabled();
  });
});
