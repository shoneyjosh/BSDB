// BSDB match-submission Worker (Cloudflare Workers, free plan is enough).
// Lets anyone add a manually entered match to data.json without holding your GitHub token.
//
// Settings → Variables and Secrets on the Worker:
//   GITHUB_TOKEN   (Secret)  fine-grained token, Contents: Read and write on the BSDB repo only
//   REPO           owner/name, e.g. yourname/bsdb
//   BRANCH         optional, default "main"
//   DATA_PATH      optional, default "data.json"
//   ALLOWED_ORIGIN your site's origin, e.g. https://yourname.github.io  (comma-separate for several)

const MAX_BODY = 20000;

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

export function cleanMatch(b) {
  if (!b || typeof b !== 'object') return 'Invalid match.';
  const m = {
    ts: Date.now(),
    map: String(b.map || 'Unknown').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'Unknown',
    sa: int(b.sa, 0, 30),
    sb: int(b.sb, 0, 30),
    tA: cleanTeam(b.tA),
    tB: cleanTeam(b.tB),
    by: 'visitor',
  };
  if (!m.tA.length && !m.tB.length) return 'Add at least one player.';
  return m;
}

const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const encode = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

async function addMatch(env, id, m) {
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
      throw new Error('Could not read the data file.');
    }
    data.matches = data.matches || {};
    data.matches[id] = m;
    const body = { message: 'BSDB: visitor match', content: encode(JSON.stringify(data, null, 1)), branch };
    if (sha) body.sha = sha;
    const put = await fetch(url, { method: 'PUT', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (put.ok) return;
    if (put.status !== 409 && put.status !== 422) throw new Error('Could not save the match.');
  }
  throw new Error('Busy right now, please try again.');
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST only.' }, 405, cors);
    if (!allowed.includes(origin)) return json({ error: 'This site is not allowed to submit.' }, 403, cors);

    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: 'Match is too large.' }, 413, cors);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: 'Bad request.' }, 400, cors); }

    const m = cleanMatch(body);
    if (typeof m === 'string') return json({ error: m }, 400, cors);

    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try {
      await addMatch(env, id, m);
    } catch (e) {
      return json({ error: e.message || 'Save failed.' }, 502, cors);
    }
    return json({ ok: true, id, ts: m.ts }, 200, cors);
  },
};
