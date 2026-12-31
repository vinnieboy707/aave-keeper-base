#!/usr/bin/env node
// PURPOSE: Operator script that runs docs site build for aave-keeper-base.
/**
 * One static docs site for aave-keeper-base, Chronos-Console and Honeycomb.
 *
 *   node scripts/docs-site-build.mjs          build docs-site/dist
 *   npm run docs:site                         the same command
 *
 * One template, one build, one sidebar. The product switcher sits at the top
 * of the left sidebar. All pages come from docs-site/content.mjs; the build
 * writes plain HTML, one CSS file, one JS file and one search index. No
 * network, no dependency, no secret.
 *
 * Facts come from the source files named on each page. Read time is
 * America/Los_Angeles (PST on 2026-12-25). The site sends and signs nothing.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { site } from '../docs-site/content.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DIST = join(ROOT, 'docs-site', 'dist');
const ASSETS = join(ROOT, 'docs-site', 'assets');
const READ_AT = site.readAt;
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const chronosCommands = JSON.parse(readFileSync(join(ROOT, 'docs-site/content/chronos-commands.json'), 'utf8'));
const honeycombCommands = JSON.parse(readFileSync(join(ROOT, 'docs-site/content/honeycomb-commands.json'), 'utf8'));

export const escapeHtml = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function inline(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, href) => {
    if (href.startsWith('/') || href.startsWith('https://')) {
      const external = href.startsWith('https://') ? ' rel="noopener"' : '';
      return `<a href="${href}"${external}>${label}</a>`;
    }
    return match;
  });
  return out;
}

/** Markdown subset: headings, paragraphs, lists, tables, fenced code. */
export function renderMarkdown(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let i = 0;
  const isBlockStart = (line) =>
    /^#{2,4}\s/.test(line) || /^```/.test(line) || /^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line) || /^\|/.test(line);

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const fence = /^```(\w*)\s*$/.exec(line);
    if (fence !== null) {
      const lang = fence[1] || 'text';
      const body = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        body.push(lines[i]);
        i += 1;
      }
      i += 1;
      html.push(`<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(body.join('\n'))}</code></pre>`);
      continue;
    }
    const heading = /^(#{2,4})\s+(.*)$/.exec(line);
    if (heading !== null) {
      const level = heading[1].length;
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) {
        rows.push(lines[i]);
        i += 1;
      }
      const cellsOf = (row) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());
      const header = cellsOf(rows[0] ?? '');
      const bodyRows = rows.slice(2);
      const parts = ['<div class="table-wrap"><table><thead><tr>'];
      for (const cell of header) parts.push(`<th>${inline(cell)}</th>`);
      parts.push('</tr></thead><tbody>');
      for (const row of bodyRows) {
        parts.push('<tr>');
        for (const cell of cellsOf(row)) parts.push(`<td>${inline(cell)}</td>`);
        parts.push('</tr>');
      }
      parts.push('</tbody></table></div>');
      html.push(parts.join(''));
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      html.push('<ul>');
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        html.push(`<li>${inline(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`);
        i += 1;
      }
      html.push('</ul>');
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      html.push('<ol>');
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        html.push(`<li>${inline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i += 1;
      }
      html.push('</ol>');
      continue;
    }
    const paragraph = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() !== '' && !isBlockStart(lines[i])) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    html.push(`<p>${inline(paragraph.join(' '))}</p>`);
  }
  return html.join('\n');
}

const clip = (value, limit) => (value.length <= limit ? value : `${value.slice(0, limit - 1)}…`);

export function keeperCommandRows() {
  const scripts = pkg.scripts ?? {};
  const verify = String(scripts.verify ?? '');
  return Object.entries(scripts)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, value]) => ({
      command: `npm run ${name}`,
      description: clip(value, 150),
      phase: name === 'verify' ? 'the one gate' : verify.includes(`npm run ${name}`) ? 'runs in verify' : 'manual',
    }));
}

function commandsHtml(page) {
  if (page.auto === 'keeper-commands') {
    const rows = keeperCommandRows();
    const body = rows
      .map(
        (row) =>
          `<tr id="cmd-${escapeHtml(row.command.replace(/^npm run /, ''))}"><td><code>${escapeHtml(row.command)}</code></td><td><code>${escapeHtml(row.description)}</code></td><td>${escapeHtml(row.phase)}</td></tr>`,
      )
      .join('\n');
    return `<p class="source-line">Source: package.json at commit 5a768a9, read ${READ_AT} (America/Los_Angeles). ${rows.length} scripts.</p>
<div class="table-wrap"><table><thead><tr><th>Command</th><th>Runs</th><th>Where it runs</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }
  if (page.auto === 'chronos-commands') {
    const body = chronosCommands.rows
      .map(
        (row, index) =>
          `<tr id="cmd-${index + 1}"><td><code>${escapeHtml(row.command)}</code></td><td>${escapeHtml(row.description)}</td></tr>`,
      )
      .join('\n');
    return `<p class="source-line">Source: ${escapeHtml(chronosCommands.source)}, docs COMMANDS.md read ${READ_AT} (America/Los_Angeles). ${chronosCommands.rows.length} commands.</p>
<div class="table-wrap"><table><thead><tr><th>Command</th><th>What it does</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }
  if (page.auto === 'honeycomb-commands') {
    const body = honeycombCommands.rows
      .map(
        (row, index) =>
          `<tr id="cmd-${index + 1}"><td><code>${escapeHtml(row.command)}</code></td><td>${escapeHtml(row.description)}</td><td>${escapeHtml(row.repo ?? '')}</td></tr>`,
      )
      .join('\n');
    return `<p class="source-line">Source: ${escapeHtml(honeycombCommands.source)}, read ${READ_AT} (America/Los_Angeles). ${honeycombCommands.rows.length} commands.</p>
<div class="table-wrap"><table><thead><tr><th>Command</th><th>What it does</th><th>Source repo</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }
  return '';
}

function pageUrl(productId, slug) {
  return `/${productId}/${slug}/`;
}
function categoryUrl(productId, slug) {
  return `/${productId}/${slug}/`;
}

function sidebarHtml(product, currentPath) {
  const switcher = site.products
    .map((p) => {
      const active = p.id === product.id ? ' is-active' : '';
      return `<a class="product-tab${active}" href="${pageUrl(p.id, p.home)}"${active ? ' aria-current="page"' : ''}><span class="product-name">${escapeHtml(p.name)}</span><span class="product-tag">${escapeHtml(p.short)}</span></a>`;
    })
    .join('\n');
  const groups = product.categories
    .map((category) => {
      const catActive = currentPath === categoryUrl(product.id, category.slug) ? ' is-active' : '';
      const links = category.pages
        .map((page) => {
          const url = pageUrl(product.id, page.slug);
          const active = currentPath === url ? ' is-active' : '';
          return `<li><a class="page-link${active}" href="${url}"${active ? ' aria-current="page"' : ''}>${escapeHtml(page.title)}</a></li>`;
        })
        .join('\n');
      return `<section class="sidebar-group"><a class="group-title${catActive}" href="${categoryUrl(product.id, category.slug)}">${escapeHtml(category.title)}</a><ul>${links}</ul></section>`;
    })
    .join('\n');
  return `<aside class="sidebar" data-sidebar>
  <a class="brand" href="/">Chenzo Docs</a>
  <div class="product-switcher" data-product-switcher aria-label="Products">${switcher}</div>
  <button class="search-open" type="button" data-search-open aria-label="Search docs"><span>Search docs</span><kbd>⌘ K</kbd></button>
  <nav class="sidebar-nav" aria-label="Documentation">
    <a class="home-link${currentPath === pageUrl(product.id, product.home) ? ' is-active' : ''}" href="${pageUrl(product.id, product.home)}">Overview</a>
    ${groups}
  </nav>
  <p class="sidebar-foot">Plain words. Sourced reads. Nothing sent.</p>
</aside>`;
}

function searchModalHtml() {
  return `<div class="search-modal" data-search-modal hidden>
  <div class="search-panel" role="dialog" aria-modal="true" aria-label="Search docs">
    <div class="search-head"><input type="search" id="site-search-input" data-search-input placeholder="Search pages, commands and facts…" autocomplete="off" /><button type="button" class="search-close" data-search-close aria-label="Close search">Esc</button></div>
    <div class="search-results" data-search-results></div>
  </div>
</div>`;
}

function shell({ product, title, description, body, currentPath: _currentPath, sidebar }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · ${escapeHtml(product.name)} docs</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="stylesheet" href="/assets/site.css">
</head>
<body data-product="${product.id}">
<header class="topbar"><button class="menu-toggle" type="button" data-menu-toggle aria-label="Menu">☰</button><a class="topbar-brand" href="/">Chenzo Docs</a><button class="topbar-search" type="button" data-search-open aria-label="Search docs">Search <kbd>⌘ K</kbd></button></header>
${sidebar}
<main class="main">
${body}
<footer class="site-footer">
  <p>Source files read ${escapeHtml(READ_AT)} (America/Los_Angeles). These docs describe the repositories; this site sends, signs and deploys nothing.</p>
  <p><a href="/">All products</a>${product.home ? ` · <a href="${pageUrl(product.id, product.home)}">${escapeHtml(product.name)} overview</a>` : ''}</p>
</footer>
</main>
${searchModalHtml()}
<script src="/assets/site.js" defer></script>
</body>
</html>
`;
}

function cardsHtml(items) {
  return `<div class="cards">${items
    .map(
      (item) =>
        `<a class="card" href="${item.url}"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p></a>`,
    )
    .join('\n')}</div>`;
}

function renderPage(product, category, page, prev, next, searchIndex) {
  const url = pageUrl(product.id, page.slug);
  const sidebar = sidebarHtml(product, url);
  const crumbs = `<nav class="breadcrumb" data-breadcrumb aria-label="Breadcrumb"><a href="/">Docs</a><span>/</span><a href="${pageUrl(product.id, product.home)}">${escapeHtml(product.name)}</a><span>/</span><a href="${categoryUrl(product.id, category.slug)}">${escapeHtml(category.title)}</a><span>/</span><span aria-current="page">${escapeHtml(page.title)}</span></nav>`;
  const body = [];
  body.push(crumbs);
  body.push(`<article class="doc"><p class="eyebrow">${escapeHtml(product.name)} · ${escapeHtml(category.title)}</p><h1>${escapeHtml(page.title)}</h1>`);
  body.push(`<p class="lede">${inline(page.description)}</p>`);
  const pageBody = page.file ? readFileSync(join(ROOT, 'docs-site', page.file), 'utf8') : (page.body ?? '');
  const markdown = renderMarkdown(pageBody);
  const auto = commandsHtml(page);
  if (page.kind === 'landing') {
    body.push(markdown);
    const items = product.categories.map((cat) => ({
      url: categoryUrl(product.id, cat.slug),
      title: cat.title,
      description: cat.description,
    }));
    body.push(`<section><h2>Explore</h2>${cardsHtml(items)}</section>`);
  } else {
    body.push(markdown);
    if (auto !== '') body.push(`<section class="commands">${auto}</section>`);
  }
  if (Array.isArray(page.sources) && page.sources.length > 0) {
    body.push(
      `<section class="page-sources"><h2>Sources and read time</h2><ul>${page.sources
        .map((source) => `<li>${inline(source)}</li>`)
        .join('')}</ul><p class="source-line">Read time: ${escapeHtml(page.readAt ?? READ_AT)} (America/Los_Angeles).</p></section>`,
    );
  }
  const nav = [];
  if (prev !== null) nav.push(`<a class="prevnext prev" href="${pageUrl(product.id, prev.slug)}"><span>Previous</span><strong>${escapeHtml(prev.title)}</strong></a>`);
  if (next !== null) nav.push(`<a class="prevnext next" href="${pageUrl(product.id, next.slug)}"><span>Next</span><strong>${escapeHtml(next.title)}</strong></a>`);
  body.push(`</article><nav class="page-nav" aria-label="Previous and next">${nav.join('')}</nav>`);
  const html = shell({
    product,
    title: page.title,
    description: page.description,
    body: body.join('\n'),
    currentPath: url,
    sidebar,
  });
  searchIndex.push({ p: product.name, pi: product.id, t: page.title, d: page.description, u: url, c: category.title });
  return { url, html };
}

function renderCategory(product, category, searchIndex) {
  const url = categoryUrl(product.id, category.slug);
  const sidebar = sidebarHtml(product, url);
  const first = category.pages[0];
  const crumbs = `<nav class="breadcrumb" data-breadcrumb aria-label="Breadcrumb"><a href="/">Docs</a><span>/</span><a href="${pageUrl(product.id, product.home)}">${escapeHtml(product.name)}</a><span>/</span><span aria-current="page">${escapeHtml(category.title)}</span></nav>`;
  const items = category.pages.map((page) => ({
    url: pageUrl(product.id, page.slug),
    title: page.title,
    description: page.description,
  }));
  const body = [
    crumbs,
    `<article class="doc"><p class="eyebrow">${escapeHtml(product.name)}</p><h1>${escapeHtml(category.title)}</h1>`,
    `<p class="lede">${inline(category.description)}</p>`,
    renderMarkdown(category.intro ?? ''),
    `<section><h2>Pages in this section</h2>${cardsHtml(items)}</section>`,
    `<section class="page-sources"><h2>Sources and read time</h2><ul><li><code>${escapeHtml(product.source)}</code> read ${escapeHtml(READ_AT)}</li></ul><p class="source-line">Read time: ${escapeHtml(READ_AT)} (America/Los_Angeles).</p></section>`,
    `</article>`,
    `<nav class="page-nav" aria-label="Previous and next">${first ? `<a class="prevnext next" href="${pageUrl(product.id, first.slug)}"><span>Start with</span><strong>${escapeHtml(first.title)}</strong></a>` : ''}</nav>`,
  ];
  const html = shell({
    product,
    title: category.title,
    description: category.description,
    body: body.join('\n'),
    currentPath: url,
    sidebar,
  });
  searchIndex.push({ p: product.name, pi: product.id, t: category.title, d: category.description, u: url, c: 'Section' });
  return { url, html };
}

function renderHome(searchIndex) {
  const product = { id: 'home', name: 'Chenzo Docs' };
  const cards = cardsHtml(
    site.products.map((p) => ({
      url: pageUrl(p.id, p.home),
      title: p.name,
      description: p.tagline,
    })),
  );
  const sidebar = `<aside class="sidebar" data-sidebar>
  <a class="brand" href="/">Chenzo Docs</a>
  <div class="product-switcher" data-product-switcher aria-label="Products">${site.products
    .map(
      (p) =>
        `<a class="product-tab" href="${pageUrl(p.id, p.home)}"><span class="product-name">${escapeHtml(p.name)}</span><span class="product-tag">${escapeHtml(p.short)}</span></a>`,
    )
    .join('\n')}</div>
  <button class="search-open" type="button" data-search-open aria-label="Search docs"><span>Search docs</span><kbd>⌘ K</kbd></button>
  <nav class="sidebar-nav" aria-label="Products">${site.products
    .map((p) => `<section class="sidebar-group"><a class="group-title" href="${pageUrl(p.id, p.home)}">${escapeHtml(p.name)}</a><p class="sidebar-note">${escapeHtml(p.tagline)}</p></section>`)
    .join('\n')}</nav>
</aside>`;
  const body = `<nav class="breadcrumb" data-breadcrumb aria-label="Breadcrumb"><a href="/">Docs</a><span>/</span><span aria-current="page">Home</span></nav><article class="doc home-doc"><p class="eyebrow">Documentation</p><h1>Three products. One place to learn them.</h1><p class="lede">Plain-language guides for aave-keeper-base, Chronos-Console and Honeycomb. Every page says what the code does and names the file it came from.</p>${cards}<section><h2>How to read these docs</h2><ul><li>Pick a product at the top of the left sidebar. The sidebar stays in the same place on every page.</li><li>Start with the product Overview, then use the section pages to find a feature.</li><li>Press <code>⌘ K</code> or <code>Ctrl K</code> to search every page.</li><li>Every page has a breadcrumb, previous and next links, and a source list with the California read time.</li></ul></section><section><h2>What is not claimed</h2><p>These docs were written from repository files read ${escapeHtml(READ_AT)} (America/Los_Angeles). A value marked unproven, blocked or not checked stays marked that way. No page hides a failed read as zero.</p></section></article>`;
  const html = shell({
    product,
    title: 'Documentation home',
    description: 'One docs site for aave-keeper-base, Chronos-Console and Honeycomb.',
    body,
    currentPath: '/',
    sidebar,
  });
  searchIndex.push({ p: 'Chenzo Docs', pi: 'home', t: 'Documentation home', d: 'Start here for all three products.', u: '/', c: 'Home' });
  return html;
}

export function build({ outDir = DIST, quiet = false } = {}) {
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(ASSETS, join(outDir, 'assets'), { recursive: true });
  const searchIndex = [];
  const pages = [];
  const landings = [];
  writeFileSync(join(outDir, 'index.html'), renderHome(searchIndex));

  for (const product of site.products) {
    const ordered = [];
    for (const category of product.categories) {
      const landing = renderCategory(product, category, searchIndex);
      const file = join(outDir, landing.url.replace(/^\//, ''), 'index.html');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, landing.html);
      landings.push(landing.url);
      for (const page of category.pages) ordered.push({ category, page });
    }
    ordered.forEach(({ category, page }, index) => {
      const prev = index > 0 ? ordered[index - 1].page : null;
      const next = index < ordered.length - 1 ? ordered[index + 1].page : null;
      const result = renderPage(product, category, page, prev, next, searchIndex);
      const file = join(outDir, result.url.replace(/^\//, ''), 'index.html');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, result.html);
      pages.push(result.url);
    });
  }
  writeFileSync(join(outDir, 'assets', 'search-index.json'), JSON.stringify(searchIndex, null, 2));
  if (!quiet) {
    console.log(`docs site built: ${site.products.length} products, ${pages.length} pages, ${landings.length} section landings, 1 page template, dist ${outDir}`);
  }
  return { pages: pages.length, landings: landings.length, search: searchIndex.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  build();
}
