# BSDB – Big Search Database

Search & Destroy stats site with a built-in scoreboard analyzer. Runs on GitHub Pages.

- `index.html` is the whole site.
- `data.json` is the database (matches, weights, aliases, stat edits).
- `worker.js` is a tiny Cloudflare Worker that lets **anyone** add a match by hand without your GitHub token.

## Who can do what
| | Everyone | You (logged in) |
|---|---|---|
| View leaderboard, maps, matches | yes | yes |
| Add a match by hand | yes | yes |
| Admin page (weights, rename/merge/remove players, edit stats, edit/delete matches) | **yes, no login** | yes |
| Download players CSV, matches CSV, full backup | yes | yes |
| Upload a CSV/JSON to replace the whole database | yes | yes |
| Upload a **screenshot** to the analyzer | no, shows the login page | yes |

The login is only needed for the screenshot analyzer, because that uses your own Anthropic key.

> **Heads up:** since the Admin page is open, anyone with the link can change or delete data, including replacing the whole database. Every change is a git commit, so you can always undo it: open `data.json` in your repo, click **History**, and restore an older version. Download a backup now and then. If it ever gets abused, tell me and I can add a shared edit password.

## Setup

### 1. Repo and Pages
1. Create a **public** GitHub repo (e.g. `bsdb`) and upload `index.html` and `data.json` to the root.
2. **Settings → Pages → Deploy from a branch → main / (root)**. Your site: `https://YOUR-USERNAME.github.io/bsdb/`.

### 2. GitHub token
GitHub → Settings → Developer settings → Fine-grained tokens → Generate. Repository access: **only your BSDB repo**. Permissions: **Contents: Read and write**. Copy it (`github_pat_…`). You will use this token twice: in your admin login and in the Worker.

### 3. Cloudflare Worker (lets visitors add matches)
1. Make a free account at cloudflare.com → **Workers & Pages → Create → Create Worker**, name it `bsdb-submit`, **Deploy**, then **Edit code**.
2. Replace the code with the contents of `worker.js`, **Deploy**.
3. Worker **Settings → Variables and Secrets**, add:
   - `GITHUB_TOKEN` (type **Secret**): your token
   - `REPO`: `yourname/bsdb`
   - `ALLOWED_ORIGIN`: `https://YOUR-USERNAME.github.io` (no path, no trailing slash)
   - optional: `BRANCH` (default `main`), `DATA_PATH` (default `data.json`)
4. Copy the Worker URL (`https://bsdb-submit.YOURNAME.workers.dev`).
5. In your repo, edit `index.html` and paste it into the line `const SUBMIT_URL='...';`. Commit.
6. **Whenever `worker.js` changes, paste the new code into your Worker and Deploy again.**

### 4. Anthropic API key (analyzer, admin only)
Create a key at console.anthropic.com (billed separately from a Claude subscription, a few cents per scan at most). Set a monthly spend limit.

### 5. Log in as admin
On your site go to **Add Match** and click the screenshot box. That opens the login page. Enter the repo (auto-filled), GitHub token and API key, then **Save & reload**. You now see **Admin** and **Settings** tabs, and the analyzer works. Keys are stored only in this browser.

## Download and replace data
On the **Admin** page, under **Data**:
- **Download players CSV:** the leaderboard (rank, games, W/L, K/D, kills, deaths, plants, defuses, rating).
- **Download matches CSV:** one row per player per match. Edit it in Excel or Sheets and upload it back.
- **Download full backup (JSON):** matches plus weights, aliases and stat edits.
- **Replace the database:** choose a matches CSV or a backup JSON, check the preview, then click **Replace entire database** twice to confirm. A CSV replaces matches only; a JSON backup replaces everything. Leave the deaths cell empty when deaths are unknown.

## Good to know
- Visitor changes go through the Worker, which cleans every submission (length limits, number ranges, 8 players per team, 2,000 matches max) and only accepts requests from your site. Changes show for others about a minute later (Pages rebuild).
- **Rate limiting:** add a free Cloudflare rate limiting rule on the Worker (e.g. 10 requests/minute per IP) to blunt spam.
- When you save while logged in, the site merges in matches others added, instead of overwriting them. Matches you delete stay deleted.
- **Updating the site:** keep your `SUBMIT_URL` line when replacing `index.html`. Never upload the empty `data.json` over your real one.
- **Data and keys:** `data.json` is public in a public repo. Never commit the token or API key anywhere.
