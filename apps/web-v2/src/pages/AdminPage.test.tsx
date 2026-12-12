import type { AdminLocalSource, AdminPlugin, ContactMessage } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminUser } from '../api/admin';
import { ToastProvider } from '../components/Toasts';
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
    features: ['pages'],
    needs: ['fetch'],
    functions: ['listPage', 'searchPage', 'download'],
    pages: [{ id: 'all', name: { en: 'All' }, features: [], metadataFields: [] }],
    trackLicenses: ['CC0 1.0'],
    envFields: [
      { name: 'TOKEN', type: 'password', description: { en: 'API key' }, required: true },
    ],
    enabled: true,
    ready: true,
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
    pages: [],
    trackLicenses: [],
    envFields: [],
    enabled: true,
    ready: true,
    env: {},
  },
  {
    id: 'needs-key',
    folder: 'needs-key',
    status: 'loaded',
    error: null,
    name: 'Needs Key',
    version: '0.1.0',
    developer: 'Dev',
    source: null,
    icon: null,
    repository: null,
    description: {},
    guide: {},
    cachePolicy: {},
    features: ['pages'],
    needs: ['fetch'],
    functions: ['listPage', 'searchPage'],
    pages: [{ id: 'all', name: { en: 'All' }, features: [], metadataFields: [] }],
    trackLicenses: [],
    envFields: [{ name: 'API_KEY', type: 'password', description: { en: 'The source key' }, required: true }],
    enabled: true,
    ready: false,
    env: {},
  },
];

const routes = (): Record<string, () => Response> => ({
  '/api/admin/plugins': () => json(200, { plugins }),
  '/api/admin/plugins/archive/env': empty,
  '/api/admin/plugins/archive/enabled': empty,
  '/api/admin/settings': () =>
    json(200, { signupsOpen: false, defaults: makeMe().limits, languages: ['en', 'fr'] }),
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

describe('AdminPage local folders', () => {
  const music: AdminLocalSource = {
    id: 'ls1',
    name: 'Music',
    description: null,
    path: '/srv/music',
    illustration: { type: 'none' },
    fileCount: 42,
    scanning: false,
    scannedAt: '2026-12-01T10:00:00.000Z',
    scanError: null,
  };
  const folder = (path: string, parent: string | null, folders: string[], audioFiles = 0) => () =>
    json(200, {
      path,
      parent,
      folders: folders.map((name) => ({ name, path: `${path === '/' ? '' : path}/${name}` })),
      audioFiles,
      roots: ['/'],
      root: '/',
    });

  function renderWithToasts() {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <I18nProvider initial="en">
          <ToastProvider>
            <AdminPage me={makeMe({ id: 'u1', role: 'admin' })} />
          </ToastProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );
    return userEvent.setup();
  }

  it('lists each folder with its path and file count', async () => {
    stubFetch({ ...routes(), '/api/admin/local-sources': () => json(200, { sources: [music] }) });
    renderWithToasts();
    const row = within((await screen.findByText('/srv/music')).closest('li')!);
    expect(row.getByText('Music')).toBeInTheDocument();
    expect(row.getByText('42 audio files')).toBeInTheDocument();
  });

  it('rescans a folder with a POST and confirms in a toast', async () => {
    const calls = stubFetch({
      ...routes(),
      '/api/admin/local-sources': () => json(200, { sources: [music] }),
      '/api/admin/local-sources/ls1/rescan': () => json(202, { ...music, scanning: true }),
    });
    const user = renderWithToasts();
    await user.click(await screen.findByRole('button', { name: 'Rescan Music' }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ url: '/api/admin/local-sources/ls1/rescan', method: 'POST' }),
      ),
    );
    expect(
      await screen.findByText('Rescanning Music: only new and changed files are read'),
    ).toBeInTheDocument();
  });

  it('switches drive on a server with several, and shows no drive choice with one', async () => {
    const drive = (root: string, folders: string[]) => () =>
      json(200, {
        path: root,
        parent: null,
        folders: folders.map((name) => ({ name, path: `${root}${name}` })),
        audioFiles: 0,
        roots: ['C:\\', 'D:\\'],
        root,
      });
    stubFetch({
      ...routes(),
      '/api/admin/local-sources': () => json(200, { sources: [] }),
      '/api/admin/folders': drive('C:\\', ['Users']),
      [`/api/admin/folders?path=${encodeURIComponent('D:\\')}`]: drive('D:\\', ['Music']),
    });
    const user = renderWithToasts();
    await user.click(await screen.findByRole('button', { name: 'Add a folder' }));
    await user.click(within(await dialogOf('Add a folder')).getByRole('button', { name: 'Browse' }));
    const picker = await dialogOf('Choose a folder');
    const select = await within(picker).findByRole('combobox', { name: 'Drive' });
    expect(select).toHaveValue('C:\\');
    // At the top of a drive, the drive list is the only place the path shows.
    expect(within(picker).queryByText('C:\\', { selector: 'span' })).not.toBeInTheDocument();
    await user.selectOptions(select, 'D:\\');
    expect(await within(picker).findByRole('button', { name: 'Music' })).toBeInTheDocument();
    expect(within(picker).getByRole('combobox', { name: 'Drive' })).toHaveValue('D:\\');
  });

  it('adds a folder picked by browsing the server, named after it', async () => {
    const calls = stubFetch({
      ...routes(),
      '/api/admin/local-sources': () => json(200, { sources: [] }),
      '/api/admin/folders': folder('/', null, ['srv']),
      [`/api/admin/folders?path=${encodeURIComponent('/srv')}`]: folder('/srv', '/', ['ambience']),
      [`/api/admin/folders?path=${encodeURIComponent('/srv/ambience')}`]: folder(
        '/srv/ambience',
        '/srv',
        [],
        3,
      ),
    });
    const user = renderWithToasts();
    expect(await screen.findByText('No folder yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add a folder' }));
    const editor = await dialogOf('Add a folder');
    expect(within(editor).getByRole('button', { name: 'Save' })).toBeDisabled();

    await user.click(within(editor).getByRole('button', { name: 'Browse' }));
    const picker = await dialogOf('Choose a folder');
    await user.click(await within(picker).findByRole('button', { name: 'srv' }));
    await user.click(await within(picker).findByRole('button', { name: 'ambience' }));
    expect(await within(picker).findByText('3 audio files directly in this folder')).toBeInTheDocument();
    expect(within(picker).queryByRole('combobox', { name: 'Drive' })).not.toBeInTheDocument();
    await user.click(within(picker).getByRole('button', { name: 'Use this folder' }));

    expect(within(editor).getByDisplayValue('/srv/ambience')).toBeInTheDocument();
    expect(within(editor).getByRole('textbox', { name: 'Name' })).toHaveValue('ambience');
    await user.click(within(editor).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({
          url: '/api/admin/local-sources',
          method: 'POST',
          body: expect.objectContaining({ name: 'ambience', path: '/srv/ambience' }),
        }),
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

  it('saves a declared variable with a PUT, as a masked field marked required', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    const archive = await pluginRow('Sound Archive');

    await user.click(archive.getByRole('button', { name: 'Variables' }));
    // The declared field only: labelled with its name, marked required, described, masked.
    const field = archive.getByLabelText(/TOKEN/);
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveValue('abc');
    expect(archive.getByText('API key')).toBeInTheDocument();
    expect(archive.getByText('*')).toBeInTheDocument();

    await user.clear(field);
    await user.type(field, 'changed');
    await user.click(archive.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/admin/plugins/archive/env',
        method: 'PUT',
        body: { env: { TOKEN: 'changed' } },
      }),
    );
    expect(await archive.findByText('Saved')).toBeInTheDocument();
  });

  it('hides the variables editor when the plugin declares no fields', async () => {
    stubFetch(routes());
    renderAdmin();
    const broken = await pluginRow('broken-folder');
    expect(broken.queryByRole('button', { name: 'Variables' })).not.toBeInTheDocument();
    const archive = await pluginRow('Sound Archive');
    expect(archive.getByRole('button', { name: 'Variables' })).toBeInTheDocument();
  });

  it('enables and disables a plugin with a PUT to its enabled setting', async () => {
    const calls = stubFetch(routes());
    const user = renderAdmin();
    const archive = await pluginRow('Sound Archive');
    const toggle = archive.getByRole('radiogroup', { name: 'Enable or disable Sound Archive' });
    expect(within(toggle).getByRole('radio', { name: 'Enabled' })).toBeChecked();
    expect(within(toggle).getByRole('radio', { name: 'Disabled' })).not.toBeChecked();

    await user.click(within(toggle).getByRole('radio', { name: 'Disabled' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/admin/plugins/archive/enabled',
        method: 'PUT',
        body: { enabled: false },
      }),
    );
  });

  it('marks every loaded plugin as ready or not', async () => {
    stubFetch(routes());
    renderAdmin();
    const needsKey = await pluginRow('Needs Key');
    expect(needsKey.getByText('Required variables missing')).toBeInTheDocument();
    expect(needsKey.queryByText('Ready')).not.toBeInTheDocument();
    const archive = await pluginRow('Sound Archive');
    expect(archive.getByText('Ready')).toBeInTheDocument();
    expect(archive.queryByText('Required variables missing')).not.toBeInTheDocument();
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
