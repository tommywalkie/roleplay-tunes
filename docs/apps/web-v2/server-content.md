# Web app — server-driven content

Screens whose text and configuration the server owns: the rules, the release notes, the contact
form and the credits. This doc is a spec: the rules below are the behavior the app promises.

## Server rules (terms of service)

One sanitized text per language the administrator enabled (an admin setting, English and
French by default), plus a version stamp that moves only when the text changes.
While the version on record is not current, the rules dialog blocks the board and can only be
accepted or answered by signing out.

The sign-up page gates creation on a checkbox that unlocks only once the reader reaches the foot
of the text. A tap on the locked row opens the rules in an agree mode: an agree button stays
greyed until the foot is reached, then ticks the box and closes. Switching language re-earns
that unlock — another language is another text. Profile offers a read-only copy; an admin writes
the text.

## Release notes (changelog)

The server serves one Markdown file per version and language (see the repo
[`docs/README.md`](../../README.md) for the file format and the version bump), turned into HTML
and sanitized like the rules. The server owns the seen state: it knows whether a newer version
exists for the user.

The app opens the release-notes dialog when there are unseen notes, once the rules are loaded
and answered. Closing it in any way records that the notes were seen. New accounts see it too,
after the rules; Profile offers it again.

When the server has a roadmap, the dialog has two tabs: the releases, open first, and the
roadmap. The roadmap changes nothing for the user: it is never "unseen". Kind badges in both get
one muted colour per kind, never the lamp.

## Contact form

Shown only when the server is configured for one; the server tells the app at runtime, so a
restart applies a change with no rebuild. The dialog posts to this server (rate-limited and
honeypot-checked) and confirms in place; the page never leaves. Where the message goes is the
server's choice: kept for the Admin page's Messages, or emailed to the server owner (see
[`../server/content.md`](../server/content.md)). A message the server could not send shows an
error, never a success. Name and email are prefilled for a signed-in user.

## Credits

One card per work: each bundled icon set (source, version, count, licence), and the fonts. The
icon sets come from the generated icon index; the font versions are read at build time.
