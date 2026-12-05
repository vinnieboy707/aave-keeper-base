/**
 * Ingests the Etherscan documentation into docs/etherscan/.
 *
 *   npm run docs:etherscan
 *
 * Downloads the index (llms.txt) and the full corpus (llms-full.txt), then
 * splits the corpus into one Markdown file per page under docs/etherscan/pages/
 * and regenerates INDEX.md. The corpus is committed so answers about the API do
 * not depend on the network, and so a wrong claim can be checked against the
 * source rather than remembered.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://docs.etherscan.io';
const OUT = 'docs/etherscan';
const PAGES = join(OUT, 'pages');

interface Page {
  url: string;
  title: string;
  slug: string;
  group: string;
  body: string;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`);
  return response.text();
}

/**
 * Each page in llms-full.txt is `# Title` immediately followed by
 * `Source: <url>`, then the body. Splitting on `Source:` shifts every title
 * onto the previous page, so the boundary is the heading+source pair itself.
 */
function parse(full: string): Page[] {
  const marks = [...full.matchAll(/^# (.+)\r?\nSource:\s*(\S+)\r?\n/gm)];
  const pages: Page[] = [];
  const used = new Set<string>();

  marks.forEach((mark, position) => {
    const start = (mark.index ?? 0) + mark[0].length;
    const end = position + 1 < marks.length ? (marks[position + 1].index ?? full.length) : full.length;
    const body = full
      .slice(start, end)
      .replace(/\n---\s*$/, '')
      .trim();
    if (body === '') return;

    const title = mark[1].trim();
    const url = mark[2].trim();
    const path = url.replace(`${BASE}/`, '').replace(/\/$/, '');
    const parts = path.split('/');

    let slug = path === '' ? 'index' : path.replace(/\//g, '__');
    for (let n = 2; used.has(slug); n += 1) slug = `${path.replace(/\//g, '__')}-${n}`;
    used.add(slug);

    pages.push({
      url,
      title,
      slug,
      group: parts.length > 1 ? parts[0] : 'root',
      body,
    });
  });

  return pages;
}

function indexMarkdown(pages: Page[], generatedAt: string): string {
  const groups = new Map<string, Page[]>();
  for (const page of pages) {
    const list = groups.get(page.group) ?? [];
    list.push(page);
    groups.set(page.group, list);
  }

  const lines = [
    '# Etherscan API documentation index',
    '',
    `Ingested from ${BASE}/llms-full.txt on ${generatedAt} — ${pages.length} pages.`,
    'One file per page in `pages/`; regenerate with `npm run docs:etherscan`.',
    '',
    'Base (8453) availability with a free key is measured, not assumed: only the',
    '`contract` module works (`getabi`, `getsourcecode`, `verifysourcecode`).',
    'Account, logs, proxy, stats and nametag calls answer `NOTOK`. See',
    '`docs/KEYS.md` for the probe results.',
    '',
  ];

  for (const group of [...groups.keys()].sort()) {
    lines.push(`## ${group}`, '', '| Page | Source | File |', '| --- | --- | --- |');
    for (const page of groups.get(group)!.sort((a, b) => a.title.localeCompare(b.title))) {
      const source = page.url.replace(BASE, '');
      lines.push(`| ${page.title.replace(/\|/g, '\\|')} | [\`${source}\`](${page.url}) | \`pages/${page.slug}.md\` |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

async function main(): Promise<void> {
  const [index, full] = await Promise.all([fetchText(`${BASE}/llms.txt`), fetchText(`${BASE}/llms-full.txt`)]);
  const pages = parse(full);
  if (pages.length === 0) throw new Error('parsed no pages from llms-full.txt; refusing to write an empty corpus');

  mkdirSync(OUT, { recursive: true });
  if (readdirSync(OUT).includes('pages')) rmSync(PAGES, { recursive: true, force: true });
  mkdirSync(PAGES, { recursive: true });

  for (const page of pages) {
    writeFileSync(join(PAGES, `${page.slug}.md`), `# ${page.title}\n\n${page.body}\n`);
  }
  writeFileSync(join(OUT, 'llms.txt'), index);
  writeFileSync(join(OUT, 'llms-full.txt'), full);
  writeFileSync(join(OUT, 'INDEX.md'), `${indexMarkdown(pages, new Date().toISOString().slice(0, 10))}\n`);

  const groups = new Set(pages.map((page) => page.group));
  console.log(`ingested ${pages.length} pages across ${groups.size} groups into ${PAGES}`);
  console.log(`index: ${OUT}/INDEX.md, raw: ${OUT}/llms-full.txt (${full.length} bytes)`);
}

main().catch((err: unknown) => {
  console.error('docs ingest failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
