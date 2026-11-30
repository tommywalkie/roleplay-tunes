# Server — content

Text and configuration the server owns: the rules, the release notes, the contact form and the
settings they share. This doc is a spec: the rules below are the behavior the server promises.

## Settings

A key/value store holds whether sign-ups are open, the default limits, and the rules text per
language plus a version stamp that moves only when the text really changes. Per-user limit
overrides live on the user row and are layered over the defaults.

## Rules sanitizer

One sanitizer and one allowlist (shared with the app's editor) protect the rules text and the
release notes — the only HTML the app renders from the server.

## Release notes

The server reads a folder of Markdown notes from its working directory, one file per version and
language, each opening with a date front matter. The body becomes HTML, sanitized like the rules,
and is served per language. The folder is read once in production and re-read on every call in
development, so an edited note shows on reload. The server also owns the seen state: whether a
newer version exists for a user, and recording that they have seen the latest.

A list item opening with a known kind in braces gets a badge with the kind's name in the file's
language, added after sanitizing; the rules' allowlist is left as it is.

The same folder may hold a **roadmap** per language. It is served with the notes, in the reader's
language or else English, and is null when there is none. It has no version and plays no part
in the seen state.

A new version needs both language files and the same version in the root, web and server
`package.json`; see the repo [`docs/README.md`](../../README.md).

## Contact form

The server owns the contact setting (`off`, `local` or `smtp`) and tells the app at runtime only
whether there is a form, so a restart applies a change with no rebuild. Either way the dialog
posts to one rate-limited, honeypot-checked route; a filled honeypot is accepted and dropped.

- **Local**: the route stores the message, and the Admin page lists them.
- **SMTP**: the route emails the message to the configured recipient through the configured mail
  server and keeps nothing. The email replies to the person who wrote. When the mail server
  refuses or cannot be reached, the route says so and the dialog shows it, so nobody believes a
  lost message was sent. With an account set, the password only ever travels over TLS.

The app side of all of this is in `docs/apps/web-v2/server-content.md`.
