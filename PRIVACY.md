# Privacy policy

> The current version of this policy is on the website: https://nebur96.github.io/bookmark-searcher/privacy.html

_Last updated: 28 December 2026_

Bookmark Search is a Chrome extension for searching and opening your bookmarks. It runs entirely in your browser. It has no server and sends nothing over the network itself. It has no analytics, ads or tracking.

## What it reads

- **Your bookmarks** (`bookmarks` permission), to search them and show which folder each one is in, and the time Chrome records for when each bookmark was last opened, to count bookmarks you open elsewhere in Chrome. It never changes your bookmarks.
- **The addresses of your open tabs** (`tabs` permission). It checks them only when you open a bookmark, so it can switch to a tab that already shows that page instead of opening a duplicate.
- **Site icons** (`favicon` permission), from Chrome's own icon cache, to show next to each bookmark.

## What it stores

Most of it is in `chrome.storage.local`, which stays on your device and isn't synced to your Google account:

- **Settings:** theme, accent color, compact mode, which folders to search, and how many bookmarks to list.
- **Usage history:** for each bookmark you open, through the extension or elsewhere in Chrome (taken from the last-opened time Chrome keeps for each bookmark), its address, a count of how often you open it, and when you last opened it. This ranks the bookmarks you use most higher. Old opens count for less over time. At most 500 bookmarks are tracked, and entries for deleted bookmarks are removed. When you reset the counter, the time of the reset is stored too, so earlier opens aren't counted again.
- **Pinned bookmarks:** the addresses of the bookmarks you pin, in order.
- **Open counter:** a single number counting how many bookmarks you've opened through the extension, shown in the Support section of Settings, and whether you've dismissed the one-time thank-you banner it shows in the popup after 200 opens. **Reset counter** under Ranking leaves this number alone.

Value lists are in `chrome.storage.sync` instead, so they follow you to your other computers:

- **Value lists:** the lists you create in Settings (a name and its values, such as "Regions: us-01, eu-01"), and for each bookmark you assign a list to, that bookmark's address (with `%s` in it) and which list it uses.

When Chrome sync is on, Chrome syncs these through your Google account, as it does your bookmarks. When it's off, they stay on your device. Everything else stays on your device either way.

What you type in the search box isn't stored.

## What it shares

Nothing. The extension sends no data anywhere. The only data that leaves your device is the value lists, and only through Chrome's own sync when you have it on. None of it is sold, given to third parties, or used for advertising or any other purpose.

The use of information received from Chrome APIs adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements.

## Deleting your data

- To clear your usage history, open Settings and click **Reset counter** under Ranking.
- To remove a pin, unpin the bookmark in the popup or in Settings.
- To remove a value list, delete it in Settings under Value lists; a bookmark goes back to "No list" there too. With sync on, that removes it on your other computers as well.
- Uninstalling the extension deletes everything it stored on that computer. To be sure synced value lists are gone from your other computers too, delete them in Settings first.

## Changes and contact

Changes to this policy are published on this page with a new date. For questions, [open an issue](https://github.com/Nebur96/bookmark-searcher/issues).
