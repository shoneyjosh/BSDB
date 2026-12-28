// Settings you might want to change.

// Your Cloudflare Worker. It saves changes to data.json (see README.md).
export const WORKER_URL = 'https://square-surf-d269.joshshoenfelt.workers.dev/';

// Where the site reads its data from.
export const DATA_FILE = 'data.json';

// The stats entered for each player, in the order they appear on the site.
export const STATS = [
  { key: 'kills', label: 'Kills' },
  { key: 'plants', label: 'Plants' },
  { key: 'defuses', label: 'Defuses' },
];

// Used until someone saves different weights on the Admin page.
export const DEFAULT_WEIGHTS = {
  kills: 1,
  plants: 1.5,
  defuses: 2,
  win: 4,
  minGames: 3, // games needed before a player gets a rating rank
};
