# Web app — account and admin

This doc is a spec: the rules below are the behavior the app promises.

## Auth

Sessions are cookies (Better Auth). A missing or expired session means "signed out" and shows
the sign-in page. On sign-out, clear only the signed-in user's state on the live query — do not
clear the whole query cache, which detaches the observer and leaves the board on screen.
Account creation is offered only when sign-ups are open, and requires reading the server rules
to the end (see [`server-content.md`](server-content.md)).

## Settings

Storage used against the limit, the per-file limits, the language, and the account. The user
changes their pseudonym here; the name field reads as a pseudonym everywhere.

**Profile picture.** Also in the account settings: choose an image (uploaded at once, cropped
square like item images, counted in storage) or remove it. It shows on Profile and beside
everything the user shares, to every signed-in user; without one, the initials show instead.

## Profile

Profile picture (or initials), name, email, links to Settings and Admin, and sign out. On phones the main areas get a
tab each; the desktop rail also lists Settings and Admin. Profile also offers the release notes
again, the Credits dialog, the translation progress dialog (see
[`../../languages.md`](../../languages.md)), and the "install the app" instructions.

## Admin page

Administrators only: server disk use, the sign-up toggle, default limits, the rule languages
(the languages the server rules can be written in, from the admin setting; every known
language is listed with its manifest state), and a user list with search. Per user: role, access, own limits, a password reset link, and delete. Contact messages,
when the server keeps them, are listed here (read/unread, delete).

The plugins card lists every folder of the plugins folder in rows like Discover's sources: icon,
name, version and developer. A plugin that loaded shows no status line (there is no on/off
state); one that failed shows why. Each plugin's variables (name and value) are edited there and saved
together, applying from its next call. A reload reads the plugins folder again and restarts every
plugin, with no server restart.

The local folders card lists the server's folders offered as sources in Discover: picture, name,
path, and what the last scan found (running, failed with its reason, or the number of audio
files). Adding one opens a folder browser over the server's own file system (inside the container
under Docker), starting at the data folder; the folder's name fills an empty name. Each folder has
a name, an optional description and an icon or image; its path never changes once added. A
rescan reads only new and changed files again; removing a folder keeps its files on disk.

## Password reset

An admin creates a reset link; it points back at this app, which handles the token.
