// Holds all the data, and saves changes through the Cloudflare Worker.

import { AWARDS, DATA_FILE, DEFAULT_WEIGHTS, PHOTOS_FILE, WORKER_URL } from './config.js';
import { showToast } from './ui.js';

export const TEAMS = ['teamA', 'teamB'];

export const store = {
  matches: [], // { id, date, map, scoreA, scoreB, teamA: [player], teamB: [player] }
  weights: { ...DEFAULT_WEIGHTS },
  aliases: [], // { from, to }: the name "from" counts as the player "to"
  statEdits: {}, // amounts added to a player's totals on the Admin page, by nameKey()
  photos: {}, // base64 JPEGs, by nameKey()
};


// ---------- File format ----------
// data.json uses short names to stay small. These functions translate between
// those and the readable names used everywhere else.

const SHORT_NAMES = {
  kills: 'k',
  plants: 'p',
  defuses: 'df',
  wins: 'w',
  losses: 'l',
  win: 'win',
  clutch: 'cl',
  teamPlayer: 'tp',
  award: 'aw',
  countAwards: 'ca',
  minGames: 'min',
};

function toShortNames(object) {
  const entries = Object.entries(object).filter(([name]) => name in SHORT_NAMES);
  return Object.fromEntries(entries.map(([name, value]) => [SHORT_NAMES[name], value]));
}

function toLongNames(object) {
  const entries = Object.entries(SHORT_NAMES).filter(([, short]) => short in object);
  return Object.fromEntries(entries.map(([name, short]) => [name, Number(object[short]) || 0]));
}

function unpackPlayer(saved) {
  return { name: String(saved.name || ''), kills: 0, plants: 0, defuses: 0, clutch: 0, teamPlayer: 0, ...toLongNames(saved) };
}

export function unpackMatch(id, saved) {
  return {
    id,
    date: Number(saved.ts) || Date.parse(saved.ts) || Date.now(),
    map: String(saved.map || 'Unknown'),
    scoreA: Number(saved.sa) || 0,
    scoreB: Number(saved.sb) || 0,
    teamA: (saved.tA || []).map(unpackPlayer),
    teamB: (saved.tB || []).map(unpackPlayer),
  };
}

function packPlayer(player) {
  const packed = { name: player.name, ...toShortNames(player) };
  // Most players have no award, so leave those out to keep the file small.
  for (const { key } of AWARDS) {
    if (!player[key]) delete packed[SHORT_NAMES[key]];
  }
  return packed;
}

function packMatch(match) {
  return {
    ts: match.date,
    map: match.map,
    sa: match.scoreA,
    sb: match.scoreB,
    tA: match.teamA.map(packPlayer),
    tB: match.teamB.map(packPlayer),
  };
}

function packMatches(matches) {
  return Object.fromEntries(matches.map((match) => [match.id, packMatch(match)]));
}

function packSettings() {
  const { weights, aliases, statEdits } = store;
  return {
    weights: toShortNames(weights),
    aliases: { list: aliases.map(({ from, to }) => [from, to]) },
    adjust: { list: Object.entries(statEdits).map(([name, edits]) => [name, toShortNames(edits)]) },
  };
}

function unpackSettings(saved) {
  const aliases = saved.aliases?.list || [];
  const statEdits = saved.adjust?.list || [];
  store.weights = { ...DEFAULT_WEIGHTS, ...toLongNames(saved.weights || {}) };
  store.aliases = aliases.map(([from, to]) => ({ from, to }));
  store.statEdits = Object.fromEntries(statEdits.map(([name, edits]) => [name, toLongNames(edits)]));
}

// Everything, in the same format as data.json.
export function getBackup() {
  return { matches: packMatches(store.matches), config: packSettings() };
}


// ---------- Loading and saving ----------

export async function loadData() {
  // The timestamp stops the browser from showing an old copy.
  const response = await fetch(`${DATA_FILE}?t=${Date.now()}`, { cache: 'no-store' });
  if (response.status === 404) return; // no data file yet, so start empty
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const data = await response.json();
  store.matches = Object.entries(data.matches || {}).map(([id, match]) => unpackMatch(id, match));
  unpackSettings(data.config || {});
  await loadPhotos();
}

// The site works without photos, so problems here are ignored.
async function loadPhotos() {
  try {
    const response = await fetch(`${PHOTOS_FILE}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return; // no photos yet
    const photos = Object.entries(await response.json());
    store.photos = Object.fromEntries(photos.filter(([, photo]) => /^[A-Za-z0-9+/=]+$/.test(photo)));
  } catch { /* show initials instead */ }
}

// Must match VERSION in worker.js. Older Workers don't know about awards and photos.
const WORKER_VERSION = 2;

async function sendToWorker(body) {
  const response = await fetch(WORKER_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (result.version !== WORKER_VERSION) {
    throw new Error('the Cloudflare Worker is out of date. Paste in the new worker.js and deploy it');
  }
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
}

// Changes wait here briefly so that several quick edits become one save.
const noChanges = () => ({ matches: {}, deleted: [], settings: {} });
let unsaved = noChanges();
let saveTimer;
let isSaving = false;

function saveSoon(delay = 700) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveChanges, delay);
  showToast('Saving…');
}

async function saveChanges() {
  if (isSaving) return saveSoon();

  const changes = unsaved;
  unsaved = noChanges();
  isSaving = true;
  try {
    await sendToWorker({
      action: 'apply',
      put: changes.matches,
      del: changes.deleted,
      config: changes.settings,
    });
    showToast('Saved ✓', 'success');
  } catch (error) {
    keepForNextSave(changes);
    showToast(`Save failed: ${error.message}`, 'error');
  }
  isSaving = false;
}

// Puts failed changes back, without undoing anything newer.
function keepForNextSave(failed) {
  const newer = unsaved;
  unsaved = {
    matches: { ...failed.matches, ...newer.matches },
    deleted: [...failed.deleted, ...newer.deleted],
    settings: { ...failed.settings, ...newer.settings },
  };
  for (const id of newer.deleted) delete unsaved.matches[id];
}


// ---------- Matches ----------

export function saveMatch(match) {
  const index = store.matches.findIndex((existing) => existing.id === match.id);
  if (index === -1) store.matches.push(match);
  else store.matches[index] = match;

  unsaved.matches[match.id] = packMatch(match);
  saveSoon();
}

export function deleteMatch(id) {
  store.matches = store.matches.filter((match) => match.id !== id);

  delete unsaved.matches[id];
  unsaved.deleted.push(id);
  saveSoon();
}

// Swaps in the contents of an imported file. Settings are only replaced if the file has them.
export async function replaceDatabase({ matches, settings }) {
  await sendToWorker({
    action: 'replace',
    data: { matches: packMatches(matches), config: settings || undefined },
  });
  clearTimeout(saveTimer);
  unsaved = noChanges();
  store.matches = matches;
  if (settings) unpackSettings(settings);
}


// ---------- Weights and stat edits ----------

function saveSetting(name) {
  unsaved.settings[name] = packSettings()[name];
  saveSoon();
}

export function saveWeights(weights) {
  store.weights = weights;
  saveSetting('weights');
}

// Pass null to go back to the totals from the matches.
export function saveStatEdits(playerName, edits) {
  if (edits) store.statEdits[nameKey(playerName)] = edits;
  else delete store.statEdits[nameKey(playerName)];
  saveSetting('adjust');
}


// ---------- Photos ----------

// Looks under the player's own name first, then any names that were merged into it.
function getPhotoKeys(playerName) {
  const key = nameKey(playerName);
  const otherNames = Object.keys(store.photos).filter((name) => name !== key && nameKey(resolveName(name)) === key);
  return [key, ...otherNames].filter((name) => name in store.photos);
}

export function getPhoto(playerName) {
  return store.photos[getPhotoKeys(playerName)[0]];
}

export async function savePhoto(playerName, photo) {
  await updatePhotos({ [nameKey(playerName)]: photo });
}

export async function removePhoto(playerName) {
  const keys = getPhotoKeys(playerName);
  if (keys.length) await updatePhotos(Object.fromEntries(keys.map((key) => [key, null])));
}

// A photo of null means "remove it".
async function updatePhotos(changes) {
  showToast('Saving photo…');
  try {
    await sendToWorker({ action: 'photos', photos: changes });
  } catch (error) {
    showToast(`Photo not saved: ${error.message}`, 'error');
    return;
  }
  for (const [key, photo] of Object.entries(changes)) {
    if (photo) store.photos[key] = photo;
    else delete store.photos[key];
  }
  showToast('Saved ✓', 'success');
}


// ---------- Player names ----------

// Names match regardless of capital letters or spaces around them.
export function nameKey(name) {
  return String(name || '').trim().toLowerCase();
}

// Follows aliases to the name a player is listed under.
export function resolveName(name) {
  let current = String(name || '').trim();
  // An alias can point to another alias. The limit guards against loops in imported data.
  for (let step = 0; step < 6; step++) {
    const alias = store.aliases.find(({ from }) => from === nameKey(current));
    if (!alias || nameKey(alias.to) === nameKey(current)) break;
    current = alias.to;
  }
  return current;
}

// Also used to rename and merge players. Returns false if the alias isn't possible.
export function addAlias(fromName, toName) {
  const from = nameKey(fromName);
  const to = String(toName).trim();
  const isLoop = from === nameKey(to) || from === nameKey(resolveName(to));
  if (!from || !to || isLoop) return false;

  store.aliases = store.aliases.filter((alias) => alias.from !== from);
  store.aliases.push({ from, to });
  saveSetting('aliases');
  moveStatEdits(from, nameKey(to));
  return true;
}

function moveStatEdits(from, to) {
  const moved = store.statEdits[from];
  if (!moved) return;

  const combined = { ...store.statEdits[to] };
  for (const [stat, amount] of Object.entries(moved)) {
    combined[stat] = (combined[stat] || 0) + amount;
  }
  delete store.statEdits[from];
  saveStatEdits(to, combined);
}

export function removeAlias(from) {
  store.aliases = store.aliases.filter((alias) => alias.from !== from);
  saveSetting('aliases');
}

// Takes a player out of every match, along with their photo, aliases and stat edits.
export function removePlayer(name) {
  const key = nameKey(name);
  removePhoto(name);
  const isSomeoneElse = (player) => nameKey(resolveName(player.name)) !== key;

  for (const match of [...store.matches]) {
    const teamA = match.teamA.filter(isSomeoneElse);
    const teamB = match.teamB.filter(isSomeoneElse);
    const playersLeft = teamA.length + teamB.length;

    if (playersLeft === 0) deleteMatch(match.id);
    else if (playersLeft < match.teamA.length + match.teamB.length) saveMatch({ ...match, teamA, teamB });
  }

  store.aliases = store.aliases.filter(({ from, to }) => from !== key && nameKey(to) !== key);
  saveSetting('aliases');
  if (store.statEdits[key]) saveStatEdits(name, null);
}
