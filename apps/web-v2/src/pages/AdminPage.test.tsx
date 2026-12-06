import type { AdminPlugin, ContactMessage } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminUser } from '../api/admin';
import { I18nProvider } from '../i18n';
import { makeMe } from '../test/fixtures';
import { AdminPage } from './AdminPage';

const MB = 1024 * 1024;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const empty = () => new Response(null, { status: 204 });

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** Answers each URL from a table and records every call; unknown URLs fail loudly. */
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

const users: AdminUser[] = [
  {
    id: 'u1',
    email: 'gm@example.com',
    name: 'Morgan Vale',
    role: 'admin',
    createdAt: '2026-11-01T10:00:00.000Z',
    banned: null,
    lastActiveAt: '2026-11-15T18:00:00.000Z',
    limitStorageBytes: null,
    limitAudioFileBytes: null,
    limitAudioDurationSec: null,
    limitImageFileBytes: null,
    limitMixItems: null,
    usage: { storageBytes: 125 * MB, sounds: 12, mixes: 3, scenes: 2 },
  },
  {
    id: 'u2',
    email: 'sam@example.com',
    name: 'Sam Reed',
    role: 'user',
    createdAt: '2026-11-02T10:00:00.000Z',
    banned: true,
    lastActiveAt: null,
    limitStorageBytes: 104857600,
    limitAudioFileBytes: null,
    limitAudioDurationSec: null,
    limitImageFileBytes: null,
    limitMixItems: null,
    usage: { storageBytes: 20 * MB, sounds: 3, mixes: 1, scenes: 1 },
  },
];

const messages: ContactMessage[] = [
  {
    id: 'c1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    message: 'The tavern loop is perfect.\nMore please.',
    createdAt: '2026-11-10T09:00:00.000Z',
    readAt: null,
  },
  {
    id: 'c2',
    name: 'Grace Hopper',
    email: 'grace@example.com',
    message: 'A question about licences.',
    createdAt: '2026-11-09T09:00:00.000Z',
    readAt: '2026-11-09T10:00:00.000Z',
  },
];

const plugins: AdminPlugin[] = [
  {
    id: 'archive',
    folder: 'archive',
    status: 'loaded',
    error: null,
    name: 'Sound Archive',
    version: '1.2.0',
    developer: 'Archivist',
    source: null,
    icon: null,
    repository: null,
    description: {},
    guide: {},
    cachePolicy: {},
    features: ['latest'],
    needs: ['fetch'],
    functions: ['latest', 'download'],
    env: { TOKEN: 'abc' },
  },
  {
    id: 'broken',
    folder: 'broken-folder',
    status: 'failed',
    error: 'manifest.json is missing',
    name: null,
    version: null,
    developer: null,
    source: null,
    icon: null,
    repository: null,
    description: {},
    guide: {},
    cachePolicy: {},
    features: [],
    needs: [],
    functions: [],
    env: {},
  },
];

const routes = (): Record<string, () => Response> => ({
  '/api/admin/plugins': () => json(200, { plugins }),
  '/api/admin/plugins/archive/env': empty,
  '/api/admin/settings': () => json(200, { signupsOpen: false, defaults: makeMe().limits }),
  '/api/admin/usage': () =>
    json(200, {
      current: { audioBytes: 104857600, imageBytes: 10485760, databaseBytes: 1048576, freeBytes: 10737418240 },
      history: [],
    }),
  '/api/admin/users': () => json(200, users),
  '/api/admin/contact': () => json(200, []),
  '/api/admin/settings/signups': empty,
  '/api/admin/settings/defaults': empty,
  '/api/admin/users/u2/role': empty,
  '/api/admin/users/u2/banned': empty,
  '/api/admin/users/u2/limits': empty,
  '/api/admin/users/u2': empty,
  '/api/admin/users/u2/reset-password': () => json(200, { url: 'http://localhost:3000/reset-password?token=abc' }),
});

function renderAdmin() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <AdminPage me={makeMe({ id: 'u1', role: 'admin' })} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

/** The list row for a user, found by its name. */
const rowOf = (name: string) => screen.findByRole('button', { name: new RegExp(name) });

const dialogOf = (name: string) => screen.findByRole('dialog', { name });

/** Tests run without CSS: a dialog under another one is marked on its overlay. */
const shown = (dialog: HTMLElement) => dialog.parentElement!.dataset.dialogState === 'shown';

afterEach(() => vi.unstubAllGlobals());

describe('AdminPage', () => {
  it('lists both users, marks your own account and shows disabled access', async () => {
    stubFetch(routes());
    renderAdmin();
    const morgan = await rowOf('Morgan Vale');
    const sam = await rowOf('Sam Reed');
    expect(within(morgan).getByText('You')).toBeInTheDocument();
    expect(within(sam).queryByText('You')).not.toBeInTheDocument();
    expect(within(sam).getByText(/Disabled/)).toBeInTheDocument();
  });

  it('filters the users by name and by email', async () => {
    stubFetch(routes());
    const user = renderAdmin();
    await rowOf('Morgan Vale');
    const search = screen.getByRole('searchbox', { name: 'Search' });

    await user.type(search, 'reed');
    expect(screen.queryByRole('button', { name: /Morgan Vale/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sam Reed/ })).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'gm@example');
    expect(screen.getByRole('button', { name: /Morgan Vale/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sam Reed/ })).not.toBeInTheDocument();
  });

  it('opens sign-ups with a PUT carrying open true', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    await user.click(await screen.findByRole('radio', { name: 'Open' }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({
          url: '/api/admin/settings/signups',
          method: 'PUT',
          body: { open: true },
        }),
      ),
    );
  });

  it('saves the default limits with the edited one converted to bytes', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    const image = await screen.findByLabelText('Largest image, MB');
    await user.clear(image);
    await user.type(image, '10');
    // The plugins card has a Save of its own: this one is the defaults form's.
    await user.click(within(image.closest('form')!).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({
          url: '/api/admin/settings/defaults',
          method: 'PUT',
          body: {
            limits: {
              storageBytes: 524288000,
              audioFileBytes: 30 * MB,
              audioDurationSec: 600,
              imageFileBytes: 10 * MB,
              mixItems: 50,
            },
          },
        }),
      ),
    );
  });

  it('saves role and access changes for a user without sending limits', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    await user.click(await rowOf('Sam Reed'));
    const dialog = await dialogOf('Sam Reed');

    await user.click(within(dialog).getByRole('radio', { name: 'Administrator' }));
    await user.click(within(dialog).getByRole('radio', { name: 'Enabled' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(calls).toContainEqual(
        expect.objectContaining({ url: '/api/admin/users/u2/role', method: 'PATCH', body: { role: 'admin' } }),
      );
      expect(calls).toContainEqual(
        expect.objectContaining({ url: '/api/admin/users/u2/banned', method: 'PATCH', body: { banned: false } }),
      );
    });
    expect(calls.some((c) => c.url === '/api/admin/users/u2/limits')).toBe(false);
  });

  it('clears a user storage override and sends it as null', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    await user.click(await rowOf('Sam Reed'));
    const dialog = await dialogOf('Sam Reed');

    await user.clear(within(dialog).getByLabelText('Storage, MB'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const call = calls.find((c) => c.url === '/api/admin/users/u2/limits');
      expect(call?.method).toBe('PATCH');
      expect((call?.body as { overrides: { storageBytes: unknown } }).overrides.storageBytes).toBeNull();
    });
  });

  it('creates a password reset link shown in a read-only field', async () => {
    stubFetch(routes());
    const user = renderAdmin();
    await user.click(await rowOf('Sam Reed'));
    const dialog = await dialogOf('Sam Reed');

    await user.click(within(dialog).getByRole('button', { name: 'Create a password reset link' }));
    const link = await within(dialog).findByRole('textbox', { name: 'Create a password reset link' });
    expect(link).toHaveAttribute('readonly');
    expect(link).toHaveValue('http://localhost:3000/reset-password?token=abc');
  });

  it('hides delete for your own account and confirms in a second dialog before deleting another user', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();

    await user.click(await rowOf('Morgan Vale'));
    const own = await dialogOf('Morgan Vale');
    expect(within(own).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await user.click(within(own).getByRole('button', { name: 'Close' }));

    await user.click(await rowOf('Sam Reed'));
    const editor = await dialogOf('Sam Reed');
    await user.click(within(editor).getByRole('button', { name: 'Delete' }));
    let confirm = await dialogOf('Delete');
    expect(within(confirm).getByText('This cannot be undone.')).toBeInTheDocument();
    expect(shown(confirm)).toBe(true);
    expect(shown(editor)).toBe(false);
    expect(editor).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(within(confirm).getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('dialog', { name: 'Delete' })).not.toBeInTheDocument();
    expect(shown(editor)).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(within(editor).getByRole('button', { name: 'Delete' }));
    confirm = await dialogOf('Delete');
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(calls).toContainEqual(expect.objectContaining({ url: '/api/admin/users/u2', method: 'DELETE' })),
    );
  });

  it('lists the contact messages', async () => {
    stubFetch({ ...routes(), '/api/admin/contact': () => json(200, messages) });
    renderAdmin();
    expect(await screen.findByRole('button', { name: /Ada Lovelace/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Grace Hopper/ })).toBeInTheDocument();
  });

  it('marks an unread message read when it is opened, and leaves a read one alone', async () => {
    const calls = stubFetch({ ...routes(), '/api/admin/contact': () => json(200, messages) });
    const user = renderAdmin();

    await user.click(await screen.findByRole('button', { name: /Ada Lovelace/ }));
    const dialog = await dialogOf('Ada Lovelace');
    expect(within(dialog).getByText(/The tavern loop is perfect/)).toBeInTheDocument();
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ url: '/api/admin/contact/c1/read', method: 'PATCH', body: { read: true } }),
      ),
    );
    await user.keyboard('{Escape}');

    await user.click(await screen.findByRole('button', { name: /Grace Hopper/ }));
    await dialogOf('Grace Hopper');
    expect(calls.some((c) => c.url === '/api/admin/contact/c2/read')).toBe(false);
  });

  it('confirms in place before deleting a message', async () => {
    const calls = stubFetch({ ...routes(), '/api/admin/contact': () => json(200, messages) });
    const user = renderAdmin();

    await user.click(await screen.findByRole('button', { name: /Ada Lovelace/ }));
    const dialog = await dialogOf('Ada Lovelace');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Click again to delete' }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ url: '/api/admin/contact/c1', method: 'DELETE' }),
      ),
    );
  });
});

describe('AdminPage plugins', () => {
  /** The list row of a plugin, found by the name it shows. */
  const pluginRow = async (name: string) => within((await screen.findByText(name)).closest('li')!);

  it('lists plugins with no status line, and failed folders with the reason', async () => {
    stubFetch(routes());
    renderAdmin();
    const archive = await pluginRow('Sound Archive');
    expect(archive.getByText('1.2.0 · Archivist')).toBeInTheDocument();
    expect(archive.queryByText(/Not loaded/)).not.toBeInTheDocument();
    expect(archive.queryByText('Loaded')).not.toBeInTheDocument();
    const broken = await pluginRow('broken-folder');
    expect(broken.getByText('Not loaded: manifest.json is missing')).toBeInTheDocument();
  });

  it('says so when the plugins folder holds nothing', async () => {
    stubFetch({ ...routes(), '/api/admin/plugins': () => json(200, { plugins: [] }) });
    renderAdmin();
    expect(await screen.findByText('No plugin folder found')).toBeInTheDocument();
  });

  it('saves the variables with a PUT, dropping rows without a name', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    const archive = await pluginRow('Sound Archive');
    const values = archive.getAllByRole('textbox', { name: 'Value' });
    expect(archive.getAllByRole('textbox', { name: 'Name' })[0]).toHaveValue('TOKEN');
    await user.clear(values[0]);
    await user.type(values[0], 'changed');

    await user.click(archive.getByRole('button', { name: 'Add a variable' }));
    await user.click(archive.getByRole('button', { name: 'Add a variable' }));
    const names = archive.getAllByRole('textbox', { name: 'Name' });
    const allValues = archive.getAllByRole('textbox', { name: 'Value' });
    expect(names).toHaveLength(3);
    await user.type(names[1], '  REGION ');
    await user.type(allValues[1], 'eu');
    // The third row keeps an empty name: it is not sent.
    await user.type(allValues[2], 'orphan value');

    await user.click(archive.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/admin/plugins/archive/env',
        method: 'PUT',
        body: { env: { TOKEN: 'changed', REGION: 'eu' } },
      }),
    );
    expect(await archive.findByText('Saved')).toBeInTheDocument();
  });

  it('removes a variable before saving', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    const archive = await pluginRow('Sound Archive');
    await user.click(archive.getByRole('button', { name: 'Remove TOKEN' }));
    expect(archive.getByText('No variables')).toBeInTheDocument();
    await user.click(archive.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual({ url: '/api/admin/plugins/archive/env', method: 'PUT', body: { env: {} } }),
    );
  });

  it('reloads the plugins with a POST and shows the fresh list', async () => {
    const fresh: AdminPlugin = { ...plugins[0], id: 'fresh', folder: 'fresh', name: 'Fresh Source', env: {} };
    const calls = stubFetch({
      ...routes(),
      '/api/admin/plugins/reload': () => json(200, { plugins: [fresh] }),
    });
    const user = renderAdmin();
    await pluginRow('Sound Archive');
    await user.click(screen.getByRole('button', { name: 'Reload plugins' }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ url: '/api/admin/plugins/reload', method: 'POST' }),
      ),
    );
    expect(await screen.findByText('Fresh Source')).toBeInTheDocument();
    expect(screen.queryByText('Sound Archive')).not.toBeInTheDocument();
  });
});
