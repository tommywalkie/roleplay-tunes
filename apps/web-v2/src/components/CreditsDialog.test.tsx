import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { CreditsDialog } from './CreditsDialog';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Two icon sets, as `scripts/build-icon-libraries.mjs` writes `/icons/index.json`. */
const ICONS = [
  {
    id: 'tabler',
    label: 'Tabler',
    licence: 'MIT — Tabler',
    version: '9.9.9',
    count: 5,
    sample: ['<svg><path d="M0 0h24v24H0z"/></svg>', '<svg><path d="M0 0h24v24H0z"/></svg>'],
  },
  {
    id: 'twemoji',
    label: 'Twemoji',
    licence: 'CC-BY 4.0 — Twitter and contributors',
    version: '1.2.3',
    count: 42,
    sample: ['<svg><path d="M0 0h24v24H0z"/></svg>'],
  },
];

afterEach(() => vi.unstubAllGlobals());

function setup() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url === '/icons/index.json' ? json(200, ICONS) : json(404, {}))),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider initial="en">
        <CreditsDialog onClose={vi.fn()} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('CreditsDialog', () => {
  it('shows the icon sets, fonts, license marks, core libraries and agent skills', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Icons' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fonts' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'License marks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Core libraries' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Agent skills' })).toBeInTheDocument();
    expect(screen.getByText('unslop')).toBeInTheDocument();
  });

  it('shows an icon set by its licence and its icon count below', async () => {
    setup();
    const row = within((await screen.findByText('Tabler')).closest('li')!);
    expect(row.getByText('MIT — Tabler')).toBeInTheDocument();
    expect(row.getByText('5 icons')).toBeInTheDocument();
  });

  it('shows each typeface as "Abc" and lists the core libraries it is built on', async () => {
    setup();
    expect(screen.getAllByText('Abc')).toHaveLength(3);
    // The list is authored in vite.config.ts, one row per project.
    expect(await screen.findByText('React')).toBeInTheDocument();
    expect(screen.getByText('Fastify')).toBeInTheDocument();
    expect(screen.getByText('ioredis')).toBeInTheDocument();
  });
});
