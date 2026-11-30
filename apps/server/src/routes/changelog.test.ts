/**
 * The changelog folder is read from the working directory (`resolve('changelog')`), like
 * `drizzle/`. These cases build their own folder under the repository's gitignored `tmp/`
 * and move the working directory there once the app and its database are ready, so the
 * real notes in `apps/server/changelog/` are never read nor touched. Outside production the
 * files are read again on every call, so each case can rewrite them.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { changelogUnseen, latestVersion } from '../changelog.js';
import { call, signUp, type TestUser } from '../test/helpers.js';

const root = resolve(
  import.meta.dirname,
  '../../../../tmp/server-test-changelog',
  `${process.pid}-${process.env.VITEST_POOL_ID ?? '0'}-${Date.now()}`,
);
const dir = join(root, 'changelog');
const home = process.cwd();

let app: FastifyInstance;
let user: TestUser;
beforeAll(async () => {
  app = await buildApp();
  // Signing up first applies the migrations from the real `drizzle/` folder.
  user = await signUp(app);
  mkdirSync(root, { recursive: true });
  process.chdir(root);
});
afterAll(async () => {
  process.chdir(home);
  await app.close();
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
});

const write = (name: string, text: string) => writeFileSync(join(dir, name), text);
const release = (version: string, locale: string, body: string, date = '2026-01-01') =>
  write(`${version}.${locale}.md`, `---\ndate: ${date}\n---\n${body}\n`);

async function fetchChangelog(locale: string) {
  const res = await call(app, user, 'GET', `/api/changelog/${locale}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as {
    latest: string | null;
    roadmap: string | null;
    releases: { version: string; date: string; html: string }[];
  };
}
const notes = async (locale: string) => (await fetchChangelog(locale)).releases[0]!.html;

describe('note kinds', () => {
  it('turns {feature} at the start of a list item into a badge, in English', async () => {
    release('1.0.0', 'en', '- {feature} Playlists');
    expect(await notes('en')).toContain(
      '<li><span class="note-kind" data-kind="feature">Feature</span> Playlists</li>',
    );
  });

  it('labels the badge in the reader’s language', async () => {
    release('1.0.0', 'fr', '- {feature} Listes de lecture');
    expect(await notes('fr')).toContain(
      '<span class="note-kind" data-kind="feature">Fonctionnalité</span> Listes de lecture',
    );
  });

  it('marks the items of a loose list too', async () => {
    release('1.0.0', 'en', '- {bug-fix} First\n\n- {design} Second');
    const html = await notes('en');
    expect(html).toMatch(
      /<li>\s*<p><span class="note-kind" data-kind="bug-fix">Bug fix<\/span> First<\/p>/,
    );
    expect(html).toMatch(/<li>\s*<p><span class="note-kind" data-kind="design">Design<\/span> Second/);
  });

  it('leaves an unknown kind as typed', async () => {
    release('1.0.0', 'en', '- {nope} Something');
    const html = await notes('en');
    expect(html).toContain('{nope} Something');
    expect(html).not.toContain('note-kind');
  });

  it('leaves braces that do not open the item alone', async () => {
    release('1.0.0', 'en', '- Fixed {feature} in the middle\n\n{feature} in a paragraph');
    const html = await notes('en');
    expect(html).toContain('Fixed {feature} in the middle');
    expect(html).toContain('<p>{feature} in a paragraph</p>');
    expect(html).not.toContain('note-kind');
  });
});

describe('GET /api/changelog/:locale roadmap', () => {
  it('returns the roadmap in the reader’s language, with its badges', async () => {
    release('1.0.0', 'en', '- Notes');
    write('ROADMAP.en.md', '- {feature} Collections');
    write('ROADMAP.fr.md', '- {feature} Collections en français');
    const en = await fetchChangelog('en');
    expect(en.roadmap).toContain(
      '<li><span class="note-kind" data-kind="feature">Feature</span> Collections</li>',
    );
    const fr = await fetchChangelog('fr');
    expect(fr.roadmap).toContain(
      '<span class="note-kind" data-kind="feature">Fonctionnalité</span> Collections en français',
    );
  });

  it('falls back to the English roadmap when the language has none', async () => {
    release('1.0.0', 'en', '- Notes');
    write('ROADMAP.en.md', '- {design} A clearer way around');
    const fr = await fetchChangelog('fr');
    // The English text, with the badge labelled for the reader.
    expect(fr.roadmap).toContain(
      '<span class="note-kind" data-kind="design">Design</span> A clearer way around',
    );
  });

  it('is null without a roadmap file', async () => {
    release('1.0.0', 'en', '- Notes');
    expect((await fetchChangelog('en')).roadmap).toBeNull();
    expect((await fetchChangelog('fr')).roadmap).toBeNull();
  });
});

describe('a roadmap is not a version', () => {
  it('never shows as a release nor moves the latest version', async () => {
    release('1.0.0', 'en', '- Notes');
    write('ROADMAP.en.md', '- Planned');
    const body = await fetchChangelog('en');
    expect(body.latest).toBe('1.0.0');
    expect(body.releases.map((r) => r.version)).toEqual(['1.0.0']);
    expect(latestVersion()).toBe('1.0.0');
  });

  it('adding or editing it leaves seen notes seen', async () => {
    release('1.0.0', 'en', '- Notes');
    const reader = await signUp(app);
    expect((await call(app, reader, 'POST', '/api/me/changelog-seen', {})).json().changelogUnseen).toBe(false);

    write('ROADMAP.en.md', '- Planned');
    expect(latestVersion()).toBe('1.0.0');
    expect(changelogUnseen('1.0.0')).toBe(false);
    expect((await call(app, reader, 'GET', '/api/me')).json().changelogUnseen).toBe(false);

    write('ROADMAP.en.md', '- Planned, and more');
    write('ROADMAP.fr.md', '- Prévu');
    expect(latestVersion()).toBe('1.0.0');
    expect((await call(app, reader, 'GET', '/api/me')).json().changelogUnseen).toBe(false);

    // A new release still counts.
    release('1.0.1', 'en', '- More notes');
    expect((await call(app, reader, 'GET', '/api/me')).json().changelogUnseen).toBe(true);
  });

  it('alone, gives no version at all', async () => {
    write('ROADMAP.en.md', '- Planned');
    expect(latestVersion()).toBeNull();
    expect(changelogUnseen(null)).toBe(false);
    const body = await fetchChangelog('en');
    expect(body).toMatchObject({ latest: null, releases: [] });
    expect(body.roadmap).toContain('Planned');
  });
});
