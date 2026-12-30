// Settings you might want to change.

// Your Cloudflare Worker. It saves changes to data.json (see README.md).
export const WORKER_URL = 'https://square-surf-d269.joshshoenfelt.workers.dev/';

// Where the site reads its data from.
export const DATA_FILE = 'data.json';
export const PHOTOS_FILE = 'photos.json';

// The weekly leaderboard resets on Sunday at 12:00 am in this time zone.
export const TIME_ZONE = 'America/New_York';

// The stats entered for each player, in the order they appear on the site.
export const STATS = [
  { key: 'kills', label: 'Kills' },
  { key: 'plants', label: 'Plants' },
  { key: 'defuses', label: 'Defuses' },
];

// Awards someone can pick after a match. One player each.
export const AWARDS = [
  { key: 'clutch', label: 'Clutch', icon: '🎯' },
  { key: 'teamPlayer', label: 'Team Player', icon: '🤝' },
];

// Used until someone saves different weights on the Admin page.
export const DEFAULT_WEIGHTS = {
  kills: 1,
  plants: 1.5,
  defuses: 2,
  win: 4,
  award: 2, // points per award, if awards count
  countAwards: 0, // 1 makes awards add to points and ratings
  minGames: 3, // games needed before a player gets a rating rank
};
