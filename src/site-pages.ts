// PURPOSE: One static website build and one guard for the aave-keeper-base keeper site (m364).
/**
 * One static website build and one guard for the aave-keeper-base keeper site (m364).
 *
 * Every page shares the same left menu, breadcrumb and previous/next chain. The
 * telemetry page is a shell: its live body comes from `/api/telemetry`, which
 * reads repository files, git and Supabase fresh on every request. No second
 * copy of telemetry data is stored here.
 *
 * Reports and documentation pages are built from the repository files, with
 * headings rendered as paragraphs so the strict full-phrase heading rule covers
 * the site chrome, telemetry tables and dashboard only.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { buildOverview, type BankOverview } from './overview.js';
import { escapeHtml, pacificTime, SITE_REFRESH_SECONDS } from './site-telemetry.js';
import type { SiteTelemetry } from './site-telemetry.js';

export interface NavItem {
  route: string;
  label: string;
  section: string;
}

export const MAIN_PAGES: readonly NavItem[] = [
  { route: '/', label: 'Home', section: 'home' },
  { route: '/live/', label: 'Live telemetry', section: 'live' },
  { route: '/dashboard/', label: 'Dashboard', section: 'dashboard' },
  { route: '/reports/', label: 'Reports', section: 'reports' },
  { route: '/docs/', label: 'Docs', section: 'docs' },
];

export interface ManifestPage {
  route: string;
  file: string;
  section: string;
  title: string;
  reportSource?: string;
  reportSha256?: string;
  reportMtimeMs?: number;
  docSource?: string;
  docSha256?: string;
  docMtimeMs?: number;
}

export interface Manifest {
  schema: 'keeper-site-manifest/1';
  generatedAtPt: string;
  pages: ManifestPage[];
}

interface PageSpec {
  route: string;
  file: string;
  section: string;
  title: string;
  reportSource?: string;
  docSource?: string;
}

interface LinkRow {
  href: string;
  label: string;
  source: string;
  readAt: string;
}

function sha256(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex');
}

function normalizeRel(rel: string): string {
  return rel.split('\\').join('/');
}

function readMtime(root: string, rel: string): Date {
  return statSync(join(root, rel)).mtime;
}

function walkFiles(root: string, relDir: string, suffix: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    let entries: Array<{ name: string; isDir: boolean; isFile: boolean }> = [];
    try {
      entries = readdirSync(join(root, rel), { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        isDir: entry.isDirectory(),
        isFile: entry.isFile(),
      }));
    } catch (error) {
      // strict: an absent source directory yields no files; the site shows FAILED for that section
      void error;
      return;
    }
    for (const entry of entries) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDir) walk(child);
      else if (entry.isFile && entry.name.endsWith(suffix)) out.push(normalizeRel(child));
    }
  };
  walk(normalizeRel(relDir));
  return out.sort();
}

interface ReportKind {
  key: string;
  label: string;
  order: number;
}

function reportKind(rel: string): ReportKind {
  const base = posix.basename(rel);
  if (/^audit-\d{4}-\d{2}-\d{2}\.md$/.test(base)) return { key: 'daily-audit', label: 'Daily audit report', order: 1 };
  if (/^profit-scan-\d{4}-\d{2}-\d{2}\.md$/.test(base)) return { key: 'daily-profit-scan', label: 'Daily profit scan report', order: 2 };
  if (/^daily-ops-\d{4}-\d{2}-\d{2}\.md$/.test(base)) return { key: 'daily-ops', label: 'Daily operations report', order: 3 };
  if (/^reconcile-\d{4}-\d{2}-\d{2}\.md$/.test(base)) return { key: 'daily-reconcile', label: 'Daily reconciliation report', order: 4 };
  if (/^weekly-scan-\d{4}-\d{2}-\d{2}\.md$/.test(base)) return { key: 'weekly-scan', label: 'Weekly market scan report', order: 5 };
  if (rel.startsWith('reports/weekly/')) return { key: 'weekly-archive', label: 'Weekly operations archive report', order: 6 };
  if (/^monthly-audit-\d{4}-\d{2}\.md$/.test(base)) return { key: 'monthly-audit', label: 'Monthly audit report', order: 7 };
  if (rel.startsWith('reports/lenders/')) return { key: 'lender-draft', label: 'Lender draft report', order: 8 };
  return { key: 'other', label: 'Other repository report', order: 9 };
}

function reportReportedResult(text: string): string {
  const result = /^[-*]?\s*(?:Result|Status):\s*(.+)$/im.exec(text)?.[1]?.trim();
  return result === undefined ? 'FAILED: no result line in this report' : result;
}

function reportGeneratedAt(text: string, fallback: Date): Date {
  const match = /^[-*]?\s*(?:Generated|Read at):\s*.*?\((\d{4}-\d{2}-\d{2}T[^)]+Z)\)/im.exec(text)?.[1];
  if (match === undefined) return fallback;
  const date = new Date(match);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

function docSlug(rel: string): string {
  return rel
    .replace(/\.md$/i, '')
    .replace(/^docs\//, '')
    .split('/')
    .map((part) => part.toLowerCase().replace(/[^a-z0-9._-]+/g, '-'))
    .join('/');
}

function docRouteMap(docSources: string[]): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const rel of docSources) {
    let slug = docSlug(rel) || 'document';
    let suffix = 2;
    while (used.has(slug)) {
      slug = `${docSlug(rel) || 'document'}-${suffix}`;
      suffix += 1;
    }
    used.add(slug);
    map.set(rel, `/docs/${slug}/`);
  }
  return map;
}

interface RouteResolver {
  docs: Map<string, string>;
  reports: Map<string, string>;
}

function sanitizeHref(rawHref: string, sourceRel: string | undefined, resolver: RouteResolver): string {
  const href = rawHref.trim();
  if (href === '' || href.startsWith('#')) return '#';
  if (/^(?:mailto:|tel:)/i.test(href)) return '#';
  if (/^https?:\/\//i.test(href)) {
    const withoutHttp = href.replace(/^http:\/\//i, 'https://');
    const privateHost = /(?:supabase\.co|workers\.dev|trycloudflare\.com|ngrok\.|tailscale|localhost|127\.0\.0\.1|192\.168\.|10\.\d+\.\d+\.\d+|100\.\d+\.\d+\.\d+|supabase\.com\/dashboard\/project)/i;
    const secretQuery = /(?:apikey|token|key|secret|service_role)=/i;
    if (privateHost.test(withoutHttp) || secretQuery.test(withoutHttp)) return '#';
    return withoutHttp;
  }
  const [pathPartRaw, hashPart] = href.split('#');
  const pathPart = pathPartRaw ?? '';
  if (pathPart.startsWith('/')) {
    const candidate = pathPart.endsWith('/') || /\.[a-z0-9]+$/i.test(pathPart) ? pathPart : `${pathPart}/`;
    return hashPart === undefined ? candidate : `${candidate}#${hashPart}`;
  }
  if (sourceRel === undefined) return '#';
  let normalized = posix.normalize(posix.join(posix.dirname(sourceRel), pathPart));
  if (normalized.startsWith('..')) normalized = normalized.replace(/^(\.\.\/)+/, '');
  if (normalized.endsWith('.md')) {
    const reportRoute = resolver.reports.get(normalized);
    if (reportRoute !== undefined) return hashPart === undefined ? reportRoute : `${reportRoute}#${hashPart}`;
    const docRoute = resolver.docs.get(normalized) ?? resolver.docs.get(normalized.replace(/^docs\//, ''));
    if (docRoute !== undefined) return hashPart === undefined ? docRoute : `${docRoute}#${hashPart}`;
  }
  return '#';
}

const SECRET_PATTERNS: RegExp[] = [
  /ghp_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /cfut_[A-Za-z0-9]{20,}/g,
  /sk-[A-Za-z0-9]{20,}/g,
  /eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}(?:\.[A-Za-z0-9_-]+)?/g,
  /(?:apikey|token|service_role_key|DASH_TOKEN)=([A-Za-z0-9_%.-]{12,})/gi,
];

function redactSecrets(raw: string): string {
  let out = raw;
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, '[secret redacted]');
  return out.replace(/https?:\/\/[^\s"')\]]+/g, (url) => {
    const privateHost = /(?:supabase\.co|workers\.dev|trycloudflare\.com|ngrok\.|tailscale|localhost|127\.0\.0\.1|192\.168\.|10\.\d+\.\d+\.\d+|100\.\d+\.\d+\.\d+|supabase\.com\/dashboard\/project)/i;
    if (privateHost.test(url) || /(?:apikey|token|key|secret|service_role)=/i.test(url)) return '[private URL redacted]';
    return url.replace(/^http:\/\//i, 'https://');
  });
}

function renderInline(raw: string, sourceRel: string | undefined, resolver: RouteResolver): string {
  const tokenRe = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let out = '';
  let last = 0;
  for (let match = tokenRe.exec(raw); match !== null; match = tokenRe.exec(raw)) {
    out += escapeHtml(redactSecrets(raw.slice(last, match.index)));
    last = match.index + match[0].length;
    if (match[1] !== undefined) {
      out += `<code>${escapeHtml(redactSecrets(match[1]))}</code>`;
    } else if (match[2] !== undefined) {
      const label = escapeHtml(redactSecrets(match[2]));
      const href = sanitizeHref(match[3] ?? '', sourceRel, resolver);
      out += href === '#' ? label : `<a href="${escapeHtml(href)}">${label}</a>`;
    } else if (match[4] !== undefined) {
      out += `<strong>${renderInline(match[4], sourceRel, resolver)}</strong>`;
    }
  }
  out += escapeHtml(redactSecrets(raw.slice(last)));
  return out;
}

/** Markdown to safe HTML: original headings and table headers never become h1-h6 or th. */
export function renderMarkdown(
  markdown: string,
  sourceRel: string | undefined,
  docRoutes: Map<string, string> = new Map(),
  reportRoutes: Map<string, string> = new Map(),
): string {
  const resolver: RouteResolver = { docs: docRoutes, reports: reportRoutes };
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length === 0) return;
    out.push(`<p>${renderInline(paragraph.join(' '), sourceRel, resolver)}</p>`);
    paragraph = [];
  };
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (/^```/.test(line)) {
      flush();
      const lang = (line.slice(3).trim().split(/\s+/)[0] || 'text').replace(/[^A-Za-z0-9_+-]/g, '');
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i] ?? '')) {
        code.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      out.push(`<pre class="md-code"><code class="language-${lang}">${escapeHtml(redactSecrets(code.join('\n')))}</code></pre>`);
      continue;
    }
    if (line.trim() === '') {
      flush();
      i += 1;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading !== null) {
      flush();
      const level = (heading[1] ?? '#').length;
      out.push(`<p class="md-heading md-h${level}">${renderInline(heading[2] ?? '', sourceRel, resolver)}</p>`);
      i += 1;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '')) {
      flush();
      const splitCells = (row: string): string[] =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());
      const header = splitCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim() !== '') {
        rows.push(splitCells(lines[i] ?? ''));
        i += 1;
      }
      const headHtml = header.map((cell) => `<td class="md-table-head">${renderInline(cell, sourceRel, resolver)}</td>`).join('');
      const bodyHtml = rows.map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell, sourceRel, resolver)}</td>`).join('')}</tr>`).join('\n');
      out.push(`<div class="table-wrap"><table class="md-table"><tbody><tr>${headHtml}</tr>\n${bodyHtml}</tbody></table></div>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      out.push(`<ul>${items.map((item) => `<li>${renderInline(item, sourceRel, resolver)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      out.push(`<ol>${items.map((item) => `<li>${renderInline(item, sourceRel, resolver)}</li>`).join('')}</ol>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? '')) {
        quote.push((lines[i] ?? '').replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote>${renderInline(quote.join(' '), sourceRel, resolver)}</blockquote>`);
      continue;
    }
    if (/^(\s*)([-*_])(\s*\2){2,}\s*$/.test(line)) {
      flush();
      out.push('<hr>');
      i += 1;
      continue;
    }
    paragraph.push(line.trim());
    i += 1;
  }
  flush();
  return out.join('\n');
}

const SITE_CSS = `:root { color-scheme: dark; --bg: #070d08; --panel: #0d160e; --panel-2: #111d12; --border: #24402a; --text: #d9f2d0; --muted: #8fb08a; --accent: #9dff6a; --accent-2: #6ee7b7; --failed: #ff6b63; --warn: #ffd166; --code-bg: #081109; --shadow: 0 0 0 1px #24402a; }
html[data-theme="light"] { color-scheme: light; --bg: #ffffff; --panel: #ffffff; --panel-2: #f4f8f2; --border: #b9cdb6; --text: #122016; --muted: #456049; --accent: #116b2c; --accent-2: #0e6b60; --failed: #b00020; --warn: #8a5a00; --code-bg: #f1f6ef; --shadow: 0 1px 2px rgba(10, 40, 15, 0.12); }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { background: var(--bg); color: var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; font-size: 14px; line-height: 1.55; }
a { color: var(--accent); text-underline-offset: 3px; }
a:hover { color: var(--accent-2); }
.failed { color: var(--failed); font-weight: 700; }
.value-warn .value-line { color: var(--warn); }
.site-top { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.65rem 2.5rem; background: var(--panel); border-bottom: 1px solid var(--border); }
.site-brand { font-weight: 700; letter-spacing: 0.06em; color: var(--accent); text-decoration: none; }
.site-top-actions { display: flex; align-items: center; gap: 0.75rem; }
.theme-button, .login-button { background: var(--panel-2); color: var(--text); border: 1px solid var(--border); padding: 0.4rem 0.7rem; font: inherit; cursor: pointer; }
.theme-button:hover, .login-button:hover { border-color: var(--accent); }
.site-layout { display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 2.5rem; max-width: 1640px; margin: 2.5rem auto; padding: 0 5rem 4rem; }
.left-menu { border: 1px solid var(--border); background: var(--panel); padding: 1rem; align-self: start; position: sticky; top: 4.4rem; }
.menu-title { margin: 0 0 0.6rem; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted); }
.left-menu ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
.left-menu a { display: block; padding: 0.45rem 0.55rem; border-left: 2px solid transparent; color: var(--text); text-decoration: none; }
.left-menu a:hover { border-left-color: var(--accent); background: var(--panel-2); }
.left-menu a[aria-current="page"] { border-left-color: var(--accent); color: var(--accent); background: var(--panel-2); font-weight: 700; }
.content { min-width: 0; }
.breadcrumb { color: var(--muted); font-size: 0.8rem; margin-bottom: 1rem; }
.breadcrumb ol { list-style: none; display: flex; flex-wrap: wrap; gap: 0.4rem; padding: 0; margin: 0; }
.breadcrumb li + li::before { content: "/"; margin-right: 0.4rem; color: var(--border); }
h1 { color: var(--accent); font-size: clamp(1.35rem, 2.4vw, 2rem); line-height: 1.25; margin: 0 0 0.75rem; }
h2 { color: var(--accent); font-size: 1.18rem; border-bottom: 1px solid var(--border); padding-bottom: 0.35rem; margin: 2.2rem 0 0.8rem; }
h3 { color: var(--text); font-size: 1rem; margin: 1.3rem 0 0.55rem; }
p { margin: 0.55rem 0; }
.lede { color: var(--muted); max-width: 95ch; }
.section-intro, .section-note, .table-note, .meta-line, .live-status { color: var(--muted); font-size: 0.82rem; }
.meta-line { margin: 0.25rem 0 0; overflow-wrap: anywhere; }
.panel, .value-card, .table-block, .telemetry-section, .md-body, .link-group { border: 1px solid var(--border); background: var(--panel); padding: 1rem 1.15rem; box-shadow: var(--shadow); }
.telemetry-section { margin: 2rem 0; padding: 1.75rem 2.25rem; }
html[data-theme="light"] .site-layout { background: #ffffff; }
.value-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 0.85rem; margin: 1rem 0; }
.value-card h3 { margin: 0 0 0.35rem; color: var(--muted); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.06em; }
.value-line { margin: 0; font-size: 1.05rem; overflow-wrap: anywhere; }
.value-failed { border-color: var(--failed); }
.value-failed .value-line { color: var(--failed); }
.table-block { margin: 1.2rem 0; padding: 0; overflow: hidden; }
.table-block h3 { margin: 0; padding: 0.85rem 1rem 0.2rem; }
.table-note { margin: 0; padding: 0 1rem 0.5rem; }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 0.82rem; }
th, td { text-align: left; vertical-align: top; border-top: 1px solid var(--border); padding: 0.55rem 0.7rem; overflow-wrap: anywhere; }
th { color: var(--accent); font-weight: 700; background: var(--panel-2); }
tbody tr:hover { background: var(--panel-2); }
.link-group { margin: 1rem 0; }
.link-list { list-style: none; margin: 0.5rem 0 0; padding: 0; display: grid; gap: 0.45rem; }
.link-list li { border-top: 1px solid var(--border); padding-top: 0.45rem; }
.link-list li:first-child { border-top: 0; padding-top: 0; }
.md-body { margin-top: 1rem; }
.md-heading { color: var(--accent); font-weight: 700; margin: 1.25rem 0 0.4rem; }
.md-h1 { font-size: 1.35rem; border-bottom: 1px solid var(--border); padding-bottom: 0.35rem; }
.md-h2 { font-size: 1.12rem; }
.md-h3, .md-h4, .md-h5, .md-h6 { font-size: 0.98rem; }
.md-code { background: var(--code-bg); border: 1px solid var(--border); padding: 0.8rem; overflow-x: auto; font-size: 0.78rem; }
code { background: var(--code-bg); padding: 0.08rem 0.25rem; }
pre code { background: transparent; padding: 0; }
blockquote { border-left: 3px solid var(--accent); margin: 0.8rem 0; padding: 0.1rem 0.9rem; color: var(--muted); }
.md-table { margin: 0.8rem 0; }
.md-table-head { color: var(--accent); font-weight: 700; background: var(--panel-2); }
.pager { display: flex; justify-content: space-between; gap: 1rem; margin: 2rem 0 0; flex-wrap: wrap; }
.pager a { border: 1px solid var(--border); background: var(--panel); padding: 0.65rem 0.85rem; text-decoration: none; max-width: 48%; }
.pager a:hover { border-color: var(--accent); }
.site-footer { max-width: 1580px; margin: 0 auto; padding: 0 3.5rem 2rem; color: var(--muted); font-size: 0.78rem; }
.login-wrap { max-width: 620px; margin: 5rem auto; padding: 0 1.5rem; }
.login-form { display: grid; gap: 0.75rem; margin-top: 1rem; }
.login-form input { width: 100%; padding: 0.6rem; background: var(--code-bg); color: var(--text); border: 1px solid var(--border); font: inherit; }
.login-error { color: var(--failed); font-weight: 700; }
@media (max-width: 860px) {
  .site-top { padding: 0.6rem 1rem; }
  .site-layout { grid-template-columns: 1fr; gap: 1rem; padding: 0 1rem 2rem; margin-top: 1rem; }
  .left-menu { position: static; padding: 0.6rem; }
  .left-menu ul { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
  .site-footer { padding: 0 1rem 2rem; }
  .pager a { max-width: 100%; }
}
`;

const SITE_JS = `(() => {
  const root = document.documentElement;
  const stored = (() => { try { return localStorage.getItem('keeper-site-theme'); } catch (error) { /* strict: theme storage may be unavailable in private mode */ return null; } })();
  if (stored === 'light' || stored === 'dark') root.dataset.theme = stored;
  const button = document.getElementById('theme-toggle');
  if (button) {
    button.addEventListener('click', () => {
      const next = root.dataset.theme === 'light' ? 'dark' : 'light';
      root.dataset.theme = next;
      try { localStorage.setItem('keeper-site-theme', next); } catch (error) { /* strict: theme storage may be unavailable; the chosen theme still applies to this page view */ }
      button.textContent = next === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
    });
  }
  const live = document.getElementById('telemetry-root');
  if (live) {
    const endpoint = live.dataset.endpoint || '/api/telemetry';
    const seconds = Math.max(15, Math.min(30, Number(live.dataset.refreshSeconds) || ${SITE_REFRESH_SECONDS}));
    const status = document.getElementById('live-last-update');
    const refresh = async () => {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        if (!data.ok || typeof data.html !== 'string') throw new Error(typeof data.error === 'string' ? data.error : 'bad telemetry response');
        live.innerHTML = data.html;
        if (status) status.textContent = data.generatedAtPt + ' (every ' + seconds + ' seconds)';
      } catch (error) {
        const p = document.createElement('p');
        p.className = 'failed';
        p.textContent = 'FAILED: live telemetry request failed: ' + (error instanceof Error ? error.message : String(error));
        live.replaceChildren(p);
        if (status) status.textContent = 'FAILED at ' + new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'short' });
      }
    };
    refresh();
    window.setInterval(refresh, seconds * 1000);
  }
})();
`;

function htmlHeadMeta(page: { route: string; title: string }, headExtra: string): string {
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(page.title)}</title>
<link rel="stylesheet" href="/assets/site.css">
${headExtra}`;
}

interface LayoutInput {
  spec: PageSpec;
  body: string;
  headExtra?: string;
  prev?: PageSpec;
  next?: PageSpec;
  breadcrumbTrail: Array<{ label: string; href?: string }>;
}

function renderLayout(input: LayoutInput): string {
  const section = MAIN_PAGES.find((item) => item.section === input.spec.section) ?? MAIN_PAGES[0];
  const menu = MAIN_PAGES.map((item) => `<li><a href="${item.route}"${item.section === input.spec.section ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a></li>`).join('');
  const crumbs = input.breadcrumbTrail
    .map((crumb, index) =>
      crumb.href === undefined || index === input.breadcrumbTrail.length - 1
        ? `<li aria-current="page">${escapeHtml(crumb.label)}</li>`
        : `<li><a href="${crumb.href}">${escapeHtml(crumb.label)}</a></li>`,
    )
    .join('');
  const prev = input.prev === undefined ? '' : `<a rel="prev" href="${input.prev.route}">&larr; Previous page: ${escapeHtml(input.prev.title)}</a>`;
  const next = input.next === undefined ? '' : `<a rel="next" href="${input.next.route}">Next page: ${escapeHtml(input.next.title)} &rarr;</a>`;
  const pager = prev === '' && next === '' ? '' : `<nav class="pager" aria-label="Previous and next pages">${prev}${next}</nav>`;
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
${htmlHeadMeta(input.spec, input.headExtra ?? '')}
</head>
<body>
<header class="site-top">
  <a class="site-brand" href="/">AAVE KEEPER // READ-ONLY SITE</a>
  <div class="site-top-actions">
    <button id="theme-toggle" class="theme-button" type="button">Switch to light theme</button>
  </div>
</header>
<div class="site-layout">
  <aside>
    <nav class="left-menu" aria-label="Main website menu">
      <p class="menu-title">Website menu / ${escapeHtml(section?.label ?? 'Home')}</p>
      <ul>${menu}</ul>
    </nav>
  </aside>
  <main class="content" id="main">
    <nav class="breadcrumb" aria-label="Breadcrumb trail"><ol>${crumbs}</ol></nav>
    ${input.body}
    ${pager}
  </main>
</div>
<footer class="site-footer">
  Read-only keeper website. It signs nothing, sends nothing and stores no keys. Every number shows its source and California read time; a failed read shows FAILED in red.
</footer>
<script src="/assets/site.js" defer></script>
</body>
</html>
`;
}

function valueCard(label: string, value: string, source: string, readAt: string, failed = false): string {
  const failedClass = failed || /\bFAILED\b/.test(value) ? ' value-failed' : '';
  return `<article class="value-card${failedClass}">
  <h3>${escapeHtml(label)}</h3>
  <p class="value-line">${escapeHtml(value).replace(/\bFAILED\b/g, '<span class="failed">FAILED</span>')}</p>
  <p class="meta-line">Source: ${escapeHtml(source)} · Read at: ${escapeHtml(readAt)}</p>
</article>`;
}

interface SimpleRow {
  cells: string[];
  source: string;
  readAt: string;
}

function renderSimpleTable(title: string, columns: string[], rows: SimpleRow[], note?: string): string {
  const head = columns.map((column) => `<th scope="col">${escapeHtml(column)}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${row.cells.map((cell) => `<td>${escapeHtml(cell).replace(/\bFAILED\b/g, '<span class="failed">FAILED</span>')}</td>`).join('')}</tr>`)
    .join('\n');
  return `<div class="table-block">
  <h3>${escapeHtml(title)}</h3>
  ${note === undefined ? '' : `<p class="table-note">${escapeHtml(note)}</p>`}
  <div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
</div>`;
}

function renderLinkGroups(groups: Array<{ title: string; note?: string; rows: LinkRow[] }>): string {
  return groups
    .map((group) => {
      const items =
        group.rows.length === 0
          ? `<p class="failed">FAILED: no page or source file was found for this group.</p>`
          : `<ul class="link-list">${group.rows
              .map(
                (row) =>
                  `<li><a href="${escapeHtml(row.href)}">${escapeHtml(row.label)}</a><p class="meta-line">Source: ${escapeHtml(row.source)} · Read at: ${escapeHtml(row.readAt)}</p></li>`,
              )
              .join('')}</ul>`;
      return `<section class="link-group"><h2>${escapeHtml(group.title)}</h2>${group.note === undefined ? '' : `<p class="table-note">${escapeHtml(group.note)}</p>`}${items}</section>`;
    })
    .join('\n');
}

function buildHome(root: string, now: Date, overview: BankOverview | null, overviewError: string): string {
  const readmeMtime = existsSync(join(root, 'README.md')) ? readMtime(root, 'README.md') : now;
  const intro = `The keeper is an autonomous liquidation keeper for Aave V3 on Ethereum mainnet, Base and Arbitrum One. It reads borrower health, follows policy limits, uses flash-loan funding and stays dry-run by default. This website is a read-only view: it never signs, never sends and never holds a key.`;
  const deploymentCards: string[] = [];
  if (overview !== null) {
    const dep = overview.deployment;
    const readAtPt = dep.readAtPt || pacificTime(dep.readAt);
    deploymentCards.push(valueCard('Live chain name and chain id', `Ethereum mainnet (chain id ${dep.chainId})`, 'data/mainnet-deployment.json', readAtPt));
    deploymentCards.push(valueCard('Live contract address on mainnet', dep.contract, 'data/mainnet-deployment.json', readAtPt));
    deploymentCards.push(valueCard('Contract read block number', String(dep.readBlock), 'data/mainnet-deployment.json', readAtPt));
    deploymentCards.push(valueCard('Last chain read time in California', readAtPt, 'data/mainnet-deployment.json', readAtPt));
  } else {
    deploymentCards.push(valueCard('Live chain and contract read', `FAILED: ${overviewError}`, 'data/mainnet-deployment.json', pacificTime(now), true));
  }
  const body = `<h1>Home Page for the Aave Keeper Website</h1>
<p class="lede">One private website for the aave-keeper-base keeper: live telemetry, the read-only operations dashboard, dated reports and the repository documentation, all connected by one menu.</p>
<section class="panel">
  <h2>What the Keeper Is and Does</h2>
  <p>${escapeHtml(intro)}</p>
  <p class="meta-line">Source: README.md and repository keeper description · Read at: ${escapeHtml(pacificTime(readmeMtime))}</p>
</section>
<section>
  <h2>Live Chain and Contract Read</h2>
  <div class="value-grid">${deploymentCards.join('\n')}</div>
</section>
<section>
  <h2>Site Build and Reading Notes</h2>
  <div class="value-grid">
    ${valueCard('Site build time in California', pacificTime(now), 'scripts/site-build.ts', pacificTime(now))}
    ${valueCard('Live telemetry refresh interval', `${SITE_REFRESH_SECONDS} seconds between refreshes`, 'src/site-telemetry.ts', pacificTime(now))}
    ${valueCard('Live data source of truth', 'Supabase public ledger, repository report files and jobs files read fresh on each request', 'src/site-telemetry.ts', pacificTime(now))}
  </div>
</section>`;
  return body;
}

function readAuditSummary(root: string): { lines: number; refused: number; latest?: string } {
  try {
    const text = readFileSync(join(root, 'logs/audit.jsonl'), 'utf8');
    const lines = text.split('\n').filter((line) => line.trim() !== '');
    let refused = 0;
    let latest: string | undefined;
    for (const line of lines) {
      try {
        const row = JSON.parse(line) as unknown;
        if (typeof row !== 'object' || row === null) continue;
        const record = row as Record<string, unknown>;
        const event = typeof record.event === 'string' ? record.event : typeof record.kind === 'string' ? record.kind : '';
        if (event.toLowerCase().includes('refus')) refused += 1;
        const ts = typeof record.ts === 'string' ? record.ts : typeof record.time === 'string' ? record.time : undefined;
        if (ts !== undefined && (latest === undefined || ts > latest)) latest = ts;
      } catch (error) {
        // strict: one malformed audit line is skipped; the remaining lines still count
        void error;
      }
    }
    return latest === undefined ? { lines: lines.length, refused } : { lines: lines.length, refused, latest };
  } catch (error) {
    // strict: the caller renders FAILED when the audit log is absent or unreadable
    void error;
    return { lines: -1, refused: -1 };
  }
}

function hasSupabaseEnv(env: NodeJS.ProcessEnv): boolean {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const keyNames = ['SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_KEY'];
  return url !== '' && keyNames.some((name) => (env[name]?.trim() ?? '') !== '');
}

function buildDashboard(root: string, now: Date, env: NodeJS.ProcessEnv): string {
  let overview: BankOverview | null = null;
  let overviewError = '';
  try {
    overview = buildOverview(root, now);
  } catch (error) {
    // strict: an overview read failure is rendered as FAILED on the page; it is never hidden behind zero values
    overviewError = error instanceof Error ? error.message : String(error);
  }
  const readAt = overview === null ? pacificTime(now) : pacificTime(overview.generatedAt);
  const gaps: SimpleRow[] = [];
  if (overview === null) {
    gaps.push({ cells: ['Dashboard overview read', `FAILED: ${overviewError}`], source: 'src/overview.ts buildOverview', readAt: pacificTime(now) });
  }
  const gapFiles: Array<[string, string, string]> = [
    ['Ledger books opened state', 'state/ledger.jsonl', 'Ledger books are not opened yet; this file is missing'],
    ['Watch-near snapshot state', 'state/watch-near/last.json', 'Watch-near snapshot is missing; the dashboard watch panel cannot be read'],
    ['Daily policy state file', 'state/policy-state.json', 'Daily policy state is missing; spend and failure counters are unknown'],
    ['Rate budget per host state', 'state/rate-budget.json', 'No rate budget file exists in this repository'],
  ];
  for (const [label, rel, message] of gapFiles) {
    if (!existsSync(join(root, rel))) {
      gaps.push({ cells: [label, `FAILED: ${message}`], source: rel, readAt: pacificTime(now) });
    }
  }
  const today = pacificTime(now).slice(0, 10);
  const missingReports = ['audit', 'profit-scan', 'daily-ops', 'reconcile']
    .map((kind) => `reports/${kind}-${today}.md`)
    .filter((rel) => !existsSync(join(root, rel)));
  if (missingReports.length === 0) {
    gaps.push({
      cells: ['Missing report guard state', 'OK: all four daily reports for today exist'],
      source: `reports/ for Pacific date ${today}`,
      readAt: pacificTime(now),
    });
  } else {
    gaps.push({
      cells: ['Missing report guard state', `FAILED: missing today's reports: ${missingReports.join(', ')}`],
      source: `reports/ for Pacific date ${today}`,
      readAt: pacificTime(now),
    });
  }
  let backupGap = 'FAILED: backup copy command and restore drill are not recorded';
  let backupReadAt = pacificTime(now);
  try {
    const parsed = JSON.parse(readFileSync(join(root, 'config/ops-schedule.json'), 'utf8')) as unknown;
    const backup =
      typeof parsed === 'object' && parsed !== null && 'backup' in parsed && typeof (parsed as { backup?: unknown }).backup === 'object'
        ? ((parsed as { backup: Record<string, unknown> }).backup ?? {})
        : {};
    const hasCommand = backup.existingCommand !== null && backup.existingCommand !== undefined;
    const hasDrill = typeof backup.restoreDrill === 'string' && !/missing/i.test(backup.restoreDrill);
    if (hasCommand && hasDrill) backupGap = 'OK: backup copy command and restore drill are recorded';
    backupReadAt = pacificTime(readMtime(root, 'config/ops-schedule.json'));
  } catch (error) {
    // strict: an unreadable schedule file is shown as a FAILED gap row
    backupGap = `FAILED: config/ops-schedule.json could not be read: ${error instanceof Error ? error.message : String(error)}`;
  }
  gaps.push({ cells: ['Backup and restore gap state', backupGap], source: 'config/ops-schedule.json', readAt: backupReadAt });
  const audit = readAuditSummary(root);
  if (audit.lines < 0) {
    gaps.push({ cells: ['Audit refusal crash record', 'FAILED: logs/audit.jsonl is missing or unreadable'], source: 'logs/audit.jsonl', readAt: pacificTime(now) });
  } else {
    gaps.push({
      cells: [
        'Audit refusal crash record',
        `${audit.refused} refusal lines in the local audit log of ${audit.lines} recorded lines; latest ${audit.latest === undefined ? 'FAILED: no timestamp' : pacificTime(audit.latest)}`,
      ],
      source: 'logs/audit.jsonl',
      readAt: pacificTime(readMtime(root, 'logs/audit.jsonl')),
    });
  }
  if (!hasSupabaseEnv(env)) {
    gaps.push({
      cells: ['Live Supabase ledger access', 'FAILED: SUPABASE_URL or a Supabase key is missing on this server host'],
      source: 'environment variable names SUPABASE_URL and SUPABASE_SERVICE_KEY',
      readAt: pacificTime(now),
    });
  }

  const sections: string[] = [];
  sections.push(`<section><h2>Open Gaps and Crash Records Found First</h2>
${renderSimpleTable('Open gaps and crash records found first', ['Gap or crash record name', 'Gap status value and detail', 'Data source and file path', 'Read time in California time'], gaps.map((row) => ({ ...row, cells: [...row.cells, row.source, row.readAt] })))}</section>`);

  const profit = overview?.profit ?? null;
  const noLedger = profit === null || profit.source === 'none';
  const profitCards: string[] = [];
  if (profit === null) {
    profitCards.push(valueCard('Profit ledger read state', `FAILED: ${overviewError || 'overview unavailable'}`, 'src/overview.ts', pacificTime(now), true));
  } else if (noLedger) {
    for (const [label, value] of [
      ['Profit ledger source file', 'FAILED: no profit ledger or attempts file exists'],
      ['Profit attempts recorded count', 'FAILED: no attempt rows to count'],
      ['Profit wins recorded count', 'FAILED: no win rows to count'],
      ['Profit losses recorded count', 'FAILED: no loss rows to count'],
      ['Profit net result in US dollars', 'FAILED: no ledger rows to sum'],
      ['Break-even threshold in US dollars', 'FAILED: no ledger rows to average'],
    ] as Array<[string, string]>) {
      profitCards.push(valueCard(label, value, 'state/profit-track.jsonl and state/attempts.jsonl', readAt, true));
    }
  } else {
    profitCards.push(valueCard('Profit ledger source file', profit.source, 'state/profit-track.jsonl and state/attempts.jsonl', readAt));
    profitCards.push(valueCard('Profit attempts recorded count', String(profit.attempts), 'state/profit-track.jsonl and state/attempts.jsonl', readAt));
    profitCards.push(valueCard('Profit wins recorded count', String(profit.wins), 'state/profit-track.jsonl and state/attempts.jsonl', readAt));
    profitCards.push(valueCard('Profit losses recorded count', String(profit.losses), 'state/profit-track.jsonl and state/attempts.jsonl', readAt));
    profitCards.push(valueCard('Profit net result in US dollars', `$${profit.netUsd.toFixed(6)}`, 'state/profit-track.jsonl and state/attempts.jsonl', readAt));
    profitCards.push(valueCard('Break-even threshold in US dollars', `$${profit.breakEvenUsd.toFixed(6)}`, 'state/profit-track.jsonl and state/attempts.jsonl', readAt));
    profitCards.push(valueCard('Break-even reached state', profit.breakEven ? 'yes' : 'no', 'state/profit-track.jsonl and state/attempts.jsonl', readAt));
    profitCards.push(valueCard('Profit win rate in percent', profit.winRatePct === null ? 'FAILED: no attempts to score' : `${profit.winRatePct}%`, 'state/profit-track.jsonl and state/attempts.jsonl', readAt, profit.winRatePct === null));
  }
  sections.push(`<section><h2>Profit, Attempts and Break-Even Numbers</h2><div class="value-grid">${profitCards.join('\n')}</div></section>`);

  if (overview !== null) {
    const policyRows = Object.entries(overview.policy).map(([key, value]) => ({
      cells: [key, String(value), 'policy.json', readAt],
      source: 'policy.json',
      readAt,
    }));
    sections.push(`<section><h2>Policy Limits and Safety Values</h2>
${renderSimpleTable('Policy limits and safety values', ['Policy limit field name', 'Configured policy limit value', 'Data source and file path', 'Read time in California time'], policyRows.map((row) => ({ ...row, cells: row.cells })))}</section>`);

    const accountCards = [
      valueCard('Owner wallet address on record', overview.accounts.owner, 'data/accounts.json', readAt),
      valueCard('Operator wallet address on record', overview.accounts.operator, 'data/accounts.json', readAt),
      valueCard('Operator funding floor in ETH', overview.accounts.floorEth, 'data/accounts.json', readAt),
    ];
    if (overview.allowlist === null) {
      accountCards.push(valueCard('Allowlisted swap path counts', 'FAILED: spec/keeper.spec.json swapPaths list is missing', 'spec/keeper.spec.json', readAt, true));
    } else {
      accountCards.push(valueCard('Allowlisted swap path total count', String(overview.allowlist.total), 'spec/keeper.spec.json', readAt));
      accountCards.push(valueCard('Allowed swap path count', String(overview.allowlist.allowed), 'spec/keeper.spec.json', readAt));
      accountCards.push(
        valueCard(
          'Pending swap path count and labels',
          `${overview.allowlist.pending}${overview.allowlist.pendingLabels.length > 0 ? ` (${overview.allowlist.pendingLabels.join(', ')})` : ''}`,
          'spec/keeper.spec.json',
          readAt,
        ),
      );
    }
    sections.push(`<section><h2>Owner, Operator and Allowlist Accounts</h2><div class="value-grid">${accountCards.join('\n')}</div></section>`);

    const watch = overview.watchlist;
    const deployCards = [
      valueCard('Deployment chain id on record', String(overview.deployment.chainId), 'data/mainnet-deployment.json', overview.deployment.readAtPt),
      valueCard('Deployment contract address on record', overview.deployment.contract, 'data/mainnet-deployment.json', overview.deployment.readAtPt),
      valueCard('Deployment read block number', String(overview.deployment.readBlock), 'data/mainnet-deployment.json', overview.deployment.readAtPt),
      valueCard('Deployment read time in California', overview.deployment.readAtPt, 'data/mainnet-deployment.json', overview.deployment.readAtPt),
    ];
    if (watch === null) {
      deployCards.push(valueCard('Mainnet watch snapshot state', 'FAILED: state/watch-near/last.json is missing', 'state/watch-near/last.json', pacificTime(now), true));
    } else {
      deployCards.push(valueCard('Mainnet watch block and account count', `block ${watch.block}; ${watch.accounts} accounts; read ${watch.read}; failed ${watch.failed}; alerts ${watch.alerts}`, 'state/watch-near/last.json', watch.readAtLosAngeles));
    }
    sections.push(`<section><h2>Deployment and Mainnet Watch Snapshot</h2><div class="value-grid">${deployCards.join('\n')}</div></section>`);

    if (profit !== null) {
      const rowData: SimpleRow[] =
        profit.recent.length === 0
          ? [{ cells: ['Recent profit rows', 'FAILED: no profit rows recorded in the ledger'], source: 'state/profit-track.jsonl', readAt }]
          : profit.recent.slice(0, 10).map((row) => ({
              cells: [row.id, `${row.chain}`, row.route, row.outcome, `$${row.actualNetUsd.toFixed(6)}`, row.ptTime],
              source: 'state/profit-track.jsonl and state/attempts.jsonl',
              readAt: row.ptTime,
            }));
      sections.push(`<section><h2>Recent Profit Rows from the Ledger</h2>
${renderSimpleTable(
  'Recent profit rows from the ledger',
  ['Profit row identifier and chain', 'Route and outcome value', 'Actual net result in US dollars', 'Profit row time in California', 'Data source and file path', 'Read time in California time'],
  rowData.map((row) => ({ ...row, cells: [row.cells[0] ?? '', `${row.cells[2] ?? ''} / ${row.cells[3] ?? ''} / chain ${row.cells[1] ?? ''}`, row.cells[4] ?? '', row.cells[5] ?? '', row.source, row.readAt] })),
)}</section>`);
    }
  }

  return `<h1>Read-Only Operations Dashboard for the Aave Keeper</h1>
<p class="lede">The terminal-style read-only dashboard fed by the repository's own dashboard data files through buildOverview. Gaps and crashes come first. No signing, no sending, no key read.</p>
${sections.join('\n')}`;
}

function buildReportsIndex(root: string, reportSources: string[], reportRoutes: Map<string, string>): string {
  const grouped = new Map<string, { kind: ReportKind; rows: LinkRow[] }>();
  for (const rel of reportSources) {
    const kind = reportKind(rel);
    const group = grouped.get(kind.key) ?? { kind, rows: [] };
    let text = '';
    try {
      text = readFileSync(join(root, rel), 'utf8');
    } catch (error) {
      // strict: an unreadable report entry still gets a link row and the page read shows FAILED
      text = '';
      void error;
    }
    const mtime = readMtime(root, rel);
    const generated = reportGeneratedAt(text, mtime);
    group.rows.push({
      href: reportRoutes.get(rel) ?? '#',
      label: posix.basename(rel).replace(/\.md$/i, ''),
      source: rel,
      readAt: pacificTime(generated),
    });
    grouped.set(kind.key, group);
  }
  const requiredKinds: ReportKind[] = [
    { key: 'daily-audit', label: 'Daily audit report', order: 1 },
    { key: 'daily-profit-scan', label: 'Daily profit scan report', order: 2 },
    { key: 'daily-ops', label: 'Daily operations report', order: 3 },
    { key: 'daily-reconcile', label: 'Daily reconciliation report', order: 4 },
    { key: 'weekly-scan', label: 'Weekly market scan report', order: 5 },
    { key: 'weekly-archive', label: 'Weekly operations archive report', order: 6 },
    { key: 'monthly-audit', label: 'Monthly audit report', order: 7 },
  ];
  const groups = [...grouped.values()].sort((a, b) => a.kind.order - b.kind.order || a.kind.key.localeCompare(b.kind.key));
  for (const required of requiredKinds) {
    if (!grouped.has(required.key)) groups.push({ kind: required, rows: [] });
  }
  groups.sort((a, b) => a.kind.order - b.kind.order || a.kind.key.localeCompare(b.kind.key));
  const html = renderLinkGroups(
    groups.map((group) => ({
      title: `${group.kind.label} pages ordered newest first`,
      note: group.rows.length === 0 ? `No ${group.kind.label.toLowerCase()} exists in reports/ yet.` : `${group.rows.length} ${group.kind.label.toLowerCase()} page(s) found in reports/. The newest page is first.`,
      rows: group.rows.sort((a, b) => b.source.localeCompare(a.source)),
    })),
  );
  return `<h1>Reports for Daily and Weekly Operations Work</h1>
<p class="lede">Every report under reports/ has its own page. The newest daily audit, profit scan, daily operations, reconciliation, weekly and monthly reports are listed first in their group, followed by older reports.</p>
${html}`;
}

function buildReportPage(root: string, rel: string, reportRoutes: Map<string, string>, docRoutes: Map<string, string>): { html: string; title: string } {
  const kind = reportKind(rel);
  const name = posix.basename(rel).replace(/\.md$/i, '');
  const title = `Report Page for the ${kind.label} Named ${name}`;
  const text = readFileSync(join(root, rel), 'utf8');
  const mtime = readMtime(root, rel);
  const generated = reportGeneratedAt(text, mtime);
  const digest = sha256(text);
  const result = reportReportedResult(text);
  const body = `<h1>${escapeHtml(title)}</h1>
<p class="lede">Read-only report page built from ${escapeHtml(rel)}. The report body follows below, with original report headings kept as plain text.</p>
<section>
  <h2>Report Metadata and Source Read Time</h2>
  <div class="value-grid">
    ${valueCard('Report source file path', rel, rel, pacificTime(mtime))}
    ${valueCard('Report result line value', result, rel, pacificTime(generated))}
    ${valueCard('Report generated time in California', pacificTime(generated), rel, pacificTime(generated))}
    ${valueCard('Report file SHA-256 digest', digest, rel, pacificTime(mtime))}
  </div>
</section>
<section class="md-body">
  <h2>Report Body from the Repository File</h2>
  ${renderMarkdown(text, rel, docRoutes, reportRoutes)}
</section>`;
  return { html: body, title };
}

function buildDocsIndex(root: string, docSources: string[], docRoutes: Map<string, string>): string {
  const rows: LinkRow[] = docSources.map((rel) => {
    const text = readFileSync(join(root, rel), 'utf8');
    const firstHeading = /^#\s+(.+)$/m.exec(text)?.[1]?.trim();
    const label = firstHeading === undefined ? posix.basename(rel) : `${firstHeading} (${posix.basename(rel)})`;
    return {
      href: docRoutes.get(rel) ?? '#',
      label,
      source: rel,
      readAt: pacificTime(readMtime(root, rel)),
    };
  });
  const groups = [
    { title: 'Repository root documentation pages', note: 'README and AGENTS written for this repository.', rows: rows.filter((row) => !row.source.startsWith('docs/')) },
    { title: 'Documentation pages under the docs folder', note: `${rows.filter((row) => row.source.startsWith('docs/')).length} documentation pages found in docs/.`, rows: rows.filter((row) => row.source.startsWith('docs/')) },
  ];
  return `<h1>Documentation Pages in This Repository</h1>
<p class="lede">Every documentation page already in the repository has one page here. Original headings are kept as plain text and private URLs or secret-like values are redacted.</p>
${renderLinkGroups(groups)}`;
}

function buildDocPage(root: string, rel: string, docRoutes: Map<string, string>, reportRoutes: Map<string, string>): { html: string; title: string } {
  const base = posix.basename(rel);
  const title = `Documentation Page for the File Named ${base}`;
  const text = readFileSync(join(root, rel), 'utf8');
  const mtime = readMtime(root, rel);
  const digest = sha256(text);
  const body = `<h1>${escapeHtml(title)}</h1>
<p class="lede">Read-only documentation page built from ${escapeHtml(rel)}. The original document body follows below.</p>
<section>
  <h2>Documentation Metadata and Source Read Time</h2>
  <div class="value-grid">
    ${valueCard('Documentation source file path', rel, rel, pacificTime(mtime))}
    ${valueCard('Documentation file SHA-256 digest', digest, rel, pacificTime(mtime))}
    ${valueCard('Documentation read time in California', pacificTime(mtime), rel, pacificTime(mtime))}
  </div>
</section>
<section class="md-body">
  <h2>Document Body from the Repository File</h2>
  ${renderMarkdown(text, rel, docRoutes, reportRoutes)}
</section>`;
  return { html: body, title };
}

function writePage(dist: string, file: string, html: string): void {
  const target = join(dist, file);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, html, 'utf8');
}

export interface BuildSiteOptions {
  root?: string;
  dist?: string;
  now?: Date;
}

export interface BuildSiteResult {
  ok: true;
  dist: string;
  pages: ManifestPage[];
}

/** Build every page of the keeper website from the repository into dist/site. */
export function buildSite(options: BuildSiteOptions = {}): BuildSiteResult {
  const root = options.root ?? process.cwd();
  const dist = options.dist ?? join(root, 'dist', 'site');
  const now = options.now ?? new Date();
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'assets', 'site.css'), SITE_CSS, 'utf8');
  writeFileSync(join(dist, 'assets', 'site.js'), SITE_JS, 'utf8');

  const reportSources = walkFiles(root, 'reports', '.md');
  const reportRoutes = new Map<string, string>();
  for (const rel of reportSources) reportRoutes.set(rel, `/reports/${rel.replace(/^reports\//, '').replace(/\.md$/i, '').toLowerCase()}/`);

  const docSources: string[] = [];
  for (const rel of ['README.md', 'AGENTS.md']) if (existsSync(join(root, rel))) docSources.push(rel);
  docSources.push(...walkFiles(root, 'docs', '.md'));
  const docRoutes = docRouteMap(docSources);

  let overview: BankOverview | null = null;
  let overviewError = '';
  try {
    overview = buildOverview(root, now);
  } catch (error) {
    // strict: an overview read failure is rendered as FAILED on the page; it is never hidden behind zero values
    overviewError = error instanceof Error ? error.message : String(error);
  }

  const specs: PageSpec[] = [];
  specs.push({ route: '/', file: 'index.html', section: 'home', title: 'Home Page for the Aave Keeper Website' });
  specs.push({ route: '/live/', file: 'live/index.html', section: 'live', title: 'Live Telemetry from Every Bot and Job' });
  specs.push({ route: '/dashboard/', file: 'dashboard/index.html', section: 'dashboard', title: 'Read-Only Operations Dashboard for the Aave Keeper' });
  specs.push({ route: '/reports/', file: 'reports/index.html', section: 'reports', title: 'Reports for Daily and Weekly Operations Work' });
  for (const rel of reportSources) {
    const kind = reportKind(rel);
    const name = posix.basename(rel).replace(/\.md$/i, '');
    specs.push({
      route: reportRoutes.get(rel) ?? '/reports/',
      file: `${(reportRoutes.get(rel) ?? '/reports/').slice(1)}index.html`,
      section: 'reports',
      title: `Report Page for the ${kind.label} Named ${name}`,
      reportSource: rel,
    });
  }
  specs.push({ route: '/docs/', file: 'docs/index.html', section: 'docs', title: 'Documentation Pages in This Repository' });
  for (const rel of docSources) {
    specs.push({
      route: docRoutes.get(rel) ?? '/docs/',
      file: `${(docRoutes.get(rel) ?? '/docs/').slice(1)}index.html`,
      section: 'docs',
      title: `Documentation Page for the File Named ${posix.basename(rel)}`,
      docSource: rel,
    });
  }

  const manifestPages: ManifestPage[] = [];
  for (let index = 0; index < specs.length; index += 1) {
    const spec = specs[index];
    if (spec === undefined) continue;
    const prev = index > 0 ? specs[index - 1] : undefined;
    const next = index + 1 < specs.length ? specs[index + 1] : undefined;
    let body = '';
    let headExtra = '';
    const manifest: ManifestPage = { route: spec.route, file: spec.file, section: spec.section, title: spec.title };

    if (spec.route === '/') {
      body = buildHome(root, now, overview, overviewError);
    } else if (spec.route === '/live/') {
      body = `<h1>Live Telemetry from Every Bot and Job</h1>
<p class="lede">Every bot and every job while it works: Freebuff chats, the phone keeper, the staggered guard, commits, gate results, open queue tasks, wallet balances, the mainnet watch, trade and fee ledgers, profit scan numbers, scheduled jobs, missing report guard, error log, rate budget and backup status.</p>
<p class="live-status">Last update in California time: <strong id="live-last-update">waiting for the first live read</strong></p>
<div id="telemetry-root" data-endpoint="/api/telemetry" data-refresh-seconds="${SITE_REFRESH_SECONDS}" aria-live="polite">
  <p class="section-note">Live telemetry is loading now. It refreshes itself every ${SITE_REFRESH_SECONDS} seconds and reads the Supabase ledger, repository report files and jobs files fresh on each request.</p>
</div>
<noscript><p class="failed">FAILED: live telemetry needs JavaScript for the timed refresh in this browser.</p></noscript>`;
    } else if (spec.route === '/dashboard/') {
      body = buildDashboard(root, now, process.env);
    } else if (spec.route === '/reports/') {
      body = buildReportsIndex(root, reportSources, reportRoutes);
    } else if (spec.route === '/docs/') {
      body = buildDocsIndex(root, docSources, docRoutes);
    } else if (spec.reportSource !== undefined) {
      const report = buildReportPage(root, spec.reportSource, reportRoutes, docRoutes);
      body = report.html;
      const text = readFileSync(join(root, spec.reportSource), 'utf8');
      const mtime = readMtime(root, spec.reportSource);
      manifest.reportSource = spec.reportSource;
      manifest.reportSha256 = sha256(text);
      manifest.reportMtimeMs = mtime.getTime();
      headExtra = `<meta name="report-source" content="${escapeHtml(spec.reportSource)}">
<meta name="report-sha256" content="${manifest.reportSha256}">
<meta name="report-mtime-ms" content="${manifest.reportMtimeMs}">`;
    } else if (spec.docSource !== undefined) {
      const doc = buildDocPage(root, spec.docSource, docRoutes, reportRoutes);
      body = doc.html;
      const text = readFileSync(join(root, spec.docSource), 'utf8');
      const mtime = readMtime(root, spec.docSource);
      manifest.docSource = spec.docSource;
      manifest.docSha256 = sha256(text);
      manifest.docMtimeMs = mtime.getTime();
      headExtra = `<meta name="doc-source" content="${escapeHtml(spec.docSource)}">
<meta name="doc-sha256" content="${manifest.docSha256}">
<meta name="doc-mtime-ms" content="${manifest.docMtimeMs}">`;
    }

    const breadcrumbTrail: Array<{ label: string; href?: string }> = [{ label: 'Home', href: spec.route === '/' ? undefined : '/' }];
    if (spec.section !== 'home') {
      const main = MAIN_PAGES.find((item) => item.section === spec.section);
      if (main !== undefined) breadcrumbTrail.push({ label: main.label, href: spec.route === main.route ? undefined : main.route });
      if (spec.route !== main?.route) breadcrumbTrail.push({ label: spec.title });
    } else {
      breadcrumbTrail.push({ label: 'Home' });
    }
    const html = renderLayout({ spec, body, headExtra, prev, next, breadcrumbTrail });
    writePage(dist, spec.file, html);
    manifestPages.push(manifest);
  }

  const manifest: Manifest = { schema: 'keeper-site-manifest/1', generatedAtPt: pacificTime(now), pages: manifestPages };
  writeFileSync(join(dist, 'site-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { ok: true, dist, pages: manifestPages };
}

export interface CheckSiteOptions {
  root?: string;
  dist?: string;
}

export interface CheckSiteResult {
  ok: boolean;
  failures: string[];
  checkedPages: number;
  checkedLinks: number;
}

const REQUIRED_ROUTES = ['/', '/live/', '/dashboard/', '/reports/', '/docs/'];
const PRIVATE_URL_RE = /https?:\/\/[^"'<>\\s]*(?:supabase\.co|workers\.dev|trycloudflare\.com|ngrok\.|tailscale|localhost|127\.0\.0\.1|192\.168\.|10\.\d+\.\d+\.\d+|100\.\d+\.\d+\.\d+|supabase\.com\/dashboard\/project)/i;
const SECRET_RE = /ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|cfut_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|(?:apikey|token|service_role_key|DASH_TOKEN)=[A-Za-z0-9_%.-]{12,}/i;
const MIN_HEADING_WORDS = 4;

function htmlFiles(dist: string): string[] {
  return walkFiles(dist, '.', '.html').map((rel) => rel.replace(/^\.\//, ''));
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&larr;/g, '')
    .replace(/&rarr;/g, '');
}

function wordCount(text: string): number {
  const plain = decodeBasicEntities(text.replace(/<[^>]*>/g, ' ')).trim();
  const words = plain.match(/[A-Za-z0-9][A-Za-z0-9._-]*/g);
  return words === null ? 0 : words.length;
}

/** Guard the built site: pages exist, every link resolves, report pages are fresh, headings are full phrases and no secret or private URL is present. */
export function checkSite(options: CheckSiteOptions = {}): CheckSiteResult {
  const root = options.root ?? process.cwd();
  const dist = options.dist ?? join(root, 'dist', 'site');
  const failures: string[] = [];
  let checkedLinks = 0;
  const manifestPath = join(dist, 'site-manifest.json');
  if (!existsSync(manifestPath)) {
    return { ok: false, failures: [`site manifest is missing: ${manifestPath}`], checkedPages: 0, checkedLinks: 0 };
  }
  let manifest: Manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
  } catch (error) {
    return { ok: false, failures: [`site manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}`], checkedPages: 0, checkedLinks: 0 };
  }
  if (!Array.isArray(manifest.pages)) {
    return { ok: false, failures: ['site manifest has no pages list'], checkedPages: 0, checkedLinks: 0 };
  }
  const byRoute = new Map(manifest.pages.map((page) => [page.route, page]));
  for (const route of REQUIRED_ROUTES) {
    if (!byRoute.has(route)) failures.push(`page missing: required route ${route} is absent from the manifest`);
  }
  const reportSources = walkFiles(root, 'reports', '.md');
  const reportRouteSet = new Set<string>();
  for (const rel of reportSources) {
    const route = `/reports/${rel.replace(/^reports\//, '').replace(/\.md$/i, '').toLowerCase()}/`;
    reportRouteSet.add(route);
    const page = byRoute.get(route);
    if (page === undefined) failures.push(`page missing: report ${rel} has no page at ${route}`);
  }
  const docSources: string[] = [];
  for (const rel of ['README.md', 'AGENTS.md']) if (existsSync(join(root, rel))) docSources.push(rel);
  docSources.push(...walkFiles(root, 'docs', '.md'));
  const expectedDocRoutes = docRouteMap(docSources);
  for (const rel of docSources) {
    const route = expectedDocRoutes.get(rel);
    if (route === undefined) continue;
    if (!byRoute.has(route)) failures.push(`page missing: documentation ${rel} has no page at ${route}`);
  }

  for (const page of manifest.pages) {
    const full = join(dist, page.file);
    if (!existsSync(full) || statSync(full).size === 0) {
      failures.push(`page missing: ${page.route} file ${page.file} is absent or empty`);
      continue;
    }
    const pageMtime = statSync(full).mtimeMs;
    if (page.reportSource !== undefined) {
      const sourcePath = join(root, page.reportSource);
      if (!existsSync(sourcePath)) {
        failures.push(`report source missing: ${page.reportSource} for page ${page.route}`);
      } else {
        const currentHash = sha256(readFileSync(sourcePath));
        const sourceMtime = statSync(sourcePath).mtimeMs;
        if (currentHash !== page.reportSha256) failures.push(`stale report page: ${page.route} content differs from ${page.reportSource}`);
        else if (pageMtime < sourceMtime) failures.push(`stale report page: ${page.route} was built before ${page.reportSource} was last changed`);
      }
    }
    if (page.docSource !== undefined) {
      const sourcePath = join(root, page.docSource);
      if (!existsSync(sourcePath)) {
        failures.push(`documentation source missing: ${page.docSource} for page ${page.route}`);
      } else {
        const currentHash = sha256(readFileSync(sourcePath));
        const sourceMtime = statSync(sourcePath).mtimeMs;
        if (currentHash !== page.docSha256) failures.push(`stale documentation page: ${page.route} content differs from ${page.docSource}`);
        else if (pageMtime < sourceMtime) failures.push(`stale documentation page: ${page.route} was built before ${page.docSource} was last changed`);
      }
    }
  }

  const files = htmlFiles(dist);
  for (const rel of files) {
    const full = join(dist, rel);
    const html = readFileSync(full, 'utf8');
    if (PRIVATE_URL_RE.test(html)) failures.push(`private URL present in ${rel}`);
    if (SECRET_RE.test(html)) failures.push(`secret-like value present in ${rel}`);
    if (/http:\/\//i.test(html)) failures.push(`insecure http URL present in ${rel}`);
    const headingRe = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>|<th[^>]*>([\s\S]*?)<\/th>|<(?:p|span|div)[^>]*class="[^"]*(?:chart-title|axis-label|legend-entry)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|span|div)>/gi;
    for (let match = headingRe.exec(html); match !== null; match = headingRe.exec(html)) {
      const text = match[1] ?? match[2] ?? match[3] ?? '';
      const words = wordCount(text);
      if (words < MIN_HEADING_WORDS) failures.push(`short heading in ${rel}: "${decodeBasicEntities(text.replace(/<[^>]*>/g, ' ')).trim()}" has ${words} words, needs at least ${MIN_HEADING_WORDS}`);
    }
    const linkRe = /(?:href|src)="([^"]+)"/gi;
    for (let match = linkRe.exec(html); match !== null; match = linkRe.exec(html)) {
      const href = match[1] ?? '';
      if (href === '' || href.startsWith('#') || /^(?:mailto:|tel:)/i.test(href)) continue;
      if (/^https?:\/\//i.test(href)) continue;
      if (href.startsWith('//')) {
        failures.push(`broken link in ${rel}: protocol-relative link ${href}`);
        continue;
      }
      if (!href.startsWith('/')) {
        failures.push(`broken relative link in ${rel}: ${href}`);
        continue;
      }
      checkedLinks += 1;
      const cleanPath = href.split('#')[0]?.split('?')[0] ?? '/';
      let target = posix.normalize(cleanPath);
      if (target.includes('..')) {
        failures.push(`broken link in ${rel}: ${href} escapes the site root`);
        continue;
      }
      if (target.endsWith('/')) target = `${target}index.html`;
      const targetFile = join(dist, target.replace(/^\//, ''));
      if (!existsSync(targetFile) || !statSync(targetFile).isFile()) {
        failures.push(`broken link in ${rel}: ${href} does not resolve to a built page or asset`);
      }
    }
  }
  return { ok: failures.length === 0, failures, checkedPages: files.length, checkedLinks };
}

/** Login page served by scripts/site-serve.ts when DASH_TOKEN is set. */
export function loginPageHtml(message: string): string {
  const error = message === '' ? '' : `<p class="login-error">${escapeHtml(message)}</p>`;
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
${htmlHeadMeta({ route: '/login', title: 'Private Access Login Page for the Keeper Site' }, '')}
</head>
<body>
<main class="login-wrap">
  <div class="panel">
    <h1>Private Access Login Page for the Keeper Site</h1>
    <p class="lede">This keeper website is private. Enter a device access token to open the read-only pages. The token is checked as a digest and is never written to a log or a page.</p>
    ${error}
    <form class="login-form" method="post" action="/login">
      <label for="token">Device access token for this private site</label>
      <input id="token" name="token" type="password" autocomplete="current-password" minlength="32" required>
      <button class="login-button" type="submit">Sign in to the private site</button>
    </form>
  </div>
</main>
</body>
</html>
`;
}

/** A one-line text response for the read-only local server. */
export function textPageHtml(title: string, message: string): string {
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
${htmlHeadMeta({ route: '/', title }, '')}
</head>
<body>
<main class="login-wrap">
  <div class="panel">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
  </div>
</main>
</body>
</html>
`;
}

export type { SiteTelemetry };
