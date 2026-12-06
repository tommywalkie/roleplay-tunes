/**
 * What a plugin's entry module is: an ES module whose default export is an object of functions,
 * each called as `(ctx, args)` and each optional. A function that is missing is simply not
 * offered.
 */

/** Browser options for `ctx.browse` and `ctx.browseText`. */
export interface BrowseOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** For `browseText`: what the page must reach before its HTML is read. */
  waitFor?: 'domcontentloaded' | 'load' | 'networkidle';
}

/** What the server hands every function: requests made for the plugin, within its rate limits. */
export interface PluginContext {
  /** An HTTP request made by the server; `init` as in `fetch` (headers, method, body). */
  fetch(url: string | URL, init?: RequestInit): Promise<Response>;
  /** The same, as text; anything but a 2xx throws. */
  fetchText(url: string | URL, init?: RequestInit): Promise<string>;
  /** A request made through a real browser (its cookies, its fingerprint). */
  browse(url: string | URL, options?: BrowseOptions): Promise<Response>;
  /** A page opened in the browser, as its HTML once loaded. */
  browseText(url: string | URL, options?: BrowseOptions): Promise<string>;
  /** The variables an administrator set for this plugin. */
  readonly env: Readonly<Record<string, string>>;
  /** A line in the server log, under the plugin's id. */
  log(...args: unknown[]): void;
}

/** The text fields an entry may carry, besides its id and title. */
export const ENTRY_TEXT_FIELDS = [
  'albumId',
  'album',
  'artists',
  'year',
  'description',
  'license',
  'url',
  'movie',
  'game',
  'tv',
  'coverUrl',
] as const;

/**
 * One entry: an album to open, or a track to preview and download. Only `id` and `title` are
 * required: some sources give little more than a name. `id` is the plugin's own, any string.
 */
export interface Entry {
  id: string;
  title: string;
  /** `track` when missing. */
  kind?: 'album' | 'track';
  albumId?: string;
  album?: string;
  artists?: string;
  year?: string;
  description?: string;
  license?: string;
  /** The page of the work at the source. */
  url?: string;
  movie?: string;
  game?: string;
  tv?: string;
  /** A track's length, known before it is played. */
  durationSec?: number;
  /** The size of the file a download would save, in bytes, known before it is fetched. */
  sizeBytes?: number;
  /** For an album: how many tracks it holds. */
  trackCount?: number;
  /** The provider's cover address; a track without one takes its album's. */
  coverUrl?: string;
}

/** A page of entries; a bare array is a page with no next one. The cursor is the plugin's own. */
export type Page<T = Entry> = { items: T[]; nextCursor?: string } | T[];

/** What `getAlbum` answers: the album, and a page of its tracks. */
export interface AlbumAnswer {
  album: Entry;
  tracks: Page;
}

/**
 * Where audio or an image is: a URL the server fetches (`init` carrying the headers or method the
 * site needs), or the bytes. A `Response` is accepted as bytes too.
 */
export type Source =
  | { url: string; init?: { method?: string; headers?: Record<string, string> }; filename?: string }
  | { data: ArrayBuffer; mimeType?: string; filename?: string }
  | Response;

type Answer<T> = T | Promise<T>;

/** Every function a plugin may export, with its arguments and its answer. */
export interface PluginFunctions {
  /** One page of a source page (manifest `pages`): `page` is one of its ids. */
  listPage(ctx: PluginContext, args: { page: string; cursor?: string }): Answer<Page>;
  /** Search within one source page: `page` is one of the manifest's page ids. */
  searchPage(ctx: PluginContext, args: { page: string; query: string; cursor?: string }): Answer<Page>;
  getAlbum(ctx: PluginContext, args: { albumId: string; cursor?: string }): Answer<AlbumAnswer>;
  getTrack(ctx: PluginContext, args: { trackId: string }): Answer<Entry>;
  preview(ctx: PluginContext, args: { trackId: string }): Answer<Source>;
  download(ctx: PluginContext, args: { trackId: string }): Answer<Source>;
  /** For covers the app cannot load straight from the site. */
  cover(ctx: PluginContext, args: { url: string }): Answer<Source>;
}

/** A plugin: any of the functions above. */
export type Plugin = Partial<PluginFunctions>;

/** The names of every function a plugin may export. */
export const PLUGIN_FUNCTIONS = [
  'listPage',
  'searchPage',
  'getAlbum',
  'getTrack',
  'preview',
  'download',
  'cover',
] as const satisfies readonly (keyof PluginFunctions)[];

/** The functions that answer entries (cacheable data), as opposed to audio or image sources. */
export const DATA_FUNCTIONS = [
  'listPage',
  'searchPage',
  'getAlbum',
  'getTrack',
] as const satisfies readonly (keyof PluginFunctions)[];

/**
 * Types a plugin's default export, with no effect at run time:
 * `export default definePlugin({ search(ctx, { query }) { … } })`.
 */
export function definePlugin<T extends Plugin>(plugin: T): T {
  return plugin;
}
