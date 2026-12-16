import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { render, screen, within } from '@testing-library/react';

import userEvent from '@testing-library/user-event';

import { MemoryRouter } from 'react-router';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';

import { ToastProvider } from './components/Toasts';

import { I18nProvider } from './i18n';

import type { DiscoverCatalog } from '@dnd/shared';

import { makeFakeEngine, makeMe, makeSound } from './test/fixtures';

// One fake engine for the whole file: the player keeps a single shared engine at module level.
let fakeEngine: ReturnType<typeof makeFakeEngine> | undefined;
function getFake() {
  fakeEngine ??= makeFakeEngine();
  return fakeEngine;
}

vi.mock('@dnd/audio-engine', async (orig) => ({
  ...(await orig<typeof import('@dnd/audio-engine')>()),
  createAudioEngine: () => getFake().engine,
}));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let signedIn = false;
let role: 'user' | 'admin' = 'user';
let library: DiscoverCatalog = { sounds: [], mixes: [] };

/** Answers each URL from a table; unknown URLs fail loudly. */
function stubFetch() {
  const routes: Record<string, (init?: RequestInit) => Response> = {
    '/api/me': () =>
      signedIn
        ? json(200, makeMe({ role, name: 'Ada Lovelace', email: 'ada@example.com' }))
        : json(401, { error: { code: 'unauthorized', message: 'Sign in required' } }),
    '/api/sounds': () => json(200, []),
    '/api/mixes': () => json(200, []),
    '/api/scenes': () => json(200, []),
    '/api/discover': () => json(200, library),
    '/api/downloaders': () => json(200, { downloaders: [] }),
    '/api/categories': () => json(200, []),
    '/api/library/sounds/pub1': () => new Response(null, { status: 204 }),
    '/api/settings/public': () => json(200, { signupsOpen: false }),
    '/api/terms/en': () => json(200, { enabled: false, updatedAt: null, html: '' }),
    '/api/changelog/en': () => json(200, { latest: null, releases: [], roadmap: null }),
    '/api/auth/sign-out': () => {
      signedIn = false;
      return json(200, { success: true });
    },
  };
  const mock = vi.fn(async (...[url, init]: [url: string, init?: RequestInit]) => {
    const route = routes[url];
    if (!route) throw new Error(`Unexpected request: ${url}`);
    return route(init);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

function renderApp(path = '/menu/settings/general') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  signedIn = false;
  role = 'user';
  library = { sounds: [], mixes: [] };
});

/** Link names of the phone tab bar (the last navigation) and of the rail (the first). */
function navLinks() {
  const [rail, tabs] = screen.getAllByRole('navigation', { name: 'Roleplay Tunes' });
  // The rail nests collapsible groups, so it holds several lists: the first is the
  // top level, the rest are the group children.
  const names = (nav: HTMLElement) =>
    within(nav)
      .getAllByRole('list')
      .flatMap((list) => within(list).getAllByRole('link'))
      .map((link) => link.getAttribute('title') ?? link.textContent);
  const topLevel = (nav: HTMLElement) => {
    const list = within(nav).getAllByRole('list')[0];
    return within(list)
      .getAllByRole('link')
      .map((link) => link.getAttribute('title') ?? link.textContent);
  };
  return { rail: topLevel(rail), railAll: names(rail), tabs: names(tabs) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('App', () => {
  it('shows the sign-in page right after signing out', async () => {
    signedIn = true;
    const fetchMock = stubFetch();
    const user = renderApp('/menu');

    await user.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/sign-out',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('shows the board when a session exists', async () => {
    signedIn = true;
    stubFetch();
    renderApp();

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    const navs = screen.getAllByRole('navigation', { name: 'Roleplay Tunes' });
    expect(
      navs.some((nav) => within(nav).queryByRole('link', { name: 'Library' }) !== null),
    ).toBe(true);
    expect(screen.getByRole('complementary', { name: 'Now playing' })).toBeInTheDocument();
  });

  it('keeps four tabs on phones with Menu last, and Profile and Admin on the rail', async () => {
    signedIn = true;
    role = 'admin';
    stubFetch();
    const user = renderApp('/menu');

    // Wait for the menu page to render before checking navigation.
    await screen.findByRole('button', { name: 'Sign out' });
    const { rail, tabs } = navLinks();
    expect(tabs).toEqual(['Scenes', 'Library', 'Discover', 'Menu']);
    // Profile lives inside the collapsible Menu group, not as a top-level rail item.
    expect(rail).toEqual(['Scenes', 'Library', 'Discover', 'Menu', 'Admin']);
    await user.click(screen.getAllByRole('link', { name: 'Menu' })[0]);
    expect(navLinks().railAll).toEqual(expect.arrayContaining(['Settings']));
  });

  it('shows no admin link to members on the menu, and signs out from there', async () => {
    signedIn = true;
    stubFetch();
    const user = renderApp('/menu');

    expect(await screen.findByRole('link', { name: /Storage, limits, language and AI/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Administration/ })).not.toBeInTheDocument();

    // The name is joined by a non-breaking space so it never wraps.
    for (const credit of screen.getAllByRole('link', { name: /^Tom\s+Bazarnik$/ })) {
      expect(credit).toHaveAttribute('href', 'https://tommywalkie.com/');
    }

    await user.click(screen.getByRole('button', { name: /Install the app/ }));
    expect(screen.getByRole('dialog', { name: 'Install the app' })).toBeInTheDocument();
    expect(screen.getByText('Android, in Chrome')).toBeInTheDocument();
    expect(screen.getByText('iPhone and iPad, in Safari or Chrome')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('lists public items in Discover’s public library and adds one', async () => {
    signedIn = true;
    // The row display, where each item carries its own add button.
    localStorage.setItem('roleplay-tunes.view.discover', JSON.stringify({ layout: 'list' }));
    library = {
      sounds: [
        makeSound({
          id: 'pub1',
          name: 'Harbor bells',
          isPublic: true,
          access: 'available',
          ownerName: 'Grace',
          description: 'Bells across the water',
          license: 'CC BY 4.0',
        }),
        makeSound({ id: 'mine', name: 'My rain', isPublic: true, access: 'owner' }),
      ],
      mixes: [],
    };
    const fetchMock = stubFetch();
    const user = renderApp('/discover/public');

    expect(await screen.findByText('Harbor bells')).toBeInTheDocument();
    expect(screen.getByText('Bells across the water')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'License: CC BY 4.0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My rain is one of yours' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Add Harbor bells to my library' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/library/sounds/pub1',
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('lists the public library first among Discover’s sources, and goes into it', async () => {
    signedIn = true;
    library = { sounds: [makeSound({ id: 'pub1', name: 'Harbor bells', isPublic: true })], mixes: [] };
    stubFetch();
    const user = renderApp('/discover');

    const sources = await screen.findByRole('list', { name: 'Plugins' });
    expect(within(sources).getAllByRole('link')[0]).toHaveTextContent('Public library');
    await user.click(screen.getByRole('link', { name: 'Public library' }));
    expect(await screen.findByRole('heading', { name: 'Public library' })).toBeInTheDocument();
    // The page under Discover names it above its title, and leads back to it.
    expect(screen.getByRole('link', { name: 'Back to Discover' })).toHaveAttribute('href', '/discover');
    expect(await screen.findByText('Harbor bells')).toBeInTheDocument();
  });

  it('sends the old Sounds and Mixes addresses to the Library', async () => {
    signedIn = true;
    stubFetch();
    renderApp('/sounds');

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument();
  });

  it('shows the sign-in page when there is no session', async () => {
    stubFetch();
    renderApp();

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});
