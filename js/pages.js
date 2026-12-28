// The pages for viewing stats: leaderboard, player profile, maps and match history.
//
// Every page has a title(), a render() that returns its HTML, and an optional
// addEvents() that runs once the HTML is on the page.

import { STATS } from './config.js';
import { startEditing } from './match-form.js';
import { getPlayers, getSortOrder, setSortOrder } from './stats.js';
import { deleteMatch, nameKey, resolveName, store } from './store.js';
import {
  escapeHtml, find, formatDecimal, formatPercent, formatPoints, formatRank, formatWinRate,
  onClick, playerLink, refresh, showPage, ui,
} from './ui.js';

// ---------- Leaderboard ----------

let showExplainer = true;
let showWeights = false;

export const leaderboardPage = {
  title: () => 'Player Ladder',

  render() {
    const players = getPlayers();
    return `
      <div class="with-sidebar">
        <div>
          ${showExplainer ? renderExplainer() : ''}
          ${renderStandings(players)}
        </div>
        ${renderLadderDetails(players)}
      </div>`;
  },

  addEvents() {
    onClick('[data-sort]', (button) => {
      setSortOrder(button.dataset.sort);
      refresh();
    });
    onClick('#dismiss-explainer', () => {
      showExplainer = false;
      refresh();
    });
    onClick('#toggle-weights', () => {
      showWeights = !showWeights;
      refresh();
    });
    onClick('#sidebar-add-match', () => showPage('match-form'));
  },
};

function renderExplainer() {
  return `
    <section class="panel">
      <div class="panel-title">
        <span>How rankings work</span>
        <button class="dismiss" id="dismiss-explainer">DISMISS ✕</button>
      </div>
      <div class="explainer">
        <div class="explainer-icon">⌖</div>
        <p>
          <b>Rating</b> is how well you play each round. 1.00 is the average player here, so 1.20
          means 20% better than average. Playing more doesn't raise it. <b>Points</b> is a running
          total of every kill, plant, defuse and win, so it grows with each match.
        </p>
      </div>
    </section>`;
}

function renderStandings(players) {
  const sortOrder = getSortOrder();
  const sortButton = (order, label) =>
    `<button data-sort="${order}" aria-pressed="${sortOrder === order}">${label}</button>`;
  const sortHeader = (order, label) =>
    `<th><button class="sort-header" data-sort="${order}">${label}${sortOrder === order ? ' ▼' : ''}</button></th>`;

  const emptyRow = `
    <tr><td class="empty" colspan="12">No matches yet. Use <b>Add Match</b> to enter the first one.</td></tr>`;
  const someUnranked = sortOrder === 'rating' && players.some((player) => !player.ratingRank);

  return `
    <section class="panel">
      <div class="panel-title">
        <span>Standings</span>
        <span class="sort-switch" role="group" aria-label="Sort leaderboard by">
          ${sortButton('rating', 'Rating')}${sortButton('points', 'Total points')}
        </span>
      </div>
      <div class="scroll standings">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              ${sortHeader('rating', 'Rating')}
              ${sortHeader('points', 'Points')}
              <th>Wins</th>
              <th>Loss</th>
              <th>Pct</th>
              <th>Streak</th>
              <th>Kills</th>
              <th>K/Rd</th>
              <th>Plants</th>
              <th>Defuses</th>
            </tr>
          </thead>
          <tbody>${players.map(renderStandingsRow).join('') || emptyRow}</tbody>
        </table>
      </div>
      ${someUnranked ? `
        <p class="panel-note muted">
          Faded players need ${store.weights.minGames} games before they get a rating rank.
        </p>` : ''}
    </section>`;
}

function renderStandingsRow(player) {
  const sortOrder = getSortOrder();
  const rank = sortOrder === 'points' ? player.pointsRank : player.ratingRank;
  const { streak } = player;
  const isLosing = streak.type === 'L';
  const isOnFire = streak.type === 'W' && streak.length >= 5;

  const arrow = isLosing ? '<i class="bad">▼</i>' : '<i class="good">▲</i>';
  const ratingColor = player.rating >= 1 ? 'good' : 'bad';
  let streakColor = '';
  if (isLosing) streakColor = 'bad';
  else if (streak.length >= 10) streakColor = 'hot';

  return `
    <tr class="${rank ? '' : 'unranked'}">
      <td class="rank">${rank ? formatRank(rank) + arrow : '–'}</td>
      <td>
        <div class="player-cell">
          ${renderAvatar(player.name)}
          ${playerLink(player.name)}
          ${isOnFire ? '🔥' : ''}
        </div>
      </td>
      <td class="${ratingColor} ${sortOrder === 'rating' ? 'sorted' : ''}">${formatDecimal(player.rating)}</td>
      <td class="${sortOrder === 'points' ? 'sorted' : ''}">${formatPoints(player.points)}</td>
      <td class="good">${player.wins}</td>
      <td class="bad">${player.losses}</td>
      <td>${formatWinRate(player.wins, player.games)}</td>
      <td class="${streakColor}">${streak.length}${streak.type}</td>
      <td>${player.kills}</td>
      <td>${formatDecimal(player.killsPerRound)}</td>
      <td>${player.plants}</td>
      <td>${player.defuses}</td>
    </tr>`;
}

// A square with the player's initials. The same name always gets the same color.
function renderAvatar(name) {
  let hue = 0;
  for (let i = 0; i < name.length; i++) hue = (hue * 31 + name.charCodeAt(i)) % 360;
  const initials = name.slice(0, 2).toUpperCase();
  return `<span class="avatar" style="background: hsl(${hue}, 40%, 32%)">${escapeHtml(initials)}</span>`;
}

function renderLadderDetails(players) {
  const { matches, weights } = store;
  const topRating = players.find((player) => player.ratingRank === 1);
  const topPoints = players.find((player) => player.pointsRank === 1);
  const lastMatch = Math.max(...matches.map((match) => match.date));

  const details = [
    ['Game', 'MW4 Search &amp; Destroy'],
    ['Total Players', players.length.toLocaleString()],
    ['Matches Played', matches.length.toLocaleString()],
    ['Maps Played', new Set(matches.map((match) => match.map)).size],
    ['Top Rating', topRating ? `${escapeHtml(topRating.name)} · ${formatDecimal(topRating.rating)}` : '–'],
    ['Most Points', topPoints ? `${escapeHtml(topPoints.name)} · ${formatPoints(topPoints.points)}` : '–'],
    ['Last Match', matches.length ? new Date(lastMatch).toLocaleDateString() : '–'],
    ['Games for Rating Rank', weights.minGames],
  ];
  const formatWeight = (weight) => (weight > 0 ? `+${weight}` : weight);
  const weightDetails = [
    ...STATS.map(({ key, label }) => [label, formatWeight(weights[key])]),
    ['Win', formatWeight(weights.win)],
  ];

  return `
    <aside class="panel padded">
      <h3>Ladder Details</h3>
      ${details.map(renderDetail).join('')}
      <button class="button secondary wide" id="toggle-weights">
        ${showWeights ? 'Hide' : 'View'} Scoring Weights
      </button>
      ${showWeights ? `<div class="weights-list">${weightDetails.map(renderDetail).join('')}</div>` : ''}
      <button class="button secondary wide" id="sidebar-add-match">Add Match</button>
    </aside>`;
}

function renderDetail([label, value]) {
  return `<div class="detail"><span>${label}</span><span>${value}</span></div>`;
}


// ---------- Player profile ----------

const findOpenPlayer = () => getPlayers().find((player) => nameKey(player.name) === nameKey(ui.playerName));

export const playerPage = {
  title: () => findOpenPlayer()?.name || 'Player Profile',

  render() {
    const player = findOpenPlayer();
    if (!player) return '<div class="panel padded">Player not found.</div>';

    const tiles = [
      ['Rating', formatDecimal(player.rating)],
      ['Rating rank', player.ratingRank ? `#${player.ratingRank}` : 'Unranked'],
      ['Total points', formatPoints(player.points)],
      ['Points rank', `#${player.pointsRank}`],
      ['Win %', formatPercent(player.wins, player.games)],
      ['Record', `${player.wins}-${player.losses}`],
      ['Kills', player.kills],
      ['Kills / round', formatDecimal(player.killsPerRound)],
      ['Plants', player.plants],
      ['Defuses', player.defuses],
    ];
    const mostPlayed = (records) => [...records.values()].sort((a, b) => b.games - a.games);

    return `
      <div class="tiles">
        ${tiles.map(([label, value]) => `<div class="tile"><b>${value}</b><span>${label}</span></div>`).join('')}
      </div>
      <div class="two-columns">
        <section class="panel padded scroll">
          <h3>Win rate by map</h3>
          ${renderRecords('Map', mostPlayed(player.maps), escapeHtml)}
        </section>
        <section class="panel padded scroll">
          <h3>Record vs players</h3>
          <div class="row"><input id="opponent-search" placeholder="Search opponent…"></div>
          ${renderRecords('Opponent', mostPlayed(player.opponents), playerLink)}
        </section>
      </div>
      <button class="button secondary" id="back">← Back</button>`;
  },

  addEvents() {
    onClick('#back', () => showPage('leaderboard'));
    find('#opponent-search')?.addEventListener('input', (event) => {
      const search = event.target.value.toLowerCase();
      for (const link of document.querySelectorAll('td .player-link')) {
        link.closest('tr').hidden = !link.textContent.toLowerCase().includes(search);
      }
    });
  },
};

function renderRecords(heading, records, renderName) {
  const rows = records.map(({ name, games, wins }) => `
    <tr>
      <td>${renderName(name)}</td>
      <td>${games}</td>
      <td>${wins}</td>
      <td>${games - wins}</td>
      <td class="${wins / games >= .5 ? 'good' : 'bad'}">${formatPercent(wins, games)}</td>
    </tr>`);

  return `
    <table>
      <thead><tr><th>${heading}</th><th>Games</th><th>W</th><th>L</th><th>Win%</th></tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table>`;
}


// ---------- Maps ----------

export const mapsPage = {
  title: () => 'Map Stats',

  render() {
    const players = getPlayers();

    const matchesByMap = new Map();
    for (const match of store.matches) {
      if (!matchesByMap.has(match.map)) matchesByMap.set(match.map, []);
      matchesByMap.get(match.map).push(match);
    }
    const mostPlayed = [...matchesByMap].sort(([, a], [, b]) => b.length - a.length);

    const rows = mostPlayed.map(([map, matches]) => {
      const rounds = matches.reduce((total, match) => total + match.scoreA + match.scoreB, 0);
      return `
        <tr>
          <td>${escapeHtml(map)}</td>
          <td>${matches.length}</td>
          <td>${formatDecimal(rounds / matches.length, 1)}</td>
          <td>${renderBestPlayer(players, map)}</td>
        </tr>`;
    });

    return `
      <section class="panel padded scroll">
        <table>
          <thead>
            <tr><th>Map</th><th>Matches</th><th>Avg rounds</th><th>Best win rate (2+ games)</th></tr>
          </thead>
          <tbody>${rows.join('') || '<tr><td class="empty" colspan="4">No data yet.</td></tr>'}</tbody>
        </table>
      </section>
      <p class="muted">Open any player profile for their personal win rate on each map.</p>`;
  },
};

function renderBestPlayer(players, map) {
  const winRate = ({ maps }) => maps.get(map).wins / maps.get(map).games;
  const [best] = players
    .filter((player) => player.maps.get(map)?.games >= 2)
    .sort((a, b) => winRate(b) - winRate(a));
  if (!best) return '–';

  const { wins, games } = best.maps.get(map);
  return `${escapeHtml(best.name)} · ${formatPercent(wins, games)}`;
}


// ---------- Match history ----------

export const matchesPage = {
  title: () => 'Match History',

  render() {
    const newestFirst = [...store.matches].sort((a, b) => b.date - a.date);
    return newestFirst.map(renderMatch).join('') || '<div class="panel padded">No matches stored.</div>';
  },

  addEvents() {
    onClick('[data-edit-match]', (button) => {
      startEditing(store.matches.find((match) => match.id === button.dataset.editMatch));
      showPage('match-form');
    });
    onClick('[data-delete-match]', (button) => {
      deleteMatch(button.dataset.deleteMatch);
      refresh('Match deleted.');
    });
  },
};

function renderMatch(match) {
  const id = escapeHtml(match.id);
  return `
    <section class="panel padded">
      <div class="row">
        <b>${escapeHtml(match.map)}</b>
        <b>${match.scoreA} – ${match.scoreB}</b>
        <span class="muted">${new Date(match.date).toLocaleString()}</span>
        <button class="button secondary" data-edit-match="${id}">Edit</button>
        <button class="button secondary" data-delete-match="${id}">Delete</button>
      </div>
      <div class="two-columns">
        ${renderTeam(match.teamA)}
        ${renderTeam(match.teamB)}
      </div>
    </section>`;
}

function renderTeam(team) {
  const rows = team.map((player) => `
    <tr>
      <td>${playerLink(resolveName(player.name))}</td>
      ${STATS.map(({ key }) => `<td>${player[key]}</td>`).join('')}
    </tr>`);

  return `
    <div class="scroll">
      <table>
        <thead><tr><th>Player</th>${STATS.map(({ label }) => `<th>${label}</th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>`;
}
