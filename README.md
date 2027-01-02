# Bookmark Search

A Chrome extension to fuzzy-search your bookmarks from a hotkey and jump straight to them.

**Website:** https://nebur96.github.io/bookmark-searcher/

## Features

- **Popup search** — press `⌘ Shift K` (macOS) or `Ctrl+Shift+K` (Windows/Linux) and start typing.
- **Address-bar mode** — type `b`, then Space, then your query in the omnibox.
- **Usage-based ranking** — bookmarks you open more often rank higher over time, whether you open them from the extension or elsewhere in Chrome (from the last-opened time Chrome keeps for each bookmark, Chrome 114+). This stays on your device.
- **Pinned bookmarks** and a "Most used" view.
- **Value lists** — put `%s` in a bookmark's URL and assign it a list in Settings (e.g. a "Weather" bookmark with "Cities: Lisbon, Porto, London"); search shows one row per value, with `%s` filled in. Lists sync across your devices.
- **Switch to open tab** — opening a bookmark that's already open jumps to its tab.
- **Customizable** — theme (light/dark/system), density, accent color, and which folders to search.

## Install (unpacked)

1. Clone this repo.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the repo folder.

To change the hotkey, go to `chrome://extensions/shortcuts`.

## Privacy

Everything stays in your browser, except value lists, which Chrome syncs with your profile: see the [privacy policy](https://nebur96.github.io/bookmark-searcher/privacy.html).

## Support

Bookmark Search is free. If it saves you time, you can [buy me a coffee on Ko-fi](https://ko-fi.com/rfpereira).

## Tests

The search ranking, highlighting, tab switching and pruning in `search.js` are tested with Node's built-in test runner, so there's nothing to install (Node 20+):

```sh
npm test
```

The tests run `search.js` in Node with a stand-in for the `chrome` API (`test/fake-chrome.js`).

## Website

The website is plain HTML and CSS in `docs/`, published by GitHub Pages from `main`, `/docs`. It has no JavaScript and loads nothing from other sites, and its links and images are relative, since it's served under `/bookmark-searcher/`. Preview it with:

```sh
python3 -m http.server -d docs
```

The privacy policy is in both `docs/privacy.html` and `PRIVACY.md`: change both.

## Icons

The logo is drawn by `logo.js`, which is also used for the logo in the popup and Settings and for the toolbar icon in your accent colour. After changing it, regenerate the PNGs in `icons/` (needs Google Chrome; set `CHROME` to use another Chromium binary):

```sh
node scripts/make-icons.mjs
```

## Releasing

1. Bump `version` in `manifest.json` and `package.json`, and commit.
2. `npm run package` zips the committed extension files into `dist/bookmark-search-<version>.zip`.
3. Create a GitHub release `v<version>` with the release notes and the zip attached (`gh release create v<version> --draft --target main --notes-file <notes> dist/bookmark-search-<version>.zip`, then publish it, which creates the tag).
4. Upload the same zip in the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole). [`store/listing.md`](store/listing.md) has the listing text, permission justifications and privacy answers.

The store screenshots and promo tile in `store/` show the popup and Settings with made-up bookmarks (`scripts/store-demo.js`). The same script renders the website's images in `docs/images/`: the popup alone, in light and dark, without captions. To regenerate them after a UI change (needs Chrome and an internet connection for favicons):

```sh
node scripts/make-store-images.mjs         # both
node scripts/make-store-images.mjs store   # only store/
node scripts/make-store-images.mjs site    # only docs/images/
```
