# Changelog — `@dnd/plugin-sdk`

The package version follows the plugin contract: a major version per `pluginApi`, a minor version
for an addition plugins may use, a patch for a fix that changes nothing for them.

## 1.0.0

Plugin API 1.

- Manifest: `id`, `name`, `version`, `pluginApi`, `developer`, `source`, `icon`, `repository`,
  `description` and `guide` (per language), `cachePolicy`, `features`, `metadataFields`, `needs`,
  `entry` (`mjs`; `wasm` and `cli` declared, not run yet), `rateLimits`. Its JSON Schema is
  `manifest.schema.json`.
- Entry module functions: `latest`, `search`, `listAlbums`, `getAlbum`, `getTrack`, `preview`,
  `download`, `cover`, each called as `(ctx, args)`.
- `ctx`: `fetch`, `fetchText`, `browse`, `browseText`, `env`, `log`.
- Entries: `id`, `title`, `kind` and the optional details, including `durationSec` and
  `sizeBytes` (features `duration` and `size`).
