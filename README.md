# Clipnote Go

A phone app for saving screenshots, reels and post links as notes, offline.

**Open it:** https://alifs-hub.github.io/clipnote-go/ It's the phone companion to Clipnote, which runs inside Claude.

- **Share from Instagram, Gallery or any app:** after you install it, Clipnote Go appears in Android's Share menu.
- **Works offline:** text is read on the phone with Tesseract. Notes and images stay on the phone.
- **Quick guesses:** a title from the biggest text, the @handle, the platform, the purpose, and to-dos.
- **Share to Google Keep:** one tap opens the Share menu with the note ready to send.
- **Send to Clipnote:** packs your notes and images into one file. In Clipnote (inside Claude), go to Settings → *Restore from file*, then tap *Process now*. Claude then writes proper titles and summaries on your own Claude plan, with no API costs.

## Install on Android
1. Open the GitHub Pages address in Chrome.
2. Chrome menu → **Install app** (or **Add to Home screen**).
3. In Instagram, tap **Share** on a post and pick **Clipnote Go**.

## iPhone
iPhone doesn't let web apps join the Share menu. On iPhone:
- **Best:** use Clipnote inside the Claude iPhone app and add screenshots there. Claude reads them straight away.
- **Backup:** use Clipnote Go in Safari, with an iOS Shortcut ("Save to Clipnote Go") that sends Instagram links to `…/clipnote-go/?link=<link>`. Setup steps are in the app under Settings.

## How it's built
Plain HTML, CSS and JavaScript. There is no build step and no server.

| File | What it does |
|---|---|
| `index.html`, `style.css`, `app.js` | The app |
| `extract.js` | Offline text reading and the rules that guess the title, author and purpose |
| `idb.js` | On-phone storage (IndexedDB) |
| `sw.js` | Works offline and receives shares from other apps |
| `manifest.webmanifest` | App name, icons, and the Share-menu entry |
| `vendor/`, `lang/` | Tesseract.js 6.0.1 and its English and Hindi models (Apache 2.0, see `vendor/TESSERACT-LICENSE.md`) |

After changing any file, bump `VERSION` in `sw.js` so installed phones pick up the update.
