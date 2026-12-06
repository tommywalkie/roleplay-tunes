/**
 * The app's settings saved in the browser (language, list displays) are named
 * `roleplay-tunes.*`. They used to be `ambiance.*`: this moves each old one to its new name,
 * once, before anything reads them, so nobody loses their choices. A value already saved
 * under the new name wins. Runs at every start and does nothing once the old names are gone.
 */
const OLD_PREFIX = 'ambiance.';
export const STORAGE_PREFIX = 'roleplay-tunes.';

export function migrateStorage(storage: Storage = window.localStorage): void {
  try {
    const old: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(OLD_PREFIX)) old.push(key);
    }
    for (const key of old) {
      const renamed = STORAGE_PREFIX + key.slice(OLD_PREFIX.length);
      const value = storage.getItem(key);
      if (value !== null && storage.getItem(renamed) === null) storage.setItem(renamed, value);
      storage.removeItem(key);
    }
  } catch {
    // Storage blocked or full: the app runs on its defaults, as it would without saved settings.
  }
}
