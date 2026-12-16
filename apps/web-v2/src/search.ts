import Fuse from 'fuse.js';

import { matches } from './components/Page';

/**
 * Fuzzy search over the fields search should see: the name and synonyms first, then the
 * metadata (description, artists, movie, game, tv, album, year, license, owner). The plain
 * case/accent-insensitive "contains" stays as the exact tier; fuse.js adds fuzzy matches
 * on top, merged and deduped. Short queries (1-2 chars) skip the fuzzy tier to avoid noise.
 */

export interface SearchableItem {
  id: string;
  name: string;
  description?: string | null;
  /** The assistant-written description; searchable like the plain description. */
  agentDescription?: string | null;
  artists?: string | null;
  movie?: string | null;
  game?: string | null;
  tv?: string | null;
  album?: string | null;
  year?: string | null;
  license?: string | null;
  ownerName?: string;
  synonyms?: { label: string }[];
}


/** Builds a fuse index over a list; memoize on the list itself. */
export function buildIndex<T extends SearchableItem>(items: T[]): Fuse<T> {
  return new Fuse(items, {
    keys: [
      { name: 'name', weight: 0.4 },
      { name: 'synonyms', weight: 0.25, getFn: (item) => (item.synonyms ?? []).map((s) => s.label) },
      { name: 'artists', weight: 0.1 },
      { name: 'album', weight: 0.08 },
      { name: 'movie', weight: 0.05 },
      { name: 'game', weight: 0.05 },
      { name: 'tv', weight: 0.04 },
      { name: 'description', weight: 0.02 },
      { name: 'agentDescription', weight: 0.03 },
      { name: 'license', weight: 0.01 },
      { name: 'ownerName', weight: 0.005 },
    ],
    threshold: 0.35,
    ignoreLocation: true,
    includeScore: true,
  });
}

/** Filters a list by query using a fuse index: exact tier plus fuzzy tier, order preserved. */
export function filterItems<T extends SearchableItem>(items: T[], index: Fuse<T>, query: string): T[] {
  const q = query.trim();
  if (q === '') return items;
  if (q.length <= 2) return items.filter((item) => matches([item.name, ...(item.synonyms ?? []).map((s) => s.label)].join('\n'), q));
  const fuzzyIds = new Set(index.search(q).map((r) => r.item.id));
  return items.filter((item) => {
    const plain = [item.name, ...(item.synonyms ?? []).map((s) => s.label)].join('\n');
    return matches(plain, q) || fuzzyIds.has(item.id);
  });
}
