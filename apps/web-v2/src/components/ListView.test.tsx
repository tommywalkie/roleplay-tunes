import type { Category, Sound } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '../api/hooks';
import { I18nProvider } from '../i18n';
import { makeMix, makeSound } from '../test/fixtures';
import {
  activeFilterCount,
  applyFilters,
  DEFAULT_FILTERS,
  pageSizeOf,
  readView,
  useListView,
  ViewControl,
  type ListFilters,
} from './ListView';

const SOUND_FILTERS: (keyof ListFilters)[] = ['ownedOnly', 'hideCopyrighted'];
const MIX_FILTERS: (keyof ListFilters)[] = ['ownedOnly'];

const filters = (over: Partial<ListFilters> = {}): ListFilters => ({ ...DEFAULT_FILTERS, ...over });
const ids = (items: { id: string }[]) => items.map((i) => i.id);

beforeEach(() => localStorage.clear());
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('readView', () => {
  const save = (value: string) => localStorage.setItem('roleplay-tunes.view.library', value);

  it('falls back to the defaults with nothing saved', () => {
    expect(readView('library')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS, pageSize: 'auto', kind: 'all' });
  });

  it('falls back to the defaults on unreadable JSON', () => {
    save('{not json');
    expect(readView('library')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS, pageSize: 'auto', kind: 'all' });
  });

  it('replaces an unknown layout and non-boolean filter values with the defaults', () => {
    save(JSON.stringify({ layout: 'mosaic', filters: { ownedOnly: 'yes', hideCopyrighted: null } }));
    expect(readView('library')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS, pageSize: 'auto', kind: 'all' });
  });

  it('keeps valid saved values, per page', () => {
    save(JSON.stringify({ layout: 'list', filters: { ownedOnly: true, hideCopyrighted: true } }));
    expect(readView('library')).toEqual({
      layout: 'list',
      filters: { ownedOnly: true, hideCopyrighted: true },
      pageSize: 'auto',
      kind: 'all',
    });
    // The other page keeps its own view.
    expect(readView('discover')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS, pageSize: 'auto', kind: 'all' });
  });

  it('keeps a saved tiny layout', () => {
    save(JSON.stringify({ layout: 'tiny', filters: DEFAULT_FILTERS }));
    expect(readView('library')).toEqual({ layout: 'tiny', filters: DEFAULT_FILTERS, pageSize: 'auto', kind: 'all' });
  });

  it('keeps the valid parts of a partly valid view', () => {
    localStorage.setItem(
      'roleplay-tunes.view.discover',
      JSON.stringify({ layout: 'compact', filters: { ownedOnly: 'no', hideCopyrighted: true } }),
    );
    expect(readView('discover')).toEqual({
      layout: 'compact',
      filters: { ownedOnly: false, hideCopyrighted: true },
      pageSize: 'auto',
      kind: 'all',
    });
  });

  it('ignores a saved value of the old through-mix filter', () => {
    save(JSON.stringify({ layout: 'list', filters: { ownedOnly: true, throughMix: false, hideCopyrighted: false } }));
    expect(readView('library')).toEqual({
      layout: 'list',
      filters: { ownedOnly: true, hideCopyrighted: false },
      pageSize: 'auto',
      kind: 'all',
    });
  });

  it('keeps a saved kind, and replaces an unknown one with all', () => {
    save(JSON.stringify({ layout: 'list', filters: DEFAULT_FILTERS, kind: 'sounds' }));
    expect(readView('library').kind).toBe('sounds');
    save(JSON.stringify({ layout: 'list', filters: DEFAULT_FILTERS, kind: 'scenes' }));
    expect(readView('library').kind).toBe('all');
  });

  it('keeps a saved page size, and replaces an unknown one with auto', () => {
    save(JSON.stringify({ layout: 'list', filters: DEFAULT_FILTERS, pageSize: '50' }));
    expect(readView('library').pageSize).toBe('50');
    save(JSON.stringify({ layout: 'list', filters: DEFAULT_FILTERS, pageSize: 'all' }));
    expect(readView('library').pageSize).toBe('all');
    save(JSON.stringify({ layout: 'list', filters: DEFAULT_FILTERS, pageSize: 37 }));
    expect(readView('library').pageSize).toBe('auto');
  });
});

describe('pageSizeOf', () => {
  it('gives the fitted size for auto, the number for a fixed size, and every item for all', () => {
    expect(pageSizeOf('auto', 18, 200)).toBe(18);
    expect(pageSizeOf('10', 18, 200)).toBe(10);
    expect(pageSizeOf('50', 18, 200)).toBe(50);
    expect(pageSizeOf('all', 18, 200)).toBe(200);
    // An empty list still has a page of one, never zero.
    expect(pageSizeOf('all', 18, 0)).toBe(1);
  });
});

describe('activeFilterCount', () => {
  it('is 0 with the defaults', () => {
    expect(activeFilterCount(DEFAULT_FILTERS, SOUND_FILTERS)).toBe(0);
  });

  it('counts each filter that leaves something out', () => {
    expect(activeFilterCount(filters({ ownedOnly: true }), SOUND_FILTERS)).toBe(1);
    expect(activeFilterCount(filters({ hideCopyrighted: true }), SOUND_FILTERS)).toBe(1);
    expect(activeFilterCount(filters({ ownedOnly: true, hideCopyrighted: true }), SOUND_FILTERS)).toBe(2);
  });

  it('never counts sound-only filters where only ownedOnly is offered', () => {
    expect(activeFilterCount(filters({ hideCopyrighted: true }), MIX_FILTERS)).toBe(0);
    expect(activeFilterCount(filters({ ownedOnly: true, hideCopyrighted: true }), MIX_FILTERS)).toBe(1);
  });
});

describe('applyFilters', () => {
  const mine = makeSound({ id: 'mine', access: 'owner' });
  const added = makeSound({ id: 'added', access: 'added' });
  const viaMix = makeSound({ id: 'via', access: 'added' });
  const sounds = [mine, added, viaMix];

  const licensed = (id: string, license: Sound['license']) => makeSound({ id, license });
  const byLicense = [
    licensed('copyrighted', 'private-use'),
    licensed('unknown', 'unknown'),
    licensed('none', null),
    licensed('cc', 'CC BY 4.0'),
  ];

  it('keeps everything with the defaults', () => {
    expect(ids(applyFilters(sounds, DEFAULT_FILTERS, SOUND_FILTERS))).toEqual(['mine', 'added', 'via']);
  });

  it('ownedOnly keeps only what the reader owns', () => {
    expect(ids(applyFilters(sounds, filters({ ownedOnly: true }), SOUND_FILTERS))).toEqual(['mine']);
  });

  it('hideCopyrighted drops only the private-use license', () => {
    expect(ids(applyFilters(byLicense, filters({ hideCopyrighted: true }), SOUND_FILTERS))).toEqual([
      'unknown',
      'none',
      'cc',
    ]);
  });

  it('leaves the sound-only filters out where only ownedOnly is offered', () => {
    const all = [...sounds, ...byLicense];
    expect(ids(applyFilters(all, filters({ hideCopyrighted: true }), MIX_FILTERS))).toEqual(ids(all));
  });

  it('filters mixes by owner', () => {
    const mixes = [makeMix({ id: 'm1', access: 'owner' }), makeMix({ id: 'm2', access: 'added' })];
    expect(ids(applyFilters(mixes, filters({ ownedOnly: true }), MIX_FILTERS))).toEqual(['m1']);
  });
});

describe('ViewControl', () => {
  function Harness() {
    const view = useListView('library');
    return (
      <>
        <ViewControl view={view} />
        <output data-testid="layout">{view.layout}</output>
        <output data-testid="kind">{`${view.kind} ${view.shows('sounds')} ${view.shows('mixes')}`}</output>
        <output data-testid="categories">{view.categoryIds.join(',')}</output>
      </>
    );
  }

  const category = (id: string, name: string): Category => ({
    id,
    name,
    color: '#336699',
    icon: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  it('holds the category filter, counted as one filter and cleared by Reset', async () => {
    const { user, open, badge } = setup([category('c1', 'Forest'), category('c2', 'Tavern')]);
    let panel = await open();
    const group = panel.getByRole('group', { name: 'Filter by category' });
    await user.click(within(group).getByRole('button', { name: 'Forest' }));
    await user.click(within(group).getByRole('button', { name: 'Tavern' }));
    expect(screen.getByTestId('categories')).toHaveTextContent('c1,c2');
    expect(badge()).toHaveTextContent('1');
    panel = within(screen.getByRole('dialog', { name: 'Display and filters' }));
    await user.click(panel.getByRole('button', { name: 'Reset filters' }));
    expect(screen.getByTestId('categories')).toHaveTextContent('');
    expect(badge()).toBeNull();
  });

  it('narrows to one kind of item, counted as one filter, saved, and put back to All by Reset', async () => {
    const { user, open, badge } = setup();
    const panel = await open();
    const kind = panel.getByRole('radiogroup', { name: 'Kind of item' });
    expect(within(kind).getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'All',
      'Sounds',
      'Mixes',
    ]);
    expect(screen.getByTestId('kind')).toHaveTextContent('all true true');
    await user.click(within(kind).getByRole('radio', { name: 'Mixes' }));
    expect(screen.getByTestId('kind')).toHaveTextContent('mixes false true');
    expect(badge()).toHaveTextContent('1');
    expect(JSON.parse(localStorage.getItem('roleplay-tunes.view.library')!).kind).toBe('mixes');
    await user.click(panel.getByRole('button', { name: 'Reset filters' }));
    expect(screen.getByTestId('kind')).toHaveTextContent('all true true');
    expect(badge()).toBeNull();
  });

  it('shows no category filter while the user has no category', async () => {
    const { open } = setup();
    const panel = await open();
    expect(panel.queryByRole('group', { name: 'Filter by category' })).toBeNull();
    expect(panel.queryByRole('heading', { name: 'Categories' })).toBeNull();
  });

  it('labels every section of the panel', async () => {
    const { open } = setup([category('c1', 'Forest')]);
    const panel = await open();
    expect(panel.getAllByRole('heading').map((h) => h.textContent)).toEqual([
      'Display',
      'Items per page',
      'Kind of item',
      'Categories',
      'Other filters',
    ]);
  });

  // jsdom has no matchMedia; the menu keeps one to choose between drop-down and panel.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  function setup(categories: Category[] = []) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(keys.categories, categories);
    const result = render(
      <QueryClientProvider client={client}>
        <I18nProvider initial="en">
          <Harness />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    const gear = () => screen.getByRole('button', { name: /^Display and filters/ });
    const open = async () => {
      await user.click(gear());
      return within(screen.getByRole('dialog', { name: 'Display and filters' }));
    };
    const badge = () => gear().parentElement!.querySelector('[aria-hidden="true"]:not(svg)');
    return { ...result, user, gear, open, badge };
  }

  it('opens a panel with the display choice and the two filters', async () => {
    const { gear, open, badge } = setup();
    expect(gear()).toHaveAttribute('aria-expanded', 'false');
    expect(badge()).toBeNull();
    const panel = await open();
    expect(gear()).toHaveAttribute('aria-expanded', 'true');

    const display = panel.getByRole('radiogroup', { name: 'Display' });
    expect(within(display).getAllByRole('radio').map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^Classic/),
      expect.stringMatching(/^Compact/),
      expect.stringMatching(/^Tiny/),
      expect.stringMatching(/^List/),
    ]);
    const radios = within(display).getAllByRole('radio');
    expect(radios[0]).toHaveTextContent('Picture, name and details');
    expect(radios[1]).toHaveTextContent('Picture and name only');
    expect(radios[2]).toHaveTextContent('Narrow tiles, more to a row, no menu');
    expect(radios[3]).toHaveTextContent('One row per item, with its description');
    expect(within(display).getByRole('radio', { name: /^Classic/ })).toHaveAttribute('aria-checked', 'true');

    const switches = panel.getAllByRole('switch');
    expect(switches).toHaveLength(2);
    for (const s of switches) expect(s).toBeEnabled();
    expect(panel.getByRole('switch', { name: /^Only mine/ })).toHaveAttribute('aria-checked', 'false');
    expect(panel.getByRole('switch', { name: /^Hide copyrighted sounds/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('a toggle flips its switch and counts on the badge', async () => {
    const { user, gear, open, badge } = setup();
    const panel = await open();
    const hide = panel.getByRole('switch', { name: /^Hide copyrighted sounds/ });
    await user.click(hide);
    expect(hide).toHaveAttribute('aria-checked', 'true');
    expect(badge()).toHaveTextContent('1');
    expect(gear()).toHaveAccessibleName('Display and filters, 1 active');

    const mine = panel.getByRole('switch', { name: /^Only mine/ });
    await user.click(mine);
    expect(mine).toHaveAttribute('aria-checked', 'true');
    expect(badge()).toHaveTextContent('2');
    expect(gear()).toHaveAccessibleName('Display and filters, 2 active');

    await user.click(hide);
    expect(hide).toHaveAttribute('aria-checked', 'false');
    expect(badge()).toHaveTextContent('1');
  });

  it('changes the display from the radio group', async () => {
    const { user, open } = setup();
    const panel = await open();
    await user.click(panel.getByRole('radio', { name: /^List/ }));
    expect(panel.getByRole('radio', { name: /^List/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('layout')).toHaveTextContent('list');
  });

  it('Reset filters puts the defaults back, and is disabled with none active', async () => {
    const { user, open, badge, gear } = setup();
    const panel = await open();
    const reset = panel.getByRole('button', { name: 'Reset filters' });
    expect(reset).toBeDisabled();

    await user.click(panel.getByRole('switch', { name: /^Only mine/ }));
    await user.click(panel.getByRole('switch', { name: /^Hide copyrighted sounds/ }));
    expect(reset).toBeEnabled();
    await user.click(reset);

    for (const s of panel.getAllByRole('switch')) expect(s).toBeEnabled();
    expect(panel.getByRole('switch', { name: /^Only mine/ })).toHaveAttribute('aria-checked', 'false');
    expect(panel.getByRole('switch', { name: /^Hide copyrighted sounds/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(reset).toBeDisabled();
    expect(badge()).toBeNull();
    expect(gear()).toHaveAccessibleName('Display and filters');
  });

  it('saves the choices in this browser and reads them back on a new mount', async () => {
    const first = setup();
    const panel = await first.open();
    await first.user.click(panel.getByRole('radio', { name: /^Compact/ }));
    await first.user.click(panel.getByRole('switch', { name: /^Hide copyrighted sounds/ }));
    const perPage = panel.getByRole('radiogroup', { name: 'Items per page' });
    expect(within(perPage).getByRole('radio', { name: 'Auto' })).toHaveAttribute('aria-checked', 'true');
    await first.user.click(within(perPage).getByRole('radio', { name: '20' }));
    expect(JSON.parse(localStorage.getItem('roleplay-tunes.view.library')!)).toEqual({
      layout: 'compact',
      filters: { ownedOnly: false, hideCopyrighted: true },
      pageSize: '20',
      kind: 'all',
    });
    first.unmount();

    const second = setup();
    expect(screen.getByTestId('layout')).toHaveTextContent('compact');
    // A page size is a display choice, not a filter: the badge still counts one.
    expect(second.badge()).toHaveTextContent('1');
    const again = await second.open();
    expect(again.getByRole('radio', { name: /^Compact/ })).toHaveAttribute('aria-checked', 'true');
    expect(
      within(again.getByRole('radiogroup', { name: 'Items per page' })).getByRole('radio', { name: '20' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(again.getByRole('switch', { name: /^Hide copyrighted sounds/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});
