# Web app — pages and lists

How the app is laid out, the shared mechanics of the list pages, and the per-user tags: synonyms
and categories. This doc is a spec: the rules below are the behavior the app promises.

## Places and pages

Four places, in the tab bar on phones and on the rail on wider screens (which adds Settings, and
Admin for administrators):

- **Scenes**: the user's scenes; a scene opens its own page.
- **Library**: the user's own sounds, mixes and playlists in one list — uploaded, made, or added
  from Discover. One **New** button opens a menu: upload sounds, new mix, new playlist. The old
  Sounds and Mixes addresses lead here.
- **Discover**: where new sounds come from. It lists **sources** first, one row each: the
  **public library** (what people share on this server), then every source plugin the server
  loaded, with its icon, name and its own line in the reader's language. Each row has a
  **Browse** button that goes into the source; nothing is listed before.
- **Profile**: the account, with the way to Settings, Categories and Admin.

Every page follows the same rules:

- **One list per page.** A page holds one core feature or one list. It never switches between
  lists in place (no tabs, no source picker, no view switch): another list is another page,
  reached from a page that lists the choices, and narrowing a list (to one kind of item) is a
  choice in its filters menu.
- **A page under another names its parent.** A scene, the Categories page, a Discover source,
  one of its lists or an album shows a back arrow and, above its title, the parent's name as a
  quiet link: the page it was opened from (Scenes, Profile, Discover, the source, or the list
  the album was opened from, search words included).
- **Page actions fit phones.** The action buttons of a page's title row show their icon and
  words from tablet width up; on phones, the icon alone, its words shown as the app's own note on
  hover and keyboard focus (never the browser's tooltip), and kept as the button's name.

## Search

The search field sticks to the top of the scrolling area; the title scrolls away. Search matches
an item's name and the synonyms the user sees on it, on list pages, in Discover's public library
(where it also reads the owner's name and the description), and in the "choose" lists. A
Discover source searches through its plugin, once the reader confirms the search: the server
paces each source.

## Sort

A sort control sits beside the search field: by name either way, or by when the item was added.
Sorting is applied before the list is paged, and changing it returns to the first page.

## Display and filters

On the Library and in Discover's public library, a gear button beside the sort control opens the
page's display and filters (a drop-down on wider screens, a panel on phones). Each page keeps its
own choices, saved in the browser so they survive a reload.

- **Display**: classic, compact, tiny or list (see [`board-and-tiles.md`](board-and-tiles.md)).
- **Items per page**: Auto (the default: as many as fit, see Pagination), 10, 20, 50, or All on
  one page. Changing it returns to the first page. With All there is nothing to turn, so the
  page shows no pager. It is a display choice, not a filter: the badge does not count it.
- **Filters**, any number at once, everything shown by default, each group under its own label
  (Kind of item, Categories, Other filters for the two switches):
  - **Kind of item**: all, sounds only, or mixes (and playlists) only.
  - **Categories**: the user's categories as chips, shown once they have one. Choosing some keeps
    the items carrying any of them. The choice lasts for the visit, not across reloads.
  - **Only mine** (Library only): hides what the user added from Discover.
  - **Hide copyrighted sounds**: hides sounds whose license is Copyrighted.
- A badge on the gear counts the filters at work, the kind and the chosen categories counting as
  one each; a reset button in the panel turns them all back off. When the filters leave nothing,
  the page says so and offers the same reset.
- Changing the display or a filter returns to the first page.

## Pagination

Lists are paged. On Scenes, the Library and Discover's public library (the last two with Items
per page on Auto), a page of tiles holds as many whole rows as fit on screen between the top of
the grid and the pager, never fewer than one row, and is sized again when the window, the
display or the tiles change size; a Discover source fits its rows the same way. Other lists of
rows (the list display, Admin) keep a fixed number per page. The pager sits at the foot of the
list — held above the docked player on phones and tablets, and at the foot of the window on
desktop — so it is reachable even when the list is short. Turning a page scrolls back to the
top. A new search or filter returns to the first page.

Turning a page is animated, with a button or a swipe: the old page fades out, then the new one
fades in while sliding in from the side it was turned towards (from the right for the next page,
from the left for the previous one). Never both pages at once. With reduced motion asked for,
the page simply changes.

On list pages, a sideways swipe across the list also turns the page: right to left for the next
page, left to right for the previous one. Only a quick, clearly sideways swipe counts, so
scrolling the list never turns a page. A swipe that starts on a slider, on a row that scrolls
sideways (the category filters), or at the very edge of the screen (the system's own back
gesture) is left alone.

## Synonyms and categories belong to each user

Each user puts their own on any item they own or added.

- On an item they see the owner's synonyms (not removable) and their own; only their own
  categories.
- A duplicate is the exact same text. A synonym no item carries is deleted by the server; a
  category stays until its owner deletes it.
- **Categories** are created, changed and deleted through one dialog, from the editor's field or
  from the Categories page (reached from Profile). The list pages filter by them: inside the
  display and filters panel on the Library and the public library, as a row of chips under the
  search on Scenes. A category has
  a colour, an optional icon, and text that stays readable on its background.
