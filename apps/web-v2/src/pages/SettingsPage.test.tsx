import type { Me } from '@dnd/shared';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

import { render, screen, waitFor } from '@testing-library/react';

import userEvent from '@testing-library/user-event';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { useMe } from '../api/hooks';

import { I18nProvider } from '../i18n';

import { makeMe } from '../test/fixtures';

import { MenuProfilePage } from './MenuProfilePage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface Call {
  url: string;
  method: string;
  body: unknown;
}

afterEach(() => vi.unstubAllGlobals());

/**
 * Renders the profile page the way the app does, with `me` read from the query cache, so a
 * change the avatar mutation writes there shows on the page. The server keeps one `me` that
 * the avatar routes change; `failWith` makes those routes fail instead.
 */
function renderProfile(start: Partial<Me> = {}, failWith?: () => Response) {
  let me = makeMe(start);
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (...[url, init]: [url: string, init?: RequestInit]) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body });
      if (url === '/api/me') return json(200, me);
      if (url === '/api/me/avatar') {
        if (failWith) return failWith();
        me = { ...me, avatarUrl: method === 'PUT' ? '/api/images/new-key' : null };
        return json(200, me);
      }
      return new Response(null, { status: 204 });
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  function Host() {
    const current = useMe().data;
    return current ? <MenuProfilePage me={current} /> : null;
  }
  const view = render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <MemoryRouter>
          <Host />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { calls, user: userEvent.setup(), container: view.container };
}

const fileInput = (container: HTMLElement) =>
  container.querySelector<HTMLInputElement>('input[type="file"]')!;

const picture = (container: HTMLElement) => container.querySelector('img');

const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'me.png', { type: 'image/png' });

describe('ProfilePage profile picture', () => {
  it('uploads a chosen file as multipart and shows the new picture', async () => {
    const { calls, user, container } = renderProfile();
    await screen.findByRole('button', { name: 'Choose a picture' });
    expect(picture(container)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();

    const file = png();
    await user.upload(fileInput(container), file);

    await waitFor(() => expect(picture(container)).toHaveAttribute('src', '/api/images/new-key'));
    const put = calls.find((c) => c.url === '/api/me/avatar');
    expect(put?.method).toBe('PUT');
    expect(put?.body).toBeInstanceOf(FormData);
    expect((put!.body as FormData).get('file')).toBe(file);
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  it('offers Remove only with a picture, and Remove sends DELETE and goes back to initials', async () => {
    const { calls, user, container } = renderProfile({
      name: 'Game Master',
      avatarUrl: '/api/images/old-key',
    });
    await user.click(await screen.findByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(picture(container)).toBeNull());
    expect(calls).toContainEqual({ url: '/api/me/avatar', method: 'DELETE', body: undefined });
    expect(screen.getAllByText('GM').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it('shows the translated error when the upload is refused', async () => {
    const { user, container } = renderProfile({}, () =>
      json(415, { error: { code: 'unsupported_type', message: 'Unsupported' } }),
    );
    await screen.findByRole('button', { name: 'Choose a picture' });
    await user.upload(fileInput(container), png());

    expect(await screen.findByRole('alert')).toHaveTextContent('This file type is not supported');
    expect(picture(container)).toBeNull();
  });
});
