// Turns the list of matches into ranked players.
//
// Points: kills, plants, defuses and wins times their weights, added up over every match.
// Awards count too, if that's switched on for the site.
// Rating: the same scoring per round, compared with the average player. 1.00 is average,
//         so playing more doesn't raise it.

import { AWARDS, STATS } from './config.js';
import { nameKey, resolveName, store, TEAMS } from './store.js';

const TYPICAL_ROUNDS = 9; // used until a match with a score has been entered

// ---------- Players ----------

// Returns every player in the given matches, best rating first.
export function getPlayers({
  matches = store.matches,
  includeEdits = true,
  minGames = store.weights.minGames,
} = {}) {
  const averageRounds = getAverageRounds(matches);
  const players = addUpMatches(matches, averageRounds);

  for (const player of players) {
    const edits = store.statEdits[nameKey(player.name)];
    player.isEdited = Boolean(edits);
    if (edits && includeEdits) applyEdits(player, edits, averageRounds);
  }

  addPointsAndRatings(players, averageRounds);
  return rankPlayers(players, minGames);
}

function getAverageRounds(matches) {
  const lengths = matches.map((match) => match.scoreA + match.scoreB).filter((rounds) => rounds > 0);
  if (!lengths.length) return TYPICAL_ROUNDS;
  return lengths.reduce((total, rounds) => total + rounds, 0) / lengths.length;
}

function addUpMatches(matches, averageRounds) {
  const players = new Map();
  const oldestFirst = [...matches].sort((a, b) => a.date - b.date);

  for (const match of oldestFirst) {
    const rounds = match.scoreA + match.scoreB || averageRounds;

    for (const team of TEAMS) {
      const result = getResult(match, team);
      const opponents = match[team === 'teamA' ? 'teamB' : 'teamA'];

      for (const entry of match[team]) {
        const name = resolveName(entry.name);
        if (!name) continue;
        if (!players.has(nameKey(name))) players.set(nameKey(name), newPlayer(name));
        addMatch(players.get(nameKey(name)), { entry, match, opponents, result, rounds });
      }
    }
  }
  return [...players.values()];
}

// 'W', 'L' or 'T'
function getResult(match, team) {
  if (match.scoreA === match.scoreB) return 'T';
  const winner = match.scoreA > match.scoreB ? 'teamA' : 'teamB';
  return team === winner ? 'W' : 'L';
}

function newPlayer(name) {
  return {
    name,
    games: 0,
    wins: 0,
    losses: 0,
    rounds: 0,
    kills: 0,
    plants: 0,
    defuses: 0,
    clutch: 0, // awards won
    teamPlayer: 0,
    results: [], // oldest first
    maps: new Map(), // map name -> { name, games, wins }
    opponents: new Map(), // nameKey -> { name, games, wins }
  };
}

function addMatch(player, { entry, match, opponents, result, rounds }) {
  const won = result === 'W';

  player.games += 1;
  player.rounds += rounds;
  player.results.push(result);
  if (won) player.wins += 1;
  if (result === 'L') player.losses += 1;
  for (const { key } of [...STATS, ...AWARDS]) player[key] += entry[key];

  addToRecord(player.maps, match.map, match.map, won);
  for (const opponent of opponents) {
    const name = resolveName(opponent.name);
    if (name) addToRecord(player.opponents, nameKey(name), name, won);
  }
}

function addToRecord(records, key, name, won) {
  if (!records.has(key)) records.set(key, { name, games: 0, wins: 0 });
  const record = records.get(key);
  record.games += 1;
  if (won) record.wins += 1;
}

// Stat edits are amounts to add, so new matches still count on top of them.
function applyEdits(player, edits, averageRounds) {
  for (const stat of ['wins', 'losses', ...STATS.map(({ key }) => key)]) {
    player[stat] = Math.max(0, player[stat] + (edits[stat] || 0));
  }
  const extraGames = (edits.wins || 0) + (edits.losses || 0);
  player.games = Math.max(1, player.games + extraGames);
  player.rounds = Math.max(player.games, player.rounds + extraGames * averageRounds);
}


// ---------- Points, rating and ranks ----------

function addPointsAndRatings(players, averageRounds) {
  const { weights } = store;
  const awardWeight = weights.countAwards ? weights.award : 0;
  const statPoints = (player) =>
    STATS.reduce((total, { key }) => total + player[key] * weights[key], 0) +
    AWARDS.reduce((total, { key }) => total + player[key] * awardWeight, 0);

  // Wins are spread over an average-length match, so a quick 6-0 isn't worth
  // more per round than a close 6-5.
  const pointsPerRound = ({ points, rounds, wins, games }) =>
    points / rounds + (weights.win * (wins / games)) / averageRounds;

  const everyone = { points: 0, rounds: 0, wins: 0, games: 0 };
  for (const player of players) {
    everyone.points += statPoints(player);
    everyone.rounds += player.rounds;
    everyone.wins += player.wins;
    everyone.games += player.games;
  }
  const average = pointsPerRound(everyone);

  for (const player of players) {
    const points = statPoints(player);
    player.points = points + player.wins * weights.win;
    player.rating = average > 0 ? pointsPerRound({ ...player, points }) / average : NaN;
    player.killsPerRound = player.kills / player.rounds;
    player.plantsPerRound = player.plants / player.rounds;
    player.defusesPerRound = player.defuses / player.rounds;
    player.streak = getStreak(player.results);
  }
}

function getStreak(results) {
  const type = results.at(-1);
  const streakStart = results.findLastIndex((result) => result !== type) + 1;
  return { type, length: results.length - streakStart };
}

function rankPlayers(players, minGames) {
  const hasRating = (player) => Number.isFinite(player.rating) && player.games >= minGames;
  const byPoints = (a, b) => b.points - a.points || b.rating - a.rating || 0;
  const byRating = (a, b) => hasRating(b) - hasRating(a) || b.rating - a.rating || b.points - a.points;

  const pointsOrder = [...players].sort(byPoints);
  const ratingOrder = [...pointsOrder].sort(byRating);

  pointsOrder.forEach((player, index) => { player.pointsRank = index + 1; });
  ratingOrder.forEach((player, index) => { player.ratingRank = hasRating(player) ? index + 1 : null; });

  return ratingOrder;
}


// ---------- Similar names ----------

// Finds a known player whose name is close enough to be a typo of this one.
export function findSimilarPlayer(name, knownNames) {
  const typed = resolveName(name);
  if (!typed || knownNames.some((known) => nameKey(known) === nameKey(typed))) return null;

  const simplify = (text) => nameKey(text).replace(/[^a-z0-9]/g, '');
  const target = simplify(typed);
  if (!target) return null;

  // Short names have to match more closely.
  let allowedTypos = 2;
  if (target.length <= 5) allowedTypos = 1;
  if (target.length <= 3) allowedTypos = 0;

  let closest = null;
  let fewestTypos = Infinity;
  for (const known of knownNames) {
    if (!simplify(known)) continue;
    const typos = countTypos(target, simplify(known));
    if (typos <= allowedTypos && typos < fewestTypos) {
      closest = known;
      fewestTypos = typos;
    }
  }
  return closest;
}

// Levenshtein distance: how many letters to add, remove or change to get from a to b.
function countTypos(a, b) {
  let previousRow = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = previousRow[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(previousRow[j] + 1, row[j - 1] + 1, change));
    }
    previousRow = row;
  }
  return previousRow[b.length];
}
