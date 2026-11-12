# Expenses

A phone-first app for simple monthly expense tracking. It installs to your home screen, works offline, and keeps everything on your device.

- **No accounts, no servers, no analytics.** All data lives in your browser's on-device storage (IndexedDB).
- **One optional exception:** if you add your own Anthropic API key, tapping **Scan** sends that one receipt photo to Anthropic to read the total. Nothing else ever leaves the phone.
- **Money is stored as whole cents**, never floating-point numbers, so totals are always exact.

## What it does

| Screen | What's there |
|---|---|
| **Month** | Month picker (‹ ›, or tap the month name). Income, savings goal, total spent, and **left to spend** in green, yellow or red with an "Over budget" warning. A colour bar shows fixed spending plus each category of variable spending. Then your savings goal status, your **fixed monthly** expenses grouped by category, and **variable spending by category**. Tap a category to list its expenses. |
| **+ Add expense** | Amount, description, date, category (A–Z, with "+ New category…" right in the list), optional note. Turn on **Repeats every month** to add a subscription or bill instead. |
| **Camera button** | Scan a receipt: fills in the Add expense form for you to check and save. |
| **Categories** | Add, rename, reorder or delete. Renaming keeps every expense attached. Deleting a category that's in use asks where to move its expenses. |
| **More → Settings** | Monthly income, monthly savings goal, backup and export, receipt-scanning key. |
| **More → Fixed expenses** | Subscriptions, rent, bills: counted automatically every month. |

**How the numbers work**

- *Spent* = variable expenses in the month + fixed expenses active that month.
- *Left to spend* = income − savings goal − spent. It turns yellow below 20% of what's spendable, and red below zero.
- Fixed expenses count from the month you add them. **Stop** ends one from the current month on; earlier months keep it.

## Run it locally

You need Python 3 (preinstalled on macOS) and, for the tests, Node 20 or newer. There are no dependencies to install.

```bash
npm start
```

Then open http://localhost:5173. That runs `tools/serve.py`, a static server that tells the browser not to cache, so your edits show up on reload.

```bash
npm test
```

The tests cover money parsing and rounding, month boundaries, totals, savings, fixed expenses, category rename/delete, backup validation, CSV, receipt-scan parsing (with a fake API), and that the offline file list is complete.

**Trying it on your phone before deploying:** open `http://<your-Mac's-IP>:5173` on the same Wi-Fi. You can find the IP with `ipconfig getifaddr en0`. Everything works except installing and offline mode, which browsers only allow over HTTPS. Use GitHub Pages for those.

## Deploy to GitHub Pages

GitHub Pages serves the folder exactly as it is: there's no build step. All paths in the app are relative, so it works at `https://<username>.github.io/<repo>/`.

1. Create an empty repository on GitHub, for example `expenses`. It can be public or private; private repositories need a paid GitHub plan for Pages.
2. Push this folder to it:

   ```bash
   cd expense-tracker
   git init -b main
   git add .
   git commit -m "Expenses app"
   git remote add origin https://github.com/<username>/<repo>.git
   git push -u origin main
   ```

3. On GitHub, open the repository's **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**, **Branch** to `main`, and the folder to `/ (root)`. Click **Save**.
5. Wait a minute or two. The page shows your site's address, `https://<username>.github.io/<repo>/`.

`.nojekyll` tells GitHub to publish the files as they are. The `tests/` and `tools/` folders are published too; they're harmless, and the app never loads them.

### Publishing an update

1. Make your changes and run `npm test`.
2. Open `sw.js` and bump `VERSION` (for example `'v6'` → `'v7'`). This is what tells installed copies there's something new.
3. If you added or removed a file, update the `ASSETS` list in `sw.js`. The `sw.test.js` test fails until the list matches the files on disk.
4. Commit and push. Within a few minutes, open copies of the app show **"A new version is ready. [Reload]"**. Nothing changes under you mid-edit.

## Install it on your phone

Install from your GitHub Pages address (it needs HTTPS).

**iPhone / iPad (Safari)**

1. Open the site in **Safari**.
2. Tap the **Share** button, then **Add to Home Screen**. You may need to scroll down in the share sheet.
3. Tap **Add**. Open it from the new **Expenses** icon.

> **Important on iPhone:** the home-screen app has its **own storage**, separate from the Safari tab. Add your data in the installed app, not in Safari. If you already entered data in Safari, go to **More → Export backup** there, then **Import backup** in the installed app.
>
> iOS can clear website data that hasn't been used for a while, but home-screen apps are exempt. Installing is the safest way to keep your data.

**Android (Chrome)**

1. Open the site in **Chrome**.
2. Tap **Install app** if a banner offers it. Otherwise tap the **⋮** menu, then **Install app** (or **Add to Home screen**).
3. Open it from the new icon or the app drawer.

**Computer (Chrome or Edge):** click the install icon at the right end of the address bar.

Once installed, the app opens full-screen and works with no connection. Only receipt scanning needs the internet.

## Receipt scanning (optional)

1. Create an API key at [console.anthropic.com](https://console.anthropic.com) under **API keys**. Your Anthropic account needs credit.
2. In the app, go to **More → Settings → Receipt scanning**, paste the key, and tap **Save key**.
3. Tap the **camera button** next to **+ Add expense**, then take a photo or pick one from your library.
4. The app reads the **total, date, store name and category**, with no line items, and opens **Add expense** filled in. Check it and tap **Save**. Nothing scanned is ever saved without that tap.

Things to know:

- **What's sent:** only the photo, shrunk to at most 1568 px on the long edge, plus your category names so it can pick one. The request goes from your phone straight to `api.anthropic.com`, using your key.
- **The model:** Claude Opus 5.5 at low effort, roughly a cent or two per scan. If the model declines a request, Anthropic's server-side fallback retries on another model. This is set in `js/scan.js` (`SCAN_MODEL`).
- **Your key** is stored only on this device. It's never in backups and is shown masked. Remove it any time from the same screen.
- **The photo** is discarded after the scan unless you tick **Keep this receipt photo with the expense**. Kept photos stay on the device and aren't in backups or the CSV.
- **If anything fails** (bad key, no credit, no internet, unreadable photo), you get a short reason and the form to fill in by hand.
- **Security note:** calling the API straight from a web page means the key lives in this browser's storage. That's fine for a personal app on your own phone. Don't share a build with your key in it, and give it its own key that you can revoke.

## Backup and export

**More → Settings → Backup & export**

- **Export backup (.json):** everything except the API key and receipt photos. On a phone it opens the share sheet, so you can save it to Files, AirDrop it, or email it to yourself.
- **Import backup:** replaces everything on this device with a backup. The file is fully checked first; if anything is wrong, nothing changes. It asks before replacing.
- **Export spreadsheet (.csv):** one row per expense, plus one row per month for each fixed expense, for Excel or Numbers. The CSV can't be imported back.

The screen shows when you last backed up. Your data exists only on your device, so export now and then.

## Why plain JavaScript

The app is small: a handful of screens and forms. Plain ES modules with no framework and no build step means:

- GitHub Pages serves the files exactly as written.
- There are no dependencies to update.
- The service worker caches a short, known list of files.
- A strict Content-Security-Policy (only the app's own files, plus the one scan endpoint) stays simple.

The tests use Node's built-in test runner.

## Files

```
index.html               app shell (tab bar, CSP, manifest link)
manifest.webmanifest     install metadata (name, icons, colours)
sw.js                    service worker: offline cache + update prompt (bump VERSION on release)
css/app.css              all styles; light/dark via prefers-color-scheme
icons/                   app icons (regenerate with `npm run icons`)
js/
  app.js                 start-up, hash router, service-worker registration
  db.js                  IndexedDB wrapper (one transaction per change)
  store.js               in-memory state + saving to IndexedDB
  money.js               parse/format integer cents         (pure, tested)
  totals.js              month maths, savings, fixed vs variable (pure, tested)
  categories.js          add/rename/reorder/delete, colours  (pure, tested)
  expenses.js            form validation                    (pure, tested)
  backup.js              JSON backup/restore, CSV            (pure, tested)
  scan.js                Anthropic API request/response      (tested with a fake API)
  dom.js                 tiny element helper, dialogs, toasts
  views/                 one file per screen (main, category, expense-form,
                         categories, fixed, settings, scan) + shared ui.js
tests/                   node --test unit tests
tools/serve.py           no-cache dev server
tools/make_icons.py      dependency-free icon generator
```
