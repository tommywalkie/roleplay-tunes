# Web app — board and tiles

The board is the grid of tiles a game master taps. This doc is a spec: the rules below are the
behavior the app promises.

- A tile shows the item's image or icon, and is lit while it plays.
- A "once" sound shows its progress along its tile.
- A mix tile says what it is (its kind — a mix or a playlist) and how many sounds it holds,
  each behind its own icon.
- On phones a tile shows a picture band; an image shows whole over a blurred copy of itself.

## Displays

The Library and Discover's public library each offer four displays (see
[`pages-and-lists.md`](pages-and-lists.md)):

- **Classic**: the tile as described above.
- **Compact**: the tile's picture and name only, without the line of details under it.
- **Tiny**: narrow tiles exactly as tall as compact ones — the same picture band and the name
  on one line, cut if long — packed closer, so a phone fits three to a row where classic fits
  two. No three-dot button: a tap
  plays, and the menu and editor are reached from another display.
- **List**: one row per item — picture, name, what it is, license, owner, how many users added
  it, description — with a play button and, at the end, the item's own three-dot button (a
  sound's menu, a mix's editor) in the Library, its add or remove button in the public library.

In the public library, other people's items have no editor: the three-dot menu of a tile adds
the item to the user's library or takes it back out (a sound's menu keeps its ways to play).

## Sound tile menu

Plays the sound with its own mode, once, as a loop, or with random pauses (offered as a few
suggested ranges), and opens its editor. Playing from here uses the chosen mode even if the
sound already plays — it starts over in that way, never doubled.

## Scene boards

The Scene page is one board of its mixes and sounds, playable, with search and sort. Scenes, the
Library and the public library are the same tile grid with search, sort, and empty and no-match
states; the Library and the public library mix sounds and mixes in one grid, ordered together
(see [`pages-and-lists.md`](pages-and-lists.md)).
