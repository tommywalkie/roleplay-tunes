/**
 * Local folders: folders of the server an administrator offers as sources in Discover.
 *
 * A scan walks a folder and keeps an index of its audio files in SQLite (`local_files`), with
 * what their tags say. A rescan reads a file again only when its size or modification time
 * changed, so a large library costs one `stat` per file once indexed. Embedded covers are
 * stored once each, by the hash of the picture, under `localCoversDir`.
 *
 * Nothing is copied: a sound saved from a local folder links to the file (`sounds.localFileId`).
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, rm, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { parseFile } from 'music-metadata';
import sharp from 'sharp';
import {
  SOUND_META_MAX,
  type AdminLocalSource,
  type Downloader,
  type DownloaderAlbum,
  type DownloaderItem,
  type DownloaderPage,
} from '@dnd/shared';
import { config } from './config.js';
import { db, sqlite } from './db/index.js';
import { localFiles, localSources } from './db/schema.js';
import { toIllustration } from './illustrations.js';
import { detectAudioType } from './storage.js';

export type LocalSourceRow = typeof localSources.$inferSelect;
export type LocalFileRow = typeof localFiles.$inferSelect;

/** File extensions a scan looks at; the content is then checked like an upload's. */
const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'mp4', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm']);
/** Rows written per transaction during a scan. */
const BATCH = 200;
/** Entries per page in Discover. */
const PAGE = 60;
const COVER_EDGE = 512;
const HASH_RE = /^[a-f0-9]{32}$/;

/** What a local folder offers in Discover: the same pages as a plugin's. */
const LOCAL_FUNCTIONS = ['listPage', 'searchPage', 'getAlbum', 'getTrack', 'preview', 'download'];
const LOCAL_FEATURES = ['pages', 'metadata', 'preview', 'download', 'duration', 'size'];

/** The pages every local folder offers: its files, and its albums. */
const LOCAL_PAGES: Downloader['pages'] = [
  {
    id: 'files',
    name: { en: 'Files', fr: 'Fichiers' },
    description: {
      en: 'Every indexed sound of the folder, the newest first.',
      fr: 'Tous les sons indexés du dossier, les plus récents d’abord.',
    },
    features: [],
    metadataFields: [],
  },
  {
    id: 'albums',
    name: { en: 'Albums', fr: 'Albums' },
    description: {
      en: 'The album tags of the folder’s files.',
      fr: 'Les étiquettes d’album des fichiers du dossier.',
    },
    features: [],
    metadataFields: [],
  },
];

/** A local folder's page, or undefined when it has no such page. */
export function localPage(page: string): Downloader['pages'][number] | undefined {
  return LOCAL_PAGES.find((entry) => entry.id === page);
}

/** The stable id of a file: the same folder and path always give the same id. */
export function localFileId(sourceId: string, relPath: string): string {
  return createHash('sha256').update(`${sourceId}\0${relPath}`).digest('hex').slice(0, 32);
}

export function localSource(id: string): LocalSourceRow | undefined {
  return db.select().from(localSources).where(eq(localSources.id, id)).get();
}

export function localFile(id: string): LocalFileRow | undefined {
  return db.select().from(localFiles).where(eq(localFiles.id, id)).get();
}

/** The file on disk of an indexed file, or null when its folder is gone from the index. */
export function localFilePath(file: LocalFileRow): { root: string; relPath: string } | null {
  const source = localSource(file.sourceId);
  return source ? { root: source.path, relPath: file.relPath } : null;
}

/** Whether a linked sound's file is still indexed (one indexed lookup). */
let fileIndexed: ReturnType<typeof sqlite.prepare> | undefined;
export function localFileIndexed(id: string): boolean {
  // Prepared on first use: the table exists only once the schema is applied at start.
  fileIndexed ??= sqlite.prepare('SELECT 1 FROM local_files WHERE id = ?');
  return fileIndexed.get(id) !== undefined;
}

/** Forgets one file the server found missing when asked for it; the next scan agrees. */
export function forgetLocalFile(id: string): void {
  db.delete(localFiles).where(eq(localFiles.id, id)).run();
}

export const coverPath = (hash: string) => join(config.localCoversDir, `${hash}.webp`);
export const isCoverHash = (value: string) => HASH_RE.test(value);
const coverUrl = (hash: string | null) => (hash ? `/api/local/covers/${hash}` : undefined);

// Scanning

const scans = new Map<string, Promise<void>>();

export const isScanning = (id: string) => scans.has(id);

/**
 * Scans one folder, or joins the scan already running for it. Never throws: what went wrong
 * is kept on the folder (`scanError`) for the Admin page.
 */
export function scanLocalSource(id: string): Promise<void> {
  const running = scans.get(id);
  if (running) return running;
  const scan = runScan(id).finally(() => scans.delete(id));
  scans.set(id, scan);
  return scan;
}

/** Scans every folder, one after the other (at server start). */
export async function scanAllLocalSources(): Promise<void> {
  for (const { id } of db.select({ id: localSources.id }).from(localSources).all()) {
    await scanLocalSource(id);
  }
}

/** Waits for every running scan (shutdown, tests). */
export async function settleScans(): Promise<void> {
  await Promise.all([...scans.values()]);
}

async function runScan(id: string): Promise<void> {
  const source = localSource(id);
  if (!source) return;
  let error: string | null = null;
  try {
    const info = await stat(source.path).catch(() => null);
    if (!info?.isDirectory()) {
      // Kept as is: a folder that is only unmounted for now links up again on the next scan.
      error = 'Folder not found';
    } else {
      await indexFolder(source);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : 'Scan failed';
  }
  // The folder may have been removed while it was scanned.
  db.update(localSources)
    .set({ scannedAt: new Date(), scanError: error })
    .where(eq(localSources.id, id))
    .run();
  await pruneCovers();
}

/** Every audio file under `root`, as paths relative to it. Hidden entries and links are skipped. */
async function* walk(root: string, dir = root): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return; // An unreadable subfolder: its files are left out.
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(root, path);
    else if (entry.isFile() && AUDIO_EXTENSIONS.has(extensionOf(entry.name))) {
      yield relative(root, path).split(sep).join('/');
    }
  }
}

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

async function indexFolder(source: LocalSourceRow): Promise<void> {
  const known = new Map(
    db
      .select({ id: localFiles.id, sizeBytes: localFiles.sizeBytes, mtimeMs: localFiles.mtimeMs })
      .from(localFiles)
      .where(eq(localFiles.sourceId, source.id))
      .all()
      .map((row) => [row.id, row]),
  );
  const seen = new Set<string>();
  let batch: (typeof localFiles.$inferInsert)[] = [];
  const flush = () => {
    if (batch.length === 0) return;
    const rows = batch;
    batch = [];
    db.transaction((tx) => {
      for (const row of rows) {
        tx.insert(localFiles)
          .values(row)
          .onConflictDoUpdate({
            target: localFiles.id,
            // A file read again keeps the date it was first found: "Latest" stays put.
            set: {
              sizeBytes: row.sizeBytes,
              mtimeMs: row.mtimeMs,
              mimeType: row.mimeType,
              durationSec: row.durationSec,
              title: row.title,
              artists: row.artists ?? null,
              album: row.album ?? null,
              year: row.year ?? null,
              trackNo: row.trackNo ?? null,
              coverHash: row.coverHash ?? null,
            },
          })
          .run();
      }
    });
  };

  for await (const relPath of walk(source.path)) {
    const id = localFileId(source.id, relPath);
    const absolute = join(source.path, ...relPath.split('/'));
    const info = await stat(absolute).catch(() => null);
    if (!info) continue;
    // To the millisecond: file systems and copy tools keep no finer date reliably.
    const mtimeMs = Math.floor(info.mtimeMs);
    const previous = known.get(id);
    if (previous && previous.sizeBytes === info.size && previous.mtimeMs === mtimeMs) {
      seen.add(id);
      continue;
    }
    const read = await readFile(absolute, relPath);
    if (!read) continue; // Not readable audio: left out, as an upload would be refused.
    seen.add(id);
    batch.push({
      id,
      sourceId: source.id,
      relPath,
      sizeBytes: info.size,
      mtimeMs,
      addedAt: new Date(),
      ...read,
    });
    if (batch.length >= BATCH) flush();
  }
  flush();

  const gone = [...known.keys()].filter((id) => !seen.has(id));
  if (gone.length > 0) {
    db.transaction((tx) => {
      for (const id of gone) tx.delete(localFiles).where(eq(localFiles.id, id)).run();
    });
  }
}

/** What one file holds: its type, duration and tags, and its cover stored once. Null if unreadable. */
async function readFile(absolute: string, relPath: string) {
  const head = Buffer.alloc(64);
  try {
    const handle = await open(absolute, 'r');
    try {
      await handle.read(head, 0, head.length, 0);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
  const type = detectAudioType(head);
  if (!type) return null;
  try {
    const { format, common } = await parseFile(absolute, { duration: true, skipCovers: false });
    const durationSec = format.duration;
    if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
      return null;
    }
    const picture = common.picture?.find((p) => p.type === 'Cover (front)') ?? common.picture?.[0];
    const fileName = relPath.slice(relPath.lastIndexOf('/') + 1);
    return {
      mimeType: type.mime,
      durationSec,
      title:
        clean(common.title, 100) ??
        clean(fileName.replace(/\.[^.]+$/, '').replace(/_+/g, ' '), 100) ??
        'Sound',
      artists: clean((common.artists ?? (common.artist ? [common.artist] : [])).join(', ')) ?? null,
      album: clean(common.album) ?? null,
      year: clean(common.year) ?? null,
      trackNo: typeof common.track?.no === 'number' ? common.track.no : null,
      coverHash: picture?.data ? await storeCover(Buffer.from(picture.data)) : null,
    };
  } catch {
    return null;
  }
}

/** Tag text without control characters, trimmed and cut; undefined when empty. */
function clean(value: string | number | undefined, max = SOUND_META_MAX): string | undefined {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max)
    .trim();
  return text || undefined;
}

/** Stores a cover once, by the hash of its bytes; null when it is not a readable image. */
async function storeCover(data: Buffer): Promise<string | null> {
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 32);
  const target = coverPath(hash);
  if (existsSync(target)) return hash;
  try {
    await mkdir(config.localCoversDir, { recursive: true });
    await sharp(data)
      .rotate()
      .resize(COVER_EDGE, COVER_EDGE, { fit: 'cover', position: 'centre' })
      .webp()
      .toFile(target);
    return hash;
  } catch {
    await rm(target, { force: true });
    return null;
  }
}

/** Deletes the stored covers no indexed file shows anymore. */
export async function pruneCovers(): Promise<void> {
  let names: string[];
  try {
    names = await readdir(config.localCoversDir);
  } catch {
    return;
  }
  const used = new Set(
    db
      .selectDistinct({ hash: localFiles.coverHash })
      .from(localFiles)
      .where(isNotNull(localFiles.coverHash))
      .all()
      .map((row) => row.hash),
  );
  for (const name of names) {
    const hash = name.replace(/\.webp$/, '');
    if (!used.has(hash) && scans.size === 0) await rm(join(config.localCoversDir, name), { force: true });
  }
}

// What the Admin page and Discover show

export function fileCount(sourceId: string): number {
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(localFiles)
      .where(eq(localFiles.sourceId, sourceId))
      .get()?.n ?? 0
  );
}

export function toAdminLocalSource(row: LocalSourceRow): AdminLocalSource {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    agentDescription: row.agentDescription,
    path: row.path,
    illustration: toIllustration(row),
    fileCount: fileCount(row.id),
    scanning: isScanning(row.id),
    scannedAt: row.scannedAt?.toISOString() ?? null,
    scanError: row.scanError,
  };
}

/** A local folder among Discover's sources. */
export function toLocalDownloader(row: LocalSourceRow): Downloader {
  const illustration = toIllustration(row);
  return {
    id: row.id,
    name: row.name,
    version: '',
    developer: '',
    source: null,
    icon: illustration.type === 'image' ? illustration.url : null,
    repository: null,
    description: row.description ? { en: row.description } : {},
    agentDescription: row.agentDescription ? { en: row.agentDescription } : undefined,
    guide: {},
    cachePolicy: {},
    features: LOCAL_FEATURES,
    functions: LOCAL_FUNCTIONS,
    pages: LOCAL_PAGES,
    trackLicenses: [],
    kind: 'local',
    illustration,
  };
}

export function localDownloaders(): Downloader[] {
  return db.select().from(localSources).orderBy(asc(localSources.name)).all().map(toLocalDownloader);
}

/** An album's id in the address: its name, base64url. */
const albumIdOf = (album: string) => Buffer.from(album, 'utf8').toString('base64url');
const albumOfId = (id: string) => Buffer.from(id, 'base64url').toString('utf8');

export function toLocalTrack(file: LocalFileRow): DownloaderItem {
  const item: DownloaderItem = {
    id: file.id,
    kind: 'track',
    title: file.title,
    durationSec: file.durationSec,
    sizeBytes: file.sizeBytes,
  };
  if (file.artists) item.artists = file.artists;
  if (file.album) {
    item.album = file.album;
    item.albumId = albumIdOf(file.album);
  }
  if (file.year) item.year = file.year;
  const cover = coverUrl(file.coverHash);
  if (cover) item.coverUrl = cover;
  return item;
}

const offsetOf = (cursor?: string) => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

/** One page of rows, with the cursor of the next one when there is more. */
function pageOf<T>(rows: T[], offset: number, map: (row: T) => DownloaderItem): DownloaderPage {
  const more = rows.length > PAGE;
  const items = rows.slice(0, PAGE).map(map);
  return more ? { items, nextCursor: String(offset + PAGE) } : { items };
}

/** `%` and `_` taken literally in a LIKE pattern. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** One page of a local folder's `pages` entry: `files` or `albums`. */
export function localListPage(sourceId: string, page: string, cursor?: string): DownloaderPage {
  if (page === 'albums') return albumsPage(sourceId, undefined, cursor);
  return filesPage(sourceId, cursor);
}

/** A search within one page of a local folder: `files` or `albums`. */
export function localSearchPage(sourceId: string, page: string, query: string, cursor?: string): DownloaderPage {
  if (page === 'albums') return albumsPage(sourceId, query, cursor);
  return filesSearch(sourceId, query, cursor);
}

/** The files found last first. */
function filesPage(sourceId: string, cursor?: string): DownloaderPage {
  const offset = offsetOf(cursor);
  const rows = db
    .select()
    .from(localFiles)
    .where(eq(localFiles.sourceId, sourceId))
    .orderBy(desc(localFiles.addedAt), asc(localFiles.relPath))
    .limit(PAGE + 1)
    .offset(offset)
    .all();
  return pageOf(rows, offset, toLocalTrack);
}

/** Tracks whose title, artists, album or path holds the query. */
function filesSearch(sourceId: string, query: string, cursor?: string): DownloaderPage {
  const offset = offsetOf(cursor);
  const pattern = likePattern(query);
  const rows = db
    .select()
    .from(localFiles)
    .where(
      and(
        eq(localFiles.sourceId, sourceId),
        sql`(${localFiles.title} LIKE ${pattern} ESCAPE '\\' OR ${localFiles.artists} LIKE ${pattern} ESCAPE '\\'
          OR ${localFiles.album} LIKE ${pattern} ESCAPE '\\' OR ${localFiles.relPath} LIKE ${pattern} ESCAPE '\\')`,
      ),
    )
    .orderBy(asc(localFiles.title))
    .limit(PAGE + 1)
    .offset(offset)
    .all();
  return pageOf(rows, offset, toLocalTrack);
}

/**
 * The albums, as the album tags name them. A file without an album tag belongs to none: it
 * shows on the Files page only.
 */
function albumsPage(sourceId: string, query?: string, cursor?: string): DownloaderPage {
  const offset = offsetOf(cursor);
  const rows = db
    .select({
      album: localFiles.album,
      trackCount: sql<number>`count(*)`,
      year: sql<string | null>`min(${localFiles.year})`,
      artists: sql<string | null>`CASE WHEN count(DISTINCT ${localFiles.artists}) = 1 THEN min(${localFiles.artists}) END`,
      coverHash: sql<string | null>`min(${localFiles.coverHash})`,
    })
    .from(localFiles)
    .where(
      and(
        eq(localFiles.sourceId, sourceId),
        isNotNull(localFiles.album),
        query ? sql`${localFiles.album} LIKE ${likePattern(query)} ESCAPE '\\'` : undefined,
      ),
    )
    .groupBy(localFiles.album)
    .orderBy(sql`${localFiles.album} COLLATE NOCASE`)
    .limit(PAGE + 1)
    .offset(offset)
    .all();
  return pageOf(rows, offset, (row) => {
    const item: DownloaderItem = {
      id: albumIdOf(row.album!),
      kind: 'album',
      title: row.album!,
      trackCount: row.trackCount,
    };
    if (row.year) item.year = row.year;
    if (row.artists) item.artists = row.artists;
    const cover = coverUrl(row.coverHash);
    if (cover) item.coverUrl = cover;
    return item;
  });
}

/** One album and a page of its tracks, in track order. Null when no file has that album tag. */
export function localAlbum(sourceId: string, albumId: string, cursor?: string): DownloaderAlbum | null {
  const album = albumOfId(albumId);
  const offset = offsetOf(cursor);
  const where = and(eq(localFiles.sourceId, sourceId), eq(localFiles.album, album));
  const total = db.select({ n: sql<number>`count(*)` }).from(localFiles).where(where).get()?.n ?? 0;
  if (total === 0) return null;
  const rows = db
    .select()
    .from(localFiles)
    .where(where)
    .orderBy(sql`${localFiles.trackNo} IS NULL`, asc(localFiles.trackNo), asc(localFiles.relPath))
    .limit(PAGE + 1)
    .offset(offset)
    .all();
  const first = rows[0];
  const head: DownloaderItem = { id: albumId, kind: 'album', title: album, trackCount: total };
  const artists = new Set(rows.map((r) => r.artists).filter(Boolean));
  if (artists.size === 1) head.artists = [...artists][0]!;
  if (first?.year) head.year = first.year;
  const cover = coverUrl(rows.find((r) => r.coverHash)?.coverHash ?? null);
  if (cover) head.coverUrl = cover;
  return { album: head, tracks: pageOf(rows, offset, toLocalTrack) };
}

/** One indexed file of a folder, or undefined. */
export function localTrackOf(sourceId: string, fileId: string): LocalFileRow | undefined {
  const file = localFile(fileId);
  return file?.sourceId === sourceId ? file : undefined;
}
