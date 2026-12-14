import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

import { render, screen, waitFor } from '@testing-library/react';

import userEvent from '@testing-library/user-event';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';

import { makeMe } from '../test/fixtures';

import { AdminPage } from './AdminPage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface Call {
  url: string;
  method: string;
  body: unknown;
}

function stubFetch(routes: Record<string, () => Response>) {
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

const settings = {
  signupsOpen: true,
  defaults: {
    storageBytes: 500 * 1024 * 1024,
    audioFileBytes: 30 * 1024 * 1024,
    audioDurationSec: 600,
    imageFileBytes: 5 * 1024 * 1024,
    mixItems: 50,
  },
  languages: ['en'],
};

const usage = {
  current: {
    audioBytes: 1024 * 1024 * 100,
    imageBytes: 1024 * 1024 * 20,
    databaseBytes: 1024 * 1024 * 5,
    freeBytes: 1024 * 1024 * 1024,
  },
  history: [],
};

function renderAdmin() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <MemoryRouter>
          <AdminPage me={makeMe({ role: 'admin' })} />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('AdminPage overview', () => {
  it('shows the server disk and the sign-ups toggle', async () => {
    stubFetch({
      '/api/admin/settings': () => json(200, settings),
      '/api/admin/usage': () => json(200, usage),
    });
    renderAdmin();

    expect((await screen.findAllByRole('heading', { name: 'Administration' })).length).toBeGreaterThan(0);
    expect(await screen.findByText('Server disk')).toBeInTheDocument();
    expect(screen.getByText('Sign-ups')).toBeInTheDocument();
    // Sign-ups are open: the "Open" segment is selected.
    expect(screen.getByRole('radio', { name: 'Open' })).toBeChecked();
  });

  it('toggles sign-ups closed', async () => {
    const calls = stubFetch({
      '/api/admin/settings': () => json(200, settings),
      '/api/admin/usage': () => json(200, usage),
      '/api/admin/settings/signups': () => new Response(null, { status: 204 }),
    });
    const user = userEvent.setup();
    renderAdmin();

    await screen.findByText('Sign-ups');
    await user.click(screen.getByRole('radio', { name: 'Closed' }));

    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/admin/settings/signups',
        method: 'PUT',
        body: { open: false },
      }),
    );
  });
});
