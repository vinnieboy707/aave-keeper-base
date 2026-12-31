#!/usr/bin/env node
// PURPOSE: Operator script that runs docs site check for aave-keeper-base.
/**
 * Check the one docs site. Builds it first, then proves structure and truth
 * links:
 *
 *   node scripts/docs-site-check.mjs
 *   npm run check:site
 *
 * Rules, all hard failures:
 *   1. three products (aave-keeper-base, Chronos-Console, Honeycomb);
 *   2. every page has a title, one-line description, a body file, at least one
 *      Source line, and a source list carrying a California read time (PST);
 *   3. one page template: sidebar, product switcher, search button, breadcrumb,
 *      footer, H1 and previous/next on every page;
 *   4. landing pages carry cards of sub-pages with one-line descriptions;
 *   5. every internal link and asset resolves to a built file;
 *   6. no http:// link, no private host, secret-like URL or placeholder text;
 *   7. every package.json script is listed on the keeper commands page; every
 *      saved Chronos and Honeycomb command row is listed on its commands page;
 *   8. the search index covers every page and section landing;
 *   9. previous/next is a single chain per product with valid links.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { site } from '../docs-site/content.mjs';
import { build, escapeHtml, keeperCommandRows } from './docs-site-build.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const DIST = join(ROOT, 'docs-site', 'dist');
const READ_AT = site.readAt;
const failures = [];
const fail = (message) => failures.push(message);
const pageUrl = (productId, slug) => `/${productId}/${slug}/`;
const categoryUrl = (productId, slug) => `/${productId}/${slug}/`;

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function resolveHref(href) {
  const clean = href.split('#')[0].split('?')[0];
  if (clean === '') return null;
  let target = join(DIST, clean.replace(/^\//, ''));
  if (clean.endsWith('/')) target = join(target, 'index.html');
  if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
  return target;
}

// ---- 1. content model ---------------------------------------------------------
const requiredProducts = ['keeper', 'chronos', 'honeycomb'];
const productIds = site.products.map((p) => p.id);
for (const id of requiredProducts) {
  if (!productIds.includes(id)) fail(`product "${id}" is missing from the site`);
}
if (site.products.length !== 3) fail(`expected 3 products, found ${site.products.length}`);
for (const product of site.products) {
  const slugs = new Set();
  if (!product.name || !product.tagline || !product.short) fail(`product ${product.id} needs name, short and tagline`);
  if (product.categories.length === 0) fail(`product ${product.id} has no categories`);
  const allPages = [];
  for (const category of product.categories) {
    if (slugs.has(category.slug)) fail(`product ${product.id}: duplicate slug "${category.slug}"`);
    slugs.add(category.slug);
    if (!category.title || !category.description) fail(`product ${product.id}: category ${category.slug} needs a title and description`);
    if (category.pages.length === 0) fail(`product ${product.id}: category ${category.slug} has no pages`);
    for (const page of category.pages) {
      if (slugs.has(page.slug)) fail(`product ${product.id}: duplicate slug "${page.slug}"`);
      slugs.add(page.slug);
      allPages.push(page);
      if (!page.title) fail(`product ${product.id}/${page.slug}: title missing`);
      if (!page.description) fail(`product ${product.id}/${page.slug}: description missing`);
      if (!page.file) fail(`product ${product.id}/${page.slug}: body file missing`);
      const file = join(ROOT, 'docs-site', page.file ?? '');
      if (!existsSync(file)) {
        fail(`product ${product.id}/${page.slug}: body file ${page.file} does not exist`);
        continue;
      }
      const body = readFileSync(file, 'utf8');
      if (body.trim().length < 150) fail(`product ${product.id}/${page.slug}: body is too short (${body.trim().length} chars)`);
      if (!/Source:/i.test(body)) fail(`product ${product.id}/${page.slug}: body has no "Source:" line`);
      if (!/PST/.test(body)) fail(`product ${product.id}/${page.slug}: body has no California read time (PST)`);
      if (!Array.isArray(page.sources) || page.sources.length === 0) fail(`product ${product.id}/${page.slug}: sources list missing`);
      else {
        for (const source of page.sources) {
          if (!/PST/.test(source) || !/read \d{4}-\d{2}-\d{2}/.test(source)) {
            fail(`product ${product.id}/${page.slug}: source lacks file and read time: ${source}`);
          }
        }
      }
    }
  }
  if (!allPages.some((p) => p.slug === product.home)) fail(`product ${product.id}: home slug "${product.home}" is not a page`);
}

// ---- 2. build ------------------------------------------------------------------
const built = build({ quiet: true });
const builtFiles = walk(DIST).map((file) => '/' + relative(DIST, file).replace(/\\/g, '/'));
const htmlFiles = builtFiles.filter((file) => file.endsWith('.html'));
let checkedLinks = 0;
let checkedSources = 0;

for (const file of htmlFiles) {
  const html = readFileSync(join(DIST, file), 'utf8');
  if (!html.startsWith('<!doctype html>')) fail(`${file}: no doctype`);
  if (!/<title>[^<]+<\/title>/.test(html)) fail(`${file}: no title`);
  if (!/<meta name="description" content="[^"]+">/.test(html)) fail(`${file}: no meta description`);
  if (!html.includes('data-product-switcher')) fail(`${file}: no product switcher`);
  if (!html.includes('data-search-open')) fail(`${file}: no search button`);
  if (!html.includes('data-search-modal')) fail(`${file}: no search modal`);
  if (!html.includes('class="sidebar"') && !html.includes('class="sidebar"')) fail(`${file}: no sidebar`);
  if (!html.includes('data-breadcrumb')) fail(`${file}: no breadcrumb`);
  if (!html.includes('<h1>')) fail(`${file}: no H1`);
  if (!html.includes('site-footer')) fail(`${file}: no footer`);
  if (!html.includes(READ_AT)) fail(`${file}: no read time in footer`);
  if (file !== '/index.html') {
    if (!html.includes('page-sources')) fail(`${file}: no sources section`);
    if (!html.includes('Read time:')) fail(`${file}: no source read time`);
    checkedSources += 1;
  }
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1];
    if (href.startsWith('https://')) continue;
    if (href.startsWith('#')) continue;
    if (!href.startsWith('/')) {
      fail(`${file}: link "${href}" is not a site-absolute or https link`);
      continue;
    }
    checkedLinks += 1;
    const target = resolveHref(href);
    if (target === null || !existsSync(target)) fail(`${file}: broken internal link "${href}"`);
  }
  for (const match of html.matchAll(/src="([^"]+)"/g)) {
    const src = match[1];
    if (src.startsWith('/')) {
      checkedLinks += 1;
      const target = join(DIST, src.replace(/^\//, ''));
      if (!existsSync(target)) fail(`${file}: broken asset "${src}"`);
    }
  }
  const banned = [
    [/http:\/\//i, 'insecure http link'],
    [/workers\.dev/i, 'private worker hostname'],
    [/\bvdizzle\b/i, 'private device name'],
    [/\bH8S8\b|EJCZ/i, 'private device name'],
    [/gcloud-sovereign/i, 'private shell identity'],
    [/supabase\.co/i, 'private Supabase host'],
    [/\.internal\b/i, 'private internal host'],
    [/TO[D]O|TB[D]|lorem ipsum/i, 'placeholder text'],
  ];
  for (const [pattern, label] of banned) {
    if (pattern.test(html)) fail(`${file}: ${label}`);
  }
}

// ---- 3. page template, cards and prev/next -------------------------------------
for (const product of site.products) {
  const ordered = [];
  for (const category of product.categories) {
    const catFile = join(DIST, categoryUrl(product.id, category.slug).replace(/^\//, ''), 'index.html');
    if (!existsSync(catFile)) {
      fail(`${product.id}/${category.slug}: section landing missing`);
      continue;
    }
    const catHtml = readFileSync(catFile, 'utf8');
    if (!catHtml.includes('class="cards"')) fail(`${product.id}/${category.slug}: section landing has no cards`);
    if (!catHtml.includes('class="lede"')) fail(`${product.id}/${category.slug}: section landing has no one-line intro`);
    for (const page of category.pages) {
      ordered.push({ category, page });
      const file = join(DIST, pageUrl(product.id, page.slug).replace(/^\//, ''), 'index.html');
      if (!existsSync(file)) {
        fail(`${product.id}/${page.slug}: page missing`);
        continue;
      }
      const html = readFileSync(file, 'utf8');
      const cards = (html.match(/class="card"/g) ?? []).length;
      if (page.kind === 'landing' && cards < product.categories.length) {
        fail(`${product.id}/${page.slug}: landing page needs a card for each section (${cards} of ${product.categories.length})`);
      }
      if (page.auto === 'keeper-commands' || page.auto === 'chronos-commands' || page.auto === 'honeycomb-commands') {
        if (!html.includes('<table>')) fail(`${product.id}/${page.slug}: commands page has no command table`);
      }
    }
  }
  ordered.forEach(({ page }, index) => {
    const html = readFileSync(join(DIST, pageUrl(product.id, page.slug).replace(/^\//, ''), 'index.html'), 'utf8');
    const hasPrev = html.includes('class="prevnext prev"');
    const hasNext = html.includes('class="prevnext next"');
    if (index === 0 && hasPrev) fail(`${product.id}/${page.slug}: first page must not have a previous link`);
    if (index > 0 && !hasPrev) fail(`${product.id}/${page.slug}: page has no previous link`);
    if (index === ordered.length - 1 && hasNext) fail(`${product.id}/${page.slug}: last page must not have a next link`);
    if (index < ordered.length - 1 && !hasNext) fail(`${product.id}/${page.slug}: page has no next link`);
  });
}

// ---- 4. command coverage --------------------------------------------------------
const keeperCommandsPage = readFileSync(join(DIST, 'keeper', 'commands', 'index.html'), 'utf8');
const keeperRows = keeperCommandRows();
for (const row of keeperRows) {
  if (!keeperCommandsPage.includes(`<code>${escapeHtml(row.command)}</code>`)) {
    fail(`keeper commands page is missing ${row.command}`);
  }
}
const chronosJson = JSON.parse(readFileSync(join(ROOT, 'docs-site/content/chronos-commands.json'), 'utf8'));
const chronosPage = readFileSync(join(DIST, 'chronos', 'commands', 'index.html'), 'utf8');
for (const row of chronosJson.rows) {
  if (!chronosPage.includes(`<code>${escapeHtml(row.command)}</code>`)) fail(`chronos commands page is missing ${row.command}`);
}
const honeycombJson = JSON.parse(readFileSync(join(ROOT, 'docs-site/content/honeycomb-commands.json'), 'utf8'));
const honeycombPage = readFileSync(join(DIST, 'honeycomb', 'commands', 'index.html'), 'utf8');
for (const row of honeycombJson.rows) {
  if (!honeycombPage.includes(`<code>${escapeHtml(row.command)}</code>`)) {
    fail(`honeycomb commands page is missing ${row.command}`);
  }
}

// ---- 5. search index ------------------------------------------------------------
const searchPath = join(DIST, 'assets', 'search-index.json');
if (!existsSync(searchPath)) fail('search index missing');
else {
  const index = JSON.parse(readFileSync(searchPath, 'utf8'));
  for (const entry of index) {
    const target = resolveHref(entry.u);
    if (target === null || !existsSync(target)) fail(`search index points at missing page ${entry.u}`);
  }
  if (index.length !== built.pages + built.landings + 1) {
    fail(`search index has ${index.length} rows, expected ${built.pages + built.landings + 1}`);
  }
  if (!htmlFiles.some((file) => file === '/index.html')) fail('home page missing');
}

// ---- report ---------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`docs site check failed: ${failures.length} problem(s)\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(
  `docs site OK: ${site.products.length} products, ${built.pages} pages, ${built.landings} section landings, 1 template, ${keeperRows.length + chronosJson.rows.length + honeycombJson.rows.length} commands covered, ${checkedLinks} internal links resolved, ${checkedSources} source pages read at ${READ_AT}`,
);
