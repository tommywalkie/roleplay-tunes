import type { Downloader, DownloaderItem, DownloaderPage } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { Discover } from './Discover';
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

afterEach(() => vi.unstubAllGlobals());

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
  features: [],
  functions: ['latest'],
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

function renderDiscover() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <ToastProvider>
          <Discover />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const list = (...downloaders: Downloader[]) => () => json(200, { downloaders });

describe('Discover', () => {
  it('says no source is installed when the server has no plugin', async () => {
    stubFetch({ '/api/downloaders': list() });
    renderDiscover();
    expect(await screen.findByText('No sources installed')).toBeInTheDocument();
  });

  it('shows the source picker only with two plugins or more', async () => {
    stubFetch({
      '/api/downloaders': list(downloader()),
      '/api/downloaders/src/latest': () => json(200, page([track()])),
    });
    renderDiscover();
    await screen.findByText('Night rain');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Source One' })).not.toBeInTheDocument();
  });

  it('switches source with the picker', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader(), downloader({ id: 'two', name: 'Source Two' })),
      '/api/downloaders/src/latest': () => json(200, page([track()])),
      '/api/downloaders/two/latest': () => json(200, page([track({ id: 'x', title: 'Wind howl' })])),
    });
    const user = renderDiscover();
    await screen.findByText('Night rain');
    const picker = screen.getByRole('radiogroup', { name: 'Source' });
    expect(within(picker).getByRole('radio', { name: 'Source One' })).toBeChecked();
    await user.click(within(picker).getByRole('radio', { name: 'Source Two' }));
    expect(await screen.findByText('Wind howl')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/two/latest');
  });

  it('ends a track subtitle with its length and size, when the source gives them', async () => {
    stubFetch({
      '/api/downloaders': list(downloader()),
      '/api/downloaders/src/latest': () =>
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
      '/api/downloaders': list(downloader({ functions: ['latest'] })),
      '/api/downloaders/src/latest': () => json(200, page([track()])),
    });
    renderDiscover();
    await screen.findByText('Night rain');
    expect(screen.queryByRole('button', { name: 'Listen to Night rain' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save Night rain to my sounds' })).not.toBeInTheDocument();
  });

  it('previews a track through the server when the plugin exports preview', async () => {
    const played = stubAudio();
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['latest', 'preview'] })),
      '/api/downloaders/src/latest': () => json(200, page([track({ id: 'a/b c' })])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () => json(200, page([listed])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'preview'] })),
      '/api/downloaders/src/latest': () => json(200, page(items)),
    });
    renderDiscover();
    await screen.findByText('Forest album');
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    // An album is never previewed itself.
    expect(screen.queryByRole('button', { name: 'Listen to Forest album' })).not.toBeInTheDocument();
  });

  it('opens an album and lists its tracks when the plugin exports getAlbum', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['latest', 'getAlbum', 'download'] })),
      '/api/downloaders/src/latest': () =>
        json(200, page([track({ id: 'al/1', kind: 'album', title: 'Forest album' }), track()])),
      '/api/downloaders/src/albums/al%2F1': () =>
        json(200, {
          album: track({ id: 'al/1', kind: 'album', title: 'Forest album' }),
          tracks: page([track({ id: 'f1', title: 'Owl call', albumId: 'al/1' })]),
        }),
    });
    const user = renderDiscover();
    await screen.findByText('Forest album');
    const opens = screen.getAllByRole('button', { name: 'Open' });
    expect(opens).toHaveLength(1);
    await user.click(opens[0]);
    expect(await screen.findByText('Owl call')).toBeInTheDocument();
    expect(screen.getByText('1 track')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/albums/al%2F1');
    await user.click(screen.getByRole('button', { name: 'Back to the results' }));
    expect(await screen.findByText('Night rain')).toBeInTheDocument();
  });

  it('switches between latest and albums only when the plugin exports both', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['latest', 'listAlbums'] })),
      '/api/downloaders/src/latest': () => json(200, page([track()])),
      '/api/downloaders/src/albums': () =>
        json(200, page([track({ id: 'al1', kind: 'album', title: 'Cave album' })])),
    });
    const user = renderDiscover();
    await screen.findByText('Night rain');
    expect(calls.some((c) => c.url === '/api/downloaders/src/albums')).toBe(false);
    await user.click(screen.getByRole('radio', { name: 'Albums' }));
    expect(await screen.findByText('Cave album')).toBeInTheDocument();
    expect(screen.queryByText('Night rain')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Latest' }));
    expect(await screen.findByText('Night rain')).toBeInTheDocument();
  });

  it('has no latest and albums switch with only one of them', async () => {
    stubFetch({
      '/api/downloaders': list(downloader({ functions: ['listAlbums'] })),
      '/api/downloaders/src/albums': () =>
        json(200, page([track({ id: 'al1', kind: 'album', title: 'Cave album' })])),
    });
    renderDiscover();
    expect(await screen.findByText('Cave album')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Latest' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Albums' })).not.toBeInTheDocument();
  });

  it('asks for the next page with its cursor on Show more', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader()),
      '/api/downloaders/src/latest': () => json(200, page([track()], 'next page/2')),
      '/api/downloaders/src/latest?cursor=next%20page%2F2': () =>
        json(200, page([track({ id: 't2', title: 'Thunder roll' })])),
    });
    const user = renderDiscover();
    await screen.findByText('Night rain');
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Thunder roll')).toBeInTheDocument();
    expect(screen.getByText('Night rain')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain('/api/downloaders/src/latest?cursor=next%20page%2F2');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument());
  });

  it('loads covers through the plugin only when it exports cover', async () => {
    const coverUrl = 'https://cdn.example/covers/a b.jpg?size=1';
    stubFetch({
      '/api/downloaders': list(
        downloader({ id: 'proxied', name: 'Proxied', functions: ['latest', 'cover'] }),
        downloader({ id: 'direct', name: 'Direct', functions: ['latest'] }),
      ),
      '/api/downloaders/proxied/latest': () => json(200, page([track({ coverUrl })])),
      '/api/downloaders/direct/latest': () => json(200, page([track({ id: 'd1', title: 'Direct rain', coverUrl })])),
    });
    const user = renderDiscover();
    const row = (await screen.findByText('Night rain')).closest('li')!;
    expect(row.querySelector('img')).toHaveAttribute(
      'src',
      `/api/downloaders/proxied/cover?url=${encodeURIComponent(coverUrl)}`,
    );
    await user.click(screen.getByRole('radio', { name: 'Direct' }));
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () => json(200, page([listed])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () => json(200, page([track()])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download', 'getTrack'] })),
      '/api/downloaders/src/latest': () => json(200, page([listed])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () => json(200, page([listed])),
    });
    const { dialog } = await openPreview();
    expect(within(dialog).getByText('Source One')).toBeInTheDocument();
    expect(within(dialog).queryByText(/·/)).not.toBeInTheDocument();
  });

  it('closes on Cancel without saving anything', async () => {
    const calls = stubFetch({
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () => json(200, page([listed])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () => json(200, page([listed])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () => json(200, page([listed])),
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () =>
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
      '/api/downloaders': list(downloader({ functions: ['latest', 'download'] })),
      '/api/downloaders/src/latest': () =>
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
