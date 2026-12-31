// The pages for viewing stats: player profile, maps and match history.
//
// Every page has a title(), a render() that returns its HTML, and an optional
// addEvents() that runs once the HTML is on the page.

import { AWARDS, STATS } from './config.js';
import { startEditing } from './match-form.js';
import { addPhotoEvents, renderAvatar, renderPhotoButtons } from './photos.js';
import { getPlayers } from './stats.js';
import { deleteMatch, nameKey, resolveName, store } from './store.js';
import { formatWeek, getWeeklyWins } from './weeks.js';
import {
  escapeHtml, find, formatDecimal, formatPercent, formatPoints, onClick, playerLink, refresh, showPage, ui,
} from './ui.js';

// ---------- Player profile ----------

const findOpenPlayer = () => getPlayers().find((player) => nameKey(player.name) === nameKey(ui.playerName));

export const playerPage = {
  title: () => findOpenPlayer()?.name || 'Player Profile',

  render() {
    const player = findOpenPlayer();
    if (!player) return '<div class="panel padded">Player not found.</div>';

    const weeklyWins = getWeeklyWins(player.name);
    const ratingWins = weeklyWins.filter(({ stat }) => stat === 'rating');
    const pointsWins = weeklyWins.filter(({ stat }) => stat === 'points');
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
      ['Plants / round', formatDecimal(player.plantsPerRound)],
      ['Defuses', player.defuses],
      ['Defuses / round', formatDecimal(player.defusesPerRound)],
      ...AWARDS.map(({ key, label, icon }) => [`${icon} ${label}`, player[key]]),
      ['🏆 Rating weekly wins', ratingWins.length],
      ['🏆 Points weekly wins', pointsWins.length],
    ];
    const mostPlayed = (records) => [...records.values()].sort((a, b) => b.games - a.games);

    return `
      <div class="row">
        ${renderAvatar(player.name, 'large')}
        ${renderPhotoButtons(player.name)}
      </div>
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
      <div class="two-columns">
        ${renderWeeklyWins('Rating', ratingWins, formatDecimal)}
        ${renderWeeklyWins('Points', pointsWins, formatPoints)}
      </div>
      <button class="button secondary" id="back">← Back</button>`;
  },

  addEvents() {
    addPhotoEvents();
    onClick('#back', () => showPage('leaderboard'));
    find('#opponent-search')?.addEventListener('input', (event) => {
      const search = event.target.value.toLowerCase();
      for (const link of document.querySelectorAll('td .player-link')) {
        link.closest('tr').hidden = !link.textContent.toLowerCase().includes(search);
      }
    });
  },
};

function renderWeeklyWins(name, wins, formatScore) {
  const rows = wins.map(({ start, value }) => `
    <tr>
      <td>${formatWeek(start)}</td>
      <td>${formatScore(value)}</td>
    </tr>`);
  return `
    <section class="panel padded scroll">
      <h3>🏆 ${name} weekly wins</h3>
      <table>
        <thead><tr><th>Week</th><th>${name}</th></tr></thead>
        <tbody>${rows.join('') || '<tr><td class="empty" colspan="2">None yet.</td></tr>'}</tbody>
      </table>
    </section>`;
}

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
        ${renderAwards(match)}
        <button class="button secondary" data-edit-match="${id}">Edit</button>
        <button class="button secondary" data-delete-match="${id}">Delete</button>
      </div>
      <div class="two-columns">
        ${renderTeam(match.teamA)}
        ${renderTeam(match.teamB)}
      </div>
    </section>`;
}

function renderAwards(match) {
  const players = [...match.teamA, ...match.teamB];
  return AWARDS.map(({ key, label, icon }) => {
    const winner = players.find((player) => player[key]);
    return winner ? `<span>${icon} ${label}: ${playerLink(resolveName(winner.name))}</span>` : '';
  }).join('');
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
