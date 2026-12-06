import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, parse as parsePath } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdminLocalSource, Downloader, DownloaderItem, FolderListing, Sound } from '@dnd/shared';
import { buildApp } from '../app.js';
import { config } from '../config.js';
import { settleScans } from '../local.js';
import { call, expectError, signUp, taggedWavFile, wavFile, type TestUser } from '../test/helpers.js';

/** The default `ADMIN_EMAIL`; signing up with it is how the tests fake an admin. */
const ADMIN_EMAIL = 'admin@roleplay-tunes.local';

let app: FastifyInstance;
let admin: TestUser;
let user: TestUser;

beforeAll(async () => {
  app = await buildApp();
  admin = await signUp(app, ADMIN_EMAIL);
  user = await signUp(app);
});
afterAll(async () => {
  await app.close();
});

/**
 * A folder of tagged music: an album of two tracks (out of order on disk) sharing one cover,
 * a single without an album tag, an untagged file named after itself, a file that only claims
 * to be audio, a text file and a hidden folder.
 */
async function musicFolder(): Promise<string> {
  const root = join(config.dataDir, `music-${randomUUID()}`);
  mkdirSync(join(root, 'Inns of the Realm'), { recursive: true });
  mkdirSync(join(root, '.hidden'), { recursive: true });
  const album = { album: 'Inns of the Realm', artist: 'The Bards', year: '1999', cover: true };
  writeFileSync(
    join(root, 'Inns of the Realm', 'a.wav'),
    await taggedWavFile({ ...album, title: 'Common Room', track: 2 }),
  );
  writeFileSync(
    join(root, 'Inns of the Realm', 'b.wav'),
    await taggedWavFile({ ...album, title: 'Tavern Night', track: 1 }),
  );
  writeFileSync(join(root, 'single.wav'), await taggedWavFile({ title: 'Lone Wind', artist: 'Gale' }));
  writeFileSync(join(root, 'Night_rain.wav'), wavFile(2));
  writeFileSync(join(root, 'fake.mp3'), Buffer.from('not audio at all '.repeat(10)));
  writeFileSync(join(root, 'notes.txt'), 'hello');
  writeFileSync(join(root, '.hidden', 'secret.wav'), wavFile(1));
  return root;
}

async function addSource(path: string, name = 'Server music'): Promise<AdminLocalSource> {
  const res = await call(app, admin, 'POST', '/api/admin/local-sources', {
    name,
    description: 'The tavern collection',
    path,
    // No icon: the icon sets are generated at build time and absent from CI.
    illustration: { type: 'none' },
  });
  expect(res.statusCode, res.body).toBe(201);
  await settleScans();
  return res.json();
}

const titles = (items: DownloaderItem[]) => items.map((i) => i.title);

async function files(id: string): Promise<DownloaderItem[]> {
  const res = await call(app, user, 'GET', `/api/downloaders/${id}/pages/files`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().items;
}

async function save(sourceId: string, trackId: string, as = user): Promise<Sound> {
  const res = await call(app, as, 'POST', `/api/downloaders/${sourceId}/tracks/${trackId}/download`, {});
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

async function soundOf(id: string, as = user): Promise<Sound> {
  const res = await call(app, as, 'GET', `/api/sounds/${id}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

describe('folder browser', () => {
  it('lists the subfolders and counts the audio files, hidden folders left out', async () => {
    const root = await musicFolder();
    const res = await call(app, admin, 'GET', `/api/admin/folders?path=${encodeURIComponent(root)}`);
    expect(res.statusCode, res.body).toBe(200);
    const listing: FolderListing = res.json();
    expect(listing.path).toBe(root);
    expect(listing.parent).toBe(config.dataDir);
    expect(listing.folders.map((f) => f.name)).toEqual(['Inns of the Realm']);
    expect(listing.audioFiles).toBe(3); // single, Night_rain and fake.mp3, by name
    expect(listing.root).toBe(parsePath(root).root);
  });

  it('opens at the top of the file system without a path, and refuses a relative one', async () => {
    const top = await call(app, admin, 'GET', '/api/admin/folders');
    expect(top.statusCode, top.body).toBe(200);
    const listing: FolderListing = top.json();
    expect(listing.parent).toBeNull();
    // Every drive on Windows, the one root elsewhere; the folder's own is among them.
    expect(listing.roots).toContain(listing.root);
    expect(listing.root).toBe(listing.path);
    if (process.platform !== 'win32') expect(listing.roots).toEqual(['/']);
    expectError(await call(app, admin, 'GET', '/api/admin/folders?path=music'), 400, 'validation');
  });
});

describe('local folders', () => {
  it('scans a folder into a Discover source, reading titles from the tags', async () => {
    const source = await addSource(await musicFolder());
    const listed = await call(app, admin, 'GET', '/api/admin/local-sources');
    const mine: AdminLocalSource = listed.json().sources.find((s: AdminLocalSource) => s.id === source.id);
    expect(mine).toMatchObject({ fileCount: 4, scanning: false, scanError: null });
    expect(mine.illustration).toEqual({ type: 'none' });

    const sources: Downloader[] = (await call(app, user, 'GET', '/api/downloaders')).json().downloaders;
    expect(sources.find((s) => s.id === source.id)).toMatchObject({
      kind: 'local',
      name: 'Server music',
      description: { en: 'The tavern collection' },
      features: ['pages', 'metadata', 'preview', 'download', 'duration', 'size'],
      pages: [
        { id: 'files', name: { en: 'Files', fr: 'Fichiers' } },
        { id: 'albums', name: { en: 'Albums', fr: 'Albums' } },
      ],
    });

    // Unreadable, hidden and non-audio files are left out; an untagged file is named after itself.
    expect(titles(await files(source.id)).sort()).toEqual(
      ['Common Room', 'Lone Wind', 'Night rain', 'Tavern Night'].sort(),
    );
  });

  it('makes albums of the album tags only, in track order, with one shared cover', async () => {
    const source = await addSource(await musicFolder());
    const albums = (await call(app, user, 'GET', `/api/downloaders/${source.id}/pages/albums`)).json().items;
    expect(albums).toHaveLength(1);
    expect(albums[0]).toMatchObject({ kind: 'album', title: 'Inns of the Realm', trackCount: 2, artists: 'The Bards' });
    expect(albums[0].coverUrl).toMatch(/^\/api\/local\/covers\/[a-f0-9]{32}$/);

    const opened = await call(app, user, 'GET', `/api/downloaders/${source.id}/albums/${albums[0].id}`);
    expect(opened.statusCode, opened.body).toBe(200);
    const tracks: DownloaderItem[] = opened.json().tracks.items;
    expect(titles(tracks)).toEqual(['Tavern Night', 'Common Room']);
    expect(new Set(tracks.map((t) => t.coverUrl))).toEqual(new Set([albums[0].coverUrl]));

    const cover = await call(app, user, 'GET', albums[0].coverUrl);
    expect(cover.statusCode).toBe(200);
    expect(cover.headers['content-type']).toBe('image/webp');
  });

  it('searches titles, artists and albums', async () => {
    const source = await addSource(await musicFolder());
    const search = async (q: string) =>
      titles((await call(app, user, 'GET', `/api/downloaders/${source.id}/pages/files/search?q=${q}`)).json().items);
    expect(await search('gale')).toEqual(['Lone Wind']);
    expect((await search('realm')).sort()).toEqual(['Common Room', 'Tavern Night']);
    expect(await search('%')).toEqual([]);
  });

  it('saves a track as a linked sound: no copy, no storage used, one cover per user', async () => {
    const source = await addSource(await musicFolder());
    const tracks = await files(source.id);
    const tavern = tracks.find((t) => t.title === 'Tavern Night')!;
    const common = tracks.find((t) => t.title === 'Common Room')!;

    const sound = await save(source.id, tavern.id);
    expect(sound).toMatchObject({
      name: 'Tavern Night',
      artists: 'The Bards',
      album: 'Inns of the Realm',
      year: '1999',
      linked: true,
      unavailable: false,
    });
    expect(sound.illustration.type).toBe('image');
    const audioDir = join(config.audioDir, user.id);
    expect(existsSync(audioDir) ? readdirSync(audioDir) : []).toEqual([]);
    expect((await call(app, user, 'GET', '/api/me')).json().usage.storageBytes).toBeLessThan(sound.sizeBytes);

    // Same album, same picture: the user's one copy of it is reused.
    const second = await save(source.id, common.id);
    expect(second.illustration).toEqual(sound.illustration);

    const audio = await call(app, user, 'GET', `/api/sounds/${sound.id}/audio`);
    expect(audio.statusCode).toBe(200);
    expect(audio.rawPayload.length).toBe(sound.sizeBytes);
    expect(audio.headers['cache-control']).toBe('private, no-cache');

    const preview = await call(app, user, 'GET', `/api/downloaders/${source.id}/tracks/${tavern.id}/preview`);
    expect(preview.statusCode).toBe(200);
  });

  it('reads again only the files that changed, and keeps when each was found', async () => {
    const root = await musicFolder();
    const source = await addSource(root);
    const before = await files(source.id);

    // Same size and date: a rescan trusts the index and does not read the file again.
    const single = join(root, 'single.wav');
    const { mtimeMs, atimeMs, size } = statSync(single);
    const stealth = await taggedWavFile({ title: 'Lone Wing', artist: 'Gale' });
    expect(stealth.length).toBe(size);
    writeFileSync(single, stealth);
    // In seconds, not as Dates: a Date rounds to the nearest millisecond.
    utimesSync(single, atimeMs / 1000, mtimeMs / 1000);
    expect(Math.floor(statSync(single).mtimeMs)).toBe(Math.floor(mtimeMs));
    // A real change: new tags and a new date.
    writeFileSync(join(root, 'Night_rain.wav'), await taggedWavFile({ title: 'Storm' }, 2));
    // One file gone, one added.
    rmSync(join(root, 'Inns of the Realm', 'a.wav'));
    writeFileSync(join(root, 'new.wav'), await taggedWavFile({ title: 'Fresh' }));

    expect((await call(app, admin, 'POST', `/api/admin/local-sources/${source.id}/rescan`)).statusCode).toBe(202);
    await settleScans();
    const after = await files(source.id);
    expect(titles(after).sort()).toEqual(['Fresh', 'Lone Wind', 'Storm', 'Tavern Night'].sort());
    // Latest shows the new file first; a file read again keeps the date it was found.
    expect(after[0]!.title).toBe('Fresh');
    const tavern = (items: DownloaderItem[]) => items.find((t) => t.title === 'Tavern Night')!.id;
    expect(tavern(after)).toBe(tavern(before));
  });

  it('shows a sound whose file was deleted as unavailable, and answers file_missing', async () => {
    const root = await musicFolder();
    const source = await addSource(root);
    const single = (await files(source.id)).find((t) => t.title === 'Lone Wind')!;
    const sound = await save(source.id, single.id);

    rmSync(join(root, 'single.wav'));
    expectError(await call(app, user, 'GET', `/api/sounds/${sound.id}/audio`), 404, 'file_missing');
    expect((await soundOf(sound.id)).unavailable).toBe(true);

    // Put back where it was, it links up again at the next scan.
    writeFileSync(join(root, 'single.wav'), await taggedWavFile({ title: 'Lone Wind', artist: 'Gale' }));
    await call(app, admin, 'POST', `/api/admin/local-sources/${source.id}/rescan`);
    await settleScans();
    expect((await soundOf(sound.id)).unavailable).toBe(false);

    // Deleting the sound leaves the file where it is.
    expect((await call(app, user, 'DELETE', `/api/sounds/${sound.id}`)).statusCode).toBe(204);
    expect(existsSync(join(root, 'single.wav'))).toBe(true);
  });

  it('keeps saved sounds when the folder is removed, shown as unavailable', async () => {
    const root = await musicFolder();
    const source = await addSource(root);
    const sound = await save(source.id, (await files(source.id))[0]!.id);

    expect((await call(app, admin, 'DELETE', `/api/admin/local-sources/${source.id}`)).statusCode).toBe(204);
    expect((await soundOf(sound.id)).unavailable).toBe(true);
    expectError(await call(app, user, 'GET', `/api/sounds/${sound.id}/audio`), 404, 'file_missing');
    const sources: Downloader[] = (await call(app, user, 'GET', '/api/downloaders')).json().downloaders;
    expect(sources.some((s) => s.id === source.id)).toBe(false);
    // The files stay on disk.
    expect(existsSync(join(root, 'single.wav'))).toBe(true);
  });

  it('refuses a relative, missing or already added folder', async () => {
    const root = await musicFolder();
    const add = (path: string) => call(app, admin, 'POST', '/api/admin/local-sources', { name: 'Music', path });
    expectError(await add('music'), 400, 'validation');
    expectError(await add(join(root, 'nope')), 400, 'validation');
    await addSource(root);
    expectError(await add(root), 409, 'conflict');
  });

  it('edits the name and description, never the path', async () => {
    const source = await addSource(await musicFolder());
    const res = await call(app, admin, 'PATCH', `/api/admin/local-sources/${source.id}`, {
      name: 'Renamed',
      description: '',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ name: 'Renamed', description: null, path: source.path });
    expectError(
      await call(app, admin, 'PATCH', `/api/admin/local-sources/${source.id}`, { path: '/' }),
      400,
      'validation',
    );
  });
});
