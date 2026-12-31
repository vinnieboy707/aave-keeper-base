// PURPOSE: One small search + sidebar script for every docs page. No dependency.
/* One small search + sidebar script for every docs page. No dependency. */
(function () {
  // eslint-disable-next-line strict -- classic browser asset served without type=module
  'use strict';
  var modal = document.querySelector('[data-search-modal]');
  var input = document.querySelector('[data-search-input]');
  var results = document.querySelector('[data-search-results]');
  var index = null;
  var selected = 0;
  var hits = [];

  function loadIndex() {
    if (index !== null) return Promise.resolve(index);
    return fetch('/assets/search-index.json')
      .then(function (response) {
        if (!response.ok) throw new Error('search index failed');
        return response.json();
      })
      .then(function (data) {
        index = data;
        return index;
      });
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function render() {
    results.innerHTML = '';
    if (hits.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'search-empty';
      empty.textContent = 'No page matches. Try a shorter word.';
      results.appendChild(empty);
      return;
    }
    hits.slice(0, 14).forEach(function (hit, position) {
      var link = document.createElement('a');
      link.className = 'search-hit' + (position === selected ? ' is-selected' : '');
      link.href = hit.u;
      link.innerHTML = '<strong>' + escapeHtml(hit.t) + '</strong><span>' + escapeHtml(hit.p + ' · ' + hit.c) + ' — ' + escapeHtml(hit.d) + '</span>';
      link.addEventListener('click', close);
      results.appendChild(link);
    });
  }

  function search() {
    var query = (input.value || '').trim().toLowerCase();
    var words = query.split(/\s+/).filter(Boolean);
    loadIndex()
      .then(function (data) {
        if (words.length === 0) {
          hits = data.slice(0, 14);
        } else {
          hits = data
            .map(function (item) {
              var haystack = (item.t + ' ' + item.d + ' ' + item.p + ' ' + item.c).toLowerCase();
              var score = 0;
              words.forEach(function (word) {
                if (item.t.toLowerCase().indexOf(word) !== -1) score += 4;
                if (haystack.indexOf(word) !== -1) score += 1;
              });
              return { item: item, score: score };
            })
            .filter(function (row) {
              return row.score > 0;
            })
            .sort(function (a, b) {
              return b.score - a.score || a.item.t.localeCompare(b.item.t);
            })
            .map(function (row) {
              return row.item;
            });
        }
        selected = 0;
        render();
      })
      .catch(function () {
        results.innerHTML = '<p class="search-empty">Search index could not be read.</p>';
      });
  }

  function open() {
    if (!modal) return;
    modal.hidden = false;
    input.value = '';
    input.focus();
    search();
  }

  function close() {
    if (!modal) return;
    modal.hidden = true;
  }

  document.addEventListener('keydown', function (event) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (modal && !modal.hidden) close();
      else open();
      return;
    }
    if (modal && !modal.hidden) {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        selected = Math.min(selected + 1, Math.min(hits.length, 14) - 1);
        render();
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        selected = Math.max(selected - 1, 0);
        render();
      }
      if (event.key === 'Enter' && hits[selected]) {
        event.preventDefault();
        window.location.href = hits[selected].u;
      }
    }
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-search-open]'), function (button) {
    button.addEventListener('click', open);
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-search-close]'), function (button) {
    button.addEventListener('click', close);
  });
  if (modal) {
    modal.addEventListener('click', function (event) {
      if (event.target === modal) close();
    });
  }
  if (input) input.addEventListener('input', search);

  var menu = document.querySelector('[data-menu-toggle]');
  if (menu) {
    var overlay = document.createElement('div');
    overlay.className = 'sidebar-overlay';
    document.body.appendChild(overlay);
    menu.addEventListener('click', function () {
      document.body.classList.toggle('menu-open');
    });
    overlay.addEventListener('click', function () {
      document.body.classList.remove('menu-open');
    });
  }
})();
