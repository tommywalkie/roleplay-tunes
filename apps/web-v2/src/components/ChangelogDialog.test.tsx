import type { Changelog } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { ChangelogDialog } from './ChangelogDialog';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

const RELEASES: Changelog['releases'] = [
  { version: '1.0.1', date: '2026-02-01', html: '<ul><li>Newer note</li></ul>' },
  { version: '1.0.0', date: '2026-01-01', html: '<ul><li>First note</li></ul>' },
];

/** Answers GET /api/changelog/en with the given roadmap, and records every call. */
function setup(roadmap: string | null) {
  const body: Changelog = { latest: '1.0.1', releases: RELEASES, roadmap };
  const fetchMock = vi.fn(async (...[url]: [url: string, init?: RequestInit]) => {
    if (url === '/api/changelog/en') return json(200, body);
    if (url === '/api/me/changelog-seen') return json(200, {});
    return json(404, {});
  });
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider initial="en">
        <ChangelogDialog onClose={onClose} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  const seenCalls = () =>
    fetchMock.mock.calls.filter(([url, init]) => url === '/api/me/changelog-seen' && init?.method === 'POST');
  return { user: userEvent.setup(), onClose, fetchMock, seenCalls };
}

describe('ChangelogDialog', () => {
  it('shows the releases without tabs when there is no roadmap', async () => {
    setup(null);
    expect(await screen.findByRole('heading', { name: '1.0.1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '1.0.0' })).toBeInTheDocument();
    expect(screen.getByText('Newer note')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Roadmap' })).not.toBeInTheDocument();
  });

  it('offers Releases and Roadmap tabs, releases first, and switches to the roadmap', async () => {
    const { user } = setup('<ul><li>Planned thing</li></ul>');
    const tabs = await screen.findByRole('radiogroup');
    expect(within(tabs).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Releases', 'Roadmap']);
    expect(within(tabs).getByRole('radio', { name: 'Releases' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('heading', { name: '1.0.1' })).toBeInTheDocument();
    expect(screen.queryByText('Planned thing')).not.toBeInTheDocument();

    await user.click(within(tabs).getByRole('radio', { name: 'Roadmap' }));
    expect(within(tabs).getByRole('radio', { name: 'Roadmap' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Planned thing')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '1.0.1' })).not.toBeInTheDocument();

    await user.click(within(tabs).getByRole('radio', { name: 'Releases' }));
    expect(screen.getByRole('heading', { name: '1.0.1' })).toBeInTheDocument();
    expect(screen.queryByText('Planned thing')).not.toBeInTheDocument();
  });

  it('records the notes as seen once on close, even after reading the roadmap', async () => {
    const { user, onClose, seenCalls } = setup('<p>Planned thing</p>');
    await user.click(await screen.findByRole('radio', { name: 'Roadmap' }));
    // The header's cross and the footer button are both "Close"; the footer one is the last.
    await user.click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(onClose).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(seenCalls()).toHaveLength(1));
  });
});
