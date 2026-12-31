// PURPOSE: Test file that checks freebuff cli.test for aave-keeper-base.
/**
 * Freebuff CLI readiness guards.
 *
 * The Freebuff CLI reads the root AGENTS.md as the instruction file, the project
 * .agents/config.json gates and the project .agents/mcp.json MCP servers (the
 * config path the CLI docs name). This test proves that every URL in mcp.json
 * is documented in a tracked repository doc (an invented URL fails the same
 * checker), that the config gates and finalPass commands match the real
 * package.json scripts and tsconfigs, that AGENTS.md is the one instruction file
 * under the 64,000 character cap, that docs/INDEX.md links docs/FREEBUFF-CLI.md,
 * and that its Linux laptop section keeps the exact verified one-line commands
 * while every npm script it names still exists in package.json.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MCP_FILE = fileURLToPath(new URL('../.agents/mcp.json', import.meta.url));
const CONFIG_FILE = fileURLToPath(new URL('../.agents/config.json', import.meta.url));
const PACKAGE_FILE = fileURLToPath(new URL('../package.json', import.meta.url));
const AGENTS_FILE = fileURLToPath(new URL('../AGENTS.md', import.meta.url));
const GUIDE_FILE = fileURLToPath(new URL('../docs/FREEBUFF-CLI.md', import.meta.url));
const LAPTOP_HEADING = '## Linux laptop: read-only pull, check and status';
const LAPTOP_STATUS_COMMAND =
  'cd "$HOME/aave-keeper-base" && git pull --ff-only && ([ -d node_modules/tsx ] || npm ci) && npm run compile:contract && RPC_URL=https://ethereum-rpc.publicnode.com npm run status:mainnet';
const LAPTOP_SELF_CHECK_COMMAND =
  'cd "$HOME/aave-keeper-base" && (npm run check:docs || { echo "FAILED: check:docs"; exit 1; }) && (npm run check:index || { echo "FAILED: check:index"; exit 1; }) && (npm run check:commands || { echo "FAILED: check:commands"; exit 1; }) && (npm run check:strict || { echo "FAILED: check:strict"; exit 1; }) && (npm test || { echo "FAILED: test"; exit 1; })';
const LAPTOP_REQUIRED_SCRIPTS = [
  'check:docs',
  'check:index',
  'check:commands',
  'check:strict',
  'compile:contract',
  'status:mainnet',
  'test',
];

interface McpRemoteServer {
  type?: string;
  url?: string;
  command?: string;
  headers?: Record<string, string>;
}

interface McpFile {
  mcpServers?: Record<string, McpRemoteServer>;
}

interface PackageFile {
  version?: string;
  scripts?: Record<string, string>;
}

interface Gate {
  name: string;
  run: string;
}

interface ToolCheck {
  name: string;
  run: string;
}

interface ConfigFile {
  defaultBranch?: string;
  versionFile?: string;
  test?: string;
  gates?: Gate[];
  finalPass?: {
    tools?: ToolCheck[];
    tests?: ToolCheck[];
  };
}

const read = (file: string): string => readFileSync(file, 'utf8');

/** Every tracked Markdown doc that can document a URL: root docs, docs/ and cloud-brain/. */
function repoDocTexts(root: string): string[] {
  const files: string[] = [];
  for (const name of [
    'README.md',
    'AGENTS.md',
    'CONTRIBUTING.md',
    'RELEASING.md',
    'SECURITY.md',
    'CHANGELOG.md',
    'READINESS.md',
  ]) {
    const full = join(root, name);
    if (existsSync(full)) files.push(full);
  }
  const walk = (dir: string): void => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) files.push(full);
    }
  };
  walk(join(root, 'docs'));
  walk(join(root, 'cloud-brain'));
  return files.map(read);
}

function serverUrls(mcpText: string): string[] {
  const parsed = JSON.parse(mcpText) as McpFile;
  const urls: string[] = [];
  for (const server of Object.values(parsed.mcpServers ?? {})) {
    if (typeof server.url === 'string' && server.url.length > 0) urls.push(server.url);
  }
  return urls;
}

/** URLs named in an mcp.json that appear in no tracked repository doc. */
function undocumentedMcpUrls(mcpText: string, docs: string[]): string[] {
  return serverUrls(mcpText).filter((url) => !docs.some((text) => text.includes(url)));
}

/** The body of one level-2 Markdown section, or empty when the heading is absent. */
function sectionByHeading(markdown: string, heading: string): string {
  const marker = `\n${heading}\n`;
  const start = markdown.indexOf(marker);
  if (start === -1) return '';
  const bodyStart = start + marker.length;
  const next = markdown.indexOf('\n## ', bodyStart);
  return markdown.slice(bodyStart, next === -1 ? undefined : next);
}

/** Every npm script name the text asks the reader to run. */
function namedScripts(text: string): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(/npm run (?:-s )?([A-Za-z0-9:_-]+)/g)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  if (/\bnpm test\b/.test(text)) names.add('test');
  return [...names].sort();
}

/** Scripts the text names that package.json no longer defines. */
function missingNamedScripts(text: string, scripts: Record<string, string>): string[] {
  return namedScripts(text).filter((name) => !(name in scripts));
}

test('every URL in .agents/mcp.json is documented in the repo, and an invented URL fails', () => {
  assert.equal(existsSync(MCP_FILE), true, '.agents/mcp.json must exist (the path the CLI docs name)');
  assert.equal(existsSync(join(ROOT, 'mcp.json')), false, 'the CLI reads .agents/mcp.json, not a root mcp.json');
  const mcpText = read(MCP_FILE);
  const parsed = JSON.parse(mcpText) as McpFile;
  const servers = parsed.mcpServers ?? {};
  const names = Object.keys(servers);
  assert.ok(names.length > 0, '.agents/mcp.json must define at least one server');
  assert.ok('honeycomb-cloud-brain' in servers, 'the Cloud Brain MCP server must be wired');
  const brain = servers['honeycomb-cloud-brain'];
  assert.ok(brain !== undefined);
  assert.equal(brain.type, 'http');
  assert.equal(brain.url, 'https://honeycomb-cloud-brain.chronos707.workers.dev/mcp');
  assert.equal(brain.headers?.Authorization, 'Bearer $BRAIN_TOKEN');

  for (const [name, server] of Object.entries(servers)) {
    for (const [header, value] of Object.entries(server.headers ?? {})) {
      assert.match(
        value,
        /^(?:Bearer )?\$[A-Z][A-Z0-9_]*$/,
        `${name} header ${header} must reference a shell variable, never a literal token`,
      );
    }
  }

  const docs = repoDocTexts(ROOT);
  const urls = serverUrls(mcpText);
  assert.ok(urls.length > 0, '.agents/mcp.json must name at least one URL for this guard to check');
  assert.deepEqual(undocumentedMcpUrls(mcpText, docs), [], 'every mcp.json URL must be documented in a tracked repo doc');

  const invented = 'https://invented.example.test/mcp';
  const fixture = JSON.stringify({ mcpServers: { invented: { type: 'http', url: invented } } });
  assert.deepEqual(
    undocumentedMcpUrls(fixture, docs),
    [invented],
    'the same checker must reject an mcp.json URL that no tracked repo doc names',
  );
});

test('.agents/config.json gates and finalPass commands match the real package.json scripts today', () => {
  const pkg = JSON.parse(read(PACKAGE_FILE)) as PackageFile;
  const config = JSON.parse(read(CONFIG_FILE)) as ConfigFile;
  const scripts = pkg.scripts ?? {};

  assert.equal(config.defaultBranch, 'main');
  assert.equal(config.versionFile, 'package.json');
  assert.equal(config.test, 'npm test');
  assert.ok(typeof scripts.test === 'string' && scripts.test.length > 0, 'package.json must keep a test script');

  const gates = config.gates ?? [];
  assert.ok(gates.length > 0, '.agents/config.json must list gates');
  const tsconfigs: string[] = [];
  for (const gate of gates) {
    const run = gate.run.trim();
    const npmRun = /^npm run ([\w:-]+)$/.exec(run);
    if (npmRun !== null) {
      const name = npmRun[1] ?? '';
      assert.ok(name in scripts, `gate ${gate.name} runs npm run ${name}, which package.json does not define`);
      continue;
    }
    if (run === 'npm test') {
      assert.ok('test' in scripts, 'gate test runs npm test, which package.json does not define');
      continue;
    }
    if (run === 'npm ci') {
      assert.equal(existsSync(join(ROOT, 'package-lock.json')), true, 'gate install runs npm ci and needs package-lock.json');
      continue;
    }
    if (run === 'npm audit --audit-level=high') continue;
    const tsc = /^npx tsc --noEmit -p (\S+)$/.exec(run);
    if (tsc !== null) {
      const tsconfig = tsc[1] ?? '';
      assert.equal(existsSync(join(ROOT, tsconfig)), true, `gate ${gate.name} names missing tsconfig ${tsconfig}`);
      tsconfigs.push(tsconfig);
      continue;
    }
    assert.fail(`gate ${gate.name} uses a command this guard does not recognize: ${run}`);
  }

  const typecheck = scripts.typecheck ?? '';
  for (const tsconfig of ['tsconfig.json', 'tsconfig.scripts.json', 'tsconfig.tests.json']) {
    assert.ok(typecheck.includes(tsconfig), `npm run typecheck must name ${tsconfig}`);
  }
  assert.deepEqual(
    [...tsconfigs].sort(),
    ['tsconfig.json', 'tsconfig.scripts.json', 'tsconfig.tests.json'],
    'the typecheck gates must cover exactly the three tsconfig files of npm run typecheck',
  );
  const byName = new Map(gates.map((gate) => [gate.name, gate.run]));
  assert.equal(byName.get('verify'), 'npm run verify');
  assert.equal(byName.get('strict'), 'npm run check:strict');
  assert.equal(byName.get('lint'), 'npm run lint');
  assert.equal(byName.get('build'), 'npm run build');
  assert.equal(byName.get('test'), 'npm test');

  const checks = [...(config.finalPass?.tools ?? []), ...(config.finalPass?.tests ?? [])];
  assert.ok(checks.length > 0, '.agents/config.json must keep the finalPass tools and tests');
  for (const check of checks) {
    const run = check.run.trim();
    const npmRun = /^npm run (?:-s )?([\w:-]+)$/.exec(run);
    if (npmRun !== null) {
      const name = npmRun[1] ?? '';
      assert.ok(name in scripts, `finalPass ${check.name} runs npm run ${name}, which package.json does not define`);
      continue;
    }
    assert.equal(run, 'npm test', `finalPass ${check.name} uses an unexpected command: ${run}`);
    assert.ok('test' in scripts, 'finalPass unit runs npm test, which package.json does not define');
  }
});

test('AGENTS.md is the one instruction file under the 64,000 character cap', () => {
  assert.equal(existsSync(AGENTS_FILE), true, 'AGENTS.md must exist at the repository root');
  const agents = read(AGENTS_FILE);
  assert.ok(agents.startsWith('# AGENTS.md'), 'AGENTS.md must start with its H1 title');
  assert.ok(
    agents.length <= 64_000,
    `AGENTS.md is ${agents.length} characters, above the 64,000 character cap in the CLI docs`,
  );
  assert.equal(existsSync(join(ROOT, 'CLAUDE.md')), false, 'no root CLAUDE.md may compete with AGENTS.md');
  assert.equal(existsSync(join(ROOT, '.claude', 'CLAUDE.md')), false, 'no .claude/CLAUDE.md may compete with AGENTS.md');
});

test('docs/FREEBUFF-CLI.md is linked from docs/INDEX.md and carries the commands and sources', () => {
  assert.equal(existsSync(GUIDE_FILE), true, 'docs/FREEBUFF-CLI.md must exist');
  const guide = read(GUIDE_FILE);
  for (const needle of [
    'https://docs.freebuff.page/cli/',
    'npm install -g freebuff',
    'freebuff login',
    'freebuff --version',
    'freebuff --trust-agents',
    '$BRAIN_TOKEN',
    'https://honeycomb-cloud-brain.chronos707.workers.dev/mcp',
    'mindstate',
  ]) {
    assert.ok(guide.includes(needle), `docs/FREEBUFF-CLI.md must name ${needle}`);
  }
  assert.equal(/[\u2014\u2013]/.test(guide), false, 'docs/FREEBUFF-CLI.md must not use em or en dashes');
  const index = read(join(ROOT, 'docs', 'INDEX.md'));
  assert.ok(index.includes('[FREEBUFF-CLI.md](FREEBUFF-CLI.md)'), 'docs/INDEX.md must link FREEBUFF-CLI.md');
});

test('docs/FREEBUFF-CLI.md laptop section names exact commands and its scripts exist in package.json', () => {
  const guide = read(GUIDE_FILE);
  const section = sectionByHeading(guide, LAPTOP_HEADING);
  assert.ok(section.length > 0, `docs/FREEBUFF-CLI.md must keep the section "${LAPTOP_HEADING}"`);
  assert.ok(
    section.includes(LAPTOP_STATUS_COMMAND),
    'the laptop section must keep the exact one-line pull, install, compile and status command',
  );
  assert.ok(
    section.includes(LAPTOP_SELF_CHECK_COMMAND),
    'the laptop section must keep the exact five-step self-check line with FAILED and step name',
  );
  for (const line of [
    'cd "$HOME/aave-keeper-base" && freebuff --trust-agents',
    'cd "$HOME/aave-keeper-base" && freebuff login',
  ]) {
    assert.ok(section.includes(line), `the laptop section must keep the exact line: ${line}`);
  }
  for (const needle of [
    '[Freebuff CLI documentation](https://docs.freebuff.page/cli/)',
    'AGENTS.md',
    'docs/skills/R1-money-safe-coding.md',
    'docs/skills/R2-honeycomb-ops.md',
    'docs/skills/R4-measured-edge.md',
    'docs/skills/R7-profit-and-positions.md',
    'docs/skills/profit-and-positions.md',
    '.agents/mcp.json',
    'Cloud Brain',
    'Operator key',
    'PM2',
    'live keeper',
    'FAILED: check:docs',
    'FAILED: check:index',
    'FAILED: check:commands',
    'FAILED: check:strict',
    'FAILED: test',
  ]) {
    assert.ok(section.includes(needle), `the laptop section must name ${needle}`);
  }

  let lastStep = -1;
  for (const step of ['npm run check:docs', 'npm run check:index', 'npm run check:commands', 'npm run check:strict', 'npm test']) {
    const at = LAPTOP_SELF_CHECK_COMMAND.indexOf(step);
    assert.ok(at > lastStep, `the self-check must run ${step} after the previous step`);
    lastStep = at;
  }

  const pkg = JSON.parse(read(PACKAGE_FILE)) as PackageFile;
  const scripts = pkg.scripts ?? {};
  const named = namedScripts(section);
  for (const required of LAPTOP_REQUIRED_SCRIPTS) {
    assert.ok(required in scripts, `package.json must keep the ${required} script named in the laptop section`);
    assert.ok(named.includes(required), `the laptop section must name the ${required} script`);
  }
  assert.deepEqual(
    missingNamedScripts(section, scripts),
    [],
    'every npm script named in the laptop section must exist in package.json',
  );

  const withoutStrict: Record<string, string> = {};
  for (const [name, command] of Object.entries(scripts)) {
    if (name !== 'check:strict') withoutStrict[name] = command;
  }
  assert.deepEqual(
    missingNamedScripts(section, withoutStrict),
    ['check:strict'],
    'the same checker must reject a laptop script that package.json no longer defines',
  );
});
