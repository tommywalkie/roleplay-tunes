import type { Mix, Sound } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerProvider } from '../audio/player';
import { I18nProvider } from '../i18n';
import { makeFakeEngine, makeMe, makeMix, makeSound } from '../test/fixtures';
import { LibraryPage } from './LibraryPage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const tavern = makeMix({ id: 'm1', name: 'Tavern' });
const rain = makeSound({ id: 's1', name: 'Rain' });

// jsdom has no matchMedia; the menus read it once to choose between drop-down and panel.
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

function renderLibrary({
  sounds = [rain],
  mixes = [tavern],
}: { sounds?: Sound[]; mixes?: Mix[] } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/mixes') return json(200, mixes);
      if (url === '/api/sounds') return json(200, sounds);
      if (url === '/api/scenes' || url === '/api/categories') return json(200, []);
      return new Response(null, { status: 204 });
    }),
  );
  const fake = makeFakeEngine();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <MemoryRouter initialEntries={['/library']}>
          <PlayerProvider sounds={sounds} mixes={mixes} engine={fake.engine}>
            <Routes>
              <Route path="/library" element={<LibraryPage me={makeMe()} />} />
              <Route path="/discover/public" element={<h1>Public library</h1>} />
            </Routes>
          </PlayerProvider>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup() };
}

describe('LibraryPage', () => {
  it('lists the user’s sounds and mixes together', async () => {
    renderLibrary();
    const list = await screen.findByRole('list', { name: '1 mix 1 sound' });
    expect(within(list).getByText('Tavern')).toBeInTheDocument();
    expect(within(list).getByText('Rain')).toBeInTheDocument();
  });

  it('narrows to sounds from the filters menu, never with a switch on the page', async () => {
    const { user } = renderLibrary();
    await screen.findByText('Tavern');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Display and filters/ }));
    const kind = within(screen.getByRole('radiogroup', { name: 'Kind of item' }));
    await user.click(kind.getByRole('radio', { name: 'Sounds' }));
    expect(screen.getByText('Rain')).toBeInTheDocument();
    expect(screen.queryByText('Tavern')).not.toBeInTheDocument();
  });

  it('has one New button, whose menu offers an upload, a mix or a playlist', async () => {
    const { user } = renderLibrary();
    await screen.findByText('Tavern');
    const create = screen.getByRole('button', { name: 'New' });
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New playlist' })).not.toBeInTheDocument();
    expect(create).toHaveAttribute('aria-haspopup', 'menu');
    expect(create).toHaveAttribute('aria-expanded', 'false');
    await user.click(create);
    expect(create).toHaveAttribute('aria-expanded', 'true');

    const menu = within(screen.getByRole('menu', { name: 'New' }));
    expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^Upload/),
      expect.stringMatching(/^New mix/),
      expect.stringMatching(/^New playlist/),
    ]);
  });

  it('keeps its pager on screen, except with every item on one page', async () => {
    renderLibrary();
    await screen.findByText('Tavern');
    expect(screen.getByRole('navigation', { name: 'Pages' })).toBeInTheDocument();
  });

  it('shows no pager with All items per page', async () => {
    localStorage.setItem('roleplay-tunes.view.library', JSON.stringify({ pageSize: 'all' }));
    renderLibrary();
    await screen.findByText('Tavern');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('sends an empty library to what others share in Discover', async () => {
    const { user } = renderLibrary({ sounds: [], mixes: [] });
    expect(
      await screen.findByRole('heading', { name: 'Your library is empty' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Browse what others share' }));
    expect(await screen.findByRole('heading', { name: 'Public library' })).toBeInTheDocument();
  });
});
