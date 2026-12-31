'use strict';

const STATUS_LABEL = {
  live: 'LIVE',
  key_missing: 'KEY MISSING',
  blocked_by_terms: 'BLOCKED BY TERMS',
  needs_contract: 'NEEDS CONTRACT',
  needs_review: 'NEEDS REVIEW',
  unavailable: 'UNAVAILABLE',
};

let state = { data: null, search: '', status: '', category: '' };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(isoPt) {
  return isoPt ? esc(isoPt) : '';
}

async function loadCatalog() {
  const res = await fetch('/api/catalog');
  if (!res.ok) throw new Error('catalog request failed: ' + res.status);
  state.data = await res.json();
  render();
}

function renderStats() {
  const d = state.data;
  const c = d.counts || {};
  const items = [
    ['Total APIs and accounts', d.count, ''],
    ['Live now', c.live || 0, 'live'],
    ['Key missing', c.key_missing || 0, 'key_missing'],
    ['Blocked by terms', c.blocked_by_terms || 0, 'blocked_by_terms'],
    ['Needs contract', c.needs_contract || 0, 'needs_contract'],
    ['Needs review', c.needs_review || 0, 'needs_review'],
  ];
  document.getElementById('stats').innerHTML = items.map(([lbl, num, cls]) =>
    `<div class="stat"><div class="num ${cls ? 'badge ' + cls : ''}" style="background:none;border:0;padding:0;font-size:26px;color:${cls ? 'var(--' + (cls === 'key_missing' ? 'missing' : cls === 'blocked_by_terms' ? 'blocked' : cls === 'needs_contract' ? 'contract' : cls === 'needs_review' ? 'review' : 'live') + ')' : 'var(--text)'}">${num}</div><div class="lbl">${esc(lbl)}</div></div>`
  ).join('');

  const keys = d.missing_keys || [];
  const keyBox = document.getElementById('keys');
  const decisions = [];
  const byStatus = (s) => d.providers.filter((p) => p.status === s);
  for (const p of byStatus('needs_contract')) decisions.push(`${p.name}: contract or written licence decision`);
  for (const p of byStatus('needs_review')) decisions.push(`${p.name}: legal review before use`);
  keyBox.innerHTML =
    keys.map((k) => `<span class="chip">${esc(k)}</span>`).join('') +
    decisions.map((x) => `<span class="chip decision">${esc(x)}</span>`).join('');
  document.getElementById('keys-note').textContent =
    `Key names only, never values. ${keys.length} key name(s) missing; ${decisions.length} contract or review decision(s) open.`;
}

function renderTable() {
  const tbody = document.querySelector('#catalog tbody');
  const q = state.search.trim().toLowerCase();
  const rows = state.data.providers.filter((p) => {
    if (state.status && p.status !== state.status) return false;
    if (state.category && p.category !== state.category) return false;
    if (!q) return true;
    return [p.name, p.category, p.returns, p.id, p.key_env || '', p.resale].join(' ').toLowerCase().includes(q);
  });

  tbody.innerHTML = rows.map((p) => {
    const r = p.last_result;
    const hasKey = p.key_env;
    const keyCell = hasKey
      ? `<span class="mono">${esc(p.key_env)}</span><div class="cell-note">${p.key_held ? 'held' : 'not set'}</div>`
      : (p.status === 'live' ? '<span class="cell-note">no key needed</span>' : '<span class="cell-note">none</span>');
    const resultHtml = r
      ? `<div class="result"><span class="${r.ok ? 'ok' : 'bad'}">${r.ok ? 'OK' : esc(r.code || 'FAIL')}</span> <span class="time">${fmtTime(r.read_time_pt)}</span><div>${esc((r.summary || r.message || '').slice(0, 180))}</div></div>`
      : '';
    return `<tr data-id="${esc(p.id)}">
      <td>
        <div class="pname">${esc(p.name)}</div>
        <div class="pmeta">${esc(p.returns)}</div>
        <div class="pmeta"><a href="${esc(p.homepage)}" target="_blank" rel="noopener">site</a> &middot; <a href="${esc(p.docs)}" target="_blank" rel="noopener">docs</a> &middot; <a href="${esc(p.tos)}" target="_blank" rel="noopener">terms</a> &middot; read ${esc(p.read_time.slice(0, 16).replace('T', ' '))} PT</div>
      </td>
      <td>${esc(p.category)}</td>
      <td><span class="badge ${esc(p.status)}">${esc(STATUS_LABEL[p.status] || p.status)}</span></td>
      <td>${esc(p.cost_per_call)}<div class="cell-note">${esc(p.price)}</div></td>
      <td>${esc(p.rate_limit)}<div class="cell-note"><a href="${esc(p.rate_limit_source)}" target="_blank" rel="noopener">source</a></div></td>
      <td><span class="resale ${esc(p.resale)}">${esc(p.resale)}</span><div class="cell-note">${esc(p.resale_note)}</div></td>
      <td>${keyCell}</td>
      <td><span class="mono">${esc(p.caller)}</span></td>
      <td>
        <button class="test ${p.status === 'live' ? '' : 'soft'}" data-test="${esc(p.id)}">Test</button>
        <div id="res-${esc(p.id)}">${resultHtml}</div>
      </td>
    </tr>`;
  }).join('');

  document.getElementById('foot-note').textContent =
    `Showing ${rows.length} of ${state.data.count} providers. Smoke file: ${state.data.smoke ? `${state.data.smoke.passed}/${state.data.smoke.live_providers} live checks passed at ${state.data.smoke.generated_at_pt}` : 'not run yet'}. Catalog generated ${state.data.generated_at.pt}.`;
}

function renderCategories() {
  const sel = document.getElementById('category-filter');
  const cats = [...new Set(state.data.providers.map((p) => p.category))].sort();
  sel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
}

function render() {
  renderStats();
  renderCategories();
  renderTable();
}

async function runTest(id, btn) {
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Testing...';
  const box = document.getElementById('res-' + id);
  try {
    const res = await fetch('/api/test/' + encodeURIComponent(id), { method: 'POST' });
    const body = await res.json();
    const r = body.result || body;
    const p = state.data.providers.find((x) => x.id === id);
    if (p) p.last_result = r;
    box.innerHTML = `<div class="result"><span class="${r.ok ? 'ok' : 'bad'}">${r.ok ? 'OK' : esc(r.code || 'FAIL')}</span> <span class="time">${fmtTime(r.read_time_pt)}</span><div>${esc(r.summary || r.message || '')}</div>${r.data ? `<pre>${esc(JSON.stringify(r.data, null, 2).slice(0, 900))}</pre>` : ''}</div>`;
  } catch (err) {
    box.innerHTML = `<div class="result"><span class="bad">ERROR</span> ${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-test]');
  if (btn) runTest(btn.getAttribute('data-test'), btn);
});
document.getElementById('search').addEventListener('input', (e) => { state.search = e.target.value; renderTable(); });
document.getElementById('status-filter').addEventListener('change', (e) => { state.status = e.target.value; renderTable(); });
document.getElementById('category-filter').addEventListener('change', (e) => { state.category = e.target.value; renderTable(); });

loadCatalog().catch((err) => {
  document.getElementById('foot-note').textContent = 'Could not load catalog: ' + err.message;
});
