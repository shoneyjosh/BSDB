// Splits matches into weeks and works out who won each one.
//
// A week runs from Sunday 12:00 am to Saturday night, in the time zone set in config.js.
// Winners aren't saved anywhere. They're worked out from the matches each time, so
// fixing an old match also fixes who won that week.

import { TIME_ZONE } from './config.js';
import { getPlayers } from './stats.js';
import { nameKey, store } from './store.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const dateParts = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

// Returns the clock time in our time zone, written as if it were UTC so it's easy to do math on.
function toLocalClock(time) {
  const parts = Object.fromEntries(dateParts.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

export function getWeekStart(time) {
  const clock = toLocalClock(time);
  const midnight = Math.floor(clock / DAY) * DAY;
  const sunday = midnight - new Date(midnight).getUTCDay() * DAY;

  // Turn that Sunday back into a real time. The clocks may have changed since then,
  // so measure the time zone's offset on the Sunday itself.
  const guess = sunday + (time - clock);
  return Math.floor((guess + (sunday - toLocalClock(guess))) / 1000) * 1000;
}

// Half a day extra, because weeks when the clocks change are an hour longer or shorter.
export const getNextWeekStart = (weekStart) => getWeekStart(weekStart + 7.5 * DAY);

export function getThisWeek() {
  const start = getWeekStart(Date.now());
  const end = getNextWeekStart(start);
  return { start, end, matches: store.matches.filter((match) => match.date >= start && match.date < end) };
}

// Dec 20 – Dec 26
export function formatWeek(weekStart) {
  const formatDay = (time) =>
    new Date(time).toLocaleDateString('en-US', { timeZone: TIME_ZONE, month: 'short', day: 'numeric' });
  return `${formatDay(weekStart)} – ${formatDay(getNextWeekStart(weekStart) - HOUR)}`;
}

// Admin stat edits have no date, and everyone qualifies no matter how few games they played.
export function getWeekPlayers(matches) {
  return getPlayers({ matches, includeEdits: false, minGames: 0 });
}


// ---------- Winners ----------

// Finished weeks, newest first: { start, rating: { value, names }, points: { value, names } }
export function getPastWinners() {
  const thisWeek = getWeekStart(Date.now());
  const weeks = new Map();
  for (const match of store.matches) {
    const start = getWeekStart(match.date);
    if (start >= thisWeek) continue;
    if (!weeks.has(start)) weeks.set(start, []);
    weeks.get(start).push(match);
  }

  return [...weeks]
    .sort(([a], [b]) => b - a)
    .map(([start, matches]) => {
      const players = getWeekPlayers(matches);
      return { start, rating: findBest(players, 'rating'), points: findBest(players, 'points') };
    });
}

// Everyone tied for the top score wins.
// Everyone tied for the top score wins, but nobody wins with a score of zero.
function findBest(players, stat) {
  const scored = players.filter((player) => player[stat] > 0);
  const best = Math.max(...scored.map((player) => player[stat]));
  const isTied = (player) => Math.abs(player[stat] - best) < 1e-9;
  return { value: best, names: scored.filter(isTied).map((player) => player.name) };
}

// The weeks one player won, as { start, stat: 'rating' or 'points', value }.
export function getWeeklyWins(playerName, pastWinners = getPastWinners()) {
  const didWin = ({ names }) => names.some((name) => nameKey(name) === nameKey(playerName));
  return pastWinners.flatMap((week) =>
    ['rating', 'points']
      .filter((stat) => didWin(week[stat]))
      .map((stat) => ({ start: week.start, stat, value: week[stat].value })),
  );
}
