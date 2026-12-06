# Web app — library and sharing

Sounds and mixes are private or public. Public ones are listed in Discover's **public library**
(preview, add); what the user owns or added is their **Library**. A public mix holds public
sounds and playlists only. This doc is a spec: the rules below are the behavior the app promises.

## Added items keep their owner

Only the owner edits an added item. Everyone else sets their own volume and scenes, adds their
own tags, and can remove it from their library — the rest of its editor is greyed out.

Adding or removing an item shows at once everywhere, with no reload: its count moves right
away, and the Library, Scenes and Discover refresh — an added mix brings its sounds and
playlists along, a removed one takes them back out.

## Publishing

Publishing a mix publishes the private sounds and playlists it holds, after a dialog that names
them. An invalid action is explained before it happens, never refused on the form after a click.

## Unpublish = remove, never propagate

An item made private leaves every public mix that holds it — the owner's own included, and those
mixes stay public. A dialog says first which of the owner's public mixes lose it, and how many
users added it.

## Removing from your library

- **An added mix** can always be removed. Its sounds still used elsewhere stay (the dialog says
  how many); unused ones are ticked to leave with it.
- **An added sound** is all or nothing: while a mix you added holds it, nothing changes and a
  dialog names that mix. Items reached only through an added mix leave with that mix.

## How many users added an item

An item carries a count of how many other users have it in their library, read the same way
everywhere ("Added by N game masters") as a bookmark and its number. Nobody adds their own item,
so the count is only ever other accounts; at zero the mark is greyed on a library row and hidden
on a tile. Unpublishing takes the item out of every library.

## Discover

Discover lists its sources (see [`pages-and-lists.md`](pages-and-lists.md)): the public library,
then the **downloader plugins** the host installed on the server, shown in production builds.

- **The public library** has the features of the Library: tiles in any display, search, sort,
  the kind, category and copyright filters, items per page. Other people's items have no editor:
  a tile's menu offers to add it to the user's library or take it back out, and in the list
  display the row ends with that same button (greyed for the user's own items).
- **A plugin source** has its own page listing what it offers, one row each with a Browse
  button: **Latest** (what it added last), **Albums**, **Search**. Each opens its own page that
  holds only that list; nothing is fetched before. An album opens its own page, whose back link
  returns to the list it was opened from. Each track can be previewed and saved.

A source only offers what its plugin exports, so a sounds-only source simply has no album view,
and a source with no previews shows no play button. Long listings show more on demand.
A track's length and file size show under its title when the source gives them, so the user can
tell before playing or saving it whether it fits their limits.

Saving a track is the same as the user uploading it themself: a normal sound of theirs, with the
same checks and storage limit, filled with the details the source gives (license, artists, year,
album, description, link) and its cover — a track without one takes its album's. Before it
starts, a dialog shows what will be saved: name, cover, length and size, details, license and
description, with the source's fuller details when the plugin has them (the name stays the one
listed). Confirming closes it and the download
carries on in the background; several can run at once, and each says when it lands or fails.

Previews play through the server. Covers load straight from the source, or through the server for
a plugin that serves its own. The server paces each source, so a preview or a save can take a few
seconds to start.

**A local folder** (added by an administrator) is listed like a plugin source, with its own
picture and description, and offers Latest, Albums and Search. Its albums follow the files' album
tags, in track order; files without an album tag are only in Latest and Search. Saving one of its
tracks makes a **linked sound**: it plays the file where it is, is never copied, and counts
against no one's storage; its cover is shared with every sound from the same album. If the file
is later removed from the server, the sound stays wherever it is used but is **unavailable**:
greyed out with a broken-link mark, and playing it says the file is gone instead. A file put back
in place links up again after a rescan.

## Illustrations

An item shows no illustration, an icon, or an uploaded image. A client sends an icon by its id;
an image is uploaded separately. The icon picker covers the bundled icon sets; "choose image"
reuses an image already shown on an item the user can use. The icon and image pickers keep one
height and scroll their own grid.

## Public library listing

- Lists newest first, sounds and mixes together.
- Rows are readable on phones: under the name, what the item is; at the foot, who shared it and
  its license. The description and license sit under the row, full width.
- An empty Library, and a scene with nothing in it, point to the public library.
