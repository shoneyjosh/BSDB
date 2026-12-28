// Shared page helpers: navigation, messages, events and formatting.

// ---------- Navigation ----------

export const ui = {
  page: 'leaderboard',
  playerName: '', // whose profile is open
  message: '', // shown in a box at the top of the page
};

let drawPage = () => {};

// app.js passes in the function that draws the whole page.
export function setRenderer(render) {
  drawPage = render;
}

export function refresh(message) {
  if (message !== undefined) ui.message = message;
  drawPage();
}

export function showPage(page, { playerName = '', message = '' } = {}) {
  Object.assign(ui, { page, playerName, message });
  drawPage();
  window.scrollTo(0, 0);
}


// ---------- Page elements ----------

export const find = (selector) => document.querySelector(selector);

export function onClick(selector, handler) {
  for (const element of document.querySelectorAll(selector)) {
    element.addEventListener('click', () => handler(element));
  }
}

export function playerLink(name) {
  return `<a class="player-link" href="#" data-player="${escapeHtml(name)}">${escapeHtml(name)}</a>`;
}

let toastTimer;

// type is 'success' or 'error'. Without one, the toast stays until the next toast.
export function showToast(text, type = '') {
  const toast = find('#toast');
  toast.textContent = text;
  toast.className = `toast visible ${type}`;

  clearTimeout(toastTimer);
  if (type) {
    const seconds = type === 'error' ? 9 : 3.5;
    toastTimer = setTimeout(() => toast.classList.remove('visible'), seconds * 1000);
  }
}

export function downloadFile(name, contents, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([contents], { type }));
  link.download = name;
  link.click();
}


// ---------- Formatting ----------

const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Player and map names are typed in by anyone, so always escape them.
export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);
}

export function formatDecimal(number, digits = 2) {
  return Number.isFinite(number) ? number.toFixed(digits) : '–';
}

export function formatPoints(points) {
  return (Math.round(points * 10) / 10).toLocaleString();
}

export function formatPercent(part, total) {
  return total ? `${Math.round((part / total) * 100)}%` : '–';
}

// Sports style: .500 or 1.000
export function formatWinRate(wins, games) {
  if (!games) return '–';
  return (wins / games).toFixed(3).replace(/^0/, '');
}

// 1st, 2nd, 3rd, 11th...
export function formatRank(rank) {
  const lastTwo = rank % 100;
  const isTeen = lastTwo >= 11 && lastTwo <= 13;
  const suffix = (!isTeen && ['', 'st', 'nd', 'rd'][rank % 10]) || 'th';
  return `${rank}<sup>${suffix}</sup>`;
}
