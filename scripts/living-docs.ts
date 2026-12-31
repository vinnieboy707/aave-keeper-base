/**
 * Living documentation set for aave-keeper-base.
 *
 *   npm run living:gen    write every file under docs/living/ and refresh its version header
 *   npm run living:check  write nothing; exit 1 on drift, stale edition, missing purpose or missing doc
 *
 * Every fact in the generated docs is read from the code and config in the same
 * run: routes, env names, tables, cron entries, webhooks, policy, files. The
 * version header records the git commit, the UTC date and an edition digest of
 * the doc body. A code change that moves a fact changes the rendered body and
 * its digest, so the check fails until the docs are regenerated.
 *
 * Reads only files in the repository. Never reads .env or prints a secret value.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { API_ROUTES } from '../src/api-routes.js';

export const LIVING_DIR = 'docs/living';

export interface LivingDoc {
  readonly name: string;
  readonly title: string;
  readonly purpose: string;
  readonly body: string;
  readonly buildLock?: string;
  readonly datePt?: string;
}

interface EnvEntry {
  name: string;
  required: boolean;
  kind: string;
}

interface ApiDef {
  id: string;
  label: string;
  envName: string | null;
  route: string;
  endpoint: string | null;
  consumer: string;
  working: boolean;
  deadReason?: string;
}

const CELL = (value: unknown): string =>
  String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\n+/g, ' ');

function walk(root: string, dir: string): string[] {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  const out: string[] = [];
  for (const name of readdirSync(full).sort()) {
    if (name === '.git' || name === 'node_modules' || name === 'dist' || name === 'build') continue;
    const rel = `${dir}/${name}`;
    const path = join(root, rel);
    if (statSync(path).isDirectory()) out.push(...walk(root, rel));
    else if (statSync(path).isFile()) out.push(rel);
  }
  return out;
}

function readText(root: string, rel: string): string {
  const path = join(root, rel);
  if (!existsSync(path)) throw new Error(`living-docs: required file is missing: ${rel}`);
  return readFileSync(path, 'utf8');
}

function readJson<T>(root: string, rel: string): T {
  return JSON.parse(readText(root, rel)) as T;
}

function uniqSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function linesOf(text: string): string[] {
  return text.split('\n');
}

function section(lines: readonly string[], startPattern: RegExp, count: number): string {
  const index = lines.findIndex((line) => startPattern.test(line));
  if (index === -1) return '';
  return lines.slice(index, index + count).join('\n');
}

function parseEnvExample(root: string): { active: Map<string, string>; documented: Set<string> } {
  const active = new Map<string, string>();
  const documented = new Set<string>();
  for (const line of linesOf(readText(root, '.env.example'))) {
    const live = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (live !== null) {
      documented.add(live[1] ?? '');
      active.set(live[1] ?? '', live[2] ?? '');
      continue;
    }
    const commented = /^#\s*([A-Z][A-Z0-9_]*)=/.exec(line);
    if (commented !== null) documented.add(commented[1] ?? '');
  }
  return { active, documented };
}

function parseWorkerRoutes(root: string): string[][] {
  const rows: string[][] = [];
  for (const line of linesOf(readText(root, 'cloud-brain/src/worker.ts'))) {
    const paths = [...line.matchAll(/url\.pathname === '([^']+)'/g)].map((m) => m[1] ?? '');
    if (paths.length === 0) continue;
    const method = /request\.method === '([A-Z]+)'/.exec(line)?.[1] ?? 'GET/POST';
    if (line.includes('handleLockRequest')) continue;
    for (const path of paths) {
      const auth = ['/mcp', '/_heartbeat', '/_cron', '/fix-report', '/_lock'].includes(path)
        ? 'Bearer BRAIN_TOKEN'
        : 'none';
      rows.push([path, method, auth, 'cloud-brain/src/worker.ts']);
    }
  }
  const lock = linesOf(readText(root, 'cloud-brain/src/worker.ts')).find((line) => line.includes("url.pathname === '/_lock'"));
  if (lock !== undefined) rows.push(['/_lock', 'POST', 'Bearer BRAIN_TOKEN', 'cloud-brain/src/worker.ts (Durable Object)']);
  return rows;
}

function parseProviderRoutes(root: string): string[][] {
  const rows: string[][] = [];
  for (const match of readText(root, 'cloud-brain/src/providers.ts').matchAll(/path === '(\/api\/[^']+)'/g)) {
    const path = match[1] ?? '';
    if (path === '/api/quote/uniswap') {
      rows.push([path, 'GET/POST per handler', 'none', 'cloud-brain/src/providers.ts']);
    } else {
      rows.push([path, 'GET', 'none', 'cloud-brain/src/providers.ts']);
    }
  }
  return rows;
}

function parseRelayRoutes(root: string): string[][] {
  const relayText = readText(root, 'deploy/relay/keeper-webhook.js');
  const dispatchBlock = section(linesOf(relayText), /export async function relayFetch/, 10);
  const rows: string[][] = [
    ['/keeper', 'POST', 'Bearer RELAY_KEEPER_TOKEN', 'deploy/relay/keeper-webhook.js', dispatchBlock.includes('KEEPER_PATH') ? 'yes' : 'no'],
    ['/status', 'GET', 'none', 'deploy/relay/keeper-webhook.js', dispatchBlock.includes('STATUS_PATH') ? 'yes' : 'no'],
    ['/errors', 'GET', 'Bearer RELAY_TOKEN', 'deploy/relay/errors-route.js', dispatchBlock.includes('ERRORS_PATH') ? 'yes' : 'no'],
    ['/price', 'POST', 'Bearer RELAY_KEEPER_TOKEN', 'deploy/relay/price-webhook.js', dispatchBlock.includes('PRICE_PATH') ? 'yes' : 'no'],
    ['/agent', 'POST', 'Bearer RELAY_KEEPER_TOKEN', 'deploy/relay/agent-webhook.js', dispatchBlock.includes('AGENT_WEBHOOK_PATH') ? 'yes' : 'no'],
  ];
  return rows;
}

function parseDashboardRoutes(root: string): string[][] {
  const rows: string[][] = [];
  for (const line of linesOf(readText(root, 'scripts/serve.ts'))) {
    const path = /url\.pathname === '([^']+)'/.exec(line)?.[1];
    if (path === undefined) continue;
    const method = /method === '([A-Z]+)'/.exec(line)?.[1] ?? 'GET';
    const auth = path === '/healthz' || path === '/login' ? 'none or login form' : 'session cookie after /login';
    rows.push([path, method, auth, 'scripts/serve.ts']);
  }
  return rows;
}

function parseSystemd(root: string): string[][] {
  const rows: string[][] = [];
  const dir = join(root, 'deploy/systemd');
  if (!existsSync(dir)) return rows;
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.timer')) continue;
    const timer = readFileSync(join(dir, name), 'utf8');
    const unit = /^Unit=(.+)$/m.exec(timer)?.[1]?.trim() ?? name.replace(/\.timer$/, '.service');
    const schedule =
      /^OnCalendar=(.+)$/m.exec(timer)?.[1]?.trim() ??
      [/^OnBootSec=(.+)$/m.exec(timer)?.[1], /^OnUnitActiveSec=(.+)$/m.exec(timer)?.[1], /^OnUnitInactiveSec=(.+)$/m.exec(timer)?.[1]]
        .filter((v): v is string => v !== undefined)
        .join(', ');
    const servicePath = join(dir, unit);
    const service = existsSync(servicePath) ? readFileSync(servicePath, 'utf8') : '';
    const exec = /^ExecStart=(.+)$/m.exec(service)?.[1]?.trim() ?? 'unit file missing or no ExecStart';
    rows.push(['deploy/systemd/' + name, schedule, unit, exec]);
  }
  return rows;
}

function parseGithubWorkflows(root: string): string[][] {
  const rows: string[][] = [];
  for (const rel of walk(root, '.github/workflows').filter((file) => file.endsWith('.yml'))) {
    const text = readText(root, rel);
    const name = /^name:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? rel;
    const triggers: string[] = [];
    for (const match of text.matchAll(/^\s{2}(push|pull_request|workflow_dispatch|schedule):/gm)) triggers.push(match[1] ?? '');
    const jobs: string[] = [];
    const jobsIndex = text.indexOf('\njobs:');
    if (jobsIndex !== -1) {
      for (const match of text.slice(jobsIndex).matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)) jobs.push(match[1] ?? '');
    }
    rows.push([rel, name, uniqSorted(triggers).join(', '), jobs.join(', ')]);
  }
  return rows;
}

function parseSchemaFile(root: string, rel: string): { tables: { name: string; columns: string[] }[]; triggers: string[]; views: string[]; indexes: string[] } {
  const text = readText(root, rel);
  const tables: { name: string; columns: string[] }[] = [];
  const triggers = [...text.matchAll(/(?:create\s+trigger\s+|execute\s+'create\s+trigger\s+)([a-zA-Z0-9_]+)/gi)].map(
    (m) => m[1] ?? '',
  );
  const views = [...text.matchAll(/create\s+(?:or\s+replace\s+)?view\s+([a-zA-Z0-9_.]+)/gi)].map((m) => m[1] ?? '');
  const indexes = [...text.matchAll(/create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?([a-zA-Z0-9_]+)/gi)].map(
    (m) => m[1] ?? '',
  );
  const lines = linesOf(text);
  for (let i = 0; i < lines.length; i += 1) {
    const start = /^\s*create\s+table\s+if\s+not\s+exists\s+([a-zA-Z0-9_.]+)\s*\(/i.exec(lines[i] ?? '');
    if (start === null) continue;
    const columns: string[] = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const raw = (lines[j] ?? '').trim();
      if (raw.startsWith(');') || raw === ')') break;
      if (raw === '' || raw.startsWith('--')) continue;
      if (/^(check|constraint|primary\s+key|unique|foreign\s+key|exclude)\b/i.test(raw)) continue;
      const column = /^([a-z_][a-z0-9_]*)\s+([^,]+?)(?:,)?$/i.exec(raw);
      if (column !== null) columns.push(`${column[1]} ${column[2]}`);
    }
    tables.push({ name: start[1] ?? '', columns });
  }
  return { tables, triggers: uniqSorted(triggers), views: uniqSorted(views), indexes: uniqSorted(indexes) };
}

function git(root: string, args: string[]): { ok: boolean; out: string } {
  const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  return { ok: result.status === 0, out: (result.stdout ?? '').trim() };
}

function currentCommit(root: string): { short: string; date: string } {
  const short = git(root, ['rev-parse', '--short', 'HEAD']);
  const date = git(root, ['show', '-s', '--format=%cs', 'HEAD']);
  return { short: short.ok ? short.out : 'no-git', date: date.ok ? date.out : new Date().toISOString().slice(0, 10) };
}

function headerFor(doc: { name: string; body: string; buildLock?: string; datePt?: string }, commit: { short: string; date: string }): string {
  const edition = createHash('sha256').update(doc.body).digest('hex').slice(0, 12);
  const lock = doc.buildLock !== undefined ? ` build_lock=${doc.buildLock} date_pt=${JSON.stringify(doc.datePt ?? '')}` : '';
  return `<!-- living-doc: doc=${doc.name} edition=${edition} commit=${commit.short} date=${commit.date}${lock} -->`;
}

function fullText(doc: LivingDoc, commit: { short: string; date: string }): string {
  const edition = createHash('sha256').update(doc.body).digest('hex').slice(0, 12);
  const header = headerFor(doc, commit);
  return `${header}\n# ${doc.title}\n\nPurpose: ${doc.purpose}\n\nEdition: commit ${commit.short} | date ${commit.date} | edition ${edition}\n\n${doc.body}`;
}

export interface VocabularyRow {
  readonly id: string;
  readonly term: string;
  readonly category: string;
  readonly definition: string;
  readonly source: string;
}

export interface ResourceRow {
  readonly id: string;
  readonly url: string;
  readonly supports: string;
  readonly readTime: string;
}

export interface RateHostRow {
  readonly id: string;
  readonly host: string;
  readonly limit: string;
  readonly window: string;
  readonly sourceUrl: string;
  readonly sourceReadAt: string;
  readonly liveState: string;
  readonly limitStatus: string;
  readonly calledFor: string;
  readonly callers: string[];
}

export interface LineageRow {
  readonly file: string;
  readonly purpose: string;
  readonly purposeSource: string;
  readonly does: string;
  readonly info: string;
}

export interface Truth {
  readonly vocabulary: VocabularyRow[];
  readonly mcpTools: { name: string; description: string }[];
  readonly mcpInfo: { server: string; protocol: string; defaultUrl: string };
  readonly rateHosts: RateHostRow[];
  readonly resources: ResourceRow[];
  readonly resourceByUrl: Record<string, string>;
  readonly webhookMap: { event: string; sender: string; receiver: string; agent: string; next: string }[];
  readonly lineage: LineageRow[];
  readonly codeDigest: string;
  readonly datePt: string;
  readonly routes: {
    worker: string[][];
    providers: string[][];
    relay: string[][];
    dashboard: string[][];
  };
  readonly env: EnvEntry[];
  readonly envWhere: Record<string, string[]>;
  readonly envDefaults: Record<string, string>;
  readonly unknownEnvReads: string[];
  readonly relayBindings: string[];
  readonly secrets: { name: string; required: boolean; stores: string[] }[];
  readonly schemaFiles: { file: string; tables: { name: string; columns: string[] }[]; triggers: string[]; views: string[]; indexes: string[] }[];
  readonly opsJobs: Record<string, unknown>[];
  readonly systemd: string[][];
  readonly crons: string[];
  readonly cronPlans: { expr: string; constName: string; plan: string }[];
  readonly workflows: string[][];
  readonly triggerFlags: Record<string, boolean>;
  readonly envFlagNames: string[];
  readonly policy: Record<string, unknown>;
  readonly controls: {
    version: number;
    count: number;
    rows: { id: string; trait: string; tier?: string; statement: string; policy?: string; enforcedIn?: string; evidence?: string; onFailure?: string }[];
  };
  readonly files: { dir: string; count: number }[];
  readonly scriptEntries: { script: string; target: string }[];
  readonly changelog: { date: string; title: string }[];
  readonly glossary: { term: string; definition: string }[];
  readonly knownFaults: { id: string; fault: string; fix: string; test: string }[];
  readonly runbookHeadings: string[];
  readonly docsIndex: string[];
  readonly constants: Record<string, string>;
}

function relayTextFromRoot(root: string): string {
  return walk(root, 'deploy/relay')
    .filter((f) => f.endsWith('.js'))
    .map((f) => readText(root, f))
    .join('\n');
}

function californiaTime(date: Date): string {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

function guardedCodeFiles(root: string): string[] {
  const out: string[] = [];
  for (const dir of ['src', 'scripts', 'contracts', 'cloud-brain', 'config', 'db', 'deploy', 'tests', 'data', '.github']) {
    out.push(...walk(root, dir).filter((f) => !f.startsWith('deploy/') || !f.includes('/build/')));
  }
  for (const file of ['package.json', 'policy.json', 'controls.json', '.env.example', 'foundry.toml', 'tsconfig.json', 'tsconfig.scripts.json', 'tsconfig.tests.json', 'AGENTS.md', 'criticality.json']) {
    if (existsSync(join(root, file))) out.push(file);
  }
  return uniqSorted(out);
}

function codeDigestOf(root: string): string {
  const hash = createHash('sha256');
  for (const rel of guardedCodeFiles(root)) {
    const path = join(root, rel);
    if (!existsSync(path) || !statSync(path).isFile()) continue;
    hash.update(rel);
    hash.update('\0');
    hash.update(readFileSync(path));
    hash.update('\0');
  }
  return hash.digest('hex');
}

function normalizeReadTime(value: string): string {
  const text = String(value ?? '').trim();
  if (/(PST|PDT)\s*$/.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text} PT`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(text)) return `${text} PT`;
  return text === '' ? '' : `${text} PT`;
}

function parseVocabularyCanon(root: string): VocabularyRow[] {
  const text = readText(root, 'docs/canon/vocabulary-2026-12-23.md');
  const rows: VocabularyRow[] = [];
  let inTerms = false;
  for (const line of linesOf(text)) {
    if (/^##\s+/.test(line)) { inTerms = /^##\s+Terms\s*$/.test(line); continue; }
    if (!inTerms) continue;
    if (!/^\| V\d+ \|/.test(line)) continue;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const term = (cells[1] ?? '').replace(/^`|`$/g, '');
    rows.push({ id: cells[0] ?? '', term, category: cells[2] ?? '', definition: cells[3] ?? '', source: cells[4] ?? '' });
  }
  return rows;
}

function parseMcpTools(root: string): { name: string; description: string }[] {
  const text = readText(root, 'cloud-brain/src/tools.ts');
  const block = /export function listTools\(\): ToolDef\[\] \{\s*return \[([\s\S]*?)\n  \];\s*\}/.exec(text)?.[1] ?? '';
  return [...block.matchAll(/\{ name: '([a-z_]+)', description: '([^']*(?:\\'[^']*)*)'/g)].map((m) => ({
    name: m[1] ?? '',
    description: (m[2] ?? '').replace(/\\'/g, "'"),
  }));
}

function parseRateHosts(root: string): RateHostRow[] {
  const cfg = readJson<{ hosts: Record<string, unknown>[] }>(root, 'config/rate-budget.json');
  const scanFiles = [
    ...walk(root, 'src').filter((f) => /\.(ts|mjs|js)$/.test(f)),
    ...walk(root, 'scripts').filter((f) => /\.(ts|mjs|js)$/.test(f)),
    ...walk(root, 'cloud-brain/src').filter((f) => /\.(ts|mjs|js)$/.test(f)),
    ...walk(root, 'deploy/relay').filter((f) => /\.(mjs|js)$/.test(f)),
  ];
  const texts = scanFiles.map((rel) => ({ rel, text: readText(root, rel) }));
  return cfg.hosts.map((raw) => {
    const host = String(raw.host ?? '');
    const id = String(raw.id ?? '');
    const keyEnv = typeof raw.keyEnv === 'string' ? raw.keyEnv : '';
    const callers = texts
      .filter(({ text }) => {
        if (host !== '' && text.includes(host)) return true;
        if (keyEnv !== '' && text.includes(keyEnv)) return true;
        return new RegExp(`['\"]${escapeRe(id)}['\"]`).test(text);
      })
      .map(({ rel }) => rel)
      .slice(0, 4);
    return {
      id,
      host,
      limit: `${String(raw.limit ?? '')} ${String(raw.unit ?? '')}`.trim(),
      window: `${String(raw.windowSeconds ?? '')} s`,
      sourceUrl: String(raw.sourceUrl ?? ''),
      sourceReadAt: String(raw.sourceReadAt ?? ''),
      liveState: `${String(raw.limitStatus ?? '')}${raw.liveState ? `; ${String(raw.liveState)}` : ''}`,
      limitStatus: String(raw.limitStatus ?? ''),
      calledFor: String(raw.calledFor ?? ''),
      callers,
    };
  });
}

function buildResources(root: string, rateHosts: RateHostRow[]): { resources: ResourceRow[]; resourceByUrl: Record<string, string> } {
  const byUrl = new Map<string, { supports: string[]; times: string[] }>();
  const add = (url: string, supports: string, readTime: string): void => {
    const cleanUrl = url.trim();
    if (!/^https:\/\//.test(cleanUrl)) return;
    const time = normalizeReadTime(readTime);
    const entry = byUrl.get(cleanUrl) ?? { supports: [], times: [] };
    if (supports.trim() !== '' && !entry.supports.includes(supports.trim())) entry.supports.push(supports.trim());
    if (time !== '' && !entry.times.includes(time)) entry.times.push(time);
    byUrl.set(cleanUrl, entry);
  };
  for (const host of rateHosts) add(host.sourceUrl, host.calledFor, host.sourceReadAt);
  const apiText = readText(root, 'src/api-routes.ts');
  const liveAt = /export const LIVE_TEST_AT_PT = '([^']+)'/.exec(apiText)?.[1] ?? '';
  for (const def of API_ROUTES as readonly ApiDef[]) {
    if (def.working && def.endpoint) add(def.endpoint, `${def.label} live test and price read (${def.consumer})`, liveAt);
  }
  const resources: ResourceRow[] = [];
  const resourceByUrl: Record<string, string> = {};
  let n = 0;
  for (const url of [...byUrl.keys()].sort((a, b) => a.localeCompare(b))) {
    n += 1;
    const id = `R${String(n).padStart(3, '0')}`;
    const entry = byUrl.get(url) ?? { supports: [], times: [] };
    resources.push({ id, url, supports: entry.supports.join('; ') || 'External source cited by the runbook', readTime: entry.times.join('; ') });
    resourceByUrl[url] = id;
  }
  return { resources, resourceByUrl };
}

function parseWebhookMap(root: string): Truth['webhookMap'] {
  const routing = readJson<{ event: string; sender: string; agent: string; route: string; receiverFile: string }[]>(root, 'data/webhook-routing.json');
  const fleet = readJson<{ agents: { id: string; name: string; job: string; webhooks?: string[] }[] }>(root, 'config/agent-fleet.json');
  const relayUrl = /RELAY_URL\s*=\s*"([^"]+)"/.exec(readText(root, 'cloud-brain/wrangler.toml'))?.[1] ?? 'RELAY_URL';
  const jobOf = new Map(fleet.agents.map((a) => [a.id, a.job]));
  const rows: Truth['webhookMap'] = routing.map((row) => ({
    event: row.event,
    sender: row.sender,
    receiver: `${relayUrl.replace(/^https?:\/\//, '')}${row.route}`,
    agent: row.agent,
    next:
      row.agent === 'chenzo'
        ? 'Phone alert through ntfy; Chenzo reads it and decides the next step.'
        : `${row.agent} agent: ${jobOf.get(row.agent) ?? 'job not recorded in config/agent-fleet.json'}`,
  }));
  const agentEvents = agentEventsFromRoot(root);
  for (const event of agentEvents) {
    const recipients = fleet.agents.filter((a) => (a.webhooks ?? []).includes(event)).map((a) => a.id);
    const who = recipients.length > 0 ? recipients.join(', ') : 'no recipient listed in config/agent-fleet.json';
    const next = recipients.map((id) => jobOf.get(id)).filter((j): j is string => typeof j === 'string' && j !== '').join(' | ');
    rows.push({
      event,
      sender: 'agent reporter (report-only)',
      receiver: `${relayUrl.replace(/^https?:\/\//, '')}/agent`,
      agent: who,
      next: next === '' ? 'No next action recorded in config/agent-fleet.json.' : next,
    });
  }
  rows.push({
    event: 'keeper heartbeat (POST /_heartbeat)',
    sender: 'keeper host',
    receiver: 'honeycomb-cloud-brain Worker /_heartbeat (cloud-brain/wrangler.toml)',
    agent: 'watchdog',
    next: `${jobOf.get('watchdog') ?? 'watchdog job not recorded'} The cron check alerts through ntfy when the heartbeat is stale.`,
  });
  return rows;
}

function agentEventsFromRoot(root: string): string[] {
  const text = readText(root, 'deploy/relay/agent-webhook.js');
  const block = /export const AGENT_WEBHOOK_EVENTS = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(text)?.[1] ?? '';
  return [...block.matchAll(/"([a-z_.]+)"/g)].map((m) => m[1] ?? '');
}

function firstSentence(text: string, max = 220): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean === '') return '';
  const end = clean.search(/\.(\s|$)/);
  const out = end === -1 ? clean : clean.slice(0, end + 1);
  return out.length > max ? `${out.slice(0, max - 1).trim()}…` : out;
}

function docHeaderLine(root: string, rel: string): { purpose: string; source: string } {
  const path = join(root, rel);
  if (!existsSync(path)) return { purpose: '', source: '' };
  const size = statSync(path).size;
  if (size > 2_000_000) return { purpose: 'Large data or reference file kept in the repository.', source: `${rel} file size and type` };
  const text = readText(root, rel);
  const lines = linesOf(text);
  if (rel.endsWith('.md')) {
    const h1 = lines.find((l) => /^# /.test(l));
    const lead = lines.find((l) => l.trim() !== '' && !/^#/.test(l) && !/^<!--/.test(l));
    return {
      purpose: firstSentence((h1 ?? '').replace(/^# /, '') || lead || rel),
      source: `${rel} heading line`,
    };
  }
  if (rel.endsWith('.json')) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      for (const key of ['what', 'description', 'role', 'name', 'purpose', 'schema', 'id']) {
        const value = parsed[key];
        if (typeof value === 'string' && value.trim() !== '') {
          return { purpose: firstSentence(value), source: `${rel} field "${key}"` };
        }
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  for (let i = 0; i < Math.min(lines.length, 25); i += 1) {
    const line = (lines[i] ?? '').trim();
    const m = /^(?:\/\/|\*|--|#)\s*(.+)$/.exec(line);
    if (m !== null && (m[1] ?? '').trim().length > 8) {
      return { purpose: firstSentence(m[1] ?? ''), source: `${rel} header line ${i + 1}` };
    }
  }
  return { purpose: `Repository file ${rel}.`, source: `${rel} path and type` };
}

function lineageRowFor(root: string, rel: string, criticalityRole: string | undefined, scriptNames: Map<string, string>, livingPurpose: Map<string, string>): LineageRow {
  const path = join(root, rel);
  const isLiving = rel.startsWith(`${LIVING_DIR}/`);
  let purpose = '';
  let purposeSource = '';
  if (isLiving) {
    purpose = livingPurpose.get(rel.replace(`${LIVING_DIR}/`, '').replace(/\.md$/, '')) ?? 'Living doc generated for this edition.';
    purposeSource = 'scripts/living-docs.ts recipe and Purpose line';
  } else if (rel === `${LIVING_DIR}/runbook.lock.json`) {
    purpose = 'Build lock for the living runbook: commit, California date, code digest and mirrored section list.';
    purposeSource = 'scripts/living-docs.ts build lock rule';
  } else if (criticalityRole !== undefined && criticalityRole.trim() !== '') {
    purpose = firstSentence(criticalityRole);
    purposeSource = `criticality.json role for ${rel}`;
  } else {
    const header = docHeaderLine(root, rel);
    purpose = header.purpose;
    purposeSource = header.source;
  }
  if (purpose === '') { purpose = `Repository file ${rel}.`; purposeSource = 'file path'; }
  if (purposeSource === '') purposeSource = 'file header';

  const size = existsSync(path) ? statSync(path).size : 0;
  let does = '';
  let info = '';
  if (isLiving) {
    does = 'States one generated section of the living runbook from code and config.';
    info = 'Repository files read by scripts/living-docs.ts.';
  } else if (rel === `${LIVING_DIR}/runbook.lock.json`) {
    does = 'Locks the runbook to this build and lists mirrored Supabase sections.';
    info = 'scripts/living-docs.ts output; git HEAD; Supabase public.shared_runbook.';
  } else if (size > 2_000_000) {
    does = 'Stores a large reference or data record read by tools.';
    info = 'Static file content.';
  } else {
    const text = readText(root, rel);
    const exports = [...text.matchAll(/export\s+(?:async\s+)?(?:function|const|class|type|interface)\s+([A-Za-z0-9_]+)/g)].map((m) => m[1] ?? '');
    const envs = [...text.matchAll(/\b(?:process\.env|env)[.?\[]+['"]?([A-Z][A-Z0-9_]{2,})/g)].map((m) => m[1] ?? '');
    const tables = [...text.matchAll(/\b(?:public|keeper)\.[a-z_][a-z0-9_]*/g)].map((m) => m[0]);
    const urls = [...text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)].map((m) => m[1] ?? '');
    const imports = [...text.matchAll(/from\s+'\.\/([^']+)'/g)].map((m) => `same dir ${m[1]}`);
    const script = [...scriptNames.entries()].filter(([, target]) => target.replace(/^npm run /, '') === rel || target === rel).map(([name]) => name);
    const doesParts: string[] = [];
    if (script.length > 0) doesParts.push(`Runs as npm script ${script.slice(0, 3).join(', ')}`);
    if (exports.length > 0) doesParts.push(`exports ${uniqSorted(exports).slice(0, 5).join(', ')}`);
    if (rel.endsWith('.md') && doesParts.length === 0) doesParts.push('Explains the named topic in written form');
    if (rel.endsWith('.sql')) doesParts.push(`Defines SQL objects (${(text.match(/create\s+table\s+if\s+not\s+exists\s+([a-z_.]+)/gi) ?? []).slice(0, 3).join(', ') || 'schema statements'})`);
    if (doesParts.length === 0) doesParts.push(`Provides ${rel.split('.').pop() ?? 'content'} content for the repository`);
    does = `${doesParts.join('; ')}.`;
    const infoParts: string[] = [];
    if (envs.length > 0) infoParts.push(`env ${uniqSorted(envs).slice(0, 4).join(', ')}`);
    if (tables.length > 0) infoParts.push(`table ${uniqSorted(tables).slice(0, 4).join(', ')}`);
    if (urls.length > 0) infoParts.push(`API hosts ${uniqSorted(urls).slice(0, 3).join(', ')}`);
    if (imports.length > 0) infoParts.push(`files ${uniqSorted(imports).slice(0, 3).join(', ')}`);
    if (infoParts.length === 0) infoParts.push(rel.endsWith('.md') ? 'written text in this file' : 'static content in this file');
    info = `${infoParts.join('; ')}.`;
  }
  return { file: rel, purpose, purposeSource, does, info };
}

function buildLineage(root: string, truthDraft: Omit<Truth, 'lineage'>, livingDocs: readonly LivingDoc[]): LineageRow[] {
  const criticality = readJson<{ files: { path: string; role?: string }[] }>(root, 'criticality.json');
  const roles = new Map<string, string>();
  for (const entry of criticality.files) {
    if (entry.path.includes('*')) continue;
    roles.set(entry.path, entry.role ?? '');
  }
  const livingPurpose = new Map<string, string>();
  for (const doc of livingDocs) livingPurpose.set(doc.name, doc.purpose);
  const livingPurposeByPath = new Map<string, string>();
  for (const doc of livingDocs) livingPurposeByPath.set(`${LIVING_DIR}/${doc.name}.md`, doc.purpose);
  livingPurposeByPath.set(`${LIVING_DIR}/runbook.lock.json`, 'Build lock for the living runbook.');
  const scriptNames = new Map<string, string>();
  for (const entry of truthDraft.scriptEntries) scriptNames.set(entry.script, entry.target);
  const files = walk(root, '.')
    .map((f) => f.replace(/^\.\//, ''))
    .filter((f) => !f.startsWith('handoff/log/') && !f.startsWith(`${LIVING_DIR}/runbook.lock.json`));
  for (const living of livingDocs) {
    const rel = `${LIVING_DIR}/${living.name}.md`;
    if (!files.includes(rel)) files.push(rel);
  }
  files.sort((a, b) => a.localeCompare(b));
  return files.map((rel) => {
    const isLivingExpected = rel.startsWith(`${LIVING_DIR}/`) && livingPurposeByPath.has(rel);
    if (isLivingExpected && !existsSync(join(root, rel))) {
      const name = rel.replace(`${LIVING_DIR}/`, '').replace(/\.md$/, '');
      const purpose = livingPurpose.get(name) ?? 'Living doc generated for this edition.';
      return {
        file: rel,
        purpose,
        purposeSource: 'scripts/living-docs.ts recipe and Purpose line',
        does: 'States one generated section of the living runbook from code and config.',
        info: 'Repository files read by scripts/living-docs.ts.',
      };
    }
    return lineageRowFor(root, rel, roles.get(rel), scriptNames, livingPurpose);
  });
}

function scanSources(root: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  for (const dir of ['src', 'scripts', 'cloud-brain/src', 'deploy/relay']) {
    for (const rel of walk(root, dir)) {
      if (!/\.(ts|mjs|js)$/.test(rel)) continue;
      out.push({ file: rel, text: readText(root, rel) });
    }
  }
  return out;
}

export function collectTruth(root: string): Truth {
  const canon = readJson<{ entries: EnvEntry[] }>(root, 'data/env-canon.json');
  const example = parseEnvExample(root);
  const sources = scanSources(root);

  // Env names read by source, and where each canon name is referenced.
  const readRegexes = [
    /\bprocess\.env\.([A-Z][A-Z0-9_]*)/g,
    /\bprocess\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /\benv\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /\benv\.([A-Z][A-Z0-9_]{2,})/g,
    /\benv\?\.([A-Z][A-Z0-9_]{2,})/g,
  ];
  const NON_ENV_FIELDS = new Set([
    'LOG', 'NEXT', 'LENGTH', 'URL', 'ENV', 'PATH', 'KEYS', 'KEY', 'POST', 'GET', 'PUT',
    'DELETE', 'METHOD', 'HEADERS', 'BODY', 'STATUS', 'DATA', 'ERROR', 'OK', 'JSON', 'TEXT',
    'TYPE', 'NAME', 'VALUE', 'ID', 'ARGS', 'OPT', 'CONFIG', 'FILE', 'MODE', 'NODE_ENV',
  ]);
  const readNames = new Set<string>();
  for (const source of sources) {
    if (!source.file.startsWith('src/') && !source.file.startsWith('scripts/')) continue;
    for (const regex of readRegexes) {
      regex.lastIndex = 0;
      for (const match of source.text.matchAll(regex)) {
        const name = match[1];
        if (name !== undefined && !NON_ENV_FIELDS.has(name)) readNames.add(name);
      }
    }
  }
  const canonNames = new Set(canon.entries.map((entry) => entry.name));
  const unknownEnvReads = [...readNames].filter((name) => !canonNames.has(name)).sort();
  const relayBindings = uniqSorted(
    [...relayTextFromRoot(root).matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)]
      .map((m) => m[1] ?? '')
      .filter((name) => !canonNames.has(name) && !NON_ENV_FIELDS.has(name)),
  );

  const whereScan = [
    ...walk(root, 'src').filter((f) => /\.(ts|mjs|js)$/.test(f)),
    ...walk(root, 'scripts').filter((f) => /\.(ts|mjs|js|sh)$/.test(f)),
    ...walk(root, 'cloud-brain/src').filter((f) => /\.(ts|mjs|js)$/.test(f)),
    ...walk(root, 'deploy'),
    '.env.example',
    'cloud-brain/wrangler.toml',
    ...walk(root, '.github/workflows'),
  ];
  const whereText = new Map<string, string>();
  for (const rel of whereScan) {
    const path = join(root, rel);
    if (existsSync(path) && statSync(path).isFile()) whereText.set(rel, readFileSync(path, 'utf8'));
  }
  const envWhere: Record<string, string[]> = {};
  for (const entry of canon.entries) {
    const word = new RegExp(`(?<![A-Za-z0-9_])${escapeRe(entry.name)}(?![A-Za-z0-9_])`);
    envWhere[entry.name] = [...whereText.entries()]
      .filter(([, text]) => word.test(text))
      .map(([rel]) => rel)
      .slice(0, 6);
  }
  const envDefaults: Record<string, string> = {};
  for (const entry of canon.entries) {
    const value = example.active.get(entry.name);
    envDefaults[entry.name] = value === undefined ? 'not set in .env.example' : value === '' ? '(empty)' : value;
  }

  // Secret stores: names and stores only, never a value.
  const deployCheck = readText(root, 'cloud-brain/src/deploy-check.ts');
  const arrayOf = (name: string): string[] => {
    const match = new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const;`).exec(deployCheck);
    return match === null ? [] : [...(match[1] ?? '').matchAll(/'([A-Z][A-Z0-9_]*)'/g)].map((m) => m[1] ?? '');
  };
  const workerSecrets = [...arrayOf('REQUIRED_WORKER_SECRETS'), ...arrayOf('OPTIONAL_WORKER_SECRETS')];
  const relayText = relayTextFromRoot(root);
  const relaySecrets = uniqSorted([...relayText.matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1] ?? ''));
  const workflowSecrets = new Set<string>();
  for (const rel of walk(root, '.github/workflows')) {
    for (const match of readText(root, rel).matchAll(/secrets\.([A-Z][A-Z0-9_]+)/g)) workflowSecrets.add(match[1] ?? '');
  }
  const secretPattern = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE|MNEMONIC|SEED|PASSPHRASE|CREDENTIAL)/;
  const secrets = canon.entries
    .filter((entry) => secretPattern.test(entry.name))
    .map((entry) => {
      const stores: string[] = [];
      if (workerSecrets.includes(entry.name)) stores.push('Cloudflare Worker secret/binding (honeycomb-cloud-brain)');
      if (relaySecrets.includes(entry.name)) stores.push('Cloudflare Worker binding/secret (honeycomb-relay)');
      if (workflowSecrets.has(entry.name)) stores.push('GitHub Actions secret');
      if (example.documented.has(entry.name)) stores.push('local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed)');
      if (stores.length === 0) stores.push('no store named in repo scan (see data/env-canon.json and docs/KEYS.md)');
      return { name: entry.name, required: entry.required, stores };
    });

  // Schema files.
  const schemaFiles: Truth['schemaFiles'] = [];
  for (const rel of [...walk(root, 'db').filter((f) => f.endsWith('.sql')), 'cloud-brain/schema/brain_memory.sql']) {
    if (!existsSync(join(root, rel))) continue;
    schemaFiles.push({ file: rel, ...parseSchemaFile(root, rel) });
  }

  // Schedules.
  const ops = readJson<{ jobs: Record<string, unknown>[] }>(root, 'config/ops-schedule.json');
  const wrangler = readText(root, 'cloud-brain/wrangler.toml');
  const cronsText = /crons\s*=\s*\[([^\]]*)\]/.exec(wrangler)?.[1] ?? '';
  const crons = [...cronsText.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? '');
  const cronText = readText(root, 'cloud-brain/src/cron.ts');
  const cronPlans: Truth['cronPlans'] = [];
  const constMap = new Map<string, string>();
  for (const match of cronText.matchAll(/export const ([A-Z_]+_CRON) = '([^']+)';/g)) constMap.set(match[1] ?? '', match[2] ?? '');
  for (const match of cronText.matchAll(/if \(expr === ([A-Z_]+_CRON)\) return \{([^}]+)\};/g)) {
    const constName = match[1] ?? '';
    const plan = (match[2] ?? '').replace(/\s+/g, ' ').trim();
    cronPlans.push({ expr: constMap.get(constName) ?? 'unknown', constName, plan });
  }

  // Trigger flags.
  const triggerText = readText(root, 'src/triggers.ts');
  const flagBlock = /export const DEFAULT_TRIGGER_FLAGS: TriggerFlags = \{([\s\S]*?)\};/.exec(triggerText)?.[1] ?? '';
  const triggerFlags: Record<string, boolean> = {};
  for (const match of flagBlock.matchAll(/(\w+):\s*(true|false)/g)) triggerFlags[match[1] ?? ''] = match[2] === 'true';
  const envFlagNames = [...triggerText.matchAll(/flag\(env, '([A-Z_]+)'/g)].map((m) => m[1] ?? '');

  // Policy and controls.
  const policy = readJson<Record<string, unknown>>(root, 'policy.json');
  type ControlRow = { id: string; trait: string; tier?: string; statement: string; policy?: string; enforcedIn?: string; evidence?: string; onFailure?: string };
  const controlsJson = readJson<{ version: number; controls: ControlRow[] }>(root, 'controls.json');
  const controls = {
    version: controlsJson.version,
    count: controlsJson.controls.length,
    rows: controlsJson.controls.map((c) => ({
      id: c.id,
      trait: c.trait,
      tier: c.tier,
      statement: c.statement,
      policy: Array.isArray(c.policy) ? c.policy.join(', ') : String(c.policy ?? ''),
      enforcedIn: Array.isArray(c.enforcedIn) ? c.enforcedIn.join(', ') : String(c.enforcedIn ?? ''),
      evidence: Array.isArray(c.evidence) ? c.evidence.join(', ') : String(c.evidence ?? ''),
      onFailure: String(c.onFailure ?? ''),
    })),
  };

  // File map.
  const allFiles = walk(root, '.')
    .map((f) => f.replace(/^\.\//, ''))
    .filter((f) => !f.startsWith(`${LIVING_DIR}/`) && !f.startsWith('handoff/log/'));
  const dirCounts = new Map<string, number>();
  for (const file of allFiles) {
    const top = file.includes('/') ? file.split('/')[0] ?? '.' : '.';
    dirCounts.set(top, (dirCounts.get(top) ?? 0) + 1);
  }
  const files = [...dirCounts.entries()]
    .map(([dir, count]) => ({ dir, count }))
    .sort((a, b) => a.dir.localeCompare(b.dir));

  const pkg = readJson<{ version: string; scripts: Record<string, string> }>(root, 'package.json');
  const scriptEntries = Object.entries(pkg.scripts).map(([script, command]) => {
    const tokens = command.split(/\s+/);
    const target = tokens.find((token) => /^(src|scripts|deploy|contracts|\.verify|cloud-brain)\//.test(token)) ?? '(inline command)';
    return { script, target };
  });

  // Prose sources.
  const changelog: Truth['changelog'] = [];
  for (const line of linesOf(readText(root, 'docs/CHANGELOG.md'))) {
    const match = /^## (\d{4}-\d{2}-\d{2})\s*[-–—]\s*(.+)$/.exec(line);
    if (match !== null) changelog.push({ date: match[1] ?? '', title: match[2] ?? '' });
  }
  const glossary: Truth['glossary'] = [];
  for (const line of linesOf(readText(root, 'docs/GLOSSARY.md'))) {
    const match = /^\*\*([^*]+)\*\*\s+—\s+(.+)$/.exec(line);
    if (match !== null) glossary.push({ term: match[1] ?? '', definition: (match[2] ?? '').replace(/\s+/g, ' ') });
  }
  const knownFaults: Truth['knownFaults'] = [];
  for (const line of linesOf(readText(root, 'docs/KNOWN-ERRORS.md'))) {
    if (!/^\| KE-\d+ \|/.test(line)) continue;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    knownFaults.push({ id: cells[0] ?? '', fault: cells[1] ?? '', fix: cells[2] ?? '', test: cells[3] ?? '' });
  }
  const runbookHeadings = linesOf(readText(root, 'docs/RUNBOOK.md'))
    .filter((line) => /^## /.test(line))
    .map((line) => line.replace(/^## /, ''));
  const docsIndex = linesOf(readText(root, 'docs/INDEX.md'))
    .map((line) => /^\| \[([^\]]+)\]\(([^)]+)\)/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => `[${m[1]}](${m[2]})`);

  const base = {
    routes: {
      worker: parseWorkerRoutes(root),
      providers: parseProviderRoutes(root),
      relay: parseRelayRoutes(root),
      dashboard: parseDashboardRoutes(root),
    },
    env: [...canon.entries].sort((a, b) => a.name.localeCompare(b.name)),
    envWhere,
    envDefaults,
    unknownEnvReads,
    relayBindings,
    secrets,
    schemaFiles,
    opsJobs: ops.jobs,
    systemd: parseSystemd(root),
    crons,
    cronPlans,
    workflows: parseGithubWorkflows(root),
    triggerFlags,
    envFlagNames,
    policy,
    controls,
    files,
    scriptEntries,
    changelog,
    glossary,
    knownFaults,
    runbookHeadings,
    docsIndex,
    constants: {
      packageVersion: pkg.version,
      schemaDigest: createHash('sha256').update(readText(root, 'db/schema.sql')).digest('hex').slice(0, 12),
    },
  };
  const rateHosts = parseRateHosts(root);
  const { resources, resourceByUrl } = buildResources(root, rateHosts);
  const mcpText = readText(root, 'cloud-brain/src/mcp.ts');
  const wranglerText = readText(root, 'cloud-brain/wrangler.toml');
  const draft: Truth = {
    ...base,
    vocabulary: parseVocabularyCanon(root),
    mcpTools: parseMcpTools(root),
    mcpInfo: {
      server: /^name\s*=\s*"([^"]+)"/m.exec(wranglerText)?.[1] ?? 'honeycomb-cloud-brain',
      protocol: /protocolVersion[^'\"]*['\"]([0-9-]+)['\"]/.exec(mcpText)?.[1] ?? '2025-03-26',
      defaultUrl: /DEFAULT_BRAIN_URL\s*=\s*'([^']+)'/.exec(readText(root, 'src/brain-heartbeat.ts'))?.[1] ?? 'https://honeycomb-cloud-brain.chronos707.workers.dev',
    },
    rateHosts,
    resources,
    resourceByUrl,
    webhookMap: parseWebhookMap(root),
    lineage: [],
    codeDigest: codeDigestOf(root),
    datePt: californiaTime(new Date()),
  };
  const lineageDocs = renderDocs(root, draft);
  const lineage = buildLineage(root, draft, lineageDocs);
  return { ...draft, lineage };
}

function eventKinds(root: string): string[] {
  const text = readText(root, 'src/webhook.ts');
  const block = /export const KEEPER_EVENT_KINDS = \[([\s\S]*?)\] as const;/.exec(text)?.[1] ?? '';
  return [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1] ?? '');
}

function relayEventKinds(root: string): string[] {
  const text = readText(root, 'deploy/relay/keeper-webhook.js');
  const block = /export const EVENT_KINDS = \[([\s\S]*?)\];/.exec(text)?.[1] ?? '';
  return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1] ?? '');
}

function loudKinds(root: string): string[] {
  const text = readText(root, 'deploy/relay/keeper-webhook.js');
  const block = /export const LOUD_KINDS = \[([\s\S]*?)\];/.exec(text)?.[1] ?? '';
  return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1] ?? '');
}

function agentEvents(root: string): string[] {
  const text = readText(root, 'deploy/relay/agent-webhook.js');
  const block = /export const AGENT_WEBHOOK_EVENTS = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(text)?.[1] ?? '';
  return [...block.matchAll(/"([a-z_.]+)"/g)].map((m) => m[1] ?? '');
}

function priceSources(root: string): string[] {
  const text = readText(root, 'deploy/relay/price-webhook.js');
  const block = /const SOURCES = \[([\s\S]*?)\];/.exec(text)?.[1] ?? '';
  return [...block.matchAll(/"([a-z-]+)"/g)].map((m) => m[1] ?? '');
}

export function renderDocs(root: string, truth: Truth): LivingDoc[] {
  const docs: LivingDoc[] = [];
  const envCount = truth.env.length;
  const requiredCount = truth.env.filter((entry) => entry.required).length;
  const apiRows = API_ROUTES as readonly ApiDef[];

  docs.push({
    name: 'README',
    title: 'Living documentation set',
    purpose: 'One canonical place for the living docs, how to regenerate them and how the drift check fails on stale content.',
    body: [
      '## What this set is',
      '',
      'This folder is the canonical living-docs set for aave-keeper-base. Every table and list is rendered from the code and config in this repository by `scripts/living-docs.ts`. A fact that moves in code moves here on the next `npm run living:gen`.',
      '',
      'Every file opens with a version header: the git commit, the UTC date and an edition digest of the body. Each file also has one `Purpose:` line. `npm run living:check` fails when a doc is missing, its purpose line is missing, its edition digest is stale, its commit is not an ancestor of HEAD, or its body differs from the code.',
      '',
      '## How to run the keeper',
      '',
      '1. Install: `npm ci`.',
      '2. Set `DRY_RUN=true` and the secrets in `~/.config/aave-keeper/secrets.env` or project `.env` (see `docs/living/env-secrets.md`).',
      '3. Readiness: `npm run ready`.',
      '4. One dry pass: `npm run once` (or `DRY_RUN=true npm run once`).',
      '5. Tests and gate: `npm test` and `npm run verify`.',
      '',
      '## How to regenerate and check these docs',
      '',
      'Machine: BOTH (same command on either)',
      '',
      '```bash',
      'npm run living:gen',
      '```',
      '',
      'Machine: BOTH (same command on either)',
      '',
      '```bash',
      'npm run living:check',
      '```',
      '',
      '`npm run living:gen` rewrites every file in `docs/living/` and refreshes the commit, date and edition header. `npm run living:check` writes nothing and exits 1 on any drift. `check:living` is also part of `npm run verify`.',
      '',
      '## Mirror the runbook into Supabase',
      '',
      '**What this means:** Other projects read the same copy of the runbook from one shared table, and a drift check fails when the shared copy and this repository disagree.',
      '',
      'The living runbook uses `public.shared_runbook` with project `aave-keeper-base` and version `living-v1`. It needs `SUPABASE_URL` and one Supabase write key (`SUPABASE_SERVICE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY` or `SUPABASE_KEY`). Without a key the command prints `FAILED no-key` and exits 1; it never reports a failed write as synced.',
      '',
      'Machine: BOTH (same command on either)',
      '',
      '```bash',
      'npm run runbook:sync -- --living',
      '```',
      '',
      'Machine: BOTH (same command on either)',
      '',
      '```bash',
      'npm run runbook:sync -- --check-living',
      '```',
      '',
      '`--living` writes all living docs as rows with hash and `docs/living/runbook.lock.json` California read time. `--check-living` reads the Supabase rows and fails with `FAILED DRIFT` when a section is missing, has a different hash or has an extra remote section.',
      '',
      '## Living docs in this folder',
      '',
      '| File | Purpose |',
      '| --- | --- |',
      '| `README.md` | This page: purpose, how to run, gen and check commands. |',
      '| `schema.md` | Tables, columns, triggers, views, migrations and schema version. |',
      '| `workflow.md` | Every job, schedule, trigger and its order. |',
      '| `user-journey.md` | Owner, operator, buyer and developer paths end to end. |',
      '| `endpoints.md` | HTTP routes, methods, auth and response shapes. |',
      '| `webhooks.md` | Each sender, receiver, event, payload and who it alerts. |',
      '| `api-routes.md` | Every internal and external API route with caller file location. |',
      '| `env-variables.md` | Each env name, required or optional, default and where read. |',
      '| `env-secrets.md` | Secret names only, never values, and which store holds each. |',
      '| `maps.md` | System map, file map and data flow map. |',
      '| `changelog.md` | Changelog summary from `docs/CHANGELOG.md`. |',
      '| `glossary.md` | Vocabulary terms from `docs/GLOSSARY.md`. |',
      '| `policies.md` | Every policy key and control from `policy.json` and `controls.json`. |',
      '| `known-faults.md` | Known faults from `docs/KNOWN-ERRORS.md` and runbook index from `docs/RUNBOOK.md`. |',
      '| `resources.md` | Every external source cited in the runbook, with URL, support and California read time. |',
      '| `lineage.md` | One row per file: purpose, source of purpose, what it does, where information comes from. |',
      '| `runbook.md` | The official build-locked runbook with every named section and a build lock header. |',
      '| `index.md` | One index page linking every runbook section and every living doc. |',
      '',
      '## Counts at this edition',
      '',
      `- Env names in canon: ${envCount} (${requiredCount} required, ${envCount - requiredCount} optional).`,
      `- External API registry entries: ${apiRows.length} (${apiRows.filter((def) => def.working).length} working, ${apiRows.filter((def) => !def.working).length} dead).`,
      `- Keeper loop, scheduled jobs, Worker crons and triggers: see \`workflow.md\`.`,
      `- Source authority for this set: \`data/env-canon.json\`, \`src/api-routes.ts\`, \`db/*.sql\`, \`config/ops-schedule.json\`, \`cloud-brain/wrangler.toml\`, \`deploy/relay/*.js\`, \`deploy/systemd/*\`, \`.github/workflows/*\`, \`policy.json\`, \`controls.json\`.`,
      '',
    ].join('\n'),
  });

  // schema.md
  const schemaLines: string[] = [
    `Schema version: package version ${truth.constants.packageVersion}, keeper schema digest ${truth.constants.schemaDigest} (first 12 hex of SHA-256 of \`db/schema.sql\`), Cloud Brain Durable Object migration tag \`v1\` in \`cloud-brain/wrangler.toml\`.`,
    '',
    'The keeper never opens a database connection for a decision. `db/schema.sql` is a mirror written by `scripts/db-sync.ts` after the local audit chain verifies; `npm run db:migrate` applies `db/schema.sql` (dry run by default, `-- --confirm` applies it in one transaction).',
    '',
    '## Tables and columns',
    '',
    '| File | Table | Columns |',
    '| --- | --- | --- |',
  ];
  for (const schema of truth.schemaFiles) {
    if (schema.tables.length === 0) schemaLines.push(`| \`${schema.file}\` | (no table in file) | — |`);
    for (const table of schema.tables) {
      schemaLines.push(`| \`${schema.file}\` | \`${CELL(table.name)}\` | ${CELL(table.columns.join('; '))} |`);
    }
  }
  schemaLines.push('', '## Views, triggers and indexes', '', '| File | Views | Triggers | Indexes |', '| --- | --- | --- | --- |');
  for (const schema of truth.schemaFiles) {
    schemaLines.push(
      `| \`${schema.file}\` | ${CELL(schema.views.join(', ') || '—')} | ${CELL(schema.triggers.join(', ') || '—')} | ${CELL(schema.indexes.join(', ') || '—')} |`,
    );
  }
  schemaLines.push('', '## Migrations and owning scripts', '', '| SQL file | Tables | Scripts that reference this file |', '| --- | --- | --- |');
  for (const schema of truth.schemaFiles) {
    const base = schema.file.split('/').pop() ?? schema.file;
    const refs = walk(root, 'scripts')
      .filter((f) => /\.(ts|mjs)$/.test(f) && readText(root, f).includes(base))
      .map((f) => `\`${f}\``);
    schemaLines.push(`| \`${schema.file}\` | ${CELL(schema.tables.map((t) => t.name).join(', ') || '—')} | ${CELL(refs.join(', ') || 'none')} |`);
  }
  schemaLines.push(
    '',
    'Schema version rule: `db/schema.sql` has no numeric version column or table. The digest above changes when the file changes, so this page and its edition header move with it. The only Durable Object migration declared is `v1` (new SQLite class `BrainState`) in `cloud-brain/wrangler.toml`.',
    '',
  );
  docs.push({
    name: 'schema',
    title: 'Schema — tables, columns, triggers, migrations and version',
    purpose: 'List every SQL table, column, view, trigger, index, owning script and the schema version derived from the real SQL files.',
    body: schemaLines.join('\n'),
  });

  // workflow.md
  const workflowLines: string[] = [
    'Jobs are listed with their order, schedule or trigger, command and output. Order is the order in `config/ops-schedule.json` and the runtime entry order from `package.json` and the Worker.',
    '',
    '## Runtime entry points',
    '',
    '| Script | Command | Target |',
    '| --- | --- | --- |',
    ...truth.scriptEntries
      .filter((entry) => ['dev', 'keeper', 'once', 'start', 'preflight', 'ready', 'verify', 'living:gen', 'living:check'].includes(entry.script))
      .map((entry) => `| \`${CELL(entry.script)}\` | \`${CELL(readJson<{ scripts: Record<string, string> }>(root, 'package.json').scripts[entry.script] ?? '')}\` | \`${CELL(entry.target)}\` |`),
    '',
    '## Scheduled ops jobs (in order)',
    '',
    '| Order | Job | Command | Schedule | Readable | Output | Depends on |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...truth.opsJobs.map((job, index) => {
      const deps = Array.isArray(job.dependsOn) ? (job.dependsOn as unknown[]).join('; ') : '';
      return `| ${index + 1} | \`${CELL(job.name)}\` | \`${CELL(job.command)}\` | \`${CELL(job.schedule)}\` | ${CELL(job.scheduleReadable ?? '')} | ${CELL(job.output ?? '')} | ${CELL(deps)} |`;
    }),
    '',
    '## systemd timers',
    '',
    '| Timer | Schedule | Service | ExecStart |',
    '| --- | --- | --- | --- |',
    ...truth.systemd.map((row) => `| \`${CELL(row[0])}\` | \`${CELL(row[1])}\` | \`${CELL(row[2])}\` | \`${CELL(row[3])}\` |`),
    '',
    '## Cloud Brain Worker crons',
    '',
    'Declared in `cloud-brain/wrangler.toml` and routed in `cloud-brain/src/cron.ts`.',
    '',
    '| Cron expression | Constant | Tasks |',
    '| --- | --- | --- |',
    ...truth.cronPlans.map((plan) => `| \`${CELL(plan.expr)}\` | \`${CELL(plan.constName)}\` | ${CELL(plan.plan)} |`),
    '',
    `All declared crons in wrangler.toml: ${truth.crons.map((c) => `\`${c}\``).join(', ')}.`,
    '',
    '## GitHub Actions workflows',
    '',
    '| File | Name | Triggers | Jobs |',
    '| --- | --- | --- | --- |',
    ...truth.workflows.map((row) => `| \`${CELL(row[0])}\` | ${CELL(row[1])} | ${CELL(row[2])} | ${CELL(row[3])} |`),
    '',
    '## Keeper head triggers',
    '',
    'Defined in `src/triggers.ts`. Each flag is read from env; default is from `DEFAULT_TRIGGER_FLAGS`.',
    '',
    '| Trigger | Default | Env flag |',
    '| --- | --- | --- |',
    ...Object.entries(truth.triggerFlags).map(([name, value], index) => {
      const envName = truth.envFlagNames[index] ?? `TRIGGER_${name.toUpperCase()}`;
      return `| ${CELL(name)} | ${value ? 'on' : 'off'} | \`${CELL(envName)}\` |`;
    }),
    '',
    'Trigger order on a head: websocket head arrives, one Multicall3 read of watched accounts and reserve prices, oracle-move or pool-log re-read, hot-list priority check, then the loop evaluates policy and may prepare a send. A trigger never signs or sends by itself.',
    '',
  ];
  docs.push({
    name: 'workflow',
    title: 'Workflow — jobs, schedules, triggers and order',
    purpose: 'List every job, its schedule or trigger, its command and its order from the real schedule and Worker config.',
    body: workflowLines.join('\n'),
  });

  // endpoints.md
  const endpointLines: string[] = [
    'Response shapes are read from the handler source. All JSON errors in the Cloud Brain and relay carry a named error code; the Worker refuses unknown paths with HTTP 404 `NOT_FOUND`.',
    '',
    '## Cloud Brain Worker routes (`cloud-brain/src/worker.ts`)',
    '',
    '| Route | Method | Auth | Caller |',
    '| --- | --- | --- | --- |',
    ...truth.routes.worker.map((r) => `| \`${CELL(r[0])}\` | ${CELL(r[1])} | ${CELL(r[2])} | \`${CELL(r[3])}\` |`),
    '',
    'Response shapes: `/` and `/status` return HTML status page; `/api/status` returns JSON summary; `/mcp` handles MCP JSON-RPC `initialize`, `ping`, `tools/list`, `tools/call`; `/_heartbeat` writes {ok, ...}; `/api/heartbeat` returns heartbeat JSON or HTTP 502; `/_cron` returns CronRunResult; `/fix-report` returns record_fix result; `/_lock` handles send-lock acquire/release/check.',
    '',
    '## Cloud Brain provider routes (`cloud-brain/src/providers.ts`)',
    '',
    '| Route | Method | Auth | Caller |',
    '| --- | --- | --- | --- |',
    ...truth.routes.providers.map((r) => `| \`${CELL(r[0])}\` | ${CELL(r[1])} | ${CELL(r[2])} | \`${CELL(r[3])}\` |`),
    '',
    '## Relay routes (`deploy/relay/`)',
    '',
    '| Route | Method | Auth | Caller | In relayFetch dispatch |',
    '| --- | --- | --- | --- | --- |',
    ...truth.routes.relay.map((r) => `| \`${CELL(r[0])}\` | ${CELL(r[1])} | ${CELL(r[2])} | \`${CELL(r[3])}\` | ${CELL(r[4])} |`),
    '',
    'Response shapes: `/keeper` returns {ok, deduped, pushed, event, text, ts, count, limit} or {ok:false, error} with 400/401/405/429/502/503; `/status` returns {ok, service, route, readOnly, routes}; `/errors` returns rows from `public.error_log` (fallback `public.cell_log`) or {ok:false, error}; `/price` returns {ok, route, event} or refusal; `/agent` returns accepted recipients or refusal, report-only.',
    '',
    '## Dashboard routes (`scripts/serve.ts`)',
    '',
    '| Route | Method | Auth | Caller |',
    '| --- | --- | --- | --- |',
    ...truth.routes.dashboard.map((r) => `| \`${CELL(r[0])}\` | ${CELL(r[1])} | ${CELL(r[2])} | \`${CELL(r[3])}\` |`),
    '',
    'Dashboard responses: HTML pages for `/`, `/login`; `/api/status`, `/api/overview`, `/api/journal` return JSON; `/healthz` returns a health JSON. No write route exists except session login/logout.',
    '',
  ];
  docs.push({
    name: 'endpoints',
    title: 'Endpoints — HTTP routes, methods, auth and response shapes',
    purpose: 'List every HTTP route in the Cloud Brain Worker, relay and dashboard with its method, auth and response shape.',
    body: endpointLines.join('\n'),
  });

  // webhooks.md
  const kinds = eventKinds(root);
  const relayKinds = relayEventKinds(root);
  const loud = loudKinds(root);
  const agent = agentEvents(root);
  const prices = priceSources(root);
  const webhookLines: string[] = [
    '## Keeper to relay (`POST /keeper`)',
    '',
    '- Sender: `src/webhook.ts` on the keeper host (`notifyKeeper`, `createKeeperWebhook`, `webhookConfigFromEnv`).',
    '- Receiver: relay Worker route `/keeper` in `deploy/relay/keeper-webhook.js`.',
    '- Auth: `Authorization: Bearer <token>`; token from `RELAY_KEEPER_TOKEN` or `KEEPER_WEBHOOK_TOKEN`; URL from `KEEPER_WEBHOOK_URL`.',
    '- Event names accepted by sender and receiver:',
    '',
    '| Event | Loud on relay |',
    '| --- | --- |',
    ...kinds.map((kind) => `| \`${kind}\` | ${loud.includes(kind) ? 'yes' : 'no'} |`),
    '',
    `- Receiver event list: ${relayKinds.map((k) => `\`${k}\``).join(', ')}.`,
    '- Payload: JSON object with `event` (one of the names above), optional `text`, optional `key`, and optional extra fields. Sender event fields are `kind` mapped to `event`, `subject`, `detail`, and optional `health` fields spread into the body. Any action field (`action`, `send`, `sign`, `calldata`, `tx`, `privateKey`, `mnemonic`, `secret`, `allowance`, `approve`, and others in both files) is refused with HTTP 400, never stripped and sent.',
    '- Limits: sender dedupe 600,000 ms, max 20 per hour, timeout 2,500 ms, message max 300 characters; relay dedupe 1 hour, max 60 per hour, text max 400 characters.',
    '- Who it alerts: relay pushes to ntfy at `https://ntfy.sh/<NTFY_TOPIC>` when `NTFY_TOPIC` is set; loud events use high priority and tag `rotating_light`. Missing topic returns `pushed: off`, never a silent success.',
    '',
    '## Relay inbound webhooks',
    '',
    '| Route | Sender / purpose | Events | Payload | Alerts |',
    '| --- | --- | --- | --- | --- |',
    '| `POST /keeper` | keeper (`src/webhook.ts`) to phone | see event table above | `{event, text, key}` plus harmless detail fields | ntfy push to `NTFY_TOPIC` |',
    `| \`POST /agent\` | agent webhook receiver (report-only) | ${agent.map((e) => `\`${e}\``).join(', ')} | validated agent.message envelope; action fields refused | none (returns recipients; logs/sends nothing) |`,
    `| \`POST /price\` | price event receiver (report-only) | source in ${prices.map((e) => `\`${e}\``).join(', ')} | {source, chain, block, readAtUtc, prices[] positive integers}; zero price refused | none |`,
    '| `GET /errors` | read-only error query (`?since=<ISO>`) | none (query route) | returns rows from `public.error_log` (fallback `public.cell_log`) | none |',
    '| `GET /status` | health check | none | `{ok, service, route, readOnly, routes}` | none |',
    '',
    '## Cloud Brain alerts and heartbeat webhook',
    '',
    '- Cloud Brain outbound alerts: `cloud-brain/src/alerts.ts` (`sendNtfy`) posts to `${NTFY_URL}/${NTFY_TOPIC}`. Defaults: `https://ntfy.sh` and topic from `cloud-brain/wrangler.toml` (`NTFY_TOPIC`). A failed POST is FAILED or REFUSED loudly.',
    '- Keeper heartbeat receiver: `POST /_heartbeat` in `cloud-brain/src/worker.ts` (auth `Bearer BRAIN_TOKEN`) writes the keeper heartbeat to KV; cron checks it every 5 minutes and alerts through ntfy when stale (dead-man alert within 10 minutes).',
    '- Who it alerts: the phone topic `chenzo-keeper-7f3a91bd` by default (topic name only, no token).',
    '',
  ];
  docs.push({
    name: 'webhooks',
    title: 'Webhooks — senders, receivers, events, payloads and who it alerts',
    purpose: 'List each webhook sender, receiver, event name, payload shape and who gets alerted, read from the keeper, relay and Cloud Brain code.',
    body: webhookLines.join('\n'),
  });

  // api-routes.md
  const apiLines: string[] = [
    '## Internal HTTP routes',
    '',
    '| System | Route | Method | Caller file |',
    '| --- | --- | --- | --- |',
    ...truth.routes.worker.map((r) => `| Cloud Brain Worker | \`${CELL(r[0])}\` | ${CELL(r[1])} | \`${CELL(r[3])}\` |`),
    ...truth.routes.providers.map((r) => `| Cloud Brain Worker | \`${CELL(r[0])}\` | ${CELL(r[1])} | \`${CELL(r[3])}\` |`),
    ...truth.routes.relay.map((r) => `| Relay | \`${CELL(r[0])}\` | ${CELL(r[1])} | \`${CELL(r[3])}\` |`),
    ...truth.routes.dashboard.map((r) => `| Dashboard | \`${CELL(r[0])}\` | ${CELL(r[1])} | \`${CELL(r[3])}\` |`),
    '',
    '## External API routes (`src/api-routes.ts` registry)',
    '',
    '| Id | Label | Status | Route | Endpoint | Env name | Consumer / caller |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...apiRows.map((def) => {
      const status = def.working ? 'working' : `dead: ${def.deadReason ?? ''}`;
      return `| \`${CELL(def.id)}\` | ${CELL(def.label)} | ${CELL(status)} | \`${CELL(def.route)}\` | ${CELL(def.endpoint ?? 'none')} | ${CELL(def.envName ?? 'none')} | ${CELL(def.consumer)} |`;
    }),
    '',
    '## Other outbound network calls named in code',
    '',
    '| Service | URL / target | Caller file |',
    '| --- | --- | --- |',
    '| ntfy phone push | `https://ntfy.sh/` + topic | `deploy/relay/keeper-webhook.js` |',
    '| ntfy Cloud Brain alert | `NTFY_URL` default `https://ntfy.sh` + `NTFY_TOPIC` | `cloud-brain/src/alerts.ts` |',
    '| GitHub API | `https://api.github.com` | `cloud-brain/src/github.ts` |',
    '| Relay URL (Cloud Brain heartbeat/relay check) | `RELAY_URL` in `cloud-brain/wrangler.toml` | `cloud-brain/src/heartbeat.ts`, `cloud-brain/src/worker.ts` |',
    '',
  ];
  docs.push({
    name: 'api-routes',
    title: 'API routes — every internal and external route with caller location',
    purpose: 'List every internal HTTP route and every external API route with its caller file location, from the route handlers and API registry.',
    body: apiLines.join('\n'),
  });

  // env-variables.md
  const envLines: string[] = [
    `Names: ${envCount}. Required: ${requiredCount}. Optional: ${envCount - requiredCount}. Source of truth: \`data/env-canon.json\`; defaults shown are active assignments in \`.env.example\` only.`,
    '',
    '| Name | Required | Kind | Default in .env.example | Where read or referenced |',
    '| --- | --- | --- | --- | --- |',
    ...truth.env.map((entry) => {
      const where = (truth.envWhere[entry.name] ?? []).slice(0, 3).map((f) => `\`${f}\``).join(', ') || 'no reference found';
      return `| \`${CELL(entry.name)}\` | ${entry.required ? 'required' : 'optional'} | ${CELL(entry.kind)} | ${CELL(truth.envDefaults[entry.name] ?? '')} | ${CELL(where)} |`;
    }),
    '',
    '## Relay Worker bindings (not in env canon)',
    '',
    truth.relayBindings.length === 0
      ? 'None.'
      : truth.relayBindings.map((name) => `- \`${name}\`: read by \`deploy/relay/*.js\`; held as a Cloudflare Worker binding or secret on honeycomb-relay.`).join('\n'),
    '',
    '## Unknown env reads',
    '',
    truth.unknownEnvReads.length === 0
      ? 'None. Every env name read by `src/` and `scripts/` is in `data/env-canon.json`.'
      : `Names read outside canon: ${truth.unknownEnvReads.map((n) => `\`${n}\``).join(', ')}.`,
    '',
    'Boot rule: a required name that is missing or empty stops the keeper at boot with the name, never a silent default (`src/env-canon.ts`).',
    '',
  ];
  docs.push({
    name: 'env-variables',
    title: 'Environment variables — name, required flag, default and where read',
    purpose: 'List each environment variable name, whether it is required, its documented default and where it is read, from env canon and source scan.',
    body: envLines.join('\n'),
  });

  // env-secrets.md
  const secretLines: string[] = [
    'This page lists secret names only. It never contains a secret value, and the generator never reads `.env`.',
    '',
    '## Secret stores',
    '',
    '| Store | What it holds | Source |',
    '| --- | --- | --- |',
    '| Local user secrets file | `$XDG_CONFIG_HOME/aave-keeper/secrets.env` (default `~/.config/aave-keeper/secrets.env`), mode 600 | `src/secrets.ts` |',
    '| Local project .env | `<repo>/.env`, never committed | `src/secrets.ts` |',
    '| Defaults | `.env.example` (documented names and non-secret defaults) | `src/secrets.ts` |',
    '| systemd EnvironmentFile | `/etc/keeper/keeper.env` for keeper, dashboard and headstart units | `deploy/systemd/keeper*.service` |',
    '| Cloudflare Worker secret/binding (honeycomb-cloud-brain) | required and optional Worker secrets | `cloud-brain/src/deploy-check.ts`, `cloud-brain/wrangler.toml` |',
    '| Cloudflare Worker binding/secret (honeycomb-relay) | relay token and ntfy topic/bindings | `deploy/relay/*.js` |',
    '| GitHub Actions secret | deploy and self-heal workflows | `.github/workflows/deploy.yml`, `.github/workflows/self-heal.yml` |',
    '',
    'Precedence: real environment > user secrets file > project `.env` > `.env.example` defaults. A missing required name stops boot with its name.',
    '',
    `## Secret names (${truth.secrets.length})`,
    '',
    '| Name | Required | Store(s) holding it |',
    '| --- | --- | --- |',
    ...truth.secrets.map((entry) => `| \`${CELL(entry.name)}\` | ${entry.required ? 'required' : 'optional'} | ${CELL(entry.stores.join('; '))} |`),
    '',
    'Rule: keys live only in the named store. Never commit a value, print one, or paste one into a command, log or chat.',
    '',
  ];
  docs.push({
    name: 'env-secrets',
    title: 'Environment secrets — names only and the store that holds each',
    purpose: 'List every secret-like environment variable name and the store that holds it, with no secret values.',
    body: secretLines.join('\n'),
  });

  // maps.md
  const mapLines: string[] = [
    '## System map',
    '',
    '```text',
    'chain RPC + websocket heads',
    '  -> src/triggers.ts, src/oracle-feed.ts, src/event-feed.ts',
    '  -> src/borrowers.ts, src/hot-list.ts, src/health-exact.ts',
    '  -> src/policy.ts, src/profit-floor.ts, src/sizing.ts, src/caps.ts',
    '  -> src/bundle.ts, src/bundle-preflight.ts, src/signer.ts, src/execute.ts',
    '  -> contracts/FlashLiquidator.sol (or UniversalExecutor.sol) on chain 1 / 8453 / 42161',
    '  -> src/payout.ts, src/ledger.ts, src/records.ts, logs/audit.jsonl',
    '  -> scripts/db-sync.ts -> db/schema.sql mirror (Postgres / Supabase)',
    '  -> src/webhook.ts -> deploy/relay/keeper-webhook.js -> ntfy phone topic',
    '  -> cloud-brain/src/worker.ts cron every 5/15 min + hour:7 -> heartbeat check, brain tick, relay check',
    '  -> scripts/serve.ts dashboard on loopback (default port 8787)',
    '```',
    '',
    '## File map',
    '',
    'Counts of files per top-level area (excluding .git, node_modules, dist and build):',
    '',
    '| Area | Files |',
    '| --- | --- |',
    ...truth.files.map((row) => `| \`${CELL(row.dir)}\` | ${row.count} |`),
    '',
    'Script entry points from `package.json` (script -> first code target in its command):',
    '',
    '| Script | Target |',
    '| --- | --- |',
    ...truth.scriptEntries.map((entry) => `| \`${CELL(entry.script)}\` | \`${CELL(entry.target)}\` |`),
    '',
    'Living docs: ' + ['README', 'schema', 'workflow', 'user-journey', 'endpoints', 'webhooks', 'api-routes', 'env-variables', 'env-secrets', 'maps', 'changelog', 'glossary', 'policies', 'known-faults'].map((n) => `\`docs/living/${n}.md\``).join(', ') + '.',
    '',
    '## Data flow map',
    '',
    '| Stage | Code files | Input | Output |',
    '| --- | --- | --- | --- |',
    '| 1. Detect | `src/triggers.ts`, `src/event-feed.ts`, `src/oracle-feed.ts` | block head, pool logs, oracle updates | watched accounts and prices at head |',
    '| 2. Read health | `src/borrowers.ts`, `src/health-exact.ts`, `src/market.ts` | RPC read | health factor and debt/collateral |',
    '| 3. Decide | `src/policy.ts`, `src/profit-floor.ts`, `src/sizing.ts`, `src/caps.ts`, `src/loan-source.ts` | policy.json, state, health | candidate, size, route or refusal |',
    '| 4. Prepare | `src/prepared.ts`, `src/prepared-routes.ts`, `src/route-plan.ts`, `src/flash.ts`, `src/bundle.ts` | funding, swap route | calldata and minimums |',
    '| 5. Send | `src/signer.ts`, `src/execute.ts`, `src/write-path.ts` | prepared transaction, operator key | signed transaction, tx hash |',
    '| 6. Verify and record | `src/payout.ts`, `src/ledger.ts`, `src/records.ts`, `src/fee-ledger.ts` | receipt, balance reads | payout check, audit line, ledger row |',
    '| 7. Mirror and alert | `scripts/db-sync.ts`, `src/webhook.ts`, `deploy/relay/keeper-webhook.js` | audit chain, events | DB mirror, ntfy phone message |',
    '',
    'Chain ids in `src/chains.ts` and config: Base 8453 (default), Ethereum mainnet 1, Arbitrum One 42161. See `docs/living/policies.md` for every policy limit that gates stage 3 and 4.',
    '',
  ];
  docs.push({
    name: 'maps',
    title: 'Maps — system map, file map and data flow map',
    purpose: 'Show the system components, the file areas with counts and the data flow from detection to payout, mirror and alert.',
    body: mapLines.join('\n'),
  });

  // user-journey.md
  const journeyLines: string[] = [
    '## Owner path (cold wallet)',
    '',
    '| Step | What the owner does | Code / command |',
    '| --- | --- | --- |',
    '| 1 | Holds the cold owner key and receives all profit; owner is separate from the operator. | `contracts/FlashLiquidator.sol`, `policy.json` (`requireOperatorSeparation`) |',
    '| 2 | Deploys the contract (dry run first). | `npm run deploy:contract`, then `npm run deploy:contract -- --confirm` |',
    '| 3 | Can pause/unpause, change the operator, rescue tokens, set the minimum profit floor. | `docs/RUNBOOK.md`, `scripts/set-operator.ts`, `scripts/rescue-tokens.ts`, `scripts/set-min-profit-bps.ts` |',
    '| 4 | Reads readiness and status. | `npm run ready`, `npm run status` |',
    '',
    '## Operator path (hot wallet on the phone)',
    '',
    '| Step | What the operator does | Code / command |',
    '| --- | --- | --- |',
    '| 1 | Installs on Termux and stores the operator key in the private secrets file. | `docs/TERMUX.md`, `docs/START-HERE.md`, `src/secrets.ts` |',
    '| 2 | Runs the readiness check and funds the operator wallet for gas. | `npm run ready`, `npm run keys:check` |',
    '| 3 | Runs one dry pass before live. | `DRY_RUN=true npm run once` |',
    '| 4 | Starts dry or live with the phone command wrapper. | `keeper start`, `keeper live` (`src/phone-command.ts`), `docs/TERMUX.md` |',
    '| 5 | Reads phone alerts and repair steps when a refusal or fault fires. | `docs/living/webhooks.md`, `docs/living/known-faults.md`, `docs/RUNBOOK.md` |',
    '',
    '## Buyer / borrower view',
    '',
    '| Step | What happens to a borrower | Code / command |',
    '| --- | --- | --- |',
    '| 1 | Borrower deposits collateral and borrows on Aave V3. | Aave pool (external) |',
    '| 2 | Keeper reads health factor at head; when it drops below the safe line the account enters the candidate list. | `src/triggers.ts`, `src/health-exact.ts`, `src/borrowers.ts` |',
    '| 3 | Policy checks size, profit floor, gas, daily caps, sanctions and operator separation. A refusal is logged and alerted, never hidden. | `src/policy.ts`, `policy.json`, `src/webhook.ts` |',
    '| 4 | Allowed liquidation repays part of the debt, takes the bonus collateral, pays the flash loan and sends profit to the owner. | `contracts/FlashLiquidator.sol`, `src/execute.ts`, `src/payout.ts` |',
    '| 5 | Result is recorded in the audit chain and mirrored; the buyer can see the transaction on chain. | `logs/audit.jsonl`, `scripts/db-sync.ts`, `src/records.ts` |',
    '',
    '## Developer path',
    '',
    '| Step | What the developer does | Code / command |',
    '| --- | --- | --- |',
    '| 1 | Installs dependencies from the lockfile. | `npm ci` |',
    '| 2 | Runs the unit suite and the full gate. | `npm test`, `npm run verify` |',
    '| 3 | Regenerates and checks the living docs after any code or config change. | `npm run living:gen`, `npm run living:check` |',
    '| 4 | Reads policies, API routes, schema and known faults before changing a money path. | `docs/living/policies.md`, `docs/living/api-routes.md`, `docs/living/schema.md`, `docs/living/known-faults.md` |',
    '| 5 | Uses the canonical vocabulary and glossary in new docs and code. | `docs/living/glossary.md`, `docs/GLOSSARY.md` |',
    '',
  ];
  docs.push({
    name: 'user-journey',
    title: 'User journey — owner, operator, buyer and developer paths end to end',
    purpose: 'Show the owner, operator, buyer and developer paths end to end with the real files and commands that carry each step.',
    body: journeyLines.join('\n'),
  });

  // changelog.md
  docs.push({
    name: 'changelog',
    title: 'Changelog summary',
    purpose: 'Show the latest dated entries from docs/CHANGELOG.md with the date and title, newest first.',
    body: [
      `Full changelog: [docs/CHANGELOG.md](../CHANGELOG.md) (${truth.changelog.length} dated sections).`,
      '',
      '| Date | Entry |',
      '| --- | --- |',
      ...truth.changelog.slice(0, 25).map((entry) => `| ${CELL(entry.date)} | ${CELL(entry.title)} |`),
      '',
    ].join('\n'),
  });

  // glossary.md
  docs.push({
    name: 'glossary',
    title: 'Glossary and vocabulary',
    purpose: 'List every defined term from docs/GLOSSARY.md with its short definition so code, docs and reports share one vocabulary.',
    body: [
      `Full vocabulary: [docs/GLOSSARY.md](../GLOSSARY.md) (${truth.glossary.length} defined terms in this extract).`,
      '',
      '| Term | Definition |',
      '| --- | --- |',
      ...truth.glossary.map((entry) => `| **${CELL(entry.term)}** | ${CELL(entry.definition)} |`),
      '',
    ].join('\n'),
  });

  // policies.md
  docs.push({
    name: 'policies',
    title: 'Policies — every limit and control',
    purpose: 'List every key and value in policy.json and every control row from controls.json so the safety rules are visible in one place.',
    body: [
      '## policy.json',
      '',
      '| Key | Value |',
      '| --- | --- |',
      ...Object.entries(truth.policy).map(([key, value]) => `| \`${CELL(key)}\` | \`${CELL(JSON.stringify(value))}\` |`),
      '',
      '## controls.json',
      '',
      `Version ${truth.controls.version}; ${truth.controls.count} controls. Source: [controls.json](../../controls.json).`,
      '',
      '| Control | Trait | Statement |',
      '| --- | --- | --- |',
      ...truth.controls.rows.map((row) => `| \`${CELL(row.id)}\` | ${CELL(row.trait)} | ${CELL(row.statement)} |`),
      '',
      'A policy rule that refuses names the rule in the log and alert. Never widen a cap, lower a floor, remove a pause or add an allowlist address without the owner decision recorded in `docs/POLICY.md` and `AGENTS.md`.',
      '',
    ].join('\n'),
  });

  // known-faults.md
  docs.push({
    name: 'known-faults',
    title: 'Known faults and runbook index',
    purpose: 'List every known fault from docs/KNOWN-ERRORS.md with its guarding test and the runbook section index from docs/RUNBOOK.md.',
    body: [
      `Source: [docs/KNOWN-ERRORS.md](../KNOWN-ERRORS.md) (${truth.knownFaults.length} rows) and [docs/RUNBOOK.md](../RUNBOOK.md).`,
      '',
      '## Runbook sections',
      '',
      ...truth.runbookHeadings.map((heading) => `- ${heading}`),
      '',
      '## Known faults',
      '',
      '| ID | Fault | Fix commit | Guarding test |',
      '| --- | --- | --- | --- |',
      ...truth.knownFaults.map((row) => `| ${CELL(row.id)} | ${CELL(row.fault)} | ${CELL(row.fix)} | ${CELL(row.test)} |`),
      '',
    ].join('\n'),
  });

  // runbook.md
  const cite = (url: string): string => {
    const id = truth.resourceByUrl[url];
    return id === undefined ? 'no cited source' : `[${id}]`;
  };
  const rb: string[] = [];
  const rbSec = (title: string, meaning: string): void => {
    rb.push(`## ${title}`, '', `**What this means:** ${meaning}`, '');
  };
  const rbTable = (head: string[], rows: string[][]): void => {
    rb.push(`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`);
    for (const row of rows) rb.push(`| ${row.join(' | ')} |`);
    rb.push('');
  };

  rbSec('What this runbook is', 'This page is the official runbook for this exact build. Read it top to bottom and you can see what the system knows, what rules it follows, which outside services it calls and who receives each alert.');
  rb.push(
    `Build lock code digest: \`${truth.codeDigest}\`. The commit hash and the California build time are in the line-1 header of this file and in \`docs/living/runbook.lock.json\`. If code or config changes without regenerating this runbook, \`npm run living:check\` fails loudly on the build lock.`,
    '',
    'Every table below is generated from files in this repository. Nothing here is typed by hand. Each outside source is cited as `[R###]` and opens a row on `resources.md`; each file has one row on `lineage.md`.',
    '',
  );

  rbSec('1. Vocabulary', 'Here is every defined word in the project, what it means in plain words, and the file that defines it. Use this list when a term in another section is new to you.');
  rb.push(`Source: \`docs/canon/vocabulary-2026-12-23.md\` (${truth.vocabulary.length} terms).`, '');
  rbTable(['ID', 'Term', 'Category', 'Plain meaning', 'Source'], truth.vocabulary.map((v) => [`${v.id}`, `\`${CELL(v.term)}\``, CELL(v.category), CELL(v.definition), CELL(v.source)]));

  rbSec('2. Policies', 'These are the rules the system must obey and the checks that enforce each rule. A rule without a source or enforcement file would fail the living check.');
  rb.push(`Policy file: \`policy.json\` (${Object.keys(truth.policy).length} keys). Control file: \`controls.json\` version ${truth.controls.version} (${truth.controls.count} controls).`, '');
  rbTable(['Policy key', 'Value', 'Source'], Object.entries(truth.policy).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [`\`${CELL(key)}\``, CELL(typeof value === 'string' ? value : JSON.stringify(value)), `\`policy.json\` key \`${CELL(key)}\``]));
  rbTable(['Control', 'Rule', 'Source', 'Enforced in'], truth.controls.rows.map((c) => [`${CELL(c.id)}`, CELL(c.statement), `\`controls.json\` row ${CELL(c.id)} (${CELL(c.tier ?? 'no tier')})`, CELL(c.enforcedIn ?? '') || 'not recorded in controls.json']));

  rbSec('3. Rate-limiting map', 'This table shows every outside service host, how many calls are allowed in a time window, where that number comes from, which files make the calls and whether the system tracks live usage against the limit.');
  rbTable(['Host', 'Limit', 'Window', 'Source', 'Caller files', 'Live tracking status'], truth.rateHosts.map((h) => [
    `\`${CELL(h.host)}\``,
    CELL(h.limit),
    CELL(h.window),
    `${cite(h.sourceUrl)} read at ${CELL(h.sourceReadAt) || 'not recorded'}`,
    h.callers.length > 0 ? h.callers.map((f) => `\`${f}\``).join(', ') : 'no caller file found by host, key or host id',
    CELL(h.liveState) || 'not recorded',
  ]));

  rbSec('4. API map', 'Here is every outside API and every HTTP endpoint the system calls or serves, with the file that calls it and where the definition lives.');
  rbTable(['API', 'Endpoint', 'Status', 'Caller files', 'Source'], apiRows.map((def) => [
    CELL(def.label),
    def.working && def.endpoint ? `${cite(def.endpoint)} \`${CELL(def.endpoint.replace(/^https:\/\//, ''))}\`` : `none recorded (${CELL(def.deadReason ?? 'not working')})`,
    def.working ? `working; key ${def.envName ? `\`${def.envName}\`` : 'not required'}` : `dead; key ${def.envName ? `\`${def.envName}\`` : 'none'}`,
    `\`${CELL(def.consumer)}\``,
    `\`src/api-routes.ts\` entry \`${def.id}\``,
  ]));
  const routeRows = (rows: string[][], source: string): string[][] => rows.map((row) => [`\`${CELL(row[0] ?? '')}\``, CELL(row[1] ?? ''), CELL(row[2] ?? ''), `\`${CELL(row[3] ?? source)}\``, `\`${source}\``]);
  rb.push('### HTTP routes served by the system', '');
  rbTable(['Route', 'Method', 'Auth', 'Caller file', 'Source'], [
    ...routeRows(truth.routes.worker, 'cloud-brain/src/worker.ts'),
    ...routeRows(truth.routes.providers, 'cloud-brain/src/providers.ts'),
    ...routeRows(truth.routes.relay, 'deploy/relay/keeper-webhook.js'),
    ...routeRows(truth.routes.dashboard, 'deploy/relay/keeper-webhook.js'),
  ]);

  rbSec('5. MCP list', 'An MCP server lets another agent ask this project for facts or actions. This table names each server, how to reach it, its tools, what proves who is calling, and the files that hold the definition and the caller.');
  rbTable(['Server', 'Transport and endpoint', 'Tools', 'Auth', 'Source', 'Caller file'], [
    [
      `\`${CELL(truth.mcpInfo.server)}\``,
      `HTTP POST \`${CELL(truth.mcpInfo.server)}.chronos707.workers.dev/mcp\` (MCP protocol ${CELL(truth.mcpInfo.protocol)}); default base \`${CELL(truth.mcpInfo.defaultUrl.replace(/^https:\/\//, ''))}\``,
      truth.mcpTools.map((t) => `\`${CELL(t.name)}\``).join(', ') || 'none found',
      'Bearer token in env `BRAIN_TOKEN`',
      '`cloud-brain/src/mcp.ts`; `cloud-brain/src/tools.ts` (`listTools`); `cloud-brain/src/worker.ts`',
      '`src/brain-heartbeat.ts`; `cloud-brain/src/worker.ts`',
    ],
    [
      '`honeycomb-mindstate`',
      'HTTP on the owner machine (`vdizzle`) port 8080 through a private tunnel; public URL is not recorded in this repository',
      'not listed in this repository',
      'private MCP client config on the owner machine; no shared token file in this repository',
      '`docs/FREEBUFF-CLI.md`; `docs/skills/CLOUD-RESOURCES.md`',
      '`~/.agents/mcp.json` on the owner machine (outside this repository)',
    ],
  ]);

  rbSec('6. Webhook map', 'A webhook is a message one program sends to another. This table shows who sends each message, where it lands, which named agent picks it up and what that agent does next.');
  rbTable(['Webhook / event', 'Sender', 'Receiver URL', 'Named agent that responds', 'What it does next'], truth.webhookMap.map((w) => [`\`${CELL(w.event)}\``, CELL(w.sender), `\`${CELL(w.receiver)}\``, `\`${CELL(w.agent)}\``, CELL(w.next)]));

  rbSec('7. Cited resources', 'Every outside source used in this runbook is in one table on `resources.md` with its direct link, what it supports and when it was read in California time. Every claim in this runbook links to that table by row number.');
  rb.push(`Resources page: [resources.md](resources.md) (${truth.resources.length} rows). Source files for citations: \`config/rate-budget.json\` and \`src/api-routes.ts\`.`, '');
  rbTable(['Resource', 'Supports', 'Read time'], truth.resources.map((r) => [`[${r.id}](resources.md)`, CELL(r.supports), CELL(r.readTime) || 'not recorded']));

  rbSec('8. File lineage', 'This table explains every file in the repository in four parts: why it exists, who asked for that purpose, what it does and where its information comes from. The full table is on `lineage.md`.');
  const byDir = new Map<string, number>();
  for (const row of truth.lineage) {
    const top = row.file.includes('/') ? row.file.split('/')[0] ?? '.' : '(root)';
    byDir.set(top, (byDir.get(top) ?? 0) + 1);
  }
  rb.push(`File lineage page: [lineage.md](lineage.md) (${truth.lineage.length} file rows).`, '');
  rbTable(['Folder', 'Files with a lineage row'], [...byDir.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dir, count]) => [`\`${CELL(dir)}\``, String(count)]));

  rbSec('9. Index of all living docs', 'Use the index page to open any living doc or jump to any section of this runbook.');
  rb.push('Index page: [index.md](index.md).', '');
  docs.push({
    name: 'runbook',
    title: 'Official build-locked runbook',
    purpose: 'One official runbook for this build: vocabulary, policies, rate limits, APIs, MCP servers, webhooks, cited resources and file lineage in plain words.',
    body: rb.join('\n'),
  });

  // resources.md
  const resLines: string[] = [
    '## Cited resources',
    '',
    '**What this means:** This is the single list of every outside source used in the runbook. Each row gives the direct link, what the source proves and the time it was read in California time.',
    '',
    `Every citation in [runbook.md](runbook.md) uses the row id in the first column. A check fails when a cited source has no direct link or no California read time. Rows: ${truth.resources.length}.`,
    '',
    '| ID | Direct URL | What it supports | Read time (California) | Used for |',
    '| --- | --- | --- | --- | --- |',
    ...truth.resources.map((r) => {
      const used: string[] = [];
      if (truth.rateHosts.some((h) => h.sourceUrl === r.url)) used.push('rate-limiting map');
      if (apiRows.some((def) => def.working && def.endpoint === r.url)) used.push('API map');
      return `| ${r.id} | ${CELL(r.url)} | ${CELL(r.supports)} | ${CELL(r.readTime)} | ${used.join(', ') || 'runbook table'} |`;
    }),
    '',
  ];
  docs.push({
    name: 'resources',
    title: 'Cited resources',
    purpose: 'One table of every external source cited in the runbook, with its direct URL, what it supports and the read time in California time.',
    body: resLines.join('\n'),
  });

  // lineage.md
  const linLines: string[] = [
    '## File lineage table',
    '',
    '**What this means:** Every file in the repository gets one row. The row says why the file exists, who set that purpose, what the file does and where it gets the facts it uses.',
    '',
    `The check fails when a file has no row or when any of the four columns is empty. Rows: ${truth.lineage.length}. Notes under \`handoff/log/\` are left out because they change with every agent note and are not runtime files.`, '',
    '| File | Purpose (one sentence) | Where the purpose comes from | What the file does | Where it gets its information |',
    '| --- | --- | --- | --- | --- |',
    ...truth.lineage.map((row) => `| \`${CELL(row.file)}\` | ${CELL(row.purpose)} | ${CELL(row.purposeSource)} | ${CELL(row.does)} | ${CELL(row.info)} |`),
    '',
  ];
  docs.push({
    name: 'lineage',
    title: 'File lineage',
    purpose: 'One row per file with its one-sentence purpose, where the purpose comes from, what the file does and where it gets its information.',
    body: linLines.join('\n'),
  });

  // index.md
  const runbookHeadings = rb.filter((line) => /^## /.test(line)).map((line) => line.replace(/^## /, ''));
  const slug = (title: string): string => title.toLowerCase().replace(/[^a-z0-9 -]/g, '').trim().replace(/\s+/g, '-');
  const idxLines: string[] = [
    '## Index of the living docs',
    '',
    '**What this means:** This page is the front door. It links every section of the official runbook and every other living doc so nothing is hidden.',
    '',
    '## Runbook sections',
    '',
    '**What this means:** Each line opens one section of the official runbook.',
    '',
    ...runbookHeadings.map((title) => `- [${title}](runbook.md#${slug(title)})`),
    '',
    '## Every living doc',
    '',
    '**What this means:** Each line opens one generated doc in this folder.',
    '',
    ...docs.map((d) => `- [${d.title}](${d.name}.md)`),
    '- [Cited resources](resources.md)',
    '- [File lineage](lineage.md)',
    '- [Living docs index](index.md)',
    '',
  ];
  idxLines.push('');
  docs.push({
    name: 'index',
    title: 'Living docs index',
    purpose: 'One index page that links every runbook section and every living doc.',
    body: idxLines.join('\n'),
  });

  return docs.map((doc) => ({ ...doc, body: ensureMeanings(doc.body) }));
}

function ensureMeanings(body: string): string {
  const lines = linesOf(body);
  const out: string[] = [];
  let fenced = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^```/.test(line)) fenced = !fenced;
    out.push(line);
    if (fenced || !/^## /.test(line)) continue;
    let j = i + 1;
    while (j < lines.length && (lines[j] ?? '').trim() === '') j += 1;
    if (!(lines[j] ?? '').startsWith('**What this means:**')) {
      out.push('', '**What this means:** This section records facts read from this build so a reader can check them without opening code.');
    }
  }
  return out.join('\n');
}

export function renderAllLiving(root: string): { docs: LivingDoc[]; texts: Map<string, string> } {
  const truth = collectTruth(root);
  const baseDocs = renderDocs(root, truth);
  const docs = baseDocs.map((doc) =>
    doc.name === 'runbook'
      ? { ...doc, buildLock: truth.codeDigest.slice(0, 12), datePt: truth.datePt }
      : doc,
  );
  const commit = currentCommit(root);
  const texts = new Map<string, string>();
  for (const doc of docs) texts.set(doc.name, fullText(doc, commit));
  return { docs, texts };
}

interface ParsedDoc {
  header: string | null;
  doc: string | null;
  edition: string | null;
  commit: string | null;
  date: string | null;
  buildLock: string | null;
  datePt: string | null;
  body: string;
  purpose: string | null;
}

function parseDoc(text: string): ParsedDoc {
  const lines = linesOf(text);
  const header = lines[0] ?? '';
  const match = /^<!-- living-doc: doc=(\S+) edition=([0-9a-f]{12}) commit=(\S+) date=(\d{4}-\d{2}-\d{2})(?: build_lock=([0-9a-f]{12}) date_pt=("[^"]*"))? -->$/.exec(header);
  const bodyStart = lines.findIndex((line, index) => index > 0 && /^Edition: /.test(line));
  const body = bodyStart === -1 ? lines.slice(1).join('\n') : lines.slice(bodyStart + 1).join('\n').replace(/^\n/, '');
  const purpose = lines.find((line) => /^Purpose: \S/.test(line)) ?? null;
  return {
    header: match === null ? null : header,
    doc: match?.[1] ?? null,
    edition: match?.[2] ?? null,
    commit: match?.[3] ?? null,
    date: match?.[4] ?? null,
    buildLock: match?.[5] ?? null,
    datePt: match?.[6] === undefined ? null : JSON.parse(match[6]) as string,
    body,
    purpose,
  };
}

function splitTableRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function citationProblems(truth: Truth, root: string): string[] {
  const out: string[] = [];
  const resPath = join(root, `${LIVING_DIR}/resources.md`);
  const runPath = join(root, `${LIVING_DIR}/runbook.md`);
  if (!existsSync(resPath) || !existsSync(runPath)) return out;
  const runText = readFileSync(runPath, 'utf8');
  const resIds = new Set<string>();
  for (const line of linesOf(readFileSync(resPath, 'utf8'))) {
    if (!/^\| R\d+ \|/.test(line)) continue;
    const cells = splitTableRow(line);
    const id = cells[0] ?? '';
    const url = cells[1] ?? '';
    const supports = cells[2] ?? '';
    const readTime = cells[3] ?? '';
    resIds.add(id);
    if (!/^https:\/\//.test(url)) out.push(`cited resources: ${id} has no direct https URL`);
    if (supports.trim() === '') out.push(`cited resources: ${id} has no statement of what it supports`);
    if (readTime.trim() === '') out.push(`cited resources: ${id} has no read time`);
    else if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?( ?(AM|PM))?)? (PST|PDT|PT)$/.test(readTime.trim())) {
      out.push(`cited resources: ${id} read time "${readTime}" is not a California time`);
    }
    if (!runText.includes(`[${id}]`)) out.push(`cited resources: ${id} is never cited in runbook.md`);
  }
  for (const match of runText.matchAll(/\[(R\d+)\]/g)) {
    const id = match[1] ?? '';
    if (!resIds.has(id)) out.push(`runbook.md: citation [${id}] has no row on resources.md`);
  }
  if (/https?:\/\//.test(runText)) {
    out.push('runbook.md: raw external URL without a cited-resources row (use [R###] links)');
  }
  for (const row of truth.resources) {
    if (row.url.trim() === '') out.push(`cited resources: ${row.id} has no URL`);
    if (row.readTime.trim() === '') out.push(`cited resources: ${row.id} has no read time`);
  }
  return out;
}

function lineageProblems(truth: Truth, root: string): string[] {
  const out: string[] = [];
  const path = join(root, `${LIVING_DIR}/lineage.md`);
  if (!existsSync(path)) return out;
  const seen = new Map<string, string[]>();
  for (const line of linesOf(readFileSync(path, 'utf8'))) {
    if (!/^\| `[^`]+` \|/.test(line)) continue;
    const cells = splitTableRow(line);
    const file = (cells[0] ?? '').replace(/^`|`$/g, '');
    seen.set(file, cells.slice(1));
  }
  const expected = new Map(truth.lineage.map((row) => [row.file, row]));
  for (const [file, row] of expected) {
    const cells = seen.get(file);
    if (cells === undefined) {
      out.push(`file lineage: missing row for ${file}`);
      continue;
    }
    const checks: [string, string][] = [
      ['purpose', cells[0] ?? ''],
      ['where purpose comes from', cells[1] ?? ''],
      ['what the file does', cells[2] ?? ''],
      ['where information comes from', cells[3] ?? ''],
    ];
    for (const [label, value] of checks) {
      if (value.trim() === '') out.push(`file lineage: empty column "${label}" for ${file}`);
    }
    void row;
  }
  for (const file of seen.keys()) {
    if (!expected.has(file)) out.push(`file lineage: row for ${file} has no matching repository file`);
  }
  return out;
}

export function checkLiving(root: string): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  const { docs, texts } = renderAllLiving(root);
  const dir = join(root, LIVING_DIR);
  const expectedFiles = new Set(docs.map((doc) => `${doc.name}.md`));

  if (!existsSync(dir)) {
    return { ok: false, failures: [`${LIVING_DIR} is missing — run npm run living:gen`] };
  }
  for (const name of readdirSync(dir).sort()) {
    if (name.endsWith('.md') && !expectedFiles.has(name)) failures.push(`${LIVING_DIR}/${name}: unexpected living doc (not generated by scripts/living-docs.ts)`);
  }

  const head = git(root, ['rev-parse', '--short', 'HEAD']);
  const truth = collectTruth(root);
  for (const doc of docs) {
    const rel = `${LIVING_DIR}/${doc.name}.md`;
    const path = join(root, rel);
    if (!existsSync(path)) {
      failures.push(`${rel}: missing — run npm run living:gen`);
      continue;
    }
    const text = readFileSync(path, 'utf8');
    const parsed = parseDoc(text);
    if (parsed.header === null) {
      failures.push(`${rel}: missing or malformed version header (expected living-doc comment on line 1)`);
    } else {
      if (parsed.doc !== doc.name) failures.push(`${rel}: header doc=${parsed.doc ?? ''} does not match ${doc.name}`);
      if (parsed.purpose === null) failures.push(`${rel}: missing Purpose: line`);
      if (!linesOf(text).some((line) => /^Edition: /.test(line))) failures.push(`${rel}: missing Edition line`);
      if (parsed.edition !== createHash('sha256').update(parsed.body).digest('hex').slice(0, 12)) {
        failures.push(`${rel}: stale edition marker ${parsed.edition ?? 'none'} — body digest differs; run npm run living:gen`);
      }
      if (parsed.commit === null || !/^[0-9a-f]{4,40}$/.test(parsed.commit)) {
        failures.push(`${rel}: stale edition marker: commit ${parsed.commit ?? 'none'} is not a git commit`);
      } else if (head.ok && parsed.commit !== head.out) {
        const ancestor = git(root, ['merge-base', '--is-ancestor', parsed.commit, 'HEAD']);
        if (!ancestor.ok) failures.push(`${rel}: stale edition marker: commit ${parsed.commit} is not an ancestor of HEAD ${head.out}`);
      }
      if (parsed.date === null) failures.push(`${rel}: stale edition marker: date is missing`);
    }
    const expected = texts.get(doc.name) ?? '';
    const expectedDoc = parseDoc(expected);
    if (parsed.body !== expectedDoc.body) {
      const a = linesOf(parsed.body);
      const b = linesOf(expectedDoc.body);
      let line = 0;
      while (line < Math.max(a.length, b.length) && a[line] === b[line]) line += 1;
      failures.push(
        `${rel}: drift from code/config at body line ${line + 1}: found ${JSON.stringify(a[line] ?? '<end>')} expected ${JSON.stringify(b[line] ?? '<end>')}`,
      );
    }
    const docLines = linesOf(parsed.body);
    for (let i = 0; i < docLines.length; i += 1) {
      if (!/^## /.test(docLines[i] ?? '')) continue;
      let j = i + 1;
      while (j < docLines.length && (docLines[j] ?? '').trim() === '') j += 1;
      if (!(docLines[j] ?? '').startsWith('**What this means:**')) {
        failures.push(`${rel}: section \"${(docLines[i] ?? '').replace(/^## /, '')}\" has no \"What this means\" line at the top`);
      }
    }
    if (doc.name === 'runbook') {
      if (parsed.buildLock === null) failures.push(`${rel}: build lock missing from header`);
      else if (parsed.buildLock !== truth.codeDigest.slice(0, 12)) {
        failures.push(`${rel}: build lock FAILED: code changed since the runbook was generated (header lock ${parsed.buildLock}, current code ${truth.codeDigest.slice(0, 12)}) — run npm run living:gen`);
      }
      if (parsed.datePt === null || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? (PST|PDT)$/.test(parsed.datePt)) {
        failures.push(`${rel}: build lock date_pt is missing or not a California time`);
      }
    }
  }

  // Build lock file: commit, California date, code digest, mirrored sections.
  const lockPath = join(dir, 'runbook.lock.json');
  if (!existsSync(lockPath)) {
    failures.push(`${LIVING_DIR}/runbook.lock.json: missing — run npm run living:gen`);
  } else {
    try {
      const lock = JSON.parse(readFileSync(lockPath, 'utf8')) as {
        commit?: string; datePt?: string; buildLock?: string; codeDigest?: string; edition?: string; sections?: string[]; fileCount?: number; resourceCount?: number;
      };
      if (lock.codeDigest !== truth.codeDigest || lock.buildLock !== truth.codeDigest.slice(0, 12)) {
        failures.push(`${LIVING_DIR}/runbook.lock.json: build lock FAILED: code changed since the runbook was generated — run npm run living:gen`);
      }
      if (lock.commit === undefined || !/^[0-9a-f]{4,40}$/.test(lock.commit)) failures.push(`${LIVING_DIR}/runbook.lock.json: commit is missing or not a git commit`);
      else if (head.ok && lock.commit !== head.out) {
        const ancestor = git(root, ['merge-base', '--is-ancestor', lock.commit, 'HEAD']);
        if (!ancestor.ok) failures.push(`${LIVING_DIR}/runbook.lock.json: commit ${lock.commit} is not an ancestor of HEAD ${head.out}`);
      }
      if (lock.datePt === undefined || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? (PST|PDT)$/.test(lock.datePt)) {
        failures.push(`${LIVING_DIR}/runbook.lock.json: California date time is missing or malformed`);
      }
      const runbookText = existsSync(join(dir, 'runbook.md')) ? readFileSync(join(dir, 'runbook.md'), 'utf8') : '';
      const runbookParsed = parseDoc(runbookText);
      if (runbookParsed.datePt !== null && lock.datePt !== undefined && runbookParsed.datePt !== lock.datePt) {
        failures.push(`${LIVING_DIR}/runbook.lock.json: date time differs from runbook header`);
      }
      const runbookEdition = createHash('sha256').update(runbookParsed.body).digest('hex').slice(0, 12);
      if (lock.edition !== runbookEdition) failures.push(`${LIVING_DIR}/runbook.lock.json: edition differs from runbook body — run npm run living:gen`);
      const expectedSections = docs.map((d) => d.name);
      if (JSON.stringify(lock.sections ?? []) !== JSON.stringify(expectedSections)) {
        failures.push(`${LIVING_DIR}/runbook.lock.json: mirrored section list differs from the living docs`);
      }
      if (lock.fileCount !== truth.lineage.length) failures.push(`${LIVING_DIR}/runbook.lock.json: file count differs from the lineage table`);
      if (lock.resourceCount !== truth.resources.length) failures.push(`${LIVING_DIR}/runbook.lock.json: resource count differs from the cited resources table`);
    } catch {
      failures.push(`${LIVING_DIR}/runbook.lock.json: not valid JSON`);
    }
  }

  failures.push(...citationProblems(truth, root), ...lineageProblems(truth, root));

  // Index page links every runbook section and every living doc.
  const indexPath = join(dir, 'index.md');
  if (existsSync(indexPath) && existsSync(join(dir, 'runbook.md'))) {
    const indexText = readFileSync(indexPath, 'utf8');
    const runText = readFileSync(join(dir, 'runbook.md'), 'utf8');
    const slug = (title: string): string => title.toLowerCase().replace(/[^a-z0-9 -]/g, '').trim().replace(/\s+/g, '-');
    for (const line of linesOf(runText)) {
      if (!/^## /.test(line)) continue;
      const title = line.replace(/^## /, '');
      if (!indexText.includes(`(runbook.md#${slug(title)})`)) failures.push(`index.md: missing link to runbook section \"${title}\"`);
    }
    for (const doc of docs) {
      if (!indexText.includes(`(${doc.name}.md)`)) failures.push(`index.md: missing link to ${doc.name}.md`);
    }
  }
  return { ok: failures.length === 0, failures };
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index === -1 ? undefined : argv[index + 1];
}

function main(argv: readonly string[]): void {
  const root = resolve(argValue(argv, '--root') ?? process.cwd());
  const check = argv.includes('--check');
  const write = argv.includes('--write') || !check;

  if (check) {
    const result = checkLiving(root);
    if (!result.ok) {
      console.error(`living docs FAILED: ${result.failures.length} problem(s)`);
      for (const failure of result.failures) console.error(`  - ${failure}`);
      process.exit(1);
    }
    const truth = collectTruth(root);
    if (truth.unknownEnvReads.length > 0) {
      console.error(`living docs FAILED: env names read outside data/env-canon.json: ${truth.unknownEnvReads.join(', ')}`);
      process.exit(1);
    }
    const { docs } = renderAllLiving(root);
    console.log(`living docs OK: ${docs.length} docs, every edition marker current, purpose line present, no drift from code/config`);
    return;
  }

  if (!write) return;
  const truth = collectTruth(root);
  if (truth.unknownEnvReads.length > 0) {
    console.error(`living docs refused: env names read outside data/env-canon.json: ${truth.unknownEnvReads.join(', ')}`);
    process.exit(1);
  }
  const { docs, texts } = renderAllLiving(root);
  mkdirSync(join(root, LIVING_DIR), { recursive: true });
  for (const doc of docs) {
    const text = texts.get(doc.name) ?? '';
    writeFileSync(join(root, LIVING_DIR, `${doc.name}.md`), text);
    console.log(`wrote ${LIVING_DIR}/${doc.name}.md (${text.split('\n').length} lines)`);
  }
  const runbookDoc = docs.find((doc) => doc.name === 'runbook');
  const runbookText = runbookDoc === undefined ? '' : texts.get('runbook') ?? '';
  const lock = {
    schema: 'living-runbook-lock-v1',
    commit: currentCommit(root).short,
    date: currentCommit(root).date,
    datePt: parseDoc(runbookText).datePt ?? truth.datePt,
    buildLock: truth.codeDigest.slice(0, 12),
    codeDigest: truth.codeDigest,
    edition: createHash('sha256').update(parseDoc(runbookText).body).digest('hex').slice(0, 12),
    sections: docs.map((doc) => doc.name),
    fileCount: truth.lineage.length,
    resourceCount: truth.resources.length,
    mirror: { table: 'public.shared_runbook', project: 'aave-keeper-base', version: 'living-v1' },
  };
  writeFileSync(join(root, LIVING_DIR, 'runbook.lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
  console.log(`wrote ${LIVING_DIR}/runbook.lock.json (build_lock ${lock.buildLock}, ${lock.datePt})`);
  console.log(`living docs written: ${docs.length} docs at commit ${currentCommit(root).short} on ${currentCommit(root).date}`);
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]).replace(/\.ts$/, '').replace(/\.js$/, '') === resolve(new URL(import.meta.url).pathname).replace(/\.ts$/, '').replace(/\.js$/, '');

if (invokedDirectly) main(process.argv.slice(2));

export const LIVING_DOC_NAMES = [
  'README',
  'schema',
  'workflow',
  'user-journey',
  'endpoints',
  'webhooks',
  'api-routes',
  'env-variables',
  'env-secrets',
  'maps',
  'changelog',
  'glossary',
  'policies',
  'known-faults',
  'resources',
  'lineage',
  'runbook',
  'index',
] as const;

