/**
 * Freebuff CLI readiness guards.
 *
 * The Freebuff CLI reads the root AGENTS.md as the instruction file, the project
 * .agents/config.json gates and the project .agents/mcp.json MCP servers (the
 * config path the CLI docs name). This test proves that every URL in mcp.json
 * is documented in a tracked repository doc (an invented URL fails the same
 * checker), that the config gates and finalPass commands match the real
 * package.json scripts and tsconfigs, that AGENTS.md is the one instruction file
 * under the 64,000 character cap, and that docs/INDEX.md links docs/FREEBUFF-CLI.md.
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
