# Feed Filter

Two Safari userscripts for iPhone that strip the endless-scroll parts out of Instagram and YouTube:

| Script | Site | What it does |
| --- | --- | --- |
| [`instagram.user.js`](instagram.user.js) | instagram.com | Hides Reels, Explore and suggested posts. Sends `/reels/` and `/explore/` back to the home feed, including when you tap around inside the site. |
| [`youtube.user.js`](youtube.user.js) | m.youtube.com | Hides the Shorts tab and Shorts shelves. Opens `/shorts/ID` as a normal video (`/watch?v=ID`). |

Install page: **https://zgordon29.github.io/feed-filter/**

> These work in **Safari**, not in the Instagram or YouTube apps. Safari extensions also don't run in sites added to the Home Screen as web apps, so open the sites in Safari itself. A normal Safari bookmark or Home Screen shortcut that opens in Safari is fine.

## Install on iPhone

1. **Get the Userscripts app.** Install *Userscripts* (free, by Justin Wasack) from the App Store.
2. **Pick a folder for scripts.** Open the Userscripts app, tap the button to set the scripts directory, and choose a folder, for example *On My iPhone › Userscripts*.
3. **Turn on the Safari extension.** Open *Settings › Apps › Safari › Extensions › Userscripts* (on iOS 17 and earlier: *Settings › Safari › Extensions*). Turn it on and allow it on instagram.com and m.youtube.com, or on all websites.
4. **Install the scripts.** In Safari, open https://zgordon29.github.io/feed-filter/ and tap *Install Instagram script*. Safari shows the script's code. Tap the extensions button in the address bar (the puzzle piece, or the **ᴀA** menu), tap *Userscripts*, and tap *Install*. Do the same for the YouTube script.
5. **Check it works.** Open instagram.com in Safari: the Reels and Explore tabs should be gone. Open m.youtube.com: the Shorts tab should be gone.

If nothing changes, open the Userscripts extension menu on that site and check the script is listed and switched on, and that the extension has permission for the site (step 3).

### Updates

Each script has `@updateURL` and `@downloadURL` pointing at the GitHub Pages copy. When a new version is published (with a higher `@version`), open the Userscripts extension menu in Safari and tap *Check for updates*, or reinstall from the install page.

## Settings

Each script starts with a `CONFIG` object. Edit it in the Userscripts app (tap the script to open its editor), save, and reload the page.

**Instagram**

| Setting | Default | Effect |
| --- | --- | --- |
| `hideReels` | `true` | Hides the Reels tab, Reels in the feed, and Reels on profiles. |
| `hideExplore` | `true` | Hides Explore links. See the note on Search below. |
| `hideSuggested` | `true` | Hides suggested posts that carry a "Suggested for you" aria-label. |
| `suggestedTextFallback` | `false` | Also hides posts whose visible text says "Suggested for you". Off by default because it matches on text, not an href or aria-label. |
| `redirectReels` | `true` | `/reels/...` goes to the home feed. Single shared Reels (`/reel/ID/`) still open. |
| `redirectExplore` | `true` | `/explore/...` goes to the home feed, including hashtag and location pages. `/explore/search/` is left alone. |
| `DEBUG` | `false` | See below. |

**YouTube**

| Setting | Default | Effect |
| --- | --- | --- |
| `hideShortsTab` | `true` | Hides the Shorts tab in the bottom bar. |
| `hideShortsShelves` | `true` | Hides Shorts shelves, and single Shorts mixed into feeds and search. |
| `redirectShorts` | `true` | `/shorts/ID` opens as `/watch?v=ID` (a `t=` start time is kept). |
| `DEBUG` | `false` | See below. |

### DEBUG mode

Set `DEBUG: true` to see what the script matches without losing it. Matched elements get a red outline instead of disappearing, and each one is logged to the console as `[feed-filter] hid <reason>`. Redirects still happen in DEBUG mode. This is the quickest way to check the selectors on your phone after Instagram or YouTube changes their pages.

### Known trade-offs

- **Instagram Search:** on iPhone, Instagram's Search tab is the same `/explore/` link as Explore, so `hideExplore` hides it and `redirectExplore` sends it home. Go to `instagram.com/explore/search/` directly to search, or set both to `false`.
- **Suggested posts:** Instagram usually marks these only with visible text. Until a real page snapshot shows an aria-label to use, `hideSuggested` may catch nothing; turn on `suggestedTextFallback` if you see them.
- **Redirects reload the page.** When the scripts redirect, they load the new page fresh rather than switching inside the app, which is slower but reliable.

## How it works

- **Runs at document-start.** Each script adds its CSS before the page draws anything, so blocked items never flash on screen, and redirects happen before the page loads.
- **MutationObserver.** Both sites build pages with JavaScript and keep adding content as you scroll. The observer marks new matches with a `data-feed-filter` attribute, and un-marks elements the site reuses for something else.
- **Only hrefs and aria-labels.** Instagram and YouTube generate their class names, which change often. The scripts select by link targets (`a[href^="/reels/"]`, `a[href^="/shorts/"]`) and aria-labels only. To hide the block around a link (a whole nav tab, a whole Shorts shelf), they climb from the link to the largest parent that holds no other kind of link.
- **In-app navigation.** The scripts wrap `history.pushState` and `history.replaceState` and listen for `popstate`, so tapping into Reels or Shorts inside the site redirects too. If Safari runs the script isolated from the page, the wrap can't see the site's calls, so the observer also checks the URL whenever the page changes.

## Development

Needs Node 20 or later. npm's cache is set to `.npm-cache/` in this folder (see `.npmrc`), so nothing is written to your user profile.

```powershell
npm install
npm test
```

Tests run each script in [jsdom](https://github.com/jsdom/jsdom) the way Safari does at document-start: the script starts on an empty page, then a fixture from `test/fixtures/` is added, and the tests check what got hidden and where it redirected. Redirects go through a `window.__FEED_FILTER_TEST__.navigate` hook, which only the tests set.

### Adding real page snapshots

`placeholder-home.html` in each fixtures folder is hand-written. To test against the real sites, save snapshots next to them:

1. In Chrome or Edge on a computer, open the page, press F12, and turn on device mode (Ctrl+Shift+M) with an iPhone selected. Reload so the site serves its mobile page.
2. Scroll a little so the feed loads, then in the Console run `copy(document.documentElement.outerHTML)`.
3. Paste into a new file, for example `test/fixtures/instagram/home.private.html` or `test/fixtures/youtube/home.private.html`.
4. Run `npm test`.

Every `.html` file in a fixtures folder runs through the "every fixture" tests: no script errors, every Reels/Explore/Shorts link ends up hidden, normal YouTube videos stay visible, and the main page container is never hidden.

Snapshots contain your username, followers and possibly messages. Files named `*.private.html` are ignored by git so they stay on your computer.

### Publishing

GitHub Pages serves this repository's `main` branch from the root, so the scripts are at `https://zgordon29.github.io/feed-filter/<name>.user.js`. Bump `@version` in a script whenever you change it, so the Userscripts app offers the update.
