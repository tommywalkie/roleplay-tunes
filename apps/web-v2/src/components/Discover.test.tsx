import type { Downloader, DownloaderItem, DownloaderPage } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreviewProvider } from '../audio/previews';
import { I18nProvider } from '../i18n';
import { AlbumPage } from '../pages/AlbumPage';
import { DiscoverPage } from '../pages/DiscoverPage';
import { SourcePage, SourcePageBrowse } from '../pages/SourcePage';
import { ToastProvider } from './Toasts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** Answers each URL from a table and records every call; unknown URLs fail loudly. */
function stubFetch(routes: Record<string, () => Response | Promise<Response>>) {
  const calls: Call[] = [];
  const mock = vi.fn(async (...[url, init]: [url: string, init?: RequestInit]) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const route = routes[url];
    if (!route) throw new Error(`Unexpected request: ${url}`);
    return route();
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

/** The previews started, by URL: jsdom cannot play audio. */
function stubAudio() {
  const played: string[] = [];
  class FakeAudio extends EventTarget {
    constructor(readonly src: string) {
      super();
    }
    play() {
      played.push(this.src);
      return Promise.resolve();
    }
    pause() {}
  }
  vi.stubGlobal('Audio', FakeAudio);
  return played;
}

// jsdom has no matchMedia; the menus keep one to choose between drop-down and panel.
beforeEach(() => {
  sessionStorage.clear();
  window.history.pushState({}, '', '/');
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => vi.unstubAllGlobals());

/** The one page every test source declares, unless it overrides `pages`. */
const allPage = { id: 'all', name: { en: 'All' }, features: [], metadataFields: [] };

const downloader = (over: Partial<Downloader> = {}): Downloader => ({
  id: 'src',
  name: 'Source One',
  version: '1.0.0',
  developer: 'Dev',
  source: null,
  icon: null,
  repository: null,
  description: {},
  guide: {},
  cachePolicy: {},
  features: ['pages'],
  functions: ['listPage', 'searchPage'],
  pages: [allPage],
  trackLicenses: [],
  ready: true,
  ...over,
});

const track = (over: Partial<DownloaderItem> = {}): DownloaderItem => ({
  id: 't1',
  kind: 'track',
  title: 'Night rain',
  ...over,
});

const page = (items: DownloaderItem[], nextCursor?: string): DownloaderPage =>
  nextCursor ? { items, nextCursor } : { items };

/** Discover and its pages, opened at `path` (a source's page unless told otherwise). */
function renderDiscover(path = '/discover/sources/src/pages/all') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <ToastProvider>
          <PreviewProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/discover" element={<DiscoverPage />} />
              <Route path="/discover/sources/:id" element={<SourcePage />} />
              <Route path="/discover/sources/:id/pages/:page" element={<SourcePageBrowse />} />
              <Route path="/discover/sources/:id/albums/:albumId" element={<AlbumPage />} />
            </Routes>
          </MemoryRouter>
          </PreviewProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const list = (...downloaders: Downloader[]) => () => json(200, { downloaders });

describe('Discover', () => {
  it('lists the public library first, then every plugin with its own line, each to go into', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(
        downloader({ description: { en: 'Rain and storms', fr: 'Pluie et orages' } }),
        downloader({ id: 'two', name: 'Source Two', icon: 'https://two.example/icon.png' }),
      ),
      '/api/downloaders/two/pages/all': () => json(200, page([track({ id: 'x', title: 'Wind howl' })])),
    });
    const user = renderDiscover('/discover');
    const sources = await screen.findByRole('list', { name: 'Sources' });
    await within(sources).findByText('Source Two');
    const rows = within(sources).getAllByRole('link');
    expect(rows.map((row) => row.querySelector('.font-medium')?.textContent)).toEqual([
      'Public library',
      'Source One',
      'Source Two',
    ]);
    expect(rows[1]).toHaveTextContent('Rain and storms');
    expect(rows[2].querySelector('img')).toHaveAttribute('src', 'https://two.example/icon.png');
    // A favicon is drawn whole, at the size of the line icons of the other rows.
    expect(rows[2].querySelector('img')).toHaveClass('size-5', 'object-contain');
    // Nothing is listed before the reader goes into a source.
    expect(calls.some((c) => c.url.endsWith('/pages/all'))).toBe(false);

    await user.click(within(sources).getByRole('link', { name: 'Source Two' }));
    expect(await screen.findByRole('heading', { name: 'Source Two' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Discover' })).toHaveAttribute('href', '/discover');
    await user.click(screen.getByRole('link', { name: 'All' }));
    expect(await screen.findByText('Wind howl')).toBeInTheDocument();
  });

  it('shows a local folder with its own picture and description', async () => {
    stubFetch({
      '/api/downloaders': list(
        downloader({
          id: 'local-1',
          name: 'Server music',
          kind: 'local',
          description: { en: 'The table’s soundtrack' },
          illustration: { type: 'image', url: '/api/images/folder.webp' },
        }),
      ),
    });
    renderDiscover('/discover');
    const sources = await screen.findByRole('list', { name: 'Sources' });
    const row = (await within(sources).findByText('Server music')).closest('li')!;
    expect(row).toHaveTextContent('The table’s soundtrack');
    expect(row.querySelector('img')).toHaveAttribute('src', '/api/images/folder.webp');
  });

  it('tags each source row with its kind and license tier, and the whole row goes into the source', async () => {
    stubFetch({
      '/api/downloaders': list(
        downloader({ id: 'one', name: 'Source One', trackLicenses: ['CC0 1.0'] }),
        downloader({ id: 'two', name: 'Source Two', trackLicenses: ['CC0 1.0', 'private-use'] }),
        downloader({ id: 'three', name: 'Source Three', trackLicenses: [], ready: false }),
        downloader({ id: 'local-1', name: 'Server music', kind: 'local', trackLicenses: ['CC BY 4.0', 'CC BY-SA 4.0'] }),
      ),
    });
    const user = renderDiscover('/discover');
    const sources = await screen.findByRole('list', { name: 'Sources' });
    await within(sources).findByRole('link', { name: 'Server music' });
    const rows = within(sources).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Public library',
      'Source One',
      'Source Two',
      'Source Three',
      'Server music',
    ]);
    // The public library row has no kind pill: its name already says what it is.
    expect(within(rows[0]).getAllByText('Public library')).toHaveLength(1);
    expect(within(rows[0]).queryByText('Plugin')).not.toBeInTheDocument();
    expect(within(rows[0]).queryByText('Local folder')).not.toBeInTheDocument();
    // A plugin row: the kind pill, the ready pill, the experimental tag, and the license's label.
    const one = within(rows[1]);
    expect(one.getByText('Plugin')).toBeInTheDocument();
    expect(one.getByText('Ready')).toBeInTheDocument();
    expect(one.getByText('Experimental')).toBeInTheDocument();
    expect(one.getByText('CC0 1.0')).toBeInTheDocument();
    // A chevron says the row goes somewhere.
    expect(rows[1].querySelector('svg.lucide-chevron-right')).not.toBeNull();
    // Mixed open and copyrighted licenses: the "various" tier.
    expect(within(rows[2]).getByText('Various licenses')).toBeInTheDocument();
    // No declared licenses: no license pill at all; required keys missing: a "needs setup" pill.
    const three = within(rows[3]);
    expect(three.getByText('Plugin')).toBeInTheDocument();
    expect(three.getByText('Needs setup')).toBeInTheDocument();
    expect(three.queryByText(/licenses|Royalty-free|Copyrighted|CC0|CC BY/)).not.toBeInTheDocument();
    // A local folder: its own kind pill, no ready or experimental tag; royalty-free tier.
    const local = within(rows[4]);
    expect(local.getByText('Local folder')).toBeInTheDocument();
    expect(local.queryByText('Experimental')).not.toBeInTheDocument();
    expect(local.queryByText('Ready')).not.toBeInTheDocument();
    expect(local.queryByText('Needs setup')).not.toBeInTheDocument();
    expect(local.getByText('Royalty-free')).toBeInTheDocument();

    // The whole row goes into the source.
    await user.click(within(sources).getByRole('link', { name: 'Source One' }));
    expect(await screen.findByRole('heading', { name: 'Source One' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Discover' })).toHaveAttribute('href', '/discover');
  });

  it('says so when the address names no loaded source', async () => {
    stubFetch({ '/api/downloaders': list(downloader()) });
    renderDiscover('/discover/sources/gone');
    expect(await screen.findByText('This source is not available')).toBeInTheDocument();
  });

  it('ends a track subtitle with its length and size, when the source gives them', async () => {
    stubFetch({
      '/api/downloaders': list(downloader()),
      '/api/downloaders/src/pages/all': () =>
        json(
          200,
          page([
            track({ artists: 'Rainmaker', year: '1999', durationSec: 205, sizeBytes: 1405092 }),
            track({ id: 't2', title: 'Thunder roll', artists: 'Stormcaller' }),
            track({ id: 't3', title: 'Bare' }),
          ]),
        ),
    });
    renderDiscover();
    const full = within((await screen.findByText('Night rain')).closest('li')!);
    expect(full.getByText('Rainmaker · 1999 · 3:25 · 1.3 MB')).toBeInTheDocument();
    const plain = within(screen.getByText('Thunder roll').closest('li')!);
    expect(plain.getByText('Stormcaller')).toBeInTheDocument();
    expect(plain.queryByText(/\d:\d\d|MB|KB/)).not.toBeInTheDocument();
    const bare = within(screen.getByText('Bare').closest('li')!);
    expect(bare.queryByText(/·|\d:\d\d|MB/)).not.toBeInTheDocument();
  });

  it('offers neither preview nor download when the plugin exports neither', async () => {
    stubFetch({
      '/api/downloaders': list(downloader()),
      '/api/downloaders/src/pages/all': () => json(200, page([track()])),
    });
    renderDiscover();
    await screen.findByText('Night rain');
    expect(screen.queryByRole('button', { name: 'Listen to Night rain' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save Night rain to my sounds' })).not.toBeInTheDocument();
  });

  it('previews a track through the server when the plugin exports preview', async () => {
    const played = stubAudio();
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'preview'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([track({ id: 'a/b c' })])),
    });
    const user = renderDiscover();
    await user.click(await screen.findByRole('button', { name: 'Listen to Night rain' }));
    expect(played).toEqual(['/api/downloaders/src/tracks/a%2Fb%20c/preview']);
    expect(screen.queryByRole('button', { name: 'Save Night rain to my sounds' })).not.toBeInTheDocument();
    // Clicked again, it stops.
    await user.click(screen.getByRole('button', { name: 'Stop Night rain' }));
    expect(screen.getByRole('button', { name: 'Listen to Night rain' })).toBeInTheDocument();
  });

  it('downloads a track with a POST carrying the listed track', async () => {
    const listed = track({ id: 'id/with slash', artists: 'Rainmaker', coverUrl: 'https://cdn.example/c.jpg' });
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([listed])),
      '/api/downloaders/src/tracks/id%2Fwith%20slash/download': () => json(201, { id: 'new-sound' }),
    });
    const user = renderDiscover();
    expect(screen.queryByRole('button', { name: 'Listen to Night rain' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Save Night rain to my sounds' }));
    // Saving opens the preview dialog first; confirming hands it to the server.
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/downloaders/src/tracks/id%2Fwith%20slash/download',
        method: 'POST',
        body: { track: listed },
      }),
    );
    expect(await screen.findByRole('button', { name: 'Night rain is in my sounds' })).toBeDisabled();
  });

  it('offers Open on albums only when the plugin exports getAlbum', async () => {
    const items = [track({ id: 'al1', kind: 'album', title: 'Forest album' }), track()];
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'preview'] })),
      '/api/downloaders/src/pages/all': () => json(200, page(items)),
    });
    renderDiscover();
    await screen.findByText('Forest album');
    expect(screen.queryByRole('link', { name: 'Forest album' })).not.toBeInTheDocument();
    // An album is never previewed itself.
    expect(screen.queryByRole('button', { name: 'Listen to Forest album' })).not.toBeInTheDocument();
  });

  it('opens an album on its own page, under its source, and lists its tracks', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'getAlbum', 'download'] })),
      '/api/downloaders/src/pages/all': () =>
        json(200, page([track({ id: 'al/1', kind: 'album', title: 'Forest album' }), track()])),
      '/api/downloaders/src/albums/al%2F1': () =>
        json(200, {
          album: track({ id: 'al/1', kind: 'album', title: 'Forest album' }),
          tracks: page([track({ id: 'f1', title: 'Owl call', albumId: 'al/1' })]),
        }),
    });
    const user = renderDiscover();
    await screen.findByText('Forest album');
    const opens = screen.getAllByRole('link', { name: 'Forest album' });
    expect(opens).toHaveLength(1);
    await user.click(opens[0]);
    expect(await screen.findByRole('heading', { name: 'Forest album' })).toBeInTheDocument();
    expect(await screen.findByText('Owl call')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/albums/al%2F1');
    await user.click(screen.getByRole('link', { name: 'Back to All' }));
    expect(await screen.findByText('Night rain')).toBeInTheDocument();
  });

  it('heads an album page with its artists, then its year and track count, not its title again', async () => {
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'getAlbum'] })),
      '/api/downloaders/src/albums/al1': () =>
        json(200, {
          album: track({ id: 'al1', kind: 'album', title: 'Awesome Mix', artists: 'Various', year: '2014', trackCount: 12 }),
          tracks: page([track({ id: 'f1', title: 'Hooked on a Feeling', albumId: 'al1' })]),
        }),
    });
    renderDiscover('/discover/sources/src/albums/al1');
    expect(await screen.findByRole('heading', { name: 'Awesome Mix' })).toBeInTheDocument();
    expect(screen.getByText('Various')).toBeInTheDocument();
    expect(screen.getByText('2014 · 12 tracks')).toBeInTheDocument();
    expect(screen.getAllByText('Awesome Mix')).toHaveLength(1);
  });

  it('lists the source’s pages, one row each, and lists nothing before one is chosen', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(
        downloader({
          functions: ['listPage', 'searchPage', 'getAlbum'],
          pages: [allPage, { id: 'albums', name: { en: 'Albums' }, features: [], metadataFields: [] }],
        }),
      ),
      '/api/downloaders/src/pages/albums': () =>
        json(200, page([track({ id: 'al1', kind: 'album', title: 'Cave album' })])),
      '/api/downloaders/src/albums/al1': () =>
        json(200, {
          album: track({ id: 'al1', kind: 'album', title: 'Cave album' }),
          tracks: page([track({ id: 'c1', title: 'Drip', albumId: 'al1' })]),
        }),
    });
    const user = renderDiscover('/discover/sources/src');
    const pages = await screen.findByRole('list', { name: 'What this source offers' });
    expect(
      within(pages)
        .getAllByRole('link')
        .map((row) => row.querySelector('.font-medium')?.textContent),
    ).toEqual(['All', 'Albums']);
    expect(calls.some((c) => c.url.startsWith('/api/downloaders/src/'))).toBe(false);

    await user.click(screen.getByRole('link', { name: 'Albums' }));
    expect(await screen.findByText('Cave album')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Source One' })).toHaveAttribute(
      'href',
      '/discover/sources/src',
    );
    expect(calls.some((c) => c.url === '/api/downloaders/src/pages/all')).toBe(false);

    // An album goes back to the list it was opened from, not to another one.
    await user.click(screen.getByRole('link', { name: 'Cave album' }));
    expect(await screen.findByText('Drip')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Back to Albums' }));
    expect(await screen.findByText('Cave album')).toBeInTheDocument();
  });

  /** A source with the `pages` feature: named pages (with and without pictures) instead of the feature rows. */
  const pagedSource = () =>
    downloader({
      functions: ['listPage', 'searchPage'],
      features: ['pages'],
      guide: { en: 'Mind the loud ones' },
      pages: [
        {
          id: 'field',
          name: { en: 'Field recordings', fr: 'Enregistrements de terrain' },
          description: { en: 'Clips captured outside' },
          features: [],
          metadataFields: [],
          illustration: { type: 'image', url: 'https://cdn.example/field.png' },
        },
        {
          id: 'studio',
          name: { en: 'Studio albums' },
          features: [],
          metadataFields: [],
          illustration: { type: 'icon', iconId: 'lucide:disc-3', svg: '<svg><circle/></svg>' },
        },
        { id: 'plain', name: { en: 'Plain list' }, features: [], metadataFields: [] },
      ],
    });

  it('shows one row per page of a source with pages, in the reader’s language, and no feature rows', async () => {

    const calls = stubFetch({ '/api/downloaders': list(pagedSource()) });
    const user = renderDiscover('/discover/sources/src');
    // The source's guide heads its page, above the rows.
    expect(await screen.findByText('Mind the loud ones')).toBeInTheDocument();
    const features = await screen.findByRole('list', { name: 'What this source offers' });
    const rows = within(features).getAllByRole('link');
    expect(rows.map((row) => row.querySelector('.font-medium')?.textContent)).toEqual([
      'Field recordings',
      'Studio albums',
      'Plain list',
    ]);
    expect(rows[0]).toHaveTextContent('Clips captured outside');
    // A page's image illustration shows in its row, instead of the fallback icon.
    expect(rows[0].querySelector('img')).toHaveAttribute('src', 'https://cdn.example/field.png');
    expect(rows[0].querySelector('.svg-fill')).toBeNull();
    // An icon illustration shows as its svg markup.
    expect(rows[1].querySelector('img')).toBeNull();
    expect(rows[1].querySelector('.svg-fill')?.innerHTML).toContain('<circle');
    // A page without an illustration falls back to the music-note icon.
    expect(rows[2].querySelector('img')).toBeNull();
    expect(rows[2].querySelector('.svg-fill')).toBeNull();
    expect(rows[2].querySelector('svg.lucide-music')).not.toBeNull();
    // Nothing is listed before the reader goes into a page.
    expect(calls.some((c) => c.url.startsWith('/api/downloaders/src/'))).toBe(false);

    await user.click(screen.getByRole('link', { name: 'Field recordings' }));
    expect(await screen.findByRole('heading', { name: 'Field recordings' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Source One' })).toHaveAttribute(
      'href',
      '/discover/sources/src',
    );
  });

  it('renders a page of a source on its own route, listing it, and searching within it', async () => {

    const calls = stubFetch({
      '/api/downloaders': list(pagedSource()),
      '/api/downloaders/src/pages/field': () =>
        json(200, page([track({ id: 'f1', title: 'Stream in the dark' })], 'next-2')),
      '/api/downloaders/src/pages/field?cursor=next-2': () =>
        json(200, page([track({ id: 'f2', title: 'Wind on wire' })])),
      '/api/downloaders/src/pages/field/search?q=wind': () =>
        json(200, page([track({ id: 'f3', title: 'Wind found' })])),
    });
    const user = renderDiscover('/discover/sources/src/pages/field');
    expect(await screen.findByRole('heading', { name: 'Field recordings' })).toBeInTheDocument();
    // The page's own description sits above the listing's search; the source's guide stays on
    // the source's page, not here.
    expect(await screen.findByText('Clips captured outside')).toBeInTheDocument();
    expect(screen.queryByText('Mind the loud ones')).not.toBeInTheDocument();
    expect(await screen.findByText('Stream in the dark')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/pages/field');

    // Next on the last loaded page asks the same page for its next cursor.
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('Wind on wire')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/pages/field?cursor=next-2');

    // Searching within the page goes through its own address.
    await user.type(screen.getByRole('searchbox'), 'wind');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Wind found')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/pages/field/search?q=wind');
  });

  it('searches within a page, and an album opened from the results comes back to them', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'getAlbum'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([track()])),
      '/api/downloaders/src/pages/all/search?q=cave': () =>
        json(200, page([track({ id: 'al1', kind: 'album', title: 'Cave album' })])),
      '/api/downloaders/src/albums/al1': () =>
        json(200, {
          album: track({ id: 'al1', kind: 'album', title: 'Cave album' }),
          tracks: page([track({ id: 'c1', title: 'Drip', albumId: 'al1' })]),
        }),
    });
    const user = renderDiscover('/discover/sources/src/pages/all');
    await screen.findByText('Night rain');
    await user.type(screen.getByRole('searchbox'), 'cave');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Cave album')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Cave album' }));
    expect(await screen.findByText('Drip')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Back to All' }));
    expect(await screen.findByText('Cave album')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('cave');
    expect(calls.filter((c) => c.url === '/api/downloaders/src/pages/all/search?q=cave').length).toBeGreaterThan(0);
  });

  it('loads the next cursor with Next on the last loaded page, then disables it at the real end', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader()),
      '/api/downloaders/src/pages/all': () => json(200, page([track()], 'next page/2')),
      '/api/downloaders/src/pages/all?cursor=next%20page%2F2': () =>
        json(200, page([track({ id: 't2', title: 'Thunder roll' })])),
    });
    const user = renderDiscover();
    await screen.findByText('Night rain');
    // One item loaded with a cursor left: the single page is partial, so Next stays enabled
    // and asks the source for the next cursor before turning.
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(next).toBeEnabled();
    await user.click(next);
    expect(await screen.findByText('Thunder roll')).toBeInTheDocument();
    expect(screen.getByText('Night rain')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/pages/all?cursor=next%20page%2F2');
    // The second page had no cursor: the source is exhausted and Next disables.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled());
  });

  /** Keep jsdom's location in step with the memory router, as a real browser would. */
  const go = async (url: string, click: () => Promise<void>) => {
    window.history.pushState({}, '', url);
    await click();
  };

  it('lands back on the listing page the reader left when returning from an item', async () => {
    const items = Array.from({ length: 24 }, (_, i) => track({ id: `t${i + 1}`, title: `Track ${i + 1}` }));
    items.push(track({ id: 'al1', kind: 'album', title: 'Forest album' }));
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'getAlbum'] })),
      '/api/downloaders/src/pages/all': () => json(200, page(items)),
      '/api/downloaders/src/albums/al1': () =>
        json(200, {
          album: track({ id: 'al1', kind: 'album', title: 'Forest album' }),
          tracks: page([track({ id: 'f1', title: 'Owl call', albumId: 'al1' })]),
        }),
    });
    const user = renderDiscover();
    window.history.pushState({}, '', '/discover/sources/src/pages/all');
    // Page 1 of 2: twenty rows.
    await screen.findByText('Track 1');
    expect(screen.queryByText('Forest album')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('Forest album')).toBeInTheDocument();
    expect(screen.queryByText('Track 1')).not.toBeInTheDocument();

    // Into the album and back: still within the source, so the page is remembered.
    await go('/discover/sources/src/albums/al1', () =>
      user.click(screen.getByRole('link', { name: 'Forest album' })),
    );
    expect(await screen.findByRole('heading', { name: 'Forest album' })).toBeInTheDocument();
    await go('/discover/sources/src/pages/all', () =>
      user.click(screen.getByRole('link', { name: 'Back to All' })),
    );
    expect(await screen.findByText('Forest album')).toBeInTheDocument();
    expect(screen.queryByText('Track 1')).not.toBeInTheDocument();
  });

  it('forgets the remembered listing page when the reader leaves the source', async () => {
    const items = Array.from({ length: 25 }, (_, i) => track({ id: `t${i + 1}`, title: `Track ${i + 1}` }));
    stubFetch({
      '/api/downloaders': list(downloader()),
      '/api/downloaders/src/pages/all': () => json(200, page(items)),
    });
    const user = renderDiscover();
    window.history.pushState({}, '', '/discover/sources/src/pages/all');
    await screen.findByText('Track 1');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('Track 21')).toBeInTheDocument();
    expect(sessionStorage.getItem('listing-page:page:src:all:')).toBe('1');

    // Up to the source, still within it: remembered.
    await go('/discover/sources/src', () =>
      user.click(screen.getByRole('link', { name: 'Back to Source One' })),
    );
    // Out to Discover: the remembered pages of this source are forgotten.
    await go('/discover', () => user.click(screen.getByRole('link', { name: 'Back to Discover' })));
    expect(sessionStorage.getItem('listing-page:page:src:all:')).toBeNull();

    // Back into the source and its listing: page 1 again.
    await go('/discover/sources/src', () =>
      user.click(screen.getByRole('link', { name: 'Source One' })),
    );
    await go('/discover/sources/src/pages/all', () =>
      user.click(screen.getByRole('link', { name: 'All' })),
    );
    expect(await screen.findByText('Track 1')).toBeInTheDocument();
    expect(screen.queryByText('Track 21')).not.toBeInTheDocument();
  });

  it('loads covers through the plugin only when it exports cover', async () => {
    const coverUrl = 'https://cdn.example/covers/a b.jpg?size=1';
    stubFetch({
      '/api/downloaders': list(
        downloader({ id: 'proxied', name: 'Proxied', functions: ['listPage', 'searchPage', 'cover'] }),
        downloader({ id: 'direct', name: 'Direct' }),
      ),
      '/api/downloaders/proxied/pages/all': () => json(200, page([track({ coverUrl })])),
      '/api/downloaders/direct/pages/all': () => json(200, page([track({ id: 'd1', title: 'Direct rain', coverUrl })])),
    });
    const user = renderDiscover('/discover/sources/proxied/pages/all');
    const row = (await screen.findByText('Night rain')).closest('li')!;
    expect(row.querySelector('img')).toHaveAttribute(
      'src',
      `/api/downloaders/proxied/cover?url=${encodeURIComponent(coverUrl)}`,
    );
    await user.click(screen.getByRole('link', { name: 'Back to Proxied' }));
    await user.click(await screen.findByRole('link', { name: 'Back to Discover' }));
    await user.click(await screen.findByRole('link', { name: 'Direct' }));
    await user.click(await screen.findByRole('link', { name: 'All' }));
    const direct = (await screen.findByText('Direct rain')).closest('li')!;
    expect(direct.querySelector('img')).toHaveAttribute('src', coverUrl);
  });
});

describe('Discover download preview', () => {
  const HINT =
    'Saved as your own upload, with these details. It carries on in the background; you can edit it afterwards';
  const NO_COVER = 'No cover: the sound will have no picture';

  const listed = track({
    artists: 'Rainmaker',
    year: '1999',
    album: 'Storms',
    url: 'https://site.example/work',
    license: 'CC0-1.0',
    description: 'Rain on a tin roof',
    coverUrl: 'https://cdn.example/listed.jpg',
  });

  /** An answer held until the test releases it: a download still in flight. */
  function deferred() {
    let release!: (response: Response) => void;
    const promise = new Promise<Response>((resolve) => (release = resolve));
    return { route: () => promise, release };
  }

  const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');

  async function openPreview(name = 'Night rain') {
    const user = renderDiscover();
    await user.click(await screen.findByRole('button', { name: `Save ${name} to my sounds` }));
    return { user, dialog: await screen.findByRole('dialog', { name: 'Save to my sounds' }) };
  }

  it('shows what the sound will get before saving, and posts nothing yet', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([listed])),
    });
    const { dialog } = await openPreview();
    const box = within(dialog);
    expect(box.getByText('Night rain')).toBeInTheDocument();
    expect(box.getByText('Source One')).toBeInTheDocument();
    expect(box.getByText('Rainmaker')).toBeInTheDocument();
    expect(box.getByText('1999')).toBeInTheDocument();
    expect(box.getByText('Storms')).toBeInTheDocument();
    expect(box.getByRole('link', { name: 'site.example' })).toHaveAttribute('href', 'https://site.example/work');
    expect(box.getByText('License')).toBeInTheDocument();
    expect(box.getByRole('button', { name: /^License: / })).toBeInTheDocument();
    expect(box.getByText('Rain on a tin roof')).toBeInTheDocument();
    expect(box.getByText(HINT)).toBeInTheDocument();
    expect(dialog.querySelector('img')).toHaveAttribute('src', 'https://cdn.example/listed.jpg');
    expect(box.queryByText(NO_COVER)).not.toBeInTheDocument();
    // No getTrack: nothing more is asked of the source.
    expect(calls.some((c) => c.url === '/api/downloaders/src/tracks/t1')).toBe(false);
    expect(posts(calls)).toEqual([]);
  });

  it('says the sound will have no picture when the track has no cover', async () => {
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([track()])),
    });
    const { dialog } = await openPreview();
    expect(within(dialog).getByText(NO_COVER)).toBeInTheDocument();
    expect(dialog.querySelector('img')).toBeNull();
  });

  it('shows the fuller details of getTrack over the listed ones but the listed title, and saves them', async () => {
    const full = {
      id: 't1',
      kind: 'track',
      title: 'Night rain (full)',
      game: 'Skyrim',
      description: 'The whole story',
      coverUrl: 'https://cdn.example/full.jpg',
      durationSec: 205,
      sizeBytes: 1405092,
    };
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download', 'getTrack'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([listed])),
      '/api/downloaders/src/tracks/t1': () => json(200, full),
      '/api/downloaders/src/tracks/t1/download': () => json(201, { id: 'new', name: 'Night rain (full)' }),
    });
    const { user, dialog } = await openPreview();
    const box = within(dialog);
    expect(await box.findByText('Skyrim')).toBeInTheDocument();
    // The title stays the one picked from the list.
    expect(box.getByText('Night rain')).toBeInTheDocument();
    expect(box.queryByText('Night rain (full)')).not.toBeInTheDocument();
    // The listed track had no size or length: getTrack's show under the title.
    expect(box.getByText('Source One · 3:25 · 1.3 MB')).toBeInTheDocument();
    expect(box.getByText('The whole story')).toBeInTheDocument();
    expect(box.queryByText('Rain on a tin roof')).not.toBeInTheDocument();
    // What getTrack does not say stays as listed.
    expect(box.getByText('Rainmaker')).toBeInTheDocument();
    expect(dialog.querySelector('img')).toHaveAttribute('src', 'https://cdn.example/full.jpg');
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/tracks/t1');

    await user.click(box.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]).toEqual({
      url: '/api/downloaders/src/tracks/t1/download',
      method: 'POST',
      body: { track: { ...listed, ...full, title: 'Night rain' } },
    });
  });

  it('shows only the source under the title when neither size nor length is known', async () => {
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([listed])),
    });
    const { dialog } = await openPreview();
    expect(within(dialog).getByText('Source One')).toBeInTheDocument();
    expect(within(dialog).queryByText(/·/)).not.toBeInTheDocument();
  });

  it('closes on Cancel without saving anything', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([listed])),
    });
    const { user, dialog } = await openPreview();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Save to my sounds' })).not.toBeInTheDocument(),
    );
    expect(posts(calls)).toEqual([]);
    expect(screen.getByRole('button', { name: 'Save Night rain to my sounds' })).toBeEnabled();
  });

  it('closes at once on Save, downloads in the background, then says it is saved', async () => {
    const answer = deferred();
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([listed])),
      '/api/downloaders/src/tracks/t1/download': answer.route,
    });
    const { user, dialog } = await openPreview();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    // The dialog is gone while the download is still running; the row shows it is busy.
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Save to my sounds' })).not.toBeInTheDocument(),
    );
    expect(posts(calls)).toHaveLength(1);
    expect(posts(calls)[0].body).toEqual({ track: listed });
    expect(screen.getByRole('button', { name: 'Save Night rain to my sounds' })).toBeDisabled();

    answer.release(json(201, { id: 'new', name: 'Rain, saved' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Rain, saved is in your sounds');
    expect(await screen.findByRole('button', { name: 'Night rain is in my sounds' })).toBeDisabled();
  });

  it('says why when the download is refused, and offers it again', async () => {
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () => json(200, page([listed])),
      '/api/downloaders/src/tracks/t1/download': () =>
        json(400, { error: { code: 'quota_exceeded', message: 'Storage limit reached' } }),
    });
    const { user, dialog } = await openPreview();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Could not save Night rain: /);
    expect(await screen.findByRole('button', { name: 'Save Night rain to my sounds' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Night rain is in my sounds' })).not.toBeInTheDocument();
  });

  it('runs two downloads at once, each row busy on its own', async () => {
    const first = deferred();
    const second = deferred();
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () =>
        json(200, page([track(), track({ id: 't2', title: 'Thunder roll' }), track({ id: 't3', title: 'Calm' })])),
      '/api/downloaders/src/tracks/t1/download': first.route,
      '/api/downloaders/src/tracks/t2/download': second.route,
    });
    const { user, dialog } = await openPreview();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Save Thunder roll to my sounds' }));
    const again = await screen.findByRole('dialog', { name: 'Save to my sounds' });
    await user.click(within(again).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(posts(calls)).toHaveLength(2));
    expect(screen.getByRole('button', { name: 'Save Night rain to my sounds' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save Thunder roll to my sounds' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save Calm to my sounds' })).toBeEnabled();

    second.release(json(201, { id: 's2', name: 'Thunder roll' }));
    expect(await screen.findByRole('button', { name: 'Thunder roll is in my sounds' })).toBeDisabled();
    // The other one is still running.
    expect(screen.getByRole('button', { name: 'Save Night rain to my sounds' })).toBeDisabled();
  });

  // One mutation serves every download: each must still report its own end.
  it('reports the end of each of two overlapping downloads', async () => {
    const first = deferred();
    const second = deferred();
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listPage', 'searchPage', 'download'] })),
      '/api/downloaders/src/pages/all': () =>
        json(200, page([track(), track({ id: 't2', title: 'Thunder roll' })])),
      '/api/downloaders/src/tracks/t1/download': first.route,
      '/api/downloaders/src/tracks/t2/download': second.route,
    });
    const { user, dialog } = await openPreview();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Save Thunder roll to my sounds' }));
    const again = await screen.findByRole('dialog', { name: 'Save to my sounds' });
    await user.click(within(again).getByRole('button', { name: 'Save' }));

    first.release(json(201, { id: 's1', name: 'Night rain' }));
    second.release(json(201, { id: 's2', name: 'Thunder roll' }));
    expect(await screen.findByRole('button', { name: 'Night rain is in my sounds' })).toBeDisabled();
    expect(await screen.findByRole('button', { name: 'Thunder roll is in my sounds' })).toBeDisabled();
    expect(screen.getByText('Night rain is in your sounds')).toBeInTheDocument();
  });
});
