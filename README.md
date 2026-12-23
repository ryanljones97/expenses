# Expenses

A phone-first app for simple monthly expense tracking. It installs to your home screen, works offline, and keeps everything on your device.

- **No accounts, no servers, no analytics.** All data lives in your browser's on-device storage (IndexedDB).
- **Nothing leaves the phone.** The app makes no network requests of its own.
- **Money is stored as whole cents**, never floating-point numbers, so totals are always exact.

## What it does

| Screen | What's there |
|---|---|
| **Summary** | A **savings goal bar** at the top: the leftovers from every week since you started tracking, added up, and progress toward your goal. Each week adds its **left to spend**, its set-aside and its variable income, exactly as the Week view shows; an overspent week lowers the total. The current week is included, so anything you add, edit or delete moves the bar right away. Tap it to set the goal and see every week's income, spending and leftover. Below that:  **Week / Month / Year** toggle and a picker (‹ ›, or tap the month name). Income, variable income (tap ▾ to see it by category: extra income, and refunds per category), set-aside, total spent, and **left to spend** in green, yellow or red with an "Over budget" warning. A colour bar shows fixed spending plus each category of variable spending. Then savings goal status, **fixed** expenses grouped by category, and **variable spending by category**; tap **Hide** on either to fold it down to its total (remembered on the phone). Tap a category to list its expenses. |
| **+ (bottom corner)** | Opens **Add expense** or **Add income** (extra income, not your main source). On Add income, pick a **category** for a refund or return: it lowers that category's spending instead of counting as income. Expenses: amount, description, date, category (A–Z, with "+ New category…" right in the list), optional note; turn on **Repeats every month** to add a subscription or bill instead. |
| **Income** (tap the Income line on Summary) | Regular pay plus each extra income for the period, with ✕ to delete. |
| **Balances** | Enter your checking and savings balances whenever you like. Shows the latest totals, change since last month, a chart by month, a 6-month **forecast**, and the full history. |
| **More → Categories** | Add, rename, reorder or delete. Renaming keeps every expense attached. Deleting a category that's in use asks where to move its expenses. |
| **More → Settings → Transactions** | Every entry in an editable table, grouped by week, with the math: paycheck share, variable income, bills, spending, leftover, and savings so far. Tap a row to change its type, amount, date, item or category, or delete it. Paycheck, set-aside and bills (amount and first month) can be edited here too. It's the same data as Summary, so changes show in both. Entries that aren't counted (before tracking started, or after this week) are listed at the bottom. |
| **More → Settings** | Your pay (**every 2 weeks** or monthly), monthly set-aside, savings goal, the **Tracking since** date, backup and export, and **Delete entries**: pick a date range (and which kinds: expenses, income & refunds, balances), then delete line items one at a time with ✕ or all that match. Fixed expenses, categories and settings are never touched. |
| **More → Fixed expenses** | Subscriptions, rent, bills: counted automatically every month. |

**Deleting things.** Every list has a ✕ that asks before deleting: expenses, extra income, balance entries, fixed expenses and categories.

- **One month only:** on the Summary tab in Month view, ✕ on a fixed expense (or tapping it → *Remove for …*) removes it from **that month only**. It stays crossed out there with **Restore**, and keeps counting in other months.
- **The recurring item:** in **More → Fixed expenses**, ✕ offers **Stop** (no longer counts from this month on; past months keep it) or **Delete everywhere** (removed from every month).

**How the numbers work**

- *Income* = regular pay + extra income dated in the period.
- *Spent* = variable expenses dated in the period + fixed expenses for it.
- *Left to spend* = regular income − set-aside − fixed − variable expenses. The set-aside and all variable income go straight to savings and never count as spendable. It turns yellow below 20% of what's spendable, and red below zero.
- **Week and Year views:** dated items count where they're dated. Regular pay is the same every week (half a paycheck, or monthly × 12 ÷ 52). Fixed bills and the monthly set-aside are split by days: a full December week gets 7/31 of the bill. A week across two months takes each month's days from that month, and only if the bill counts in that month. A month's weekly pieces add up to exactly its bill.
- **History:** nothing calculated is stored. Every past week, month and the savings bar are worked out again from your entries and current settings each time, so changes always reach historical data.
- Fixed expenses count from the month you add them.

**Tracking since.** Everything counts from this day (set in Settings; it defaults to your first entry). It's always a Sunday, so the first week counts in full. The week, month and year it falls in only count the days from it on. You can't page back before it.

**Biweekly pay.** Enter the paycheck amount. It's spread evenly: half a paycheck each week, 26 paychecks a year, and 26 ÷ 12 of a paycheck in an average month.

**Refunds.** Income entered with a category is a refund: it's subtracted from that category's spending, not added to income.

**Balance forecast.** Until you've entered balances in 3 different months, it uses your budget and shows the math: monthly income + typical extra income − fixed bills − typical spending (averaged over full months since you started) = what's left; your monthly set-aside goes to savings, the rest stays in checking. With 3+ months it continues how your balances actually changed (a straight-line fit over the last 12 months).

## Run it locally

You need Python 3 (preinstalled on macOS) and, for the tests, Node 20 or newer. There are no dependencies to install.

```bash
npm start
```

Then open http://localhost:5173. That runs `tools/serve.py`, a static server that tells the browser not to cache, so your edits show up on reload.

```bash
npm test
```

The tests cover money parsing and rounding, month boundaries, week/month/year totals, extra income, skipping a fixed expense for one month, savings, category rename/delete, balance history and forecasts, backup validation (including older backups), CSV, and that the offline file list is complete.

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

**Updates never touch your data.** Everything you've entered lives in the phone's storage for the site's address, not in the app's files, so an update only replaces the code. When a version needs a new storage format, `js/db.js` only *adds* to it; existing data is kept as it is. Still, exporting a backup now and then is a good habit.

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

Once installed, the app opens full-screen and works with no connection.

**More than one person?** Each phone keeps its own separate data. Someone else installs from the same address and starts fresh; nothing is shared or synced. To give someone a copy of your setup, send them a backup file to import.

## Backup and export

**More → Settings → Backup & export**

- **Export backup (.json):** everything: income, extra income, categories, expenses, fixed expenses (with skipped months), balances and your savings goal. On a phone it opens the share sheet, so you can save it to Files, AirDrop it, or email it to yourself.
- **Import backup:** replaces everything on this device with a backup. Backups from older versions of the app still import. The file is fully checked first; if anything is wrong, nothing changes. It asks before replacing.
- **Export weekly summary (.csv):** one row per week with the whole calculation: regular and variable income, fixed and variable expenses, leftover, set-aside, left to spend, savings so far.
- **Export every entry (.csv):** one row per expense and per extra income, one per week of regular pay, and one per month for each fixed expense (skipped months left out). CSV files can't be imported back.

The screen shows when you last backed up. Your data exists only on your device, so export now and then.

## Why plain JavaScript

The app is small: a handful of screens and forms. Plain ES modules with no framework and no build step means:

- GitHub Pages serves the files exactly as written.
- There are no dependencies to update.
- The service worker caches a short, known list of files.
- A strict Content-Security-Policy (only the app's own files, no outside connections) stays simple.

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
  totals.js              week/month/year maths, savings, skips (pure, tested)
  categories.js          add/rename/reorder/delete, colours  (pure, tested)
  expenses.js            expense, fixed + income validation  (pure, tested)
  backup.js              JSON backup/restore, CSV            (pure, tested)
  balances.js            balance history + forecast           (pure, tested)
  dom.js                 tiny element helper, dialogs, toasts
  views/                 one file per screen (main, category, expense-form,
                         categories, fixed, income, balances, settings) + shared ui.js
tests/                   node --test unit tests
tools/serve.py           no-cache dev server
tools/make_icons.py      dependency-free icon generator
```
