# Changelog — `@dnd/plugin-sdk`

The package version follows the plugin contract: a major version per `pluginApi`, a minor version
for an addition plugins may use, a patch for a fix that changes nothing for them.

## 1.0.0

Plugin API 1.

- Manifest: `id`, `name`, `version`, `pluginApi`, `developer`, `source`, `icon`, `repository`,
  `description` and `guide` (per language), `cachePolicy`, `features`, `metadataFields`,
  `pages`, `envFields`, `trackLicenses`, `needs`, `entry` (`mjs`; `wasm` and `cli` declared, not
  run yet), `rateLimits`. Its JSON Schema is `manifest.schema.json`.
- `pages` lists the pages a source offers as navigation options, each with an `id`, a
  per-language `name`, an optional per-language `description`, optional `features` and
  `metadataFields` (the plugin's own when missing), and an optional `illustration` (the
  `illustrationSchema` union from `@dnd/shared`, which this package depends on — `@dnd/shared`
  itself depends on no other package of the monorepo). Required and non-empty exactly when
  `features` includes `"pages"`; page ids must be unique. Checked by the server through
  `manifestCrossFieldErrors` when it reads a manifest.
- `envFields` declares the variables a plugin reads as `ctx.env`, each with a `name`, a `type`
  (`text`, or `password` for a key), a per-language `description`, an optional per-language
  `placeholder`, and whether it is `required`. The Admin page shows exactly these fields, and
  only when at least one is declared. A plugin is *ready* when every required field is set
  (always, when it declares none); an administrator can also enable or disable a plugin — a
  server setting, never a change to the plugin folder. A disabled plugin is not listed and its
  functions 404.
- `trackLicenses` names the license kinds its tracks carry, among the app's accepted licenses
  (`LICENSE_KINDS` in `@dnd/shared`).
- Entry module functions: `listPage(ctx, { page, cursor? })`,
  `searchPage(ctx, { page, query, cursor? })` (`page` is one of the manifest's page ids; both
  answer a page of entries and are cached like the other data functions), `getAlbum`,
  `getTrack`, `preview`, `download`, `cover`, each called as `(ctx, args)`.
- `ctx`: `fetch`, `fetchText`, `browse`, `browseText`, `env`, `log`.
- Entries: `id`, `title`, `kind` and the optional details, including `durationSec` and
  `sizeBytes` (features `duration` and `size`).
