// The Admin page: weights, players, aliases, and importing and exporting data.

import { DEFAULT_WEIGHTS, STATS } from './config.js';
import { matchesToCsv, playersToCsv, readImportFile } from './csv.js';
import { addPhotoEvents, renderPhotoButtons } from './photos.js';
import { getPlayers } from './stats.js';
import {
  addAlias, getBackup, removeAlias, removePlayer, replaceDatabase, saveStatEdits, saveWeights, store,
} from './store.js';
import { downloadFile, escapeHtml, find, onClick, playerLink, refresh, showPage } from './ui.js';

const EDITABLE_STATS = [
  { key: 'wins', label: 'Wins' },
  { key: 'losses', label: 'Losses' },
  ...STATS,
];

const WEIGHT_FIELDS = [
  ...STATS.map((stat) => ({ ...stat, step: 0.1 })),
  { key: 'win', label: 'Win', step: 0.5 },
  { key: 'award', label: 'Points per award', step: 0.5 },
  { key: 'minGames', label: 'Min games for rating rank (overall)', step: 1 },
];

let editingPlayer = ''; // whose stat editor is open
let pendingImport = null; // a chosen file waiting for confirmation
let confirming = ''; // the button that needs a second click

// Destructive buttons have to be clicked twice.
function isConfirmed(action) {
  if (confirming === action) {
    confirming = '';
    return true;
  }
  confirming = action;
  refresh();
  return false;
}

export const adminPage = {
  title: () => 'Admin Dashboard',

  render() {
    const players = getPlayers();
    return renderWeights() + renderPlayers(players) + renderAliases() + renderData(players);
  },

  addEvents() {
    addWeightEvents();
    addPlayerEvents();
    addAliasEvents();
    addDataEvents();
  },
};


// ---------- Weights ----------

function renderWeights() {
  const fields = WEIGHT_FIELDS.map(({ key, label, step }) => `
    <label>${label}
      <input type="number" step="${step}" data-weight="${key}" value="${store.weights[key]}">
    </label>`);

  return `
    <section class="panel padded">
      <h3>Ranking weights (points per stat)</h3>
      <div class="field-grid">${fields.join('')}</div>
      <label class="row">
        <input type="checkbox" id="count-awards" ${store.weights.countAwards ? 'checked' : ''}>
        Clutch and Team Player awards add to points and ratings
      </label>
      <div class="row">
        <button class="button" id="save-weights">Save weights</button>
        <button class="button secondary" id="reset-weights">Reset defaults</button>
        <button class="button secondary" id="admin-add-match">Add match manually</button>
      </div>
      <p class="muted">
        These weights drive both sorts. Total points adds them up over every match. Rating takes the
        same scoring per round and compares it with the average player, so 1.00 is always average.
        Changing them also recalculates past weekly winners.
      </p>
    </section>`;
}

function addWeightEvents() {
  const inputs = [...document.querySelectorAll('[data-weight]')];

  onClick('#save-weights', () => {
    const weights = inputs.map((input) => [input.dataset.weight, Number(input.value) || 0]);
    const countAwards = find('#count-awards').checked ? 1 : 0;
    saveWeights({ ...Object.fromEntries(weights), countAwards });
    refresh('Weights saved. Rankings recalculated.');
  });
  // Only fills in the form. Nothing changes until "Save weights" is clicked.
  onClick('#reset-weights', () => {
    for (const input of inputs) input.value = DEFAULT_WEIGHTS[input.dataset.weight];
    find('#count-awards').checked = Boolean(DEFAULT_WEIGHTS.countAwards);
  });
  onClick('#admin-add-match', () => showPage('match-form'));
}


// ---------- Players ----------

function renderPlayers(players) {
  const rows = players.map((player) => renderPlayerRow(player, players)).join('');
  return `
    <section class="panel padded">
      <h3>Manage players</h3>
      <p class="muted">
        Rename fixes a misspelled or changed name. Merge folds a duplicate into the real player,
        combining all their stats. Both are saved as aliases, so the old name maps to the right player
        automatically from now on, and you can undo either below.
      </p>
      <div class="scroll">
        <table>
          <thead>
            <tr><th>Player</th><th>Games</th><th>Photo</th><th>Rename</th><th>Merge into</th><th>Stats</th><th>Remove</th></tr>
          </thead>
          <tbody>${rows || '<tr><td class="empty" colspan="7">No players yet.</td></tr>'}</tbody>
        </table>
      </div>
      <p class="muted">Remove deletes the player from every match they appeared in. Click twice to confirm.</p>
    </section>`;
}

function renderPlayerRow(player, players) {
  const name = escapeHtml(player.name);
  const isEditing = editingPlayer === player.name;
  const isConfirming = confirming === `remove ${player.name}`;
  const otherPlayers = players
    .filter((other) => other !== player)
    .map((other) => `<option>${escapeHtml(other.name)}</option>`);

  return `
    <tr>
      <td>${playerLink(player.name)}</td>
      <td>${player.games}</td>
      <td>${renderPhotoButtons(player.name)}</td>
      <td>
        <input class="name-input" value="${name}" aria-label="New name for ${name}">
        <button class="button secondary" data-rename="${name}">Rename</button>
      </td>
      <td>
        <select data-merge="${name}" aria-label="Merge ${name} into">
          <option value="">Select player…</option>
          ${otherPlayers.join('')}
        </select>
      </td>
      <td>
        <button class="button secondary" data-edit-stats="${name}">${isEditing ? 'Close' : 'Edit stats'}</button>
        ${player.isEdited ? '<span class="hot">edited</span>' : ''}
      </td>
      <td>
        <button class="button ${isConfirming ? 'danger' : 'secondary'}" data-remove="${name}">
          ${isConfirming ? 'Confirm remove' : 'Remove'}
        </button>
      </td>
    </tr>
    ${isEditing ? renderStatEditor(player) : ''}`;
}

function renderStatEditor(player) {
  const fields = EDITABLE_STATS.map(({ key, label }) => `
    <label>${label}
      <input type="number" min="0" data-stat="${key}" value="${player[key]}">
    </label>`);

  return `
    <tr>
      <td colspan="7">
        <div class="field-grid">${fields.join('')}</div>
        <div class="row">
          <button class="button" id="save-stats">Save stat changes</button>
          <button class="button secondary" id="reset-stats">Reset to match data</button>
        </div>
        <span class="muted">
          New matches still add to these totals. These edits don't count on the weekly board. Map and head-to-head records aren't affected.
        </span>
      </td>
    </tr>`;
}

function addPlayerEvents() {
  addPhotoEvents();
  onClick('[data-rename]', (button) => {
    const oldName = button.dataset.rename;
    const newName = button.previousElementSibling.value.trim();
    const worked = addAlias(oldName, newName);
    refresh(worked
      ? `Renamed "${oldName}" to "${newName}". Undo it from the alias list below.`
      : 'That rename is not possible (same name, or it would loop).');
  });

  for (const select of document.querySelectorAll('[data-merge]')) {
    select.addEventListener('change', () => {
      const duplicate = select.dataset.merge;
      const worked = addAlias(duplicate, select.value);
      refresh(worked
        ? `Merged "${duplicate}" into "${select.value}". Undo it from the alias list below.`
        : 'Merge not possible.');
    });
  }

  onClick('[data-remove]', (button) => {
    const name = button.dataset.remove;
    if (!isConfirmed(`remove ${name}`)) return;
    removePlayer(name);
    refresh(`Removed "${name}" from all matches.`);
  });

  onClick('[data-edit-stats]', (button) => {
    const name = button.dataset.editStats;
    editingPlayer = editingPlayer === name ? '' : name;
    refresh();
  });
  onClick('#save-stats', saveEditedStats);
  onClick('#reset-stats', () => {
    saveStatEdits(editingPlayer, null);
    refreshAfterEdit(`Stats for ${editingPlayer} reset to match data.`);
  });
}

// Saves the difference between what was typed and what the matches add up to.
function saveEditedStats() {
  const fromMatches = getPlayers({ includeEdits: false }).find((player) => player.name === editingPlayer);
  const edits = {};
  for (const input of document.querySelectorAll('[data-stat]')) {
    const { stat } = input.dataset;
    const typed = input.value === '' ? fromMatches[stat] : Math.max(0, parseInt(input.value, 10));
    if (typed !== fromMatches[stat]) edits[stat] = typed - fromMatches[stat];
  }

  const hasEdits = Object.keys(edits).length > 0;
  saveStatEdits(editingPlayer, hasEdits ? edits : null);
  refreshAfterEdit(`Stats updated for ${editingPlayer}.`);
}

function refreshAfterEdit(message) {
  editingPlayer = '';
  refresh(message);
}


// ---------- Aliases ----------

function renderAliases() {
  const rows = store.aliases.map(({ from, to }) => `
    <tr>
      <td>${escapeHtml(from)}</td>
      <td>${escapeHtml(to)}</td>
      <td><button class="button secondary" data-remove-alias="${escapeHtml(from)}">Remove</button></td>
    </tr>`);

  return `
    <section class="panel padded">
      <h3>Aliases (misspelled &amp; alternate names)</h3>
      <div class="row">
        <input id="alias-from" placeholder="Name as it appears (e.g. B_)">
        <span class="muted">→</span>
        <input id="alias-to" placeholder="Real player name">
        <button class="button" id="add-alias">Add alias</button>
      </div>
      <div class="scroll">
        <table>
          <thead><tr><th>Seen as</th><th>Counts as</th><th></th></tr></thead>
          <tbody>${rows.join('') || '<tr><td class="empty" colspan="3">No aliases yet.</td></tr>'}</tbody>
        </table>
      </div>
    </section>`;
}

function addAliasEvents() {
  onClick('#add-alias', () => {
    const worked = addAlias(find('#alias-from').value, find('#alias-to').value);
    refresh(worked ? 'Alias added.' : 'Alias not added (empty, same name, or it would loop).');
  });
  onClick('[data-remove-alias]', (button) => {
    removeAlias(button.dataset.removeAlias);
    refresh('Alias removed.');
  });
}


// ---------- Import and export ----------

function renderData(players) {
  return `
    <section class="panel padded">
      <h3>Data</h3>
      <p class="muted">${store.matches.length} matches · ${players.length} players.</p>
      <div class="row">
        <button class="button secondary" id="download-players">Download players CSV</button>
        <button class="button secondary" id="download-matches">Download matches CSV</button>
        <button class="button secondary" id="download-backup">Download full backup (JSON)</button>
      </div>
      <p class="muted">
        Players CSV is the leaderboard. Matches CSV has one row per player per match and can be
        imported again. The JSON backup also holds weights, aliases and stat edits. Photos aren't included.
      </p>

      <h3>Replace the database from a file</h3>
      <p class="muted">
        Upload a matches CSV or a full backup JSON. This <b>replaces every match</b> currently stored.
        A JSON backup also replaces weights, aliases and stat edits.
      </p>
      <div class="row">
        <input type="file" id="import-file" accept=".csv,.json,text/csv,application/json">
      </div>
      ${pendingImport ? renderImportPreview() : ''}
    </section>`;
}

function renderImportPreview() {
  const { fileName, matches, playerCount, settings } = pendingImport;
  const isConfirming = confirming === 'import';
  return `
    <div class="message">
      <b>${escapeHtml(fileName)}</b>: ${matches.length} matches, ${playerCount} players.
      Weights, aliases and stat edits ${settings ? 'will be replaced too' : 'stay as they are'}.
      <div class="row">
        <button class="button ${isConfirming ? 'danger' : ''}" id="confirm-import">
          ${isConfirming ? 'Yes, replace everything' : 'Replace entire database'}
        </button>
        <button class="button secondary" id="cancel-import">Cancel</button>
      </div>
    </div>`;
}

function addDataEvents() {
  onClick('#download-players', () => downloadFile('bsdb-players.csv', playersToCsv(), 'text/csv'));
  onClick('#download-matches', () => downloadFile('bsdb-matches.csv', matchesToCsv(), 'text/csv'));
  onClick('#download-backup', () => {
    downloadFile('bsdb-backup.json', JSON.stringify(getBackup(), null, 1), 'application/json');
  });

  find('#import-file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    confirming = '';
    try {
      pendingImport = readImportFile(await file.text(), file.name);
      refresh('');
    } catch (error) {
      pendingImport = null;
      refresh(`Import failed: ${error.message}`);
    }
  });
  onClick('#confirm-import', importFile);
  onClick('#cancel-import', () => {
    pendingImport = null;
    confirming = '';
    refresh();
  });
}

async function importFile() {
  if (!isConfirmed('import')) return;

  const { fileName, matches } = pendingImport;
  try {
    await replaceDatabase(pendingImport);
    pendingImport = null;
    refresh(`Database replaced with ${matches.length} matches from ${fileName}.`);
  } catch (error) {
    refresh(`Import failed, nothing was changed: ${error.message}`);
  }
}
