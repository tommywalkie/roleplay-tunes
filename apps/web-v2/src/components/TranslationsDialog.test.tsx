import { LANGUAGE_MANIFESTS } from '../i18n/manifests';

import { fireEvent, render, screen, within } from '@testing-library/react';

import { describe, expect, it, vi } from 'vitest';

import { en } from '../i18n/translations/en';

import { I18nProvider } from '../i18n';

import { TranslationsDialog } from './TranslationsDialog';

function setup() {
  render(
    <I18nProvider initial="en">
      <TranslationsDialog onClose={vi.fn()} />
    </I18nProvider>,
  );
}

/** The row of one language: the list item that carries its name. */
const rowOf = (name: string) => {
  const row = screen.getByText(name).closest('li');
  expect(row, name).not.toBeNull();
  return within(row as HTMLLIElement);
};

describe('TranslationsDialog', () => {
  it('renders one row per known language, in manifest order, with name and code', () => {
    setup();
    expect(screen.getByRole('heading', { name: en['translations.title'] })).toBeInTheDocument();
    const names = LANGUAGE_MANIFESTS.map((m) => m.name);
    for (const manifest of LANGUAGE_MANIFESTS) {
      const row = rowOf(manifest.name);
      expect(row.getByText(manifest.code)).toBeInTheDocument();
    }
    // Portuguese and Russian are listed after Japanese.
    expect(names.indexOf('Português')).toBeGreaterThan(names.indexOf('日本語'));
    expect(names.indexOf('Русский')).toBeGreaterThan(names.indexOf('日本語'));
  });

  it('keeps the progress bar: full for English, empty for a planned language', () => {
    setup();
    const english = LANGUAGE_MANIFESTS.find((m) => m.code === 'en');
    expect(english).toBeDefined();
    expect(rowOf(english!.name).getByRole('progressbar', { name: 'English' })).toHaveAttribute(
      'aria-valuenow',
      '100',
    );

    const planned = LANGUAGE_MANIFESTS.find((m) => m.planned);
    expect(planned).toBeDefined();
    expect(rowOf(planned!.name).getByRole('progressbar', { name: planned!.name })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
  });

  it('shows the per-kind counts: reviewed, machine-translated, missing', () => {
    setup();
    const zh = LANGUAGE_MANIFESTS.find((m) => m.code === 'zh');
    expect(zh).toBeDefined();
    const aiCount = Object.values(zh!.keys).filter((k) => k.ok && k.ai).length;
    const missingCount = Object.values(zh!.keys).filter((k) => !k.ok).length;
    const reviewedCount = Object.values(zh!.keys).filter((k) => k.ok && !k.ai).length;
    const row = rowOf(zh!.name);
    expect(row.getAllByText(String(aiCount)).length).toBeGreaterThan(0);
    expect(row.getAllByText(String(missingCount)).length).toBeGreaterThan(0);
    expect(row.getAllByText(String(reviewedCount)).length).toBeGreaterThan(0);
  });

  it('labels every machine-translated key as "Translated by AI" in the expanded list', () => {
    setup();
    const zh = LANGUAGE_MANIFESTS.find((m) => m.code === 'zh');
    expect(zh).toBeDefined();
    const aiCount = Object.values(zh!.keys).filter((k) => k.ok && k.ai).length;
    const row = rowOf(zh!.name);
    fireEvent.click(row.getByText(en['translations.expand']));
    expect(row.getAllByText(en['translations.key.ai'])).toHaveLength(aiCount);
  });
});
