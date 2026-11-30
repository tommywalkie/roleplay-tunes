import type { Sound } from '@dnd/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { makeMix, makeSound } from '../test/fixtures';
import {
  activeFilterCount,
  applyFilters,
  DEFAULT_FILTERS,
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
  const save = (value: string) => localStorage.setItem('ambiance.view.sounds', value);

  it('falls back to the defaults with nothing saved', () => {
    expect(readView('sounds')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS });
  });

  it('falls back to the defaults on unreadable JSON', () => {
    save('{not json');
    expect(readView('sounds')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS });
  });

  it('replaces an unknown layout and non-boolean filter values with the defaults', () => {
    save(JSON.stringify({ layout: 'mosaic', filters: { ownedOnly: 'yes', hideCopyrighted: null } }));
    expect(readView('sounds')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS });
  });

  it('keeps valid saved values, per page', () => {
    save(JSON.stringify({ layout: 'list', filters: { ownedOnly: true, hideCopyrighted: true } }));
    expect(readView('sounds')).toEqual({
      layout: 'list',
      filters: { ownedOnly: true, hideCopyrighted: true },
    });
    // The other page keeps its own view.
    expect(readView('mixes')).toEqual({ layout: 'classic', filters: DEFAULT_FILTERS });
  });

  it('keeps a saved tiny layout', () => {
    save(JSON.stringify({ layout: 'tiny', filters: DEFAULT_FILTERS }));
    expect(readView('sounds')).toEqual({ layout: 'tiny', filters: DEFAULT_FILTERS });
  });

  it('keeps the valid parts of a partly valid view', () => {
    localStorage.setItem(
      'ambiance.view.mixes',
      JSON.stringify({ layout: 'compact', filters: { ownedOnly: 'no', hideCopyrighted: true } }),
    );
    expect(readView('mixes')).toEqual({
      layout: 'compact',
      filters: { ownedOnly: false, hideCopyrighted: true },
    });
  });

  it('ignores a saved value of the old through-mix filter', () => {
    save(JSON.stringify({ layout: 'list', filters: { ownedOnly: true, throughMix: false, hideCopyrighted: false } }));
    expect(readView('sounds')).toEqual({
      layout: 'list',
      filters: { ownedOnly: true, hideCopyrighted: false },
    });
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
    const view = useListView('sounds');
    return (
      <>
        <ViewControl view={view} />
        <output data-testid="layout">{view.layout}</output>
      </>
    );
  }

  // jsdom has no matchMedia; the menu reads it once to choose between drop-down and panel.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  });

  function setup() {
    const result = render(
      <I18nProvider initial="en">
        <Harness />
      </I18nProvider>,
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
    expect(radios[2]).toHaveTextContent('Small square tiles, more to a row, no menu');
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
    expect(JSON.parse(localStorage.getItem('ambiance.view.sounds')!)).toEqual({
      layout: 'compact',
      filters: { ownedOnly: false, hideCopyrighted: true },
    });
    first.unmount();

    const second = setup();
    expect(screen.getByTestId('layout')).toHaveTextContent('compact');
    expect(second.badge()).toHaveTextContent('1');
    const again = await second.open();
    expect(again.getByRole('radio', { name: /^Compact/ })).toHaveAttribute('aria-checked', 'true');
    expect(again.getByRole('switch', { name: /^Hide copyrighted sounds/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});
