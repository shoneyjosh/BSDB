// The form for adding a match or editing an existing one.

import { STATS } from './config.js';
import { findSimilarPlayer, getPlayers } from './stats.js';
import { addAlias, resolveName, saveMatch, store, TEAMS } from './store.js';
import { escapeHtml, find, onClick, refresh, showPage } from './ui.js';

const PLAYERS_PER_TEAM = 4;

const newPlayer = () => ({ name: '', kills: 0, plants: 0, defuses: 0 });
const newTeam = () => Array.from({ length: PLAYERS_PER_TEAM }, newPlayer);
const newMatch = () => ({ map: '', scoreA: 0, scoreB: 0, teamA: newTeam(), teamB: newTeam() });

// What's in the form right now. It has an id only when editing a saved match.
let draft = newMatch();

export function startEditing(match) {
  draft = structuredClone(match);
}

export const matchFormPage = {
  title: () => (draft.id ? 'Edit Match' : 'Add Match'),

  render() {
    const mapNames = new Set(store.matches.map((match) => match.map));
    return `
      <section class="panel padded">
        <div class="row">
          <label>Map
            <input id="map" list="map-names" placeholder="Map name" value="${escapeHtml(draft.map)}">
          </label>
          <label>Team A rounds
            <input id="score-a" class="number-input" type="number" min="0" value="${draft.scoreA}">
          </label>
          <label>Team B rounds
            <input id="score-b" class="number-input" type="number" min="0" value="${draft.scoreB}">
          </label>
          <datalist id="map-names">
            ${[...mapNames].map((name) => `<option value="${escapeHtml(name)}">`).join('')}
          </datalist>
        </div>

        ${renderSuggestions()}

        <div class="two-columns">
          ${renderTeam('teamA', 'Team A')}
          ${renderTeam('teamB', 'Team B')}
        </div>

        <div class="row" style="margin-top: 14px">
          <button class="button" id="save-match">${draft.id ? 'Save changes' : 'Confirm &amp; save match'}</button>
          <button class="button secondary" id="cancel-match">Cancel</button>
        </div>
      </section>`;
  },

  addEvents() {
    find('#map').addEventListener('input', (event) => { draft.map = event.target.value; });
    find('#score-a').addEventListener('input', (event) => { draft.scoreA = Number(event.target.value) || 0; });
    find('#score-b').addEventListener('input', (event) => { draft.scoreB = Number(event.target.value) || 0; });
    addTeamEvents();
    addSuggestionEvents();
    onClick('#save-match', submit);
    onClick('#cancel-match', close);
  },
};

function close(message) {
  const wasEditing = Boolean(draft.id);
  draft = newMatch();
  showPage(wasEditing ? 'matches' : 'leaderboard', { message: typeof message === 'string' ? message : '' });
}

function submit() {
  if (findSuggestions().length) {
    return refresh('Resolve the possible existing players first: use the existing name or keep the new one.');
  }

  const filledIn = (team) =>
    team
      .filter((player) => player.name.trim())
      .map(({ name, kills, plants, defuses }) => ({ name: resolveName(name), kills, plants, defuses }));

  const match = {
    id: draft.id || newId(),
    date: draft.date || Date.now(),
    map: draft.map.trim() || 'Unknown',
    scoreA: draft.scoreA,
    scoreB: draft.scoreB,
    teamA: filledIn(draft.teamA),
    teamB: filledIn(draft.teamB),
  };
  if (!match.teamA.length && !match.teamB.length) return refresh('Add at least one player name.');

  saveMatch(match);
  close(draft.id ? 'Match updated.' : 'Match added. Everyone will see it within about a minute.');
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}


// ---------- Teams ----------

function renderTeam(team, title) {
  const statInput = (player, index, { key, label }) => `
    <td>
      <input class="number-input" type="number" min="0" aria-label="${label}"
        data-team="${team}" data-index="${index}" data-field="${key}" value="${player[key]}">
    </td>`;

  const rows = draft[team].map((player, index) => `
    <tr>
      <td>
        <input class="name-input" aria-label="Player name"
          data-team="${team}" data-index="${index}" data-field="name" value="${escapeHtml(player.name)}">
      </td>
      ${STATS.map((stat) => statInput(player, index, stat)).join('')}
    </tr>`);

  return `
    <div class="scroll">
      <h3>${title}</h3>
      <table>
        <thead><tr><th>Player</th>${STATS.map(({ label }) => `<th>${label}</th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
      <button class="button secondary" data-add-row="${team}" style="margin-top: 6px">+ Row</button>
    </div>`;
}

function addTeamEvents() {
  for (const input of document.querySelectorAll('[data-field]')) {
    const { team, index, field } = input.dataset;
    const player = draft[team][index];

    input.addEventListener('input', () => {
      if (field === 'name') {
        player.name = input.value;
        player.isConfirmedNew = false;
      } else {
        player[field] = Number(input.value) || 0;
      }
    });

    // Redrawing moves the cursor out of the form, so only do it when this player's
    // suggestion needs to appear or go away.
    if (field === 'name') {
      const hadSuggestion = hasSuggestion(player);
      input.addEventListener('change', () => {
        if (hadSuggestion || hasSuggestion(player)) refresh();
      });
    }
  }

  onClick('[data-add-row]', (button) => {
    draft[button.dataset.addRow].push(newPlayer());
    refresh();
  });
}


// ---------- "Is this the same person?" ----------

// Names in the form that look like a typo of an existing player.
function findSuggestions() {
  const knownNames = getPlayers().map((player) => player.name);
  return TEAMS.flatMap((team) => draft[team])
    .filter((player) => !player.isConfirmedNew)
    .map((player) => ({ player, existingName: findSimilarPlayer(player.name, knownNames) }))
    .filter(({ existingName }) => existingName);
}

const hasSuggestion = (player) => findSuggestions().some((suggestion) => suggestion.player === player);

function renderSuggestions() {
  const suggestions = findSuggestions();
  if (!suggestions.length) return '';

  const rows = suggestions.map(({ player, existingName }, index) => {
    const existing = escapeHtml(existingName);
    return `
      <div class="row">
        <span>"${escapeHtml(player.name)}" looks like <b>${existing}</b></span>
        <button class="button" data-use-existing="${index}">Use ${existing}</button>
        <button class="button secondary" data-keep-new="${index}">Keep as new player</button>
        <button class="button secondary" data-always-use="${index}">Always map to ${existing}</button>
      </div>`;
  });
  return `
    <div class="message">
      <b>Possible existing players</b> – is this the same person?
      ${rows.join('')}
    </div>`;
}

function addSuggestionEvents() {
  const suggestions = findSuggestions();

  onClick('[data-use-existing]', (button) => {
    const { player, existingName } = suggestions[button.dataset.useExisting];
    player.name = existingName;
    refresh();
  });
  onClick('[data-keep-new]', (button) => {
    suggestions[button.dataset.keepNew].player.isConfirmedNew = true;
    refresh();
  });
  onClick('[data-always-use]', (button) => {
    const { player, existingName } = suggestions[button.dataset.alwaysUse];
    const typedName = player.name;
    addAlias(typedName, existingName);
    player.name = existingName;
    refresh(`Alias saved: "${typedName}" will always map to ${existingName}.`);
  });
}
