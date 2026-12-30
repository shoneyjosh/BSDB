// Reads and writes the CSV and backup files on the Admin page.

import { getPlayers } from './stats.js';
import { nameKey, store, unpackMatch } from './store.js';
import { getPastWinners, getWeeklyWins } from './weeks.js';

const MAX_MATCHES = 2000; // the Worker has the same limit
const VALID_ID = /^[A-Za-z0-9_-]{1,40}$/;

// ---------- Writing ----------

function toCsv(rows) {
  const formatCell = (value) => {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const lines = rows.map((row) => row.map(formatCell).join(','));
  // The invisible first character makes Excel read accented letters correctly.
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

export function matchesToCsv() {
  const rows = [
    [
      'match_id', 'date', 'map', 'score_a', 'score_b', 'team', 'player',
      'kills', 'plants', 'defuses', 'clutch', 'team_player',
    ],
  ];
  const oldestFirst = [...store.matches].sort((a, b) => a.date - b.date);

  for (const match of oldestFirst) {
    const date = new Date(match.date).toISOString();
    for (const team of ['A', 'B']) {
      for (const player of match[`team${team}`]) {
        rows.push([
          match.id, date, match.map, match.scoreA, match.scoreB, team, player.name,
          player.kills, player.plants, player.defuses, player.clutch, player.teamPlayer,
        ]);
      }
    }
  }
  return toCsv(rows);
}

export function playersToCsv() {
  const rows = [
    [
      'rating_rank', 'points_rank', 'player', 'rating', 'points', 'games', 'wins', 'losses',
      'win_pct', 'kills', 'kills_per_round', 'plants', 'plants_per_round',
      'defuses', 'defuses_per_round', 'streak', 'clutch_awards', 'team_player_awards',
      'weekly_rating_wins', 'weekly_points_wins',
    ],
  ];
  const pastWinners = getPastWinners();
  for (const player of getPlayers()) {
    const weeklyWins = getWeeklyWins(player.name, pastWinners);
    rows.push([
      player.ratingRank,
      player.pointsRank,
      player.name,
      Number.isFinite(player.rating) ? player.rating.toFixed(2) : '',
      Number(player.points.toFixed(1)),
      player.games,
      player.wins,
      player.losses,
      ((player.wins / player.games) * 100).toFixed(1),
      player.kills,
      player.killsPerRound.toFixed(2),
      player.plants,
      player.plantsPerRound.toFixed(2),
      player.defuses,
      player.defusesPerRound.toFixed(2),
      `${player.streak.length}${player.streak.type}`,
      player.clutch,
      player.teamPlayer,
      weeklyWins.filter(({ stat }) => stat === 'rating').length,
      weeklyWins.filter(({ stat }) => stat === 'points').length,
    ]);
  }
  return toCsv(rows);
}


// ---------- Reading ----------

// Returns { fileName, matches, playerCount, settings }. CSV files have no settings.
export function readImportFile(text, fileName) {
  const isJson = /\.json$/i.test(fileName) || /^\s*[{[]/.test(text);
  const { matches, settings } = isJson ? readBackup(text) : readMatchesCsv(text);

  const usable = matches.map(tidyMatch).filter((match) => VALID_ID.test(match.id) && getAllPlayers(match).length);
  if (!usable.length) throw new Error('No matches with players were found in that file.');
  if (usable.length > MAX_MATCHES) throw new Error(`Too many matches (limit ${MAX_MATCHES}).`);

  const names = usable.flatMap(getAllPlayers).map((player) => nameKey(player.name));
  return { fileName, matches: usable, playerCount: new Set(names).size, settings };
}

const getAllPlayers = (match) => [...match.teamA, ...match.teamB];

function readBackup(text) {
  const backup = JSON.parse(text);
  const saved = Array.isArray(backup) ? backup : backup.matches || {};
  const entries = Array.isArray(saved)
    ? saved.map((match, index) => [String(match.id || `i${index}`), match])
    : Object.entries(saved);

  return {
    matches: entries.map(([id, match]) => unpackMatch(id, match)),
    settings: backup.config || readOldSettings(backup),
  };
}

// The first version of the site laid out its backups differently.
function readOldSettings({ weights, aliases, adjustments }) {
  if (!weights && !aliases && !adjustments) return null;
  return {
    weights,
    aliases: { list: aliases || [] },
    adjust: { list: Object.entries(adjustments || {}) },
  };
}

function readMatchesCsv(text) {
  const [headerRow, ...rows] = parseCsv(text);
  if (!rows.length) throw new Error('The CSV has no data rows.');

  // "Score_A" and "score a" both become "scorea".
  const headers = headerRow.map((header) => header.toLowerCase().replace(/[^a-z]/g, ''));
  const findColumn = (...names) => headers.findIndex((header) => names.includes(header));
  const columns = {
    id: findColumn('matchid', 'id', 'match'),
    date: findColumn('date', 'time', 'ts'),
    map: findColumn('map'),
    scoreA: findColumn('scorea', 'sa', 'teamascore'),
    scoreB: findColumn('scoreb', 'sb', 'teambscore'),
    team: findColumn('team', 'side'),
    name: findColumn('player', 'name', 'gamertag'),
    kills: findColumn('kills', 'k'),
    plants: findColumn('plants', 'p'),
    defuses: findColumn('defuses', 'df'),
    clutch: findColumn('clutch'),
    teamPlayer: findColumn('teamplayer'),
  };
  if (columns.name === -1 || columns.team === -1) {
    throw new Error('The CSV needs "team" and "player" columns. Use a file from "Download matches CSV".');
  }

  // Each row is one player, so gather the rows that belong to the same match.
  const matches = new Map();
  for (const row of rows) {
    const cell = (column) => (row[columns[column]] ?? '').trim();
    if (!cell('name')) continue;

    const matchKey = cell('id') || [cell('date'), cell('map'), cell('scoreA'), cell('scoreB')].join('|');
    if (!matches.has(matchKey)) {
      matches.set(matchKey, {
        id: cell('id').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || `i${matches.size + 1}`,
        date: Date.parse(cell('date')) || Date.now(),
        map: cell('map'),
        scoreA: cell('scoreA'),
        scoreB: cell('scoreB'),
        teamA: [],
        teamB: [],
      });
    }

    const team = cell('team').toUpperCase().startsWith('B') ? 'teamB' : 'teamA';
    matches.get(matchKey)[team].push({
      name: cell('name'),
      kills: cell('kills'),
      plants: cell('plants'),
      defuses: cell('defuses'),
      clutch: cell('clutch'),
      teamPlayer: cell('teamPlayer'),
    });
  }
  return { matches: [...matches.values()], settings: null };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let insideQuotes = false;

  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value !== '')) rows.push(row);
    row = [];
  };

  const characters = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < characters.length; i++) {
    const character = characters[i];
    if (insideQuotes) {
      if (character !== '"') {
        cell += character;
      } else if (characters[i + 1] === '"') {
        cell += '"'; // two quotes in a row mean one real quote
        i++;
      } else {
        insideQuotes = false;
      }
    } else if (character === '"') insideQuotes = true;
    else if (character === ',') endCell();
    else if (character === '\n') endRow();
    else cell += character;
  }
  endRow();
  return rows;
}

// Trims long text and turns every stat into a sensible whole number.
function tidyMatch(match) {
  const toCount = (value) => Math.min(1000, Math.max(0, parseInt(value, 10) || 0));
  const tidyTeam = (team) =>
    team
      .map((player) => ({
        name: player.name.trim().slice(0, 32),
        kills: toCount(player.kills),
        plants: toCount(player.plants),
        defuses: toCount(player.defuses),
        clutch: Math.min(1, toCount(player.clutch)),
        teamPlayer: Math.min(1, toCount(player.teamPlayer)),
      }))
      .filter((player) => player.name);

  return {
    id: match.id,
    date: match.date,
    map: match.map.trim().slice(0, 40) || 'Unknown',
    scoreA: toCount(match.scoreA),
    scoreB: toCount(match.scoreB),
    teamA: tidyTeam(match.teamA),
    teamB: tidyTeam(match.teamB),
  };
}
