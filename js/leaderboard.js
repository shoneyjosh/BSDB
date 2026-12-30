// The leaderboard page, with the overall board and this week's board.

import { AWARDS, STATS } from './config.js';
import { renderAvatar } from './photos.js';
import { getPlayers } from './stats.js';
import { store } from './store.js';
import { formatWeek, getPastWinners, getThisWeek, getWeekPlayers } from './weeks.js';
import {
  escapeHtml, formatDecimal, formatPoints, formatRank, formatWinRate, onClick, playerLink, refresh, showPage,
} from './ui.js';

// ---------- Columns ----------
// value: what the column sorts by.
// isAverage: marks stats where one lucky game could take first place, so players
//            need the minimum number of games to be ranked.

const COLUMNS = [
  {
    key: 'name',
    label: 'Player',
    value: (player) => player.name.toLowerCase(),
    render: renderPlayerCell,
  },
  {
    key: 'rating',
    label: 'Rating',
    isAverage: true,
    value: (player) => player.rating,
    render: (player) => formatDecimal(player.rating),
    color: (player) => (player.rating >= 1 ? 'good' : 'bad'),
  },
  { key: 'points', label: 'Points', value: (player) => player.points, render: (player) => formatPoints(player.points) },
  { key: 'wins', label: 'Wins', value: (player) => player.wins, color: () => 'good' },
  { key: 'losses', label: 'Loss', value: (player) => player.losses, color: () => 'bad' },
  {
    key: 'winRate',
    label: 'Pct',
    isAverage: true,
    value: (player) => player.wins / player.games,
    render: (player) => formatWinRate(player.wins, player.games),
  },
  {
    key: 'streak',
    label: 'Streak',
    // Winning streaks count up from zero and losing streaks count down.
    value: ({ streak }) => ({ W: 1, L: -1, T: 0 })[streak.type] * streak.length,
    render: ({ streak }) => `${streak.length}${streak.type}`,
    color: getStreakColor,
  },
  { key: 'kills', label: 'Kills', value: (player) => player.kills },
  perRoundColumn('killsPerRound', 'K/Rd'),
  { key: 'plants', label: 'Plants', value: (player) => player.plants },
  perRoundColumn('plantsPerRound', 'P/Rd'),
  { key: 'defuses', label: 'Defuses', value: (player) => player.defuses },
  perRoundColumn('defusesPerRound', 'D/Rd'),
];

function perRoundColumn(key, label) {
  return {
    key,
    label,
    isAverage: true,
    value: (player) => player[key],
    render: (player) => formatDecimal(player[key]),
  };
}

function renderPlayerCell(player) {
  const isOnFire = player.streak.type === 'W' && player.streak.length >= 5;
  return `
    <div class="player-cell">
      ${renderAvatar(player.name)}
      ${playerLink(player.name)}
      ${isOnFire ? '🔥' : ''}
    </div>`;
}

function getStreakColor({ streak }) {
  if (streak.type === 'L') return 'bad';
  return streak.length >= 10 ? 'hot' : '';
}


// ---------- Sorting ----------

let sortColumn = COLUMNS.find((column) => column.key === readSavedSort()) || getColumn('rating');
let isReversed = false;

function getColumn(key) {
  return COLUMNS.find((column) => column.key === key);
}

function readSavedSort() {
  try {
    return localStorage.getItem('bsdb_sort');
  } catch {
    return null; // storage is blocked, so use the default
  }
}

// Clicking the same column again reverses it.
function sortBy(key) {
  isReversed = sortColumn.key === key && !isReversed;
  sortColumn = getColumn(key);
  try {
    localStorage.setItem('bsdb_sort', key);
  } catch { /* storage is blocked, so the choice lasts until the page closes */ }
}

// Returns [{ player, rank }]. Players without enough games have no rank and go last.
function sortPlayers(players, minGames) {
  const { key, value, isAverage } = sortColumn;
  // Alphabetical order isn't a ranking, so sorting by name shows the rating ranks.
  const needsGames = isAverage || key === 'name';
  const isRanked = (player) =>
    !needsGames || (player.games >= minGames && Number.isFinite(key === 'name' ? player.rating : value(player)));

  const compare = key === 'name'
    ? (a, b) => value(a).localeCompare(value(b))
    : (a, b) => value(b) - value(a) || b.rating - a.rating || 0;

  const ranked = players
    .filter(isRanked)
    .sort(compare)
    .map((player, index) => ({ player, rank: key === 'name' ? player.ratingRank : index + 1 }));
  const unranked = players.filter((player) => !isRanked(player)).map((player) => ({ player, rank: null }));

  if (isReversed) ranked.reverse();
  return [...ranked, ...unranked];
}


// ---------- Page ----------

let showExplainer = true;
let showWeights = false;
let period = 'overall'; // or 'week'

export const leaderboardPage = {
  title: () => (period === 'week' ? 'Weekly Ladder' : 'Player Ladder'),

  render() {
    const isWeekly = period === 'week';
    const week = getThisWeek();
    const players = isWeekly ? getWeekPlayers(week.matches) : getPlayers();
    return `
      <div class="with-sidebar">
        <div>
          ${showExplainer ? renderExplainer() : ''}
          ${renderStandings(players, isWeekly ? 0 : store.weights.minGames)}
          ${isWeekly ? renderPastWinners() : ''}
        </div>
        ${renderSidebar(isWeekly ? getWeekDetails(players, week) : getOverallDetails(players))}
      </div>`;
  },

  addEvents() {
    onClick('[data-sort]', (button) => {
      sortBy(button.dataset.sort);
      refresh();
    });
    onClick('[data-period]', (button) => {
      period = button.dataset.period;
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
          total of every kill, plant, defuse and win, so it grows with each match. The weekly board
          resets every Sunday at 12 am Eastern, and the leader in each one wins the week.
        </p>
      </div>
    </section>`;
}


// ---------- Standings ----------

function renderStandings(players, minGames) {
  const rows = sortPlayers(players, minGames);
  const periodButton = (name, label) =>
    `<button data-period="${name}" aria-pressed="${period === name}">${label}</button>`;
  const emptyText = period === 'week' ? 'No matches yet this week.' : 'No matches yet.';
  const emptyRow = `
    <tr>
      <td class="empty" colspan="${COLUMNS.length + 1}">${emptyText} Use <b>Add Match</b> to enter the first one.</td>
    </tr>`;

  return `
    <section class="panel">
      <div class="panel-title">
        <span>Standings</span>
        <span class="switch" role="group" aria-label="Leaderboard period">
          ${periodButton('week', 'This week')}${periodButton('overall', 'Overall')}
        </span>
      </div>
      <div class="scroll standings">
        <table>
          <thead><tr><th>Rank</th>${COLUMNS.map(renderHeader).join('')}</tr></thead>
          <tbody>${rows.map(renderRow).join('') || emptyRow}</tbody>
        </table>
      </div>
      ${rows.some(({ rank }) => !rank) ? `
        <p class="panel-note muted">Faded players need ${minGames} games before they're ranked here.</p>` : ''}
    </section>`;
}

function renderHeader({ key, label }) {
  const isSorted = key === sortColumn.key;
  const arrow = isReversed ? '▲' : '▼';
  return `
    <th ${isSorted ? `aria-sort="${isReversed ? 'ascending' : 'descending'}"` : ''}>
      <button class="sort-header" data-sort="${key}">${label}<i>${isSorted ? arrow : ''}</i></button>
    </th>`;
}

function renderRow({ player, rank }) {
  const isLosing = player.streak.type === 'L';
  const arrow = isLosing ? '<i class="bad">▼</i>' : '<i class="good">▲</i>';

  const cells = COLUMNS.map(({ key, value, render = value, color = () => '' }) => {
    const sorted = key === sortColumn.key ? 'sorted' : '';
    return `<td class="${color(player)} ${sorted}">${render(player)}</td>`;
  });
  return `
    <tr class="${rank ? '' : 'unranked'}">
      <td class="rank">${rank ? formatRank(rank) + arrow : '–'}</td>
      ${cells.join('')}
    </tr>`;
}

function renderPastWinners() {
  const renderNames = ({ names, value }, format) =>
    names.length ? `${names.map(playerLink).join(', ')} <span class="muted">${format(value)}</span>` : '–';

  const rows = getPastWinners().map(({ start, rating, points }) => `
    <tr>
      <td>${formatWeek(start)}</td>
      <td>${renderNames(rating, formatDecimal)}</td>
      <td>${renderNames(points, formatPoints)}</td>
    </tr>`);

  return `
    <section class="panel padded">
      <h3>🏆 Past winners</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Week</th><th>Best rating</th><th>Most points</th></tr></thead>
          <tbody>${rows.join('') || '<tr><td class="empty" colspan="3">No finished weeks yet.</td></tr>'}</tbody>
        </table>
      </div>
    </section>`;
}


// ---------- Sidebar ----------

function getLeaders(players) {
  const topRating = players.find((player) => player.ratingRank === 1);
  const topPoints = players.find((player) => player.pointsRank === 1);
  return [
    ['Top Rating', topRating ? `${escapeHtml(topRating.name)} · ${formatDecimal(topRating.rating)}` : '–'],
    ['Most Points', topPoints ? `${escapeHtml(topPoints.name)} · ${formatPoints(topPoints.points)}` : '–'],
  ];
}

function getOverallDetails(players) {
  const { matches, weights } = store;
  const lastMatch = Math.max(...matches.map((match) => match.date));
  return [
    ['Game', 'MW4 Search &amp; Destroy'],
    ['Total Players', players.length.toLocaleString()],
    ['Matches Played', matches.length.toLocaleString()],
    ['Maps Played', new Set(matches.map((match) => match.map)).size],
    ...getLeaders(players),
    ['Last Match', matches.length ? new Date(lastMatch).toLocaleDateString() : '–'],
    ['Games for Rating Rank', weights.minGames],
  ];
}

function getWeekDetails(players, week) {
  return [
    ['Week', formatWeek(week.start)],
    ['Resets', 'Sunday 12 am ET'],
    ['Players', players.length],
    ['Matches Played', week.matches.length],
    ...getLeaders(players),
  ];
}

function renderSidebar(details) {
  const { weights } = store;
  const formatWeight = (weight) => (weight > 0 ? `+${weight}` : weight);
  const weightDetails = [
    ...STATS.map(({ key, label }) => [label, formatWeight(weights[key])]),
    ['Win', formatWeight(weights.win)],
  ];
  if (weights.countAwards) {
    weightDetails.push(...AWARDS.map(({ label }) => [`${label} award`, formatWeight(weights.award)]));
  }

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
