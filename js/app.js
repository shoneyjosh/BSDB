// Starts the site and draws the current page.

import { adminPage } from './admin.js';
import { leaderboardPage } from './leaderboard.js';
import { matchFormPage } from './match-form.js';
import { mapsPage, matchesPage, playerPage } from './pages.js';
import { loadData } from './store.js';
import { escapeHtml, find, onClick, refresh, setRenderer, showPage, ui } from './ui.js';

const PAGES = {
  leaderboard: leaderboardPage,
  player: playerPage,
  'match-form': matchFormPage,
  maps: mapsPage,
  matches: matchesPage,
  admin: adminPage,
};

const TABS = [
  ['leaderboard', 'Leaderboard'],
  ['match-form', 'Add Match'],
  ['maps', 'Maps'],
  ['matches', 'Matches'],
  ['admin', 'Admin'],
];

function render() {
  const page = PAGES[ui.page];
  find('#nav').innerHTML = renderTabs();
  find('#page-header').innerHTML = renderPageHeader(page);
  find('#main').innerHTML = renderMessage() + page.render();

  onClick('[data-tab]', (tab) => showPage(tab.dataset.tab));
  page.addEvents?.();
}

function renderTabs() {
  // Player profiles don't have a tab, so they count as part of the leaderboard.
  const activeTab = ui.page === 'player' ? 'leaderboard' : ui.page;
  return TABS.map(([page, label]) => {
    const className = page === activeTab ? 'active' : '';
    return `<button class="${className}" data-tab="${page}">${label}</button>`;
  }).join('');
}

function renderPageHeader(page) {
  const addMatchButton = `
    <button class="add-match-button" data-tab="match-form">
      Add Match
      <small>Enter a scoreboard</small>
    </button>`;
  return `
    <div>
      <div class="eyebrow"><b>Ladder</b><i>•</i>MW4 Search &amp; Destroy</div>
      <h1>${escapeHtml(page.title())}</h1>
    </div>
    ${ui.page === 'match-form' ? '' : addMatchButton}`;
}

function renderMessage() {
  return ui.message ? `<div class="message">${escapeHtml(ui.message)}</div>` : '';
}

// Player links appear on most pages, so one listener handles all of them.
document.addEventListener('click', (event) => {
  const link = event.target.closest('[data-player]');
  if (!link) return;
  event.preventDefault();
  showPage('player', { playerName: link.dataset.player });
});

async function start() {
  setRenderer(render);
  try {
    await loadData();
    refresh();
  } catch (error) {
    find('#main').innerHTML = `
      <div class="message">Could not load the stats (${escapeHtml(error.message)}). Try refreshing the page.</div>`;
  }
}

start();
