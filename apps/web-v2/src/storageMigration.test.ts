import { afterEach, describe, expect, it } from 'vitest';
import { migrateStorage } from './storageMigration';

afterEach(() => localStorage.clear());

describe('migrateStorage', () => {
  it('moves every setting saved under the old names to the new ones', () => {
    localStorage.setItem('ambiance.locale', 'fr');
    localStorage.setItem('ambiance.view.library', '{"layout":"list"}');
    localStorage.setItem('ambiance.view.discover', '{"pageSize":"all"}');
    localStorage.setItem('other.key', 'kept');

    migrateStorage();

    expect(localStorage.getItem('roleplay-tunes.locale')).toBe('fr');
    expect(localStorage.getItem('roleplay-tunes.view.library')).toBe('{"layout":"list"}');
    expect(localStorage.getItem('roleplay-tunes.view.discover')).toBe('{"pageSize":"all"}');
    expect(localStorage.getItem('ambiance.locale')).toBeNull();
    expect(localStorage.getItem('ambiance.view.library')).toBeNull();
    expect(localStorage.getItem('other.key')).toBe('kept');
  });

  it('keeps a value already saved under the new name, and drops the old one', () => {
    localStorage.setItem('ambiance.locale', 'fr');
    localStorage.setItem('roleplay-tunes.locale', 'en');
    migrateStorage();
    expect(localStorage.getItem('roleplay-tunes.locale')).toBe('en');
    expect(localStorage.getItem('ambiance.locale')).toBeNull();
  });

  it('does nothing a second time', () => {
    localStorage.setItem('roleplay-tunes.locale', 'fr');
    migrateStorage();
    migrateStorage();
    expect(localStorage.getItem('roleplay-tunes.locale')).toBe('fr');
    expect(localStorage.length).toBe(1);
  });
});
