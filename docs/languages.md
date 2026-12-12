# Languages and translation manifests

The app speaks several languages, and every language the project knows about — supported or
only planned — has one static manifest. This doc is the workflow around them.

## The i18n folder

All translation content is web-only and lives under `apps/web-v2/src/i18n/`; `@dnd/shared`\r
keeps just the known language codes the server validates against. The folder is laid out for\r
human readers:\r
\r
```\r
apps/web-v2/src/i18n/\r
  index.tsx          i18n context, locale detection and formatting helpers\r
  translations/      one message file per supported language (en.ts is the source of keys)\r
  manifests/\r
    index.ts         loads and shape-checks the JSON files, exports the lists below\r
    keys.json        every message key with a plain description of what its string says\r
    languages/       one manifest per known language, named by its code\r
```\r
\r
`manifests/languages/<code>.json` holds one JSON file per language (`en.json`, `fr.json`,\r
`es.json`, and so on). Each manifest carries:\r
\r
- **Who the language is**: `code` (the language code, also the i18n file name) and `name`\r
  (its own name, as shown to users).\r
- **Where its translation stands**: `level` (`not-supported`, `partial` or `complete`),\r
  `supported` (the app offers the language in its pickers), `planned` (the project intends to\r
  support it), and `aiGenerated` (its translation was produced by a machine).\r
- **`keys`**: a mirror of the app's message keys, one entry per key, each\r
  `{ ok, ai, translatorNotes }` — `ok` when the language has its own string for the key,\r
  `ai` when that string is machine-generated, and `translatorNotes` for whoever reviews it.\r
\r
`manifests/keys.json` lists every message key with a plain description of what its string\r
says, so a translator sees what each key is for without reading the code.\r
\r
The manifests and `keys.json` are read through `apps/web-v2/src/i18n/manifests/index.ts`,\r
which checks their shape at load and exports `LANGUAGE_MANIFESTS`, `SUPPORTED_LOCALES` and\r
`KEY_DESCRIPTIONS`.\r
\r
English is the fallback: any key a language does not have (`ok: false`) is shown in English,\r
so a partial translation never breaks a screen. A language can also mix kinds: some keys\r
reviewed by a person (`ok: true, ai: false`), some machine-translated (`ok: true, ai: true`),\r
some still missing (`ok: false`) — the progress dialog shows each kind in its own colour\r
(green, amber, neutral).

## The message files

The message files live in `apps/web-v2/src/i18n/translations/`: `en.ts` is the source of text
keys; `fr.ts`, `es.ts` and the others mirror it key by key. A new key is added to `en.ts`
first (and to the other message files), then `manifests/keys.json` gains its description and
the manifests gain the key: `ok: true` where a translation exists, `ok: false` elsewhere. The
manifests are edited by hand like any source file; their per-key flags are what the
translation-progress dialog shows.

## Adding or promoting a language

1. Add the message file and the manifest (or flip `supported`/`planned`/`level` on an
   existing one), with `ai: true` on every machine-generated key.
2. If the language becomes supported, add its code to `SUPPORTED_LOCALES` in
   `apps/web-v2/src/i18n/manifests/index.ts` and its name to the app's locale names; the
   language pickers, the saved locale and the browser-language detection pick it up from
   there. The known-language list the server validates against stays in `@dnd/shared`.
3. Update the release notes in every shipped language. The notes ship in English and French;
   every other language falls back to English, so a new version always adds `1.x.y.en.md` and
   `1.x.y.fr.md` and bumps the same version in the root, web and server `package.json`.

## Server rule languages

Which languages the server rules can be written in is an administrator setting (default:
English, the fallback language), not a static list: `PUT /api/admin/settings/languages`. It only chooses
the languages of the rules editor — it never stops a user from using the app in the language
they chose. Only supported languages are selectable anywhere in the app, so the admin page's
rule-language checkboxes cover the supported ones only; planned languages stay listed in the
translations dialog as informative entries.

## Translation progress dialog

The Profile menu and the sign-in/sign-up page (next to the privacy notice) open a dialog
that renders the manifests responsively: per language its name and code, a progress bar
split by translation kind, the counts of reviewed, machine-translated and missing strings as
icon-plus-number indicators, and an expandable per-key breakdown whose right-side status
reads "Translated by AI" for machine-generated keys, with translator notes when there are
any.
