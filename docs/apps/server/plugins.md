# Server — downloader plugins

Downloader plugins bring sounds in from other sites. Each server's administrators choose and
install their own; the server ships none. The plugin system is a **proxy and nothing else**: it
knows no provider, has no per-site behavior, and only runs the functions a plugin exports, doing
what the plugin asks through `ctx` within the plugin's rate limits.

## The contract: `@dnd/plugin-sdk`

`packages/plugin-sdk` is **the contract between the app and its plugins**, versioned on its own:
the manifest schema, the plugin system version (`pluginApi`), the known features, request types
and functions, and the types of `ctx`, the arguments, entries, pages and sources. The server reads
manifests and tidies entries with it, and the server imports it directly. `@dnd/shared` depends
on no other package of this monorepo; the SDK depends on it for `illustrationSchema` (a page's
picture), while the entry and page shapes the app uses mirror the SDK's, kept in sync by a
server test. How plugins are run
(workers, rate limits, cache, browser) stays the server's own.

- Its major version follows `pluginApi`; a minor version adds something plugins may use; a patch
  changes nothing for them. Every change goes in its `CHANGELOG.md`.
- `manifest.schema.json` is the manifest as a JSON Schema, generated from the schema
  (`pnpm --filter @dnd/plugin-sdk schema`; a test fails when it is out of date). A manifest that
  names it in `"$schema"` is checked and completed by editors.
- `definePlugin({ … })` types an entry module's default export, with no effect at run time.

## A plugin folder

One folder per plugin in the plugins folder (see [`../../ops/deployment.md`](../../ops/deployment.md)),
holding at least a `manifest.json` and the entry file it names. The folder is self-contained:
anything else the entry needs lives in it.

```jsonc
{
  "id": "internet-archive",          // optional: the folder name otherwise
  "name": "Internet Archive",
  "version": "1.0.0",
  "pluginApi": 1,                    // plugin system version
  "developer": "…",
  "source": "https://…",             // optional
  "icon": "https://…/favicon.ico",   // optional: a small image shown beside the name
  "repository": { "type": "git", "url": "https://…" },        // optional: the plugin's code
  "description": { "en": "…", "fr": "…" },                    // optional: one short line per language
  "guide": { "en": "…", "fr": "…" },                          // optional: a longer guide per language (Markdown)
  "agentDescription": { "en": "…" },                          // optional: what the source is for, written for the assistant
  "cachePolicy": { "fetch": 3600, "browse": 600, "cover": 86400 }, // optional: seconds, per type
  "features": ["pages", "albumCover", "trackCover", "preview", "metadata", "download"],
  "metadataFields": ["license", "artists", "year", "album", "description", "url"],
  "pages": [                          // required when "pages" is in features; ids unique
    {
      "id": "music",
      "name": { "en": "Music", "fr": "Musique" },
      "description": { "en": "…", "fr": "…" },   // optional, per language
      "features": ["preview"],                   // optional: the plugin's own when missing
      "metadataFields": ["artists"],            // optional: the plugin's own when missing
      "illustration": { "type": "icon", "iconId": "lucide:music", "svg": "…" }  // optional
    }
  ],
  "trackLicenses": ["Pixabay Content License"],  // optional: license kinds of its tracks
  "envFields": [                      // optional: variables the Admin page asks for
    {
      "name": "NAVIDROME_API_KEY",
      "type": "password",             // "text" (default) or "password"
      "description": { "en": "…", "fr": "…" },
      "placeholder": { "en": "…" },   // optional, per language
      "required": true
    }
  ],
  "needs": ["fetch"],                // "fetch", "browse"
  "entry": { "kind": "mjs", "path": "index.mjs" },
  "rateLimits": {                    // per request type: at most `max` per `windowSeconds`
    "fetch": { "max": 30, "windowSeconds": 60 },
    "download": { "max": 10, "windowSeconds": 60 }
  }
}
```

- `features` and `metadataFields` describe the plugin to people. What the app can ask of it is
  decided by the functions its entry actually exports. `features` accepts only the known
  feature labels (the same list for a page's own `features`). Listings and searches go
  through `pages` (see below), not through general features.
- `pages` lists the source's pages (feature `pages`): named listings the app shows as navigation
  options. It is required and non-empty exactly when `features` includes `"pages"`, and page ids
  must be unique — the server refuses the folder otherwise. A page's `features` and
  `metadataFields` fall back to the plugin's own when missing. A page may also carry an
  `illustration` (the same union as any item's: `none`, an `icon` of the app's icon sets with its
  SVG, or an `image` address), shown where the app lists the source's pages; the app falls back
  to a default icon when a page has none. `needs`, `rateLimits` and `cachePolicy` always stay
  plugin-level.
- `envFields` declares the variables a plugin reads as `ctx.env`; the Admin page shows exactly
  these fields, and only when at least one is declared. A plugin is **ready** when every
  required field is set (always true when it declares none).
- `trackLicenses` names the license kinds its tracks carry, among the app's accepted licenses.
- An administrator can **enable or disable** a plugin from the Admin page: a server setting, never
  a change to the plugin folder. A disabled plugin is not listed in Discover and its functions
  answer 404.
- `entry.kind` may be `mjs`, `wasm` or `cli`; this server runs `mjs` only, and lists the others as
  not supported yet.
- Rate limit types: `fetch` and `browse` (the plugin's own requests through `ctx`), and
  `preview`, `download` and `cover` (the server fetching what a plugin points to). A request over
  the limit waits its turn; it never fails because of the limit. A type with no limit is not held.
- `description` is a short, general line about the source; `guide` tells someone choosing a source
  what they will find there, the quality to expect and any warning (loud sounds, …).
  `agentDescription` is a separate line written for the assistant: which kinds of sounds the source
  holds and when to reach for it.
- `cachePolicy` sets, in seconds, how long things are cached (`0`: never). What `listPage`,
  `searchPage`, `getAlbum` and `getTrack` return is kept for
  the shortest of `fetch` and `browse`; covers for `cover`. A type it does not name uses the
  server's default (see
  [`../../ops/deployment.md`](../../ops/deployment.md)). A cached answer runs no plugin code and
  makes no request, so it never counts toward the rate limits.
- Only those results and covers (images only) are cached. The raw answers of `ctx.fetch`,
  `ctx.browse` and `ctx.browseText` never are: no page is ever stored. Audio is never cached
  either: a preview is streamed, and a download becomes the user's own upload.

## The entry module

An ES module whose default export is an object of functions, after Rollup's plugin convention.
Every function is called as `(ctx, args)`; each one is optional, and one that is missing simply is
not offered.

| Function | `args` | Answers |
| --- | --- | --- |
| `listPage` | `{ page, cursor? }` | a page of entries from one of the manifest's `pages`; `page` is the page id |
| `searchPage` | `{ page, query, cursor? }` | a page of entries from a search within one page |
| `getAlbum` | `{ albumId, cursor? }` | `{ album, tracks }`, tracks being a page |
| `getTrack` | `{ trackId }` | one track with all the details known |
| `preview` | `{ trackId }` | an audio source |
| `download` | `{ trackId }` | an audio source |
| `cover` | `{ url }` | an image source, for covers the app cannot load straight from the site |

- **A page** is `{ items, nextCursor? }` (a bare array is a page with no next one). The cursor is
  the plugin's own, handed back as it was given.
- **An entry** has an `id` (the plugin's own, any string), a `title`, a `kind` (`album` or
  `track`, `track` by default) and any of: `albumId`, `album`, `artists`, `year`, `description`,
  `license`, `url` (the work's page), `movie`, `game`, `tv`, `durationSec`, `sizeBytes`,
  `trackCount`, `coverUrl`. Entries without an id or a title are dropped; unknown fields are
  ignored.
- `durationSec` and `sizeBytes` tell a track's length and the size of the file a download saves
  before it is played or fetched, so a user can see whether it fits their limits. They are shown
  while browsing and never saved as sound details. A plugin that gives them lists `duration` and
  `size` in its `features`.
- When `getTrack` completes a listed track, its details win, but the title stays the one listed.
- In an album, a track without a cover, artists, year or license takes the album's.
- **A source** is `{ url, init?, filename? }` — the server fetches it, `init` carrying the
  headers or method the site needs — or the bytes, `{ data, mimeType?, filename? }`. A `Response`
  (such as what `ctx.fetch` or `ctx.browse` returned) is accepted as bytes too. With a URL, a
  preview passes the listener's `Range` on, so seeking works.

## `ctx`

| Member | What it does |
| --- | --- |
| `ctx.fetch(url, init?)` | an HTTP request made by the server, `init` as in `fetch` (headers, method, body) → `Response` |
| `ctx.fetchText(url, init?)` | the same, as text; anything but a 2xx throws |
| `ctx.browse(url, options?)` | a request made through a real browser (its cookies, its fingerprint) → `Response` |
| `ctx.browseText(url, options?)` | a page opened in the browser, as its HTML once loaded |
| `ctx.env` | the variables an administrator set for this plugin on the Admin page |
| `ctx.log(...)` | a line in the server log, under the plugin's id |

The plugin's global `fetch` is `ctx.fetch` too, so a plugin calling `fetch` directly is still
rate limited. User agent, referer and any header a site expects are the plugin's to pass.

## How plugins run

- Plugins are read at server start, and again when an administrator reloads them.
- Each plugin runs in **its own worker thread**, with a memory cap. Nothing a plugin does can stop
  the server:
  - a folder that does not load (no or invalid manifest, unsupported version or entry kind,
    missing entry, an import that throws or never ends, a browser it needs and does not have, an
    id already taken) is listed as not loaded, with the reason;
  - a call that throws, or a provider that answers with an error, fails that request only;
  - a call has a time limit; a plugin stuck in its own code past it is stopped, and started again
    on the next call. Time spent waiting on the server (rate limits, network) does not count as
    stuck.
- A plugin's variables are read at every call: saving them on the Admin page applies at once.
- The administrator who installs a plugin trusts its code: a worker thread keeps a plugin from
  stopping the server, not from reaching what the server can.
