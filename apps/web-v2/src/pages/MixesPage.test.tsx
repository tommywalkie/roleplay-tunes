import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerProvider } from '../audio/player';
import { I18nProvider } from '../i18n';
import { makeFakeEngine, makeMe, makeMix } from '../test/fixtures';
import { MixesPage } from './MixesPage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const tavern = makeMix({ id: 'm1', name: 'Tavern' });

// jsdom has no matchMedia; the menu reads it once to choose between drop-down and panel.
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

function renderMixes() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/mixes') return json(200, [tavern]);
      if (url === '/api/sounds' || url === '/api/scenes' || url === '/api/categories') return json(200, []);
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
        <MemoryRouter>
          <PlayerProvider sounds={[]} mixes={[tavern]} engine={fake.engine}>
            <MixesPage me={makeMe()} />
          </PlayerProvider>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup() };
}

describe('MixesPage', () => {
  it('has one New button, and no separate New playlist one', async () => {
    renderMixes();
    await screen.findByText('Tavern');
    expect(screen.getAllByRole('button', { name: 'New' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'New playlist' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New mix' })).not.toBeInTheDocument();
  });

  it('New opens a menu offering a mix or a playlist', async () => {
    const { user } = renderMixes();
    await screen.findByText('Tavern');
    const create = screen.getByRole('button', { name: 'New' });
    expect(create).toHaveAttribute('aria-haspopup', 'menu');
    expect(create).toHaveAttribute('aria-expanded', 'false');
    await user.click(create);
    expect(create).toHaveAttribute('aria-expanded', 'true');

    const menu = within(screen.getByRole('menu', { name: 'New' }));
    const items = menu.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    expect(menu.getByRole('menuitem', { name: /^New mix/ })).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: /^New playlist/ })).toBeInTheDocument();
  });
});
