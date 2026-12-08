# BSDB – Big Search Database

Search & Destroy stats site with a built-in scoreboard analyzer. Runs entirely on GitHub Pages: no server.

- `index.html` is the whole site.
- `data.json` is the database (matches, weights, aliases, stat edits). The site commits to it when you save.

## Setup (about 10 minutes)

### 1. Create the repo and turn on Pages
1. On GitHub, create a new **public** repository (e.g. `bsdb`).
2. Upload `index.html` and `data.json` to the root of the repo.
3. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then Save.
4. After a minute your site is live at `https://YOUR-USERNAME.github.io/bsdb/`.

### 2. Make a GitHub token (lets the site save)
1. GitHub → your profile picture → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Repository access:** *Only select repositories* → choose your BSDB repo.
3. **Permissions → Repository permissions → Contents: Read and write.**
4. Generate it and copy the token (starts with `github_pat_`).

### 3. Get an Anthropic API key (powers the screenshot analyzer)
1. Create a key at console.anthropic.com. API usage is billed separately from a Claude subscription; each scoreboard scan costs a few cents or less.
2. Set a monthly spend limit on the key's workspace.

### 4. Connect the site
1. Open your site, click **Admin Login**.
2. The repo field fills in automatically on `github.io` (check it reads `owner/name`).
3. Paste the GitHub token and the Anthropic API key, then **Save & reload**.

You now see **Upload Match**, **Admin** and **Settings** tabs. Visitors see only Leaderboard, Maps and Matches.

## Using it
- **Upload Match:** drop in a final scoreboard screenshot, review the numbers, confirm. Each save is a commit to `data.json`.
- Deaths default to a **0 weight** in rankings (many scoreboards don't show deaths). Change weights under **Admin**.
- Visitors see new data about a minute after each save, once GitHub Pages rebuilds. You see changes instantly.

## Things to know
- **Keys stay in your browser.** The token and API key are stored in this browser's local storage and sent only to GitHub and Anthropic. Never commit them to the repo, and only log in on devices you trust. Click **Disconnect this browser** to remove them.
- **One admin at a time.** The site saves its whole data file, so if two admins edit at once, the later save wins. Refresh the page before you start editing.
- **Data is public.** In a public repo anyone can read `data.json`. A private repo needs a paid GitHub plan to use Pages.
- **Backup:** the Admin page has a "Download backup (JSON)" button, and `data.json` has full git history too.
- **Analyzer model:** set in Settings (default `claude-sonnet-5-5`). Change it if Anthropic retires that model name.
