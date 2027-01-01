'use strict';

const STATUS_LABEL = {
  open: 'OPEN',
  varies: 'VARIES',
  closed: 'CLOSED',
  ended: 'ENDED',
};

let helpData = null;
const state = { search: '', category: '', status: '' };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function matchesStatus(p) {
  if (!state.status) return true;
  if (state.status === 'closed') return p.status === 'closed' || p.status === 'ended';
  return p.status === state.status;
}

function card(p) {
  const tags = (p.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  const phone = p.phone
    ? `<a class="phone" href="tel:${esc(String(p.phone).replace(/[^\d+]/g, ''))}">Call ${esc(p.phone)}</a>`
    : '';
  return `<article class="program ${esc(p.status)}">
    <div class="program-top">
      <span class="status ${esc(p.status)}">${esc(STATUS_LABEL[p.status] || p.status)}</span>
      ${phone}
    </div>
    <h3>${esc(p.name)}</h3>
    <p class="summary">${esc(p.summary)}</p>
    <p class="line"><strong>Who qualifies:</strong> ${esc(p.who)}</p>
    <p class="line"><strong>How to apply:</strong> ${esc(p.apply)}</p>
    <p class="note">${esc(p.status_note)}</p>
    ${tags ? `<div class="tags">${tags}</div>` : ''}
    <div class="program-foot">
      <a class="official" href="${esc(p.url)}" target="_blank" rel="noopener">Official page &rarr;</a>
      <span class="muted">Checked ${esc(String(p.read_time || '').slice(0, 10))}</span>
    </div>
  </article>`;
}

function renderStats() {
  const programs = helpData.programs || [];
  const counts = {
    open: programs.filter((p) => p.status === 'open').length,
    varies: programs.filter((p) => p.status === 'varies').length,
    closed: programs.filter((p) => p.status === 'closed' || p.status === 'ended').length,
  };
  const items = [
    ['Programs listed', programs.length, ''],
    ['Open now', counts.open, 'open'],
    ['Varies by place or funds', counts.varies, 'varies'],
    ['Closed or ended', counts.closed, 'ended'],
  ];
  document.getElementById('help-stats').innerHTML = items.map(([label, num, cls]) =>
    `<div class="stat"><div class="num ${cls}">${num}</div><div class="lbl">${esc(label)}</div></div>`
  ).join('');
}

function render() {
  const q = state.search.trim().toLowerCase();
  const programs = helpData.programs || [];
  const rows = programs.filter((p) => {
    if (state.category && p.category !== state.category) return false;
    if (!matchesStatus(p)) return false;
    if (!q) return true;
    return [p.name, p.category, p.summary, p.who, p.apply, p.status_note, ...(p.tags || [])].join(' ').toLowerCase().includes(q);
  });

  const groups = [];
  for (const cat of helpData.categories || []) {
    const inCategory = rows.filter((p) => p.category === cat.name);
    if (!inCategory.length) continue;
    groups.push(`<section class="cat-block">
      <div class="cat-head">
        <div>
          <h2>${esc(cat.name)}</h2>
          <p class="muted">${esc(cat.blurb)}</p>
        </div>
        <span class="cat-count">${inCategory.length} program${inCategory.length === 1 ? '' : 's'}</span>
      </div>
      <div class="cards">${inCategory.map(card).join('')}</div>
    </section>`);
  }

  document.getElementById('help-groups').innerHTML = groups.length
    ? groups.join('')
    : '<div class="empty">No programs match those filters. Try a different word, category, or status.</div>';
  document.getElementById('help-note').textContent =
    `Showing ${rows.length} of ${programs.length} programs. Last checked ${helpData.generated_at_pt}.`;
}

function populateCategories() {
  const sel = document.getElementById('help-category');
  sel.innerHTML = '<option value="">All categories</option>' +
    (helpData.categories || []).map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
}

async function loadHelp() {
  const res = await fetch('/api/help');
  if (!res.ok) throw new Error('help request failed: ' + res.status);
  helpData = await res.json();
  populateCategories();
  renderStats();
  document.getElementById('help-disclaimer').textContent =
    `${helpData.disclaimer} Last checked ${helpData.generated_at_pt}.`;
  document.getElementById('help-foot').textContent =
    `${helpData.programs.length} programs in ${helpData.categories.length} categories. Official sources only. Last checked ${helpData.generated_at_pt}.`;
  render();
}

document.getElementById('help-search').addEventListener('input', (e) => { state.search = e.target.value; render(); });
document.getElementById('help-category').addEventListener('change', (e) => { state.category = e.target.value; render(); });
document.getElementById('help-status').addEventListener('change', (e) => { state.status = e.target.value; render(); });

loadHelp().catch((err) => {
  document.getElementById('help-note').textContent = 'Could not load the help directory: ' + err.message;
  document.getElementById('help-groups').innerHTML = '<div class="empty">The help directory could not load. Run <code>node scripts/build-help.js</code> and reload.</div>';
});
