# BSDB – Big Search Database

Search & Destroy stats site. Matches are entered by hand. Runs on GitHub Pages.

- `index.html` is the page itself, and `style.css` is how it looks. The colors are at the top of `style.css`.
- `js/` is the code:
  - `config.js` – the settings you're most likely to change: your Worker address and the default weights
  - `app.js` – starts the site and draws the current page
  - `leaderboard.js` – the overall and weekly leaderboards
  - `pages.js` – player profiles, maps and match history
  - `match-form.js` – adding and editing matches
  - `admin.js` – the Admin page
  - `photos.js` – adding, showing and removing player photos
  - `stats.js` – points, ratings and ranks
  - `weeks.js` – splitting matches into weeks and finding the winners
  - `store.js` – the data, and saving it
  - `csv.js` – reading and writing CSV and backup files
  - `ui.js` – shared helpers for messages, links and number formats
- `data.json` is the database (matches, awards, weights, aliases, stat edits).
- `photos.json` holds the player photos. It appears by itself when the first photo is added.
- `worker.js` is a tiny Cloudflare Worker that lets **anyone** add matches and use the Admin page. It holds your GitHub token so visitors never see or enter it.

## Who can do what
Everyone with the link can view the stats, add matches and use the Admin page. There is no login.

> **Heads up:** since the Admin page is open, anyone with the link can change or delete data, including replacing the whole database. Every change is a git commit, so you can always undo it: open `data.json` in your repo, click **History**, and restore an older version. Download a backup now and then. If it ever gets abused, tell me and I can add a shared edit password.

## Setup

### 1. Repo and Pages
1. Create a **public** GitHub repo (e.g. `bsdb`) and upload everything in this folder, including the `js` folder. For a brand new site, also add a file called `data.json` containing `{ "matches": {}, "config": {} }`.
2. **Settings → Pages → Deploy from a branch → main / (root)**. Your site: `https://YOUR-USERNAME.github.io/bsdb/`.

### 2. GitHub token
GitHub → Settings → Developer settings → Fine-grained tokens → Generate. Repository access: **only your BSDB repo**. Permissions: **Contents: Read and write**. Copy it (`github_pat_…`). It goes into the Worker in the next step.

### 3. Cloudflare Worker
1. Make a free account at cloudflare.com → **Workers & Pages → Create → Create Worker**, name it `bsdb-submit`, **Deploy**, then **Edit code**.
2. Replace the code with the contents of `worker.js`, **Deploy**.
3. Worker **Settings → Variables and Secrets**, add:
   - `GITHUB_TOKEN` (type **Secret**): your token
   - `REPO`: `yourname/bsdb`
   - `ALLOWED_ORIGIN`: `https://YOUR-USERNAME.github.io` (no path, no trailing slash)
   - optional: `BRANCH` (default `main`), `DATA_PATH` (default `data.json`)
4. Copy the Worker URL (`https://bsdb-submit.YOURNAME.workers.dev`).
5. In your repo, edit `js/config.js` and paste it in as `WORKER_URL`. Commit.
6. **Whenever `worker.js` changes, paste the new code into your Worker and Deploy again.**

## How ranking works
Click any column to sort by it, and again to reverse it. The two main scores are:
- **Rating:** kills, plants, defuses and wins at their weights, per round played, divided by the average of all players. 1.00 is average. Playing more doesn't raise it. A player needs the minimum number of games (3 by default) to get a rating rank.
- **Total points:** the same scoring added up over every match, so it grows the more you play.

- **Awards:** Clutch and Team Player are picked by hand on the match form. They only add points if you switch that on in **Admin**.
- **Weekly board:** covers Sunday 12 am to Saturday night, Eastern time. Best rating and most points each win the week, with no minimum games. Ties share the win. Winners are worked out from the matches every time, so fixing an old match or changing the weights can change a past winner. Stat edits made in Admin don't count toward weeks.

Weights and the minimum are set on the **Admin** page. Defaults: kill 1, plant 1.5, defuse 2, win 4.

## Download and replace data
On the **Admin** page, under **Data**:
- **Download players CSV:** the leaderboard (rating, points, both ranks, games, W/L, kills, kills per round, plants, defuses).
- **Download matches CSV:** one row per player per match. Edit it in Excel or Sheets and upload it back.
- **Download full backup (JSON):** matches plus weights, aliases and stat edits.
- **Replace the database:** choose a matches CSV or a backup JSON, check the preview, then click **Replace entire database** twice to confirm. A CSV replaces matches only; a JSON backup replaces everything.

## Good to know
- Visitor changes go through the Worker, which cleans every submission (length limits, number ranges, 8 players per team, 2,000 matches max) and only accepts requests from your site. Changes show for others about a minute later (Pages rebuild).
- **Updating the site:** keep your `WORKER_URL` when replacing `js/config.js`, and never replace `data.json` or `photos.json`, because they hold all your stats and photos. To see changes right away, refresh with Ctrl+Shift+R (Cmd+Shift+R on a Mac).
- **Photos:** anyone can add or remove them, and a removed photo stays in the repo's public history. The JSON backup doesn't include them.
- **Data and keys:** `data.json` is public in a public repo. Never commit the token anywhere.
