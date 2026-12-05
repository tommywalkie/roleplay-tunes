import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DESCRIPTION_MAX, LICENSE_MAX, SOUND_META_MAX, type Sound } from '@dnd/shared';
import { buildApp } from '../app.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { call, expectError, signUp, uploadSound, wavFile, type TestUser } from '../test/helpers.js';
import { manifest, sendBytes, startServer, usePluginsDir, writePlugin, type TestServer } from '../test/plugins.js';

/** The default `ADMIN_EMAIL`; signing up with it is how the tests fake an admin. */
const ADMIN_EMAIL = 'admin@roleplay-tunes.local';

const WAV = wavFile(1);
const GARBAGE = Buffer.from('this is not audio at all, only words. '.repeat(20));
let PNG: Buffer;

/** Every function, answering canned data that points at the local server `S`. */
const fullPlugin = (S: string) => String.raw`
const S = ${JSON.stringify(S)};
export default {
  latest(ctx, { cursor }) {
    return {
      items: [
        { id: 't1', title: 'Track one', kind: 'track', description: 'cursor=' + (cursor ?? 'none'), extra: 'dropped', durationSec: 12.5, coverUrl: S + '/cover.png' },
        { id: 7, title: 'Numeric id', year: 1999, durationSec: -3, trackCount: 'x' },
        { title: 'No id' },
        { id: 'no-title' },
        { id: 'blank', title: '   ' },
        'not an object',
        null,
        { id: 'a1', title: 'An album', kind: 'album', trackCount: 3.7 },
      ],
      nextCursor: cursor ? undefined : 'page-2',
    };
  },
  search(ctx, { query, cursor }) {
    if (query === 'boom') throw new Error('search exploded');
    if (query === 'sizes') {
      return [
        { id: 'a', title: 'Floored', sizeBytes: 1405092.9, durationSec: 205 },
        { id: 'b', title: 'Negative', sizeBytes: -1 },
        { id: 'c', title: 'Text', sizeBytes: '1000' },
        { id: 'd', title: 'Not a number', sizeBytes: NaN },
        { id: 'e', title: 'Infinite', sizeBytes: Infinity },
        { id: 'f', title: 'Zero', sizeBytes: 0 },
      ];
    }
    return [{ id: 's1', title: 'Found ' + query, description: 'cursor=' + (cursor ?? 'none') }];
  },
  listAlbums(ctx, { query, cursor }) {
    return {
      items: [{ id: 'al1', title: 'Album one', kind: 'track', description: 'query=' + (query ?? 'none') + ' cursor=' + (cursor ?? 'none') }],
      nextCursor: 'albums-2',
    };
  },
  getAlbum(ctx, { albumId, cursor }) {
    if (albumId === 'throw') throw new Error('album exploded');
    if (albumId === 'nothing') return null;
    return {
      album: { title: 'The album', description: albumId, coverUrl: S + '/cover.png', artists: 'Album Artist', year: '1999', license: 'CC0' },
      tracks: {
        items: [
          { id: 'at1', title: 'Bare track', description: 'cursor=' + (cursor ?? 'none') },
          { id: 'at2', title: 'Own track', artists: 'Own Artist', year: '2001', license: 'Own licence', coverUrl: S + '/own.png', albumId: 'other', album: 'Other album' },
          { id: 'at3', title: 'Album track', kind: 'album' },
        ],
        nextCursor: cursor ? undefined : 'tracks-2',
      },
    };
  },
  getTrack(ctx, { trackId }) {
    if (trackId.startsWith('boom')) throw new Error('track exploded');
    if (trackId === 'empty') return { title: 'No id' };
    if (trackId === 'sized') return { id: 'sized', title: 'Sized', sizeBytes: 2048.7, durationSec: 999 };
    if (trackId === 'meta') {
      return {
        id: 'meta',
        title: 'Full title',
        artists: 'Full Artist',
        description: 'd'.repeat(${DESCRIPTION_MAX} + 50),
        license: 'l'.repeat(${LICENSE_MAX} + 10),
        album: 'a'.repeat(${SOUND_META_MAX} + 10),
        tv: '  Spaced  ',
        url: 'ftp://example.com/not-http',
        year: 2020,
      };
    }
    return { id: trackId, title: 'Full ' + trackId.slice(0, 20), description: trackId };
  },
  preview(ctx, { trackId }) {
    if (trackId === 'boom') throw new Error('preview exploded');
    if (trackId === 'missing') return { url: S + '/missing' };
    if (trackId === 'bytes') return ctx.fetch(S + '/audio.wav');
    return { url: S + '/audio.wav', init: { headers: { 'x-preview': trackId.slice(0, 50) } } };
  },
  download(ctx, { trackId }) {
    if (trackId === 'boom') throw new Error('download exploded');
    if (trackId === 'missing') return { url: S + '/missing' };
    return { url: S + '/audio.wav', init: { headers: { 'x-download': trackId.slice(0, 50) } } };
  },
  cover(ctx, { url }) {
    if (url.endsWith('/boom')) throw new Error('cover exploded');
    return { url, init: { headers: { 'x-cover': 'via-plugin' } } };
  },
};
`;

/** No getTrack and no cover: details come from the request, covers straight from their URL. */
const basicPlugin = (S: string) => String.raw`
const S = ${JSON.stringify(S)};
export default {
  latest() { return []; },
  download(ctx, { trackId }) {
    if (trackId === 'named') return { url: S + '/files/Rain_on_roof.wav' };
    if (trackId === 'garbage') return { url: S + '/garbage.bin' };
    if (trackId === 'bytes') return ctx.fetch(S + '/audio.wav');
    return { url: S + '/audio.wav' };
  },
};
`;

let app: FastifyInstance;
let server: TestServer;
let pluginsDir: string;
let user: TestUser;

beforeAll(async () => {
  PNG = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 80, b: 40 } },
  })
    .png()
    .toBuffer();
  server = await startServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/audio.wav' || path.startsWith('/files/')) sendBytes(req, res, WAV, 'audio/wav');
    else if (path === '/garbage.bin') sendBytes(req, res, GARBAGE, 'audio/mpeg');
    else if (path === '/cover.png' || path === '/own.png') sendBytes(req, res, PNG, 'image/png');
    else if (path === '/not-image') sendBytes(req, res, Buffer.from('plain words, no pixels'), 'image/png');
    else {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('nope');
    }
  });
  pluginsDir = usePluginsDir();
  writePlugin(pluginsDir, 'full', {
    code: fullPlugin(server.url),
    manifest: manifest({
      name: 'Full Fixture',
      version: '2.1.0',
      developer: 'Fixture Dev',
      source: 'https://example.com/full',
      features: ['latest', 'search', 'albums', 'preview', 'download'],
      needs: ['fetch'],
    }),
  });
  writePlugin(pluginsDir, 'basic', { code: basicPlugin(server.url), manifest: manifest({ name: 'Basic' }) });
  writePlugin(pluginsDir, 'broken', { manifest: null });
  config.pluginCallTimeoutMs = 5000;
  config.pluginRequestTimeoutMs = 5000;
  app = await buildApp();
  await app.ready();
  user = await signUp(app);
});
afterAll(async () => {
  await app.close();
  await server.close();
});

const get = (url: string, caller: TestUser | null = user) => call(app, caller, 'GET', url);

const download = (plugin: string, trackId: string, body: unknown = {}, caller: TestUser = user) =>
  call(app, caller, 'POST', `/api/downloaders/${plugin}/tracks/${encodeURIComponent(trackId)}/download`, body);

/** A user of their own, so storage and sound lists start empty. */
const freshUser = () => signUp(app);

describe('GET /api/downloaders', () => {
  it('refuses a signed-out caller', async () => {
    expectError(await get('/api/downloaders', null), 401, 'unauthorized');
  });

  it('lists the loaded plugins only, with what they offer and the functions they export', async () => {
    const res = await get('/api/downloaders');
    expect(res.statusCode, res.body).toBe(200);
    const list = res.json().downloaders as { id: string; functions: string[] }[];
    expect(list.map((d) => d.id)).toEqual(['basic', 'full']);
    const full = list.find((d) => d.id === 'full')!;
    expect(full).toEqual({
      id: 'full',
      name: 'Full Fixture',
      version: '2.1.0',
      developer: 'Fixture Dev',
      source: 'https://example.com/full',
      icon: null,
      repository: null,
      description: {},
      guide: {},
      cachePolicy: {},
      features: ['latest', 'search', 'albums', 'preview', 'download'],
      functions: expect.any(Array),
    });
    expect([...full.functions].sort()).toEqual(
      ['cover', 'download', 'getAlbum', 'getTrack', 'latest', 'listAlbums', 'preview', 'search'].sort(),
    );
    const basic = list.find((d) => d.id === 'basic')!;
    expect(basic).toMatchObject({ name: 'Basic', source: null, features: [] });
    expect([...basic.functions].sort()).toEqual(['download', 'latest']);
  });
});

describe('listings', () => {
  it('answers a page of latest entries, tidied, with the next cursor', async () => {
    const res = await get('/api/downloaders/full/latest');
    expect(res.statusCode, res.body).toBe(200);
    const page = res.json();
    expect(page.nextCursor).toBe('page-2');
    expect(page.items).toEqual([
      {
        id: 't1',
        kind: 'track',
        title: 'Track one',
        description: 'cursor=none',
        durationSec: 12.5,
        coverUrl: `${server.url}/cover.png`,
      },
      { id: '7', kind: 'track', title: 'Numeric id', year: '1999' },
      { id: 'a1', kind: 'album', title: 'An album', trackCount: 3 },
    ]);
  });

  it('hands the cursor to the plugin as it was given', async () => {
    const res = await get(`/api/downloaders/full/latest?cursor=${encodeURIComponent('page 2/é&x=1')}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().items[0].description).toBe('cursor=page 2/é&x=1');
    expect(res.json().nextCursor).toBeUndefined();
  });

  it('accepts a bare array as a page without a next one', async () => {
    const res = await get('/api/downloaders/full/search?q=rain&cursor=c9');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      items: [{ id: 's1', kind: 'track', title: 'Found rain', description: 'cursor=c9' }],
    });
    const empty = await get('/api/downloaders/basic/latest');
    expect(empty.json()).toEqual({ items: [] });
  });

  it('passes sizeBytes through, floored, and drops one that is negative, not finite or not a number', async () => {
    const res = await get('/api/downloaders/full/search?q=sizes');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().items).toEqual([
      { id: 'a', kind: 'track', title: 'Floored', sizeBytes: 1405092, durationSec: 205 },
      { id: 'b', kind: 'track', title: 'Negative' },
      { id: 'c', kind: 'track', title: 'Text' },
      { id: 'd', kind: 'track', title: 'Not a number' },
      { id: 'e', kind: 'track', title: 'Infinite' },
      { id: 'f', kind: 'track', title: 'Zero', sizeBytes: 0 },
    ]);
    const track = await get('/api/downloaders/full/tracks/sized');
    expect(track.json()).toEqual({ id: 'sized', kind: 'track', title: 'Sized', sizeBytes: 2048, durationSec: 999 });
  });

  it('requires a query to search', async () => {
    expectError(await get('/api/downloaders/full/search'), 400, 'validation');
    expectError(await get('/api/downloaders/full/search?q=%20%20'), 400, 'validation');
  });

  it('lists albums as albums, with the query and cursor forwarded', async () => {
    const res = await get('/api/downloaders/full/albums?q=forest&cursor=k1');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      items: [{ id: 'al1', kind: 'album', title: 'Album one', description: 'query=forest cursor=k1' }],
      nextCursor: 'albums-2',
    });
    expect((await get('/api/downloaders/full/albums')).json().items[0].description).toBe(
      'query=none cursor=none',
    );
  });

  it('answers 404 for an unknown or failed plugin, and for a function it lacks', async () => {
    expectError(await get('/api/downloaders/nope/latest'), 404, 'not_found');
    expectError(await get('/api/downloaders/broken/latest'), 404, 'not_found');
    expectError(await get('/api/downloaders/basic/search?q=x'), 404, 'not_found');
    expectError(await get('/api/downloaders/basic/albums'), 404, 'not_found');
    expectError(await get('/api/downloaders/basic/albums/a1'), 404, 'not_found');
    expectError(await get('/api/downloaders/basic/tracks/t1'), 404, 'not_found');
    expectError(await get('/api/downloaders/basic/tracks/t1/preview'), 404, 'not_found');
  });

  it('answers provider_error when the plugin throws', async () => {
    const res = await get('/api/downloaders/full/search?q=boom');
    expectError(res, 502, 'provider_error');
    expect(res.json().error.message).toBe('search exploded');
    expectError(await get('/api/downloaders/full/albums/throw'), 502, 'provider_error');
    expectError(await get('/api/downloaders/full/tracks/boom'), 502, 'provider_error');
  });
});

describe('albums and tracks', () => {
  it('gives tracks without cover, artists, year or license the album ones', async () => {
    const res = await get('/api/downloaders/full/albums/al1');
    expect(res.statusCode, res.body).toBe(200);
    const { album, tracks } = res.json();
    expect(album).toEqual({
      id: 'al1',
      kind: 'album',
      title: 'The album',
      description: 'al1',
      coverUrl: `${server.url}/cover.png`,
      artists: 'Album Artist',
      year: '1999',
      license: 'CC0',
    });
    expect(tracks.nextCursor).toBe('tracks-2');
    expect(tracks.items).toEqual([
      {
        id: 'at1',
        kind: 'track',
        title: 'Bare track',
        description: 'cursor=none',
        albumId: 'al1',
        album: 'The album',
        artists: 'Album Artist',
        year: '1999',
        license: 'CC0',
        coverUrl: `${server.url}/cover.png`,
      },
      {
        id: 'at2',
        kind: 'track',
        title: 'Own track',
        albumId: 'other',
        album: 'Other album',
        artists: 'Own Artist',
        year: '2001',
        license: 'Own licence',
        coverUrl: `${server.url}/own.png`,
      },
      expect.objectContaining({ id: 'at3', kind: 'track', albumId: 'al1' }),
    ]);
  });

  it('forwards the cursor of an album', async () => {
    const res = await get('/api/downloaders/full/albums/al1?cursor=tracks-2');
    expect(res.json().tracks.items[0].description).toBe('cursor=tracks-2');
    expect(res.json().tracks.nextCursor).toBeUndefined();
  });

  it('names an album the plugin answers nothing for after its id', async () => {
    const res = await get('/api/downloaders/full/albums/nothing');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ album: { id: 'nothing', kind: 'album', title: 'nothing' }, tracks: { items: [] } });
  });

  it('hands back an album id with slashes, longer than 100 characters, as it was given', async () => {
    const albumId = `https://archive.example/details/${'x'.repeat(120)}/disc 1?part=2`;
    const res = await get(`/api/downloaders/full/albums/${encodeURIComponent(albumId)}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().album.id).toBe(albumId);
    expect(res.json().album.description).toBe(albumId);
    expect(res.json().tracks.items[0].albumId).toBe(albumId);
  });

  it('answers one track, and a track id with slashes, longer than 100 characters', async () => {
    const res = await get('/api/downloaders/full/tracks/t9');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: 't9', kind: 'track', title: 'Full t9', description: 't9' });

    const trackId = `/items/${'y'.repeat(130)}/track 01.mp3`;
    const long = await get(`/api/downloaders/full/tracks/${encodeURIComponent(trackId)}`);
    expect(long.statusCode, long.body).toBe(200);
    expect(long.json().id).toBe(trackId);
    expect(long.json().description).toBe(trackId);
  });

  it('answers provider_error for a track the plugin answers without an id', async () => {
    expectError(await get('/api/downloaders/full/tracks/empty'), 502, 'provider_error');
  });
});

describe('preview', () => {
  it('streams the audio of a url source', async () => {
    const before = server.requests.length;
    const res = await get('/api/downloaders/full/tracks/t1/preview');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('audio/wav');
    expect(res.headers['content-length']).toBe(String(WAV.length));
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.rawPayload.equals(WAV)).toBe(true);
    expect(server.requests[before].headers['x-preview']).toBe('t1');
  });

  it('passes the Range of the listener on, answering 206 with content-range', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/downloaders/full/tracks/t1/preview',
      headers: { cookie: user.cookie, range: 'bytes=100-199' },
    });
    expect(res.statusCode).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 100-199/${WAV.length}`);
    expect(res.headers['content-length']).toBe('100');
    expect(res.rawPayload.equals(WAV.subarray(100, 200))).toBe(true);
  });

  it('streams bytes a plugin answered as a Response', async () => {
    const res = await get('/api/downloaders/full/tracks/bytes/preview');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('audio/wav');
    expect(res.headers['accept-ranges']).toBe('none');
    expect(res.rawPayload.equals(WAV)).toBe(true);
  });

  it('works with a long track id holding slashes', async () => {
    const trackId = `a/b/${'z'.repeat(110)}`;
    const res = await get(`/api/downloaders/full/tracks/${encodeURIComponent(trackId)}/preview`);
    expect(res.statusCode).toBe(200);
    expect(server.requests.at(-1)!.headers['x-preview']).toBe(trackId.slice(0, 50));
  });

  it('answers provider_error when the plugin throws or the source fails', async () => {
    expectError(await get('/api/downloaders/full/tracks/boom/preview'), 502, 'provider_error');
    expectError(await get('/api/downloaders/full/tracks/missing/preview'), 502, 'provider_error');
  });
});

describe('cover', () => {
  const coverUrl = (plugin: string, url: string) =>
    `/api/downloaders/${plugin}/cover?url=${encodeURIComponent(url)}`;

  it('answers 404 for a plugin without a cover function', async () => {
    expectError(await get(coverUrl('basic', `${server.url}/cover.png`)), 404, 'not_found');
  });

  it('serves the image through the plugin', async () => {
    const before = server.requests.length;
    const res = await get(coverUrl('full', `${server.url}/cover.png`));
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(String(res.headers['cache-control'])).toMatch(/^private/);
    expect(res.rawPayload.equals(PNG)).toBe(true);
    expect(server.requests[before].headers['x-cover']).toBe('via-plugin');
  });

  it('requires a url, and answers provider_error when the plugin or the source fails', async () => {
    expectError(await get('/api/downloaders/full/cover'), 400, 'validation');
    expectError(await get(coverUrl('full', `${server.url}/boom`)), 502, 'provider_error');
    expectError(await get(coverUrl('full', `${server.url}/missing`)), 502, 'provider_error');
  });
});

describe('download', () => {
  it('saves the track as a sound of the caller, shaped like an upload', async () => {
    const owner = await freshUser();
    const uploaded = await uploadSound(app, owner);
    const res = await download('basic', 't1', { track: { title: 'Listed title' } }, owner);
    expect(res.statusCode, res.body).toBe(201);
    const sound = res.json() as Sound;
    expect(Object.keys(sound).sort()).toEqual(Object.keys(uploaded).sort());
    expect(sound).toMatchObject({
      name: 'Listed title',
      access: 'owner',
      mimeType: uploaded.mimeType,
      sizeBytes: WAV.length,
      durationSec: uploaded.durationSec,
      defaultMode: uploaded.defaultMode,
    });
    const mine = (await get('/api/sounds', owner)).json() as Sound[];
    expect(mine.map((s) => s.id)).toContain(sound.id);
    const audio = await get(`/api/sounds/${sound.id}/audio`, owner);
    expect(audio.statusCode).toBe(200);
    expect(audio.rawPayload.equals(WAV)).toBe(true);
    // Nobody else sees it.
    expectError(await get(`/api/sounds/${sound.id}`, await freshUser()), 404, 'not_found');
  });

  it('fills the details from the listed track', async () => {
    const res = await download('basic', 't1', {
      track: {
        title: 'Listed',
        artists: 'Listed Artist',
        year: 1987,
        description: 'A description',
        license: 'CC BY 4.0',
        url: 'https://example.com/work',
        movie: 'A movie',
        game: 'A game',
        tv: 'A show',
        album: 'An album',
        unknown: 'ignored',
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      artists: 'Listed Artist',
      year: '1987',
      description: 'A description',
      license: 'CC BY 4.0',
      url: 'https://example.com/work',
      movie: 'A movie',
      game: 'A game',
      tv: 'A show',
      album: 'An album',
    });
  });

  it('completes the listed details with the plugin getTrack, cut to the edit limits', async () => {
    const res = await download('full', 'meta', {
      track: { title: 'Listed', artists: 'Listed Artist', game: 'Listed game', url: 'https://example.com/listed' },
    });
    expect(res.statusCode, res.body).toBe(201);
    const sound = res.json() as Sound;
    // getTrack's fields win, except the title the user picked from the list.
    expect(sound.name).toBe('Listed');
    expect(sound.artists).toBe('Full Artist');
    expect(sound.game).toBe('Listed game');
    expect(sound.year).toBe('2020');
    expect(sound.tv).toBe('Spaced');
    expect(sound.description).toBe('d'.repeat(DESCRIPTION_MAX));
    expect(sound.license).toBe('l'.repeat(LICENSE_MAX));
    expect(sound.album).toBe('a'.repeat(SOUND_META_MAX));
    // getTrack's non-http url replaces the listed one, and is dropped.
    expect(sound.url ?? null).toBeNull();
  });

  it('drops a url that is not http(s) or too long', async () => {
    for (const url of ['javascript:alert(1)', 'ftp://example.com/x', `https://example.com/${'p'.repeat(SOUND_META_MAX)}`]) {
      const res = await download('basic', 't1', { track: { title: 'Linked', url } });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().url ?? null, url).toBeNull();
    }
  });

  it('keeps the listed details when getTrack fails', async () => {
    const res = await download('full', 'boom-track', { track: { title: 'Listed', artists: 'Listed Artist' } });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Listed', artists: 'Listed Artist' });
  });

  it("keeps the listed title over getTrack's, while its other fields win", async () => {
    const res = await download('full', 't7', { track: { title: 'Listed', description: 'Listed description' } });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Listed', description: 't7' });
  });

  it("takes getTrack's title when no listed title was sent", async () => {
    const withTrack = await download('full', 'meta', { track: { artists: 'Listed Artist' } });
    expect(withTrack.statusCode, withTrack.body).toBe(201);
    expect(withTrack.json().name).toBe('Full title');
    const bare = await download('full', 't8', {});
    expect(bare.statusCode, bare.body).toBe(201);
    expect(bare.json()).toMatchObject({ name: 'Full t8', description: 't8' });
    // An explicit name still comes first.
    const named = await download('full', 't8', { name: 'Chosen' });
    expect(named.json().name).toBe('Chosen');
  });

  it('never saves the listed or getTrack size and duration on the sound', async () => {
    const listed = await download('basic', 't1', { track: { title: 'Sized', sizeBytes: 999999, durationSec: 999 } });
    expect(listed.statusCode, listed.body).toBe(201);
    const fromPlugin = await download('full', 'sized', { track: { title: 'Sized' } });
    expect(fromPlugin.statusCode, fromPlugin.body).toBe(201);
    for (const res of [listed, fromPlugin]) {
      const sound = res.json() as Sound;
      // Measured from the file itself: one second of WAV.
      expect(sound.sizeBytes).toBe(WAV.length);
      expect(sound.durationSec).toBeCloseTo(1, 1);
    }
  });

  it('names the sound: body name, then track title, then the downloaded file name', async () => {
    const chosen = await download('basic', 'named', { name: 'Chosen name', track: { title: 'Listed title' } });
    expect(chosen.json().name).toBe('Chosen name');

    const titled = await download('basic', 'named', { track: { title: 'Listed title' } });
    expect(titled.json().name).toBe('Listed title');

    const fromFile = await download('basic', 'named', {});
    expect(fromFile.json().name).toBe('Rain on roof');

    // A title that only repeats the id says nothing: the file name is used.
    const idTitle = await download('basic', 'named', { track: { title: 'named' } });
    expect(idTitle.json().name).toBe('Rain on roof');
  });

  it('strips control characters from the name, falling through when nothing is left', async () => {
    const res = await download('basic', 't1', { name: 'Bad\u0000Na\u001fme\u007f' });
    expect(res.json().name).toBe('BadName');
    const blank = await download('basic', 'named', { name: '\u0001\u0002  ', track: { title: 'Ti\ntle' } });
    expect(blank.json().name).toBe('Title');
    const long = await download('basic', 't1', { name: 'n'.repeat(150) });
    expect(long.json().name).toBe('n'.repeat(100));
  });

  it('saves the cover as the image of the sound, listed in the images of the user', async () => {
    const owner = await freshUser();
    const res = await download('basic', 't1', { track: { title: 'Covered', coverUrl: `${server.url}/cover.png` } }, owner);
    expect(res.statusCode, res.body).toBe(201);
    const sound = res.json() as Sound;
    expect(sound.illustration.type).toBe('image');
    const url = (sound.illustration as { url: string }).url;
    const images = (await get('/api/images', owner)).json() as { key: string; url: string }[];
    expect(images.map((i) => i.url)).toEqual([url]);
    const img = await get(url, owner);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toContain('image/webp');
    // The image counts in the storage of the user.
    const me = (await get('/api/me', owner)).json();
    expect(me.usage.storageBytes).toBeGreaterThan(WAV.length);
  });

  it('fetches the cover through the plugin when it exports cover', async () => {
    const before = server.requests.length;
    const res = await download('full', 't5', { track: { title: 'Covered', coverUrl: `${server.url}/cover.png` } });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().illustration.type).toBe('image');
    const coverRequest = server.requests.slice(before).find((r) => r.url === '/cover.png');
    expect(coverRequest?.headers['x-cover']).toBe('via-plugin');
  });

  it.each([
    ['a cover that is not found', '/missing'],
    ['a cover that is not an image', '/not-image'],
    ['a cover the plugin cover function fails on', '/boom'],
  ])('saves the sound without an image for %s', async (_name, path) => {
    const owner = await freshUser();
    const res = await download('full', 't6', { track: { title: 'No cover', coverUrl: `${server.url}${path}` } }, owner);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().illustration.type).not.toBe('image');
    expect((await get('/api/images', owner)).json()).toEqual([]);
  });

  it('saves the sound without an image when the cover host is unreachable', async () => {
    const closed = await startServer((_req, res) => res.end());
    await closed.close();
    const owner = await freshUser();
    const res = await download('basic', 't1', { track: { title: 'Offline cover', coverUrl: `${closed.url}/c.png` } }, owner);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().illustration.type).not.toBe('image');
  });

  /** Files left for a user: audio, images and the shared temp folder. */
  const filesOf = (owner: TestUser) => {
    const list = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);
    return {
      audio: list(join(config.audioDir, owner.id)),
      images: list(join(config.imageDir, owner.id)),
      tmp: list(config.tmpDir),
    };
  };

  it('refuses a download over the storage quota, leaving no sound and no file', async () => {
    const owner = await freshUser();
    db.update(users).set({ limitStorageBytes: 100 }).where(eq(users.id, owner.id)).run();
    const res = await download('basic', 't1', { track: { title: 'Too big', coverUrl: `${server.url}/cover.png` } }, owner);
    expectError(res, 400, 'quota_exceeded');
    expect((await get('/api/sounds', owner)).json()).toEqual([]);
    expect((await get('/api/images', owner)).json()).toEqual([]);
    expect(filesOf(owner)).toEqual({ audio: [], images: [], tmp: [] });
  });

  it('refuses bytes that are not audio with unsupported_type, leaving nothing', async () => {
    const owner = await freshUser();
    const res = await download('basic', 'garbage', { track: { title: 'Garbage', coverUrl: `${server.url}/cover.png` } }, owner);
    expectError(res, 415, 'unsupported_type');
    expect((await get('/api/sounds', owner)).json()).toEqual([]);
    expect(filesOf(owner)).toEqual({ audio: [], images: [], tmp: [] });
  });

  it('saves bytes a plugin answered as a Response', async () => {
    const res = await download('basic', 'bytes', { track: { title: 'From bytes' } });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().sizeBytes).toBe(WAV.length);
  });

  it('answers provider_error when the download fails, saving nothing', async () => {
    const owner = await freshUser();
    expectError(await download('full', 'boom', {}, owner), 502, 'provider_error');
    expectError(await download('full', 'missing', {}, owner), 502, 'provider_error');
    expect((await get('/api/sounds', owner)).json()).toEqual([]);
  });

  it('answers 404 for an unknown plugin or one that does not download, and 400 for a bad body', async () => {
    expectError(await download('nope', 't1'), 404, 'not_found');
    expectError(await download('broken', 't1'), 404, 'not_found');
    expectError(await download('full', 't1', { name: 5 }), 400, 'validation');
    expectError(await download('full', 't1', { other: true }), 400, 'validation');
  });

  it('works with a long track id holding slashes', async () => {
    const trackId = `https://site.example/a/${'q'.repeat(120)}.wav`;
    const before = server.requests.length;
    const res = await download('full', trackId, {});
    expect(res.statusCode, res.body).toBe(201);
    const seen = server.requests.slice(before).find((r) => r.url === '/audio.wav');
    expect(seen?.headers['x-download']).toBe(trackId.slice(0, 50));
  });
});

describe('admin plugins', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await signUp(app, ADMIN_EMAIL);
  });

  it('refuses a non-admin on every admin plugin route', async () => {
    expectError(await call(app, user, 'GET', '/api/admin/plugins'), 403, 'forbidden');
    expectError(await call(app, user, 'PUT', '/api/admin/plugins/full/env', { env: {} }), 403, 'forbidden');
    expectError(await call(app, user, 'POST', '/api/admin/plugins/reload'), 403, 'forbidden');
  });

  it('lists loaded and failed folders, with the reason and the variables', async () => {
    const res = await call(app, admin, 'GET', '/api/admin/plugins');
    expect(res.statusCode, res.body).toBe(200);
    const plugins = res.json().plugins as { id: string; functions: string[] }[];
    expect(plugins.map((p) => p.id)).toEqual(['basic', 'broken', 'full']);
    expect(plugins.find((p) => p.id === 'broken')).toEqual({
      id: 'broken',
      folder: 'broken',
      status: 'failed',
      error: 'manifest.json is missing',
      name: null,
      version: null,
      developer: null,
      source: null,
      icon: null,
      repository: null,
      description: {},
      guide: {},
      cachePolicy: {},
      features: [],
      needs: [],
      functions: [],
      env: {},
    });
    expect(plugins.find((p) => p.id === 'full')).toMatchObject({
      folder: 'full',
      status: 'loaded',
      error: null,
      name: 'Full Fixture',
      version: '2.1.0',
      developer: 'Fixture Dev',
      source: 'https://example.com/full',
      needs: ['fetch'],
      env: {},
    });
    expect(plugins.find((p) => p.id === 'full')!.functions).toContain('download');
  });

  it('saves the variables of a plugin, validated, and lists them', async () => {
    expectError(
      await call(app, admin, 'PUT', '/api/admin/plugins/full/env', { env: { '1bad': 'x' } }),
      400,
      'validation',
    );
    expectError(
      await call(app, admin, 'PUT', '/api/admin/plugins/full/env', { env: { 'has-dash': 'x' } }),
      400,
      'validation',
    );
    expectError(await call(app, admin, 'PUT', '/api/admin/plugins/full/env', { env: { OK: 5 } }), 400, 'validation');
    expectError(await call(app, admin, 'PUT', '/api/admin/plugins/full/env', {}), 400, 'validation');

    const saved = await call(app, admin, 'PUT', '/api/admin/plugins/full/env', { env: { API_KEY: 'k-123', region: '' } });
    expect(saved.statusCode, saved.body).toBe(204);
    const plugins = (await call(app, admin, 'GET', '/api/admin/plugins')).json().plugins as {
      id: string;
      env: Record<string, string>;
    }[];
    expect(plugins.find((p) => p.id === 'full')!.env).toEqual({ API_KEY: 'k-123', region: '' });
    expect(plugins.find((p) => p.id === 'basic')!.env).toEqual({});

    // A failed folder can be given its variables before it loads.
    expect((await call(app, admin, 'PUT', '/api/admin/plugins/broken/env', { env: { A: 'b' } })).statusCode).toBe(204);
  });

  it('answers 404 for the variables of an unknown plugin', async () => {
    expectError(await call(app, admin, 'PUT', '/api/admin/plugins/nope/env', { env: {} }), 404, 'not_found');
  });

  it('reloads the plugins folder and answers the fresh list', async () => {
    writePlugin(pluginsDir, 'late');
    const res = await call(app, admin, 'POST', '/api/admin/plugins/reload');
    expect(res.statusCode, res.body).toBe(200);
    const plugins = res.json().plugins as { id: string; status: string }[];
    expect(plugins.map((p) => p.id)).toEqual(['basic', 'broken', 'full', 'late']);
    expect(plugins.find((p) => p.id === 'late')!.status).toBe('loaded');
    const listed = (await get('/api/downloaders')).json().downloaders as { id: string }[];
    expect(listed.map((d) => d.id)).toEqual(['basic', 'full', 'late']);
    // The reloaded plugins still answer.
    expect((await get('/api/downloaders/full/latest')).statusCode).toBe(200);
  });
});
