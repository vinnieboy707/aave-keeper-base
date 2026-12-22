import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';

/**
 * Canonical Cloudflare / provider env names from Chenzo's secret document.
 * ONEINCH_API is first. A drift in spelling fails this test.
 */
const CANONICAL_ENV_NAMES = [
  'ONEINCH_API',
  'UNISWAP_API_KEY',
  'NODECLOUD_STAT_API',
  'NODECLOUD_KEYS_API',
  'NODECORE_API',
  'ARB_ONE_RPC',
  'ARB_ONE_WSS',
  'SOL_RPC',
  'SOL_WSS',
  'ETHERSCAN_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACC_ID',
  'CLOUDFLARE_ACCESS_KEY_ID',
  'CLOUDFLARE_SECRET_ACCESS_KEY',
  'CLOUDFLARE_S3_API_ENDPOINT',
  'KEEPER_TOKEN',
  'RENDER_API_KEY',
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_KEY',
  'SUPABASE_KEEPER_SCHEMA',
] as const;

function readdirSyncSafe(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

const LIST_DOCS = [
  '.env.example',
  'cloud-brain/README.md',
  'cloud-brain/DEPLOY.md',
  'cloud-brain/wrangler.toml',
  'docs/CLOUDFLARE.md',
  'docs/KEYS.md',
  'docs/skills/CLOUD-RESOURCES.md',
];

function read(path: string): string {
  assert.equal(existsSync(path), true, `${path} must exist`);
  return readFileSync(path, 'utf8');
}

test('the canonical env name list starts with ONEINCH_API and has every required spelling', () => {
  assert.equal(CANONICAL_ENV_NAMES[0], 'ONEINCH_API');
  assert.equal(new Set(CANONICAL_ENV_NAMES).size, CANONICAL_ENV_NAMES.length);
  for (const required of [
    'UNISWAP_API_KEY',
    'NODECLOUD_STAT_API',
    'NODECLOUD_KEYS_API',
    'NODECORE_API',
    'ARB_ONE_RPC',
    'ARB_ONE_WSS',
    'SOL_RPC',
    'SOL_WSS',
    'ETHERSCAN_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'CLOUDFLARE_ACC_ID',
    'CLOUDFLARE_ACCESS_KEY_ID',
    'CLOUDFLARE_SECRET_ACCESS_KEY',
    'CLOUDFLARE_S3_API_ENDPOINT',
    'KEEPER_TOKEN',
    'RENDER_API_KEY',
  ]) {
    assert.ok((CANONICAL_ENV_NAMES as readonly string[]).includes(required), `missing canonical name ${required}`);
  }
});

test('cloud-brain/src/providers.ts exports the exact canonical env names in order', async () => {
  const mod = (await import('../cloud-brain/src/providers.js')) as { PROVIDER_ENV_NAMES?: readonly string[] };
  assert.deepEqual(mod.PROVIDER_ENV_NAMES, CANONICAL_ENV_NAMES);
});

test('every env name list and secret checklist carries every canonical spelling', () => {
  for (const file of LIST_DOCS) {
    const text = read(file);
    for (const name of CANONICAL_ENV_NAMES) {
      assert.ok(new RegExp(`\\b${name}\\b`).test(text), `${file} must name ${name} exactly`);
    }
    const oneInch = text.indexOf('ONEINCH_API');
    const uniswap = text.indexOf('UNISWAP_API_KEY');
    assert.ok(oneInch >= 0 && uniswap >= 0, `${file} must list ONEINCH_API before UNISWAP_API_KEY`);
    assert.ok(oneInch < uniswap, `${file} must list ONEINCH_API before UNISWAP_API_KEY`);
  }
});

test('the Worker Env type names every canonical variable with no drift', () => {
  const text = read('cloud-brain/src/types.ts');
  for (const name of CANONICAL_ENV_NAMES) {
    assert.ok(new RegExp(`^\\s*${name}\\?:`, 'm').test(text), `cloud-brain/src/types.ts Env must declare ${name}`);
  }
});

test('old Cloudflare and relay spellings are gone from the live code and env template', () => {
  const files = [
    '.env.example',
    'cloud-brain/src/types.ts',
    'cloud-brain/src/deploy-check.ts',
    'cloud-brain/src/preflight.ts',
    'cloud-brain/src/worker.ts',
    'cloud-brain/scripts/deploy.ts',
    'cloud-brain/scripts/deploy-check.ts',
    'cloud-brain/scripts/preflight.ts',
    'deploy/relay/keeper-webhook.js',
    'docs/CLOUDFLARE.md',
    'docs/KEYS.md',
  ];
  for (const file of files) {
    const text = read(file);
    assert.equal(/\bCLOUDFLARE_TOKEN\b/.test(text), false, `${file} must use CLOUDFLARE_API_TOKEN, not CLOUDFLARE_TOKEN`);
    assert.equal(/\bCLOUDFLARE_ACCOUNT_ID\b/.test(text), false, `${file} must use CLOUDFLARE_ACC_ID, not CLOUDFLARE_ACCOUNT_ID`);
  }
  const relay = read('deploy/relay/keeper-webhook.js');
  assert.equal(/\bRELAY_TOKEN\b/.test(relay), false, 'deploy/relay/keeper-webhook.js must use KEEPER_TOKEN, not RELAY_TOKEN');
  assert.ok(/\bKEEPER_TOKEN\b/.test(relay), 'deploy/relay/keeper-webhook.js must read KEEPER_TOKEN');
  const errorsRoute = read('deploy/relay/errors-route.js');
  assert.equal(/\bKEEPER_TOKEN\b/.test(errorsRoute), false, 'deploy/relay/errors-route.js must use RELAY_TOKEN, not KEEPER_TOKEN');
  assert.ok(/\bRELAY_TOKEN\b/.test(errorsRoute), 'deploy/relay/errors-route.js must read RELAY_TOKEN');
  const deployCheck = read('cloud-brain/src/deploy-check.ts');
  assert.ok(/CLOUDFLARE_API_TOKEN/.test(deployCheck));
  assert.ok(/CLOUDFLARE_ACC_ID/.test(deployCheck));
});

test('no code or doc names a token the live relay Worker does not have, and the doc states the split with source and read time', () => {
  const missing = ['RELAY', 'KEEPER', 'TOKEN'].join('_');
  const roots = ['docs', 'cloud-brain', 'deploy', 'scripts', 'src', 'tests'];
  const files: string[] = ['.env.example', 'criticality.json'];
  const walk = (dir: string): void => {
    for (const entry of readdirSyncSafe(dir)) {
      const path = `${dir}/${entry}`;
      if (entry === 'node_modules' || entry === '.git') continue;
      let isDir = false;
      try {
        isDir = statSync(path).isDirectory();
      } catch {
        continue;
      }
      if (isDir) walk(path);
      else if (/\.(ts|mjs|js|json|md|toml|sh|yml)$/.test(entry) || entry.startsWith('.env')) files.push(path);
    }
  };
  for (const dir of roots) walk(dir);
  const hits = files.filter((file) => read(file).includes(missing));
  assert.deepEqual(hits, [], `these files name the missing token env var: ${hits.join(', ')}`);

  const doc = read('docs/CLOUDFLARE.md');
  assert.ok(doc.includes('Token split (m256)'), 'docs/CLOUDFLARE.md must state the token split');
  assert.ok(doc.includes('KEEPER_TOKEN'), 'the split line must name KEEPER_TOKEN');
  assert.ok(doc.includes('RELAY_TOKEN'), 'the split line must name RELAY_TOKEN');
  assert.ok(doc.includes('dd2004f1'), 'the split line must name the live Worker version source');
  assert.ok(doc.includes('2026-12-21 15:17 PT'), 'the split line must carry the read time');
});

test('the Cloudflare doc lists the Worker routes, bindings, deploy command and secret commands', () => {
  const text = read('docs/CLOUDFLARE.md');
  for (const route of [
    '/api/providers',
    '/api/price/oneinch',
    '/api/quote/uniswap',
    '/api/chain/arbitrum',
    '/api/chain/solana',
    '/api/status',
    '/api/heartbeat',
    '/mcp',
    '/keeper',
  ]) {
    assert.ok(text.includes(route), `docs/CLOUDFLARE.md must name route ${route}`);
  }
  for (const binding of ['KEEPER_KV', 'BRAIN']) {
    assert.ok(text.includes(binding), `docs/CLOUDFLARE.md must name binding ${binding}`);
  }
  assert.ok(text.includes('npm run brain:deploy'), 'docs/CLOUDFLARE.md must give the one-line deploy command');
  for (const name of ['ONEINCH_API', 'UNISWAP_API_KEY', 'KEEPER_TOKEN']) {
    assert.ok(text.includes(`secret put ${name}`), `docs/CLOUDFLARE.md must give the secret put command for ${name}`);
  }
});
