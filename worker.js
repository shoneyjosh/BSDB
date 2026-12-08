// BSDB match-submission Worker (Cloudflare Workers, free plan is enough).
// Lets anyone add a manually entered match to data.json without holding your GitHub token.
//
// Settings → Variables and Secrets on the Worker:
//   GITHUB_TOKEN   (Secret)  fine-grained token, Contents: Read and write on the BSDB repo only
//   REPO           owner/name, e.g. yourname/bsdb
//   BRANCH         optional, default "main"
//   DATA_PATH      optional, default "data.json"
//   ALLOWED_ORIGIN your site's origin, e.g. https://yourname.github.io  (comma-separate for several)

const MAX_BODY = 600000;
const MAX_FILE = 900000;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const json = (obj, status, headers) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });

const int = (v, lo, hi) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
};

function cleanTeam(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const p of arr.slice(0, 8)) {
    const name = String(p && p.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32);
    if (!name) continue;
    out.push({
      name,
      k: int(p.k, 0, 300),
      d: p.d === null || p.d === undefined || p.d === '' ? null : int(p.d, 0, 300),
      a: int(p.a, 0, 300),
      p: int(p.p, 0, 50),
      df: int(p.df, 0, 50),
    });
  }
  return out;
}

export function cleanMatch(b, keepTs) {
  if (!b || typeof b !== 'object') return 'Invalid match.';
  const m = {
    ts: keepTs && Number.isFinite(+b.ts) && +b.ts > 0 ? Math.round(+b.ts) : Date.now(),
    map: String(b.map || 'Unknown').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'Unknown',
    sa: int(b.sa, 0, 30),
    sb: int(b.sb, 0, 30),
    tA: cleanTeam(b.tA),
    tB: cleanTeam(b.tB),
  };
  if (!keepTs) m.by = 'visitor';
  if (!m.tA.length && !m.tB.length) return 'Add at least one player.';
  return m;
}

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; };
const nm = (v) => String(v || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32);

export function cleanConfig(c) {
  const out = {};
  if (!c || typeof c !== 'object') return out;
  if (c.weights && typeof c.weights === 'object') {
    const w = {};
    for (const k of ['k', 'd', 'a', 'p', 'df', 'win']) w[k] = num(c.weights[k], -100, 100);
    w.min = Math.round(num(c.weights.min, 0, 1000));
    w.perRound = !!c.weights.perRound;
    out.weights = w;
  }
  if (c.aliases && Array.isArray(c.aliases.list)) {
    out.aliases = { list: c.aliases.list.slice(0, 1000).filter((x) => Array.isArray(x) && x.length >= 2).map((x) => [nm(x[0]).toLowerCase(), nm(x[1])]).filter((x) => x[0] && x[1]) };
  }
  if (c.adjust && Array.isArray(c.adjust.list)) {
    out.adjust = { list: c.adjust.list.slice(0, 1000).filter((x) => Array.isArray(x) && x.length >= 2 && x[1] && typeof x[1] === 'object').map(([k, v]) => {
      const o = {};
      for (const f of ['w', 'l', 'k', 'd', 'a', 'p', 'df']) { const n = Math.round(num(v[f], -10000, 10000)); if (n) o[f] = n; }
      return [nm(k).toLowerCase(), o];
    }).filter((x) => x[0]) };
  }
  return out;
}

const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const encode = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

async function ghFail(res, what) {
  let msg = '';
  try { msg = (await res.json()).message || ''; } catch {}
  return new Error(`${what} (GitHub ${res.status}${msg ? ': ' + msg : ''}).`);
}

async function updateData(env, mutate) {
  const path = env.DATA_PATH || 'data.json';
  const branch = env.BRANCH || 'main';
  const url = `https://api.github.com/repos/${env.REPO}/contents/${path}`;
  const H = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'bsdb-worker',
  };
  // Re-read and retry so two people submitting at once never overwrite each other.
  for (let i = 0; i < 4; i++) {
    const g = await fetch(`${url}?ref=${encodeURIComponent(branch)}`, { headers: H });
    let data = { matches: {}, config: {} };
    let sha;
    if (g.ok) {
      const j = await g.json();
      sha = j.sha;
      data = JSON.parse(decode(j.content));
    } else if (g.status !== 404) {
      throw await ghFail(g, 'Could not read the data file');
    }
    data.matches = data.matches || {};
    data.config = data.config || {};
    mutate(data);
    const out = JSON.stringify(data, null, 1);
    if (out.length > MAX_FILE) throw new Error('The database is too large to save.');
    const body = { message: 'BSDB: update from site', content: encode(out), branch };
    if (sha) body.sha = sha;
    const put = await fetch(url, { method: 'PUT', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (put.ok) return;
    if (put.status !== 409 && put.status !== 422) throw await ghFail(put, 'Could not save the match');
  }
  throw new Error('Busy right now, please try again.');
}

async function diagnose(env, cors) {
  const checks = {
    GITHUB_TOKEN: env.GITHUB_TOKEN ? 'set' : 'MISSING',
    REPO: env.REPO ? env.REPO : 'MISSING',
    ALLOWED_ORIGIN: env.ALLOWED_ORIGIN ? env.ALLOWED_ORIGIN : 'MISSING',
    BRANCH: env.BRANCH || 'main (default)',
    DATA_PATH: env.DATA_PATH || 'data.json (default)',
  };
  if (env.GITHUB_TOKEN && env.REPO) {
    const H = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'bsdb-worker' };
    const read = async (u) => {
      try {
        const r = await fetch(u, { headers: H });
        let msg = '';
        if (!r.ok) { try { msg = (await r.json()).message || ''; } catch {} }
        return r.ok ? 'ok' : `${r.status} ${msg}`.trim();
      } catch (e) { return 'network error'; }
    };
    const base = `https://api.github.com/repos/${env.REPO}`;
    checks.repo_access = await read(base);
    checks.data_file = await read(`${base}/contents/${env.DATA_PATH || 'data.json'}?ref=${encodeURIComponent(env.BRANCH || 'main')}`);
    try {
      const r = await fetch(base, { headers: H });
      if (r.ok) { const j = await r.json(); checks.can_push = j.permissions ? (j.permissions.push ? 'yes' : 'NO - token cannot write to this repo') : 'unknown'; checks.default_branch = j.default_branch; }
    } catch {}
  }
  return json({ worker: 'BSDB submit', checks }, 200, cors);
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    // Accept "https://you.github.io", with or without a path or trailing slash.
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean)
      .map((s) => { try { return new URL(s).origin; } catch { return s.replace(/\/+$/, ''); } });
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method === 'GET') return diagnose(env, cors);
    if (req.method !== 'POST') return json({ error: 'POST only.' }, 405, cors);
    if (!allowed.includes(origin)) return json({ error: 'This site is not allowed to submit.' }, 403, cors);

    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: 'Match is too large.' }, 413, cors);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: 'Bad request.' }, 400, cors); }

    if (body && body.action === 'apply') {
      const put = {};
      let n = 0;
      for (const [id, mm] of Object.entries(body.put || {})) {
        if (!ID_RE.test(id) || ++n > 500) continue;
        const c = cleanMatch(mm, true);
        if (typeof c !== 'string') put[id] = c;
      }
      const del = (Array.isArray(body.del) ? body.del : []).map(String).filter((id) => ID_RE.test(id)).slice(0, 500);
      const cfg = cleanConfig(body.config);
      if (!Object.keys(put).length && !del.length && !Object.keys(cfg).length) return json({ error: 'Nothing valid to save.' }, 400, cors);
      try {
        await updateData(env, (d) => { for (const id of del) delete d.matches[id]; Object.assign(d.matches, put); Object.assign(d.config, cfg); });
      } catch (e) { return json({ error: e.message || 'Save failed.' }, 502, cors); }
      return json({ ok: true }, 200, cors);
    }
    if (body && body.action === 'replace') {
      const ms = {};
      let n = 0;
      for (const [id, mm] of Object.entries((body.data && body.data.matches) || {})) {
        if (!ID_RE.test(id)) continue;
        if (++n > 2000) break;
        const c = cleanMatch(mm, true);
        if (typeof c !== 'string') ms[id] = c;
      }
      if (!Object.keys(ms).length) return json({ error: 'No valid matches found in that file.' }, 400, cors);
      const cfg = body.data && body.data.config ? cleanConfig(body.data.config) : null;
      try {
        await updateData(env, (d) => { d.matches = ms; if (cfg) d.config = cfg; });
      } catch (e) { return json({ error: e.message || 'Save failed.' }, 502, cors); }
      return json({ ok: true, count: Object.keys(ms).length }, 200, cors);
    }

    const m = cleanMatch(body);
    if (typeof m === 'string') return json({ error: m }, 400, cors);

    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try {
      await updateData(env, (d) => { d.matches[id] = m; });
    } catch (e) {
      return json({ error: e.message || 'Save failed.' }, 502, cors);
    }
    return json({ ok: true, id, ts: m.ts }, 200, cors);
  },
};
