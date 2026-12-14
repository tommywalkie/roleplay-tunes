# Server — API

Fastify, with one route file per resource. The OpenAPI documentation is served by the app (a UI
and a JSON spec). This doc is a spec: the rules below are the behavior the server promises.

## Validation caveat

**Route schemas are documentation only.** Every handler validates with the zod schemas from
`@dnd/shared` — Fastify's own validation coerced values and could not read multipart bodies.
Response schemas still shape the output, so any loose object must allow additional properties or
its contents are stripped.

## Assistant

Personal integrations support OpenRouter, Mistral and OpenAI-compatible public HTTPS
servers with a model list and chat completions. Custom servers may be keyless. Keys are
encrypted using the server authentication secret and are never included in settings
responses. Rotating that secret requires users to enter their keys again.

Connection checks use model discovery and, on OpenRouter, its key endpoint. They exclude
models known to lack text or tool support. Discovery cannot prove inference access or
credit availability. Each chat request checks the selected provider and model and streams
one model turn. The browser validates and runs tools using the signed-in account and live
player, then sends each result back for the next turn. Disconnecting cancels generation.

History search, retrieval, saving and clearing are scoped to the signed-in account.
Search returns summaries, not entire conversations. Saves check the revision so an older
tab cannot overwrite a newer thread or recreate one that has been cleared.

## Errors

Errors share one shape the web client understands, with an optional per-field map for form
errors. The client also reads the auth library's own error shape.

## Ownership

Anything a request names must belong to (or be usable by) the user; ids they cannot use are
reported exactly like ids that do not exist. Scene membership of a sound or mix is replaced
wholesale on save.

## Auth

The auth library serves its own routes — see [`auth.md`](auth.md).

## Content

The release notes, the rules, and the contact form (rate-limited and honeypot-checked) — see
[`content.md`](content.md).

## Discover and libraries

`GET /api/discover` is the catalog of every public sound and mix, each with the caller's relation
to it (`available`, `added`, or `owner`). `PUT` and `DELETE` on `/api/library/sounds/:id` and
`/api/library/mixes/:id` add a public item to the caller's own library or take it back out (see
[`sharing.md`](sharing.md)).

## Downloaders

The `/api/downloaders` routes go through the **plugin system** (see [`plugins.md`](plugins.md)):
list the loaded plugins with what they offer and the functions they export, then per plugin the
pages it declares (each listed, and searched within), one album with its tracks, one track's
details, a track's preview (streamed, with `Range` passed on), a cover for a plugin that serves
its own, and a download. Listings are paged by an opaque cursor the plugin chooses. Album and
track ids are the plugin's own and come back as they were given.

A download saves the track as a new sound of the caller, exactly like an upload of theirs, with
the details and cover the source gives. A plugin failure, timeout or provider error is answered as
`provider_error`; an upload refusal (quota, type, duration) keeps its own code.

Administrators list every plugin folder (loaded or not, with the reason), set a plugin's
variables, and reload the plugins folder without restarting the server.

**Local folders** are listed among the downloaders as sources of kind `local`, and answer the same
routes (pages, album, track, preview, save) from the server's index of the folder instead of a
plugin. Saving a track creates a linked sound rather than an upload. A linked sound
whose file is gone is marked unavailable, and its audio answers `file_missing`. Administrators
add (an existing absolute folder, once), edit (name, description, picture; never the path),
remove and rescan local folders, and browse the server's folders to pick one. Scans run in the
background, at start and on demand.

## Images

An icon is sent by its id; an image is uploaded separately as a multipart request.
