/**
 * Ingests the documentation of every external service the keeper uses.
 *
 *   npm run docs:api
 *
 * For each source it prefers the published full corpus (`llms-full.txt`) and
 * splits it into one file per page; when a site has no usable corpus it falls
 * back to fetching every Markdown page linked from its `llms.txt`. Output goes
 * to `docs/api/<service>/`, each with its own INDEX.md.
 *
 * Etherscan is handled by `scripts/etherscan-docs.ts` (docs/etherscan/) because
 * it was the first and its layout is the reference for the others.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface Source {
  name: string;
  /** What this service is used for in this repo. */
  purpose: string;
  index: string;
  full?: string;
}

const SOURCES: Source[] = [
  {
    name: 'aave',
    purpose: 'Lending pool: positions, health factors, liquidateCall, close factor',
    index: 'https://docs.aave.com/llms.txt',
  },
  {
    name: 'balancer',
    purpose: 'V2 Vault flash loans used to fund each liquidation',
    index: 'https://docs.balancer.fi/llms.txt',
    full: 'https://docs.balancer.fi/llms-full.txt',
  },
  {
    name: 'uniswap',
    purpose: 'V3 SwapRouter02 exactInput, used to convert seized collateral',
    index: 'https://docs.uniswap.org/llms.txt',
    full: 'https://docs.uniswap.org/llms-full.txt',
  },
  {
    name: 'base',
    purpose: 'Chain, RPC behaviour, gas market, block times',
    index: 'https://docs.base.org/llms.txt',
    full: 'https://docs.base.org/llms-full.txt',
  },
];

const OUT = 'docs/api';

interface Page {
  title: string;
  url: string;
  slug: string;
  group: string;
  body: string;
}

async function fetchText(url: string): Promise<string | undefined> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
    if (!response.ok) return undefined;
    return await response.text();
  // strict: an unreachable reference page is skipped by the ingester
  } catch {
    return undefined;
  }
}

function slugFor(url: string): string {
  const path = url
    .replace(/^https?:\/\/[^/]+\/?/, '')
    .replace(/\.md$/, '')
    .replace(/\/$/, '');
  return path === '' ? 'index' : path.replace(/\//g, '__');
}

function groupFor(url: string): string {
  const path = url.replace(/^https?:\/\/[^/]+\/?/, '').split('/');
  return path.length > 1 ? path[0] : 'root';
}

/**
 * Pages in a full corpus: `# Title`, optionally a blank line, then `Source: url`.
 * Base and Etherscan put the blank line there; Aave/Balancer do not.
 */
function parseFull(full: string): Page[] {
  const marks = [...full.matchAll(/^# (.+)\r?\n\s*Source:\s*(\S+)\r?\n/gm)];
  const pages: Page[] = [];
  marks.forEach((mark, position) => {
    const start = (mark.index ?? 0) + mark[0].length;
    const end = position + 1 < marks.length ? (marks[position + 1].index ?? full.length) : full.length;
    const body = full
      .slice(start, end)
      .replace(/\n---\s*$/, '')
      .trim();
    if (body === '') return;
    const url = mark[2].trim();
    pages.push({ title: mark[1].trim(), url, slug: slugFor(url), group: groupFor(url), body });
  });
  return pages;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

function pageFromMarkdown(url: string, markdown: string): Page | undefined {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  if (body === '') return undefined;
  const title = (body.match(/^#\s+(.+)$/m)?.[1] ?? new URL(url).pathname).trim();
  return { title, url, slug: slugFor(url), group: groupFor(url), body };
}

function indexMarkdown(source: Source, pages: Page[], mode: string, at: string): string {
  const groups = new Map<string, Page[]>();
  for (const page of pages) {
    const list = groups.get(page.group) ?? [];
    list.push(page);
    groups.set(page.group, list);
  }

  const lines = [
    `# ${source.name} documentation index`,
    '',
    `Ingested ${at} from ${source.index} (${mode}) — ${pages.length} pages.`,
    `Used here for: ${source.purpose}.`,
    'Regenerate with `npm run docs:api`.',
    '',
  ];
  for (const group of [...groups.keys()].sort()) {
    lines.push(`## ${group}`, '', '| Page | Source | File |', '| --- | --- | --- |');
    for (const page of groups.get(group)!.sort((a, b) => a.title.localeCompare(b.title))) {
      const sourcePath = page.url.replace(/^https?:\/\/[^/]+/, '');
      lines.push(`| ${page.title.replace(/\|/g, '\\|')} | [\`${sourcePath}\`](${page.url}) | \`pages/${page.slug}.md\` |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

async function ingest(source: Source): Promise<{ pages: number; mode: string }> {
  const index = await fetchText(source.index);
  if (index === undefined) throw new Error(`${source.name}: index fetch failed (${source.index})`);

  let pages: Page[] = [];
  let mode = 'pages';

  if (source.full !== undefined) {
    const full = await fetchText(source.full);
    if (full !== undefined && full.length > index.length) {
      const parsed = parseFull(full);
      if (parsed.length >= 5) {
        pages = parsed;
        mode = 'full corpus';
      }
    }
  }

  if (pages.length === 0) {
    // Some indexes link the page without `.md` even though the site serves it
    // (Uniswap does). Normalise every documentation link to its Markdown URL.
    const urls = [
      ...new Set(
        [...index.matchAll(/\((https?:\/\/[^)\s]+)\)/g)]
          .map((match) => match[1])
          .filter((raw) => /\/docs\//.test(raw) || /^https?:\/\/docs\./.test(raw) || /^https?:\/\/developers\./.test(raw))
          .map((raw) => {
            const url = new URL(raw);
            url.hash = '';
            url.search = '';
            if (!url.pathname.endsWith('.md')) url.pathname = `${url.pathname.replace(/\/$/, '')}.md`;
            return url.toString();
          }),
      ),
    ];
    if (urls.length === 0) throw new Error(`${source.name}: index lists no documentation links and the corpus was unusable`);
    const fetched = await mapLimit(urls, 6, async (url) => {
      const markdown = await fetchText(url);
      return markdown === undefined ? undefined : pageFromMarkdown(url, markdown);
    });
    pages = fetched.filter((page): page is Page => page !== undefined);
  }

  if (pages.length === 0) throw new Error(`${source.name}: nothing parsed; refusing to write an empty corpus`);

  const dir = join(OUT, source.name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'pages'), { recursive: true });

  const used = new Set<string>();
  for (const page of pages) {
    let slug = page.slug;
    for (let n = 2; used.has(slug); n += 1) slug = `${page.slug}-${n}`;
    used.add(slug);
    // Bodies frequently open with their own H1 — sometimes twice, when the site
    // emits the title both as a heading and as page metadata. Strip every
    // leading H1 so each file has exactly one.
    const titleLine = `# ${page.title}`.trim();
    const body = page.body
      .replace(/^(?:#\s+.*\r?\n+)+/, '')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== titleLine)
      .join('\n')
      .trim();
    writeFileSync(join(dir, 'pages', `${slug}.md`), `# ${page.title}\n\n${body}\n`);
  }

  writeFileSync(join(dir, 'llms.txt'), index);
  writeFileSync(join(dir, 'INDEX.md'), `${indexMarkdown(source, pages, mode, new Date().toISOString().slice(0, 10))}\n`);
  return { pages: pages.length, mode };
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  let failed = 0;

  for (const source of SOURCES) {
    try {
      const result = await ingest(source);
      console.log(`${source.name.padEnd(10)} ${String(result.pages).padStart(4)} pages (${result.mode})`);
    } catch (err) {
      failed += 1;
      console.error(`${source.name.padEnd(10)} FAILED: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (failed > 0) {
    console.error(`${failed} source(s) failed; the others were written and their old copies left untouched`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error('api docs ingest failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
