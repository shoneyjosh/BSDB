// Cloudflare Worker that saves changes from the BSDB site to data.json on GitHub.
// It keeps the GitHub token private, so visitors never see it.
//
// Settings → Variables and Secrets:
//   GITHUB_TOKEN    (Secret) fine-grained token with Contents: Read and write on the BSDB repo
//   REPO            owner/name, for example yourname/bsdb
//   ALLOWED_ORIGIN  your site, for example https://yourname.github.io (separate several with commas)
//   BRANCH          optional, "main" if left out
//   DATA_PATH       optional, "data.json" if left out
//
// Player photos are saved next to it, in photos.json.
//
// Open the Worker's URL in a browser to check these settings.

// The site checks this, so it can tell you when the Worker needs updating.
const VERSION = 2;

const PHOTOS_PATH = 'photos.json';
const MAX_PHOTO_LENGTH = 40_000;

const MAX_REQUEST_LENGTH = 600_000;
const MAX_FILE_LENGTH = 900_000;
const MAX_CHANGES = 500;
const MAX_MATCHES = 2000;
const MAX_PLAYERS_PER_TEAM = 8;
const SAVE_ATTEMPTS = 4;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigins = getAllowedOrigins(env);
    const isAllowed = allowedOrigins.includes(origin);

    const headers = {
      'Access-Control-Allow-Origin': isAllowed ? origin : allowedOrigins[0] || '',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      Vary: 'Origin',
    };
    const reply = (body, status = 200) => Response.json({ version: VERSION, ...body }, { status, headers });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method === 'GET') return reply({ worker: 'BSDB submit', checks: await checkSettings(env) });
    if (request.method !== 'POST') return reply({ error: 'POST only.' }, 405);
    if (!isAllowed) return reply({ error: 'This site is not allowed to submit.' }, 403);

    const text = await request.text();
    if (text.length > MAX_REQUEST_LENGTH) return reply({ error: 'That is too much data to save at once.' }, 413);

    let change;
    try {
      change = readChange(JSON.parse(text));
    } catch (error) {
      const message = error instanceof SyntaxError ? 'Bad request.' : error.message;
      return reply({ error: message }, 400);
    }

    try {
      await updateFile(env, change.path || getDataPath(env), change.apply);
      return reply({ ok: true });
    } catch (error) {
      return reply({ error: error.message || 'Save failed.' }, 502);
    }
  },
};

// Accepts "https://you.github.io" with or without a path or trailing slash.
function getAllowedOrigins(env) {
  return (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((site) => site.trim())
    .filter(Boolean)
    .map((site) => (URL.canParse(site) ? new URL(site).origin : site));
}


// ---------- Reading requests ----------

// Checks a request and returns { apply, path }. apply makes the change to the file's contents.
// path is only set when the change isn't for the main data file.
function readChange(body) {
  if (body?.action === 'apply') return readEdits(body);
  if (body?.action === 'replace') return readReplacement(body);
  if (body?.action === 'photos') return readPhotos(body);
  throw new Error('Unknown action.');
}

// { action: 'apply', put: { id: match }, del: [id], config: { ... } }
function readEdits(body) {
  const matches = cleanMatches(body.put, MAX_CHANGES);
  const deletedIds = toList(body.del).map(String).filter(isValidId).slice(0, MAX_CHANGES);
  const config = cleanConfig(body.config);

  const isEmpty = !Object.keys(matches).length && !deletedIds.length && !Object.keys(config).length;
  if (isEmpty) throw new Error('Nothing valid to save.');

  return {
    apply(data) {
      data.matches = { ...data.matches, ...matches };
      data.config = { ...data.config, ...config };
      for (const id of deletedIds) delete data.matches[id];
    },
  };
}

// { action: 'replace', data: { matches: { id: match }, config: { ... } } }
function readReplacement(body) {
  const matches = cleanMatches(body.data?.matches, MAX_MATCHES);
  if (!Object.keys(matches).length) throw new Error('No valid matches found in that file.');

  return {
    apply(data) {
      data.matches = matches;
      if (body.data.config) data.config = cleanConfig(body.data.config);
    },
  };
}

// { action: 'photos', photos: { playerName: base64 JPEG, or null to remove it } }
function readPhotos(body) {
  // "/9j/" is how every JPEG starts once it's turned into base64.
  const isPhoto = (photo) =>
    typeof photo === 'string' && photo.length <= MAX_PHOTO_LENGTH && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(photo);

  const photos = Object.entries(body.photos || {})
    .slice(0, 50)
    .map(([name, photo]) => [cleanText(name, 32).toLowerCase(), photo])
    .filter(([name, photo]) => name && (photo === null || isPhoto(photo)));
  if (!photos.length) throw new Error('That is not a usable photo.');

  return {
    path: PHOTOS_PATH,
    apply(saved) {
      for (const [name, photo] of photos) {
        if (photo) saved[name] = photo;
        else delete saved[name];
      }
    },
  };
}


// ---------- Cleaning data ----------
// Anyone can send anything here, so only known fields with sensible values are kept.
//
// Short names in data.json:
//   match:  ts = time, sa/sb = scores, tA/tB = teams
//   player: k = kills, p = plants, df = defuses, cl/tp = 1 for a Clutch or Team Player award (stat edits also have w = wins, l = losses)

const isValidId = (id) => /^[A-Za-z0-9_-]{1,40}$/.test(id);
const toList = (value) => (Array.isArray(value) ? value : []);

function cleanText(value, maxLength) {
  return String(value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, maxLength);
}

function cleanNumber(value, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : Math.max(0, min);
}

const cleanCount = (value, max) => Math.round(cleanNumber(value, 0, max));

function cleanMatches(matches, limit) {
  const cleaned = Object.entries(matches || {})
    .filter(([id]) => isValidId(id))
    .slice(0, limit)
    .map(([id, match]) => [id, cleanMatch(match || {})])
    .filter(([, match]) => match.tA.length || match.tB.length);
  return Object.fromEntries(cleaned);
}

function cleanMatch(match) {
  return {
    ts: Math.round(Number(match.ts)) || Date.now(),
    map: cleanText(match.map, 40) || 'Unknown',
    sa: cleanCount(match.sa, 30),
    sb: cleanCount(match.sb, 30),
    tA: cleanTeam(match.tA),
    tB: cleanTeam(match.tB),
  };
}

function cleanTeam(team) {
  return toList(team)
    .slice(0, MAX_PLAYERS_PER_TEAM)
    .map((player) => ({
      name: cleanText(player?.name, 32),
      k: cleanCount(player?.k, 300),
      p: cleanCount(player?.p, 50),
      df: cleanCount(player?.df, 50),
      ...(player?.cl ? { cl: 1 } : {}),
      ...(player?.tp ? { tp: 1 } : {}),
    }))
    .filter((player) => player.name);
}

// Returns only the settings that were sent.
function cleanConfig(config) {
  const cleaned = {};
  if (config?.weights) cleaned.weights = cleanWeights(config.weights);
  if (config?.aliases) cleaned.aliases = { list: cleanAliases(config.aliases.list) };
  if (config?.adjust) cleaned.adjust = { list: cleanStatEdits(config.adjust.list) };
  return cleaned;
}

function cleanWeights(weights) {
  const cleaned = { min: cleanCount(weights.min, 1000), ca: weights.ca ? 1 : 0 };
  for (const stat of ['k', 'p', 'df', 'win', 'aw']) cleaned[stat] = cleanNumber(weights[stat], -100, 100) || 0;
  return cleaned;
}

function cleanAliases(aliases) {
  return toList(aliases)
    .slice(0, 1000)
    .map((alias) => [cleanText(alias?.[0], 32).toLowerCase(), cleanText(alias?.[1], 32)])
    .filter(([from, to]) => from && to);
}

function cleanStatEdits(edits) {
  return toList(edits)
    .slice(0, 1000)
    .map((edit) => [cleanText(edit?.[0], 32).toLowerCase(), cleanAmounts(edit?.[1])])
    .filter(([name]) => name);
}

function cleanAmounts(amounts) {
  const cleaned = {};
  for (const stat of ['w', 'l', 'k', 'p', 'df']) {
    const amount = Math.round(Number(amounts?.[stat])) || 0;
    if (amount) cleaned[stat] = cleanNumber(amount, -10_000, 10_000);
  }
  return cleaned;
}


// ---------- GitHub ----------

const getBranch = (env) => env.BRANCH || 'main';
const getDataPath = (env) => env.DATA_PATH || 'data.json';

function callGitHub(env, path, options = {}) {
  return fetch(`https://api.github.com/repos/${env.REPO}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'bsdb-worker',
    },
  });
}

function requestFile(env, path) {
  return callGitHub(env, `/contents/${path}?ref=${encodeURIComponent(getBranch(env))}`);
}

async function updateFile(env, path, change) {
  // GitHub refuses a save if the file changed since we read it. Reading it again
  // and retrying means two people saving at once never overwrite each other.
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt++) {
    const { data, version } = await readFile(env, path);
    change(data);
    if (await writeFile(env, path, data, version)) return;
  }
  throw new Error('Busy right now, please try again.');
}

async function readFile(env, path) {
  const response = await requestFile(env, path);
  if (response.status === 404) return { data: {} }; // no file yet
  if (!response.ok) throw new Error(`Could not read ${path} (${await describeError(response)}).`);

  const file = await response.json();
  return { data: JSON.parse(decodeBase64(file.content)), version: file.sha };
}

// Returns false if someone else saved first.
async function writeFile(env, path, data, version) {
  const text = JSON.stringify(data, null, 1);
  if (text.length > MAX_FILE_LENGTH) throw new Error('That file is too large to save.');

  const response = await callGitHub(env, `/contents/${path}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: 'BSDB: update from site',
      content: encodeBase64(text),
      branch: getBranch(env),
      sha: version,
    }),
  });
  if (response.status === 409 || response.status === 422) return false;
  if (!response.ok) throw new Error(`Could not save (${await describeError(response)}).`);
  return true;
}

async function describeError(response) {
  const { message } = await response.json().catch(() => ({}));
  return `GitHub ${response.status}${message ? `: ${message}` : ''}`;
}

function decodeBase64(base64) {
  const bytes = Uint8Array.from(atob(base64.replace(/\s/g, '')), (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 32_768; // converting everything in one go can overflow the call stack
  let binary = '';
  for (let start = 0; start < bytes.length; start += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(start, start + chunkSize));
  }
  return btoa(binary);
}


// ---------- Settings check ----------

async function checkSettings(env) {
  const checks = {
    GITHUB_TOKEN: env.GITHUB_TOKEN ? 'set' : 'MISSING',
    REPO: env.REPO || 'MISSING',
    ALLOWED_ORIGIN: env.ALLOWED_ORIGIN || 'MISSING',
    BRANCH: env.BRANCH || 'main (default)',
    DATA_PATH: env.DATA_PATH || 'data.json (default)',
  };
  if (!env.GITHUB_TOKEN || !env.REPO) return checks;

  try {
    const repoResponse = await callGitHub(env, '');
    if (repoResponse.ok) {
      const repo = await repoResponse.json();
      checks.repo_access = 'ok';
      checks.can_push = repo.permissions?.push ? 'yes' : 'NO - token cannot write to this repo';
      checks.default_branch = repo.default_branch;
    } else {
      checks.repo_access = await describeError(repoResponse);
    }

    const fileResponse = await requestFile(env, getDataPath(env));
    checks.data_file = fileResponse.ok ? 'ok' : await describeError(fileResponse);
  } catch {
    checks.github = 'could not be reached';
  }
  return checks;
}
