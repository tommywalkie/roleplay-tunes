# Deployment

One Docker image holds the server and the web app. `Dockerfile` is at the repo root.

## The image

The build generates the icon manifests, builds the web app, then the server; the server serves
the app and reads the icons from the built output. Data (database, audio, images) lives in a
mounted **volume** — back it up. The release-notes folder is copied in, like the dev schema
folder.

The image keeps dev dependencies while the server still creates its tables at start; switch to a
production install once it uses migrations.

## Run

```bash
docker build -t roleplay-tunes .
docker run -d -p 3000:3000 -v roleplay-tunes-data:/data \
  -e AUTH_SECRET="$(openssl rand -base64 48)" \
  -e PUBLIC_URL=https://roleplay-tunes.example.com \
  -e ADMIN_EMAIL=you@example.com \
  roleplay-tunes
```

- `AUTH_SECRET` is required; keep the same value between restarts, or everyone is signed out.
- `PUBLIC_URL` is the address people type, without a trailing slash. Put the container behind a
  reverse proxy that provides HTTPS, and tell the server to trust the proxy.
- `ADMIN_EMAIL` — **set your own and register it right after the first start, before sharing the
  address.** Sign-up is public and no email is verified, so whoever registers that address first
  becomes the administrator (see [`../apps/server/auth.md`](../apps/server/auth.md)).

Every setting is listed and explained in `.env.example`; the server refuses to run on an invalid
value.

## Docker Compose

`compose.example.yml` at the repo root runs the app with its two optional layers: a **cache**
(Redis) and a **browser** for the plugins that browse (`chromedp/headless-shell`, a headless
Chromium reached over CDP). Copy it to `compose.yml`, set the values marked "change me", then
`docker compose up -d`. Each layer is optional: remove its service and its lines in the app's
`environment` and the server falls back to its built-in memory cache, or lists browsing plugins
as not loaded. The cache can be any store speaking the Redis protocol (Valkey, Kvrocks, Garnet)
in place of Redis. Chromium only answers a CDP Host that is an IP or a `*.localhost` name, so the
browser service is named `browser.localhost` and reached by that name — no fixed IP, no subnet to
reserve on the host.

## Network

The web app's dev port is fixed because the server trusts that origin by default, and in
development the dev proxy makes the session cookie same-origin. In production the server serves
the app itself.

## Contact form

The mode (`off`, `local` for the Admin page's messages, or `smtp` to email them through your own
mail server) is read at start, so a restart applies a change with no rebuild. The settings are in
`.env.example`; see [`../apps/server/content.md`](../apps/server/content.md).

## Downloader plugins

Each server chooses its own downloader plugins: one folder per plugin in the plugins folder
(`plugins/` at the repository root, gitignored; `/plugins` in the image, to mount as a volume,
read-only is fine). They are read at start, and again from the Admin page's reload, with no
restart. What a plugin folder holds and how it runs is in
[`../apps/server/plugins.md`](../apps/server/plugins.md).

A plugin that does not load is listed on the Admin page with its reason and the server runs on
without it. The administrator who installs a plugin trusts its code: it runs inside the server's
process, in a thread of its own.

Plugins that browse need a browser. The image ships none: point `PLUGINS_BROWSER_URL` at one
reachable over CDP (a Chromium in its own container, for instance). Locally, leave it empty and
install Playwright's Chromium once (`npx playwright install chromium`, from `apps/server`); it is
started when a plugin browses and closed after a minute of idling. Without a browser, a plugin that
needs one is listed as not loaded.

## Local folders

An administrator can offer folders of music already on the server as sources in Discover, from
the Admin page. The folder browser only sees the server's own file system: under Docker, mount
the music into the container (read-only is fine) and pick it there. The files are used in place,
never copied; their index and covers live in the data volume. Scans run at start and from the
Admin page's rescan.

## Cache

The server has one cache. For now it holds what plugins return (entries, albums, tracks) and their
covers, never the pages these were read from, so browsing the same lists again is fast and spends
none of a plugin's rate limit. By
default it lives in the server's memory and is emptied at restart; `CACHE_MODE=redis` keeps it in
any store speaking the Redis protocol (Redis, Valkey, Kvrocks, Garnet) at `CACHE_STORE_URL`, which
also keeps it across restarts. If that store is down, everything keeps working, uncached. How long a
plugin's answer is kept comes from its manifest, or `CACHE_TTL_SEC`. The settings are in
`.env.example`.

## Licensing

The repo is source-available under the Permissive-P minus AO License (`LICENSE` at the root), which
excludes Anthropic and OpenAI. The production build keeps third-party `@license` comments, since the
minifier strips them and MIT/ISC ask for them in copies.
