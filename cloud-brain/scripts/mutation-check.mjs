// PURPOSE: Proves the cloud-brain rule tests fail when each rule is broken.
/**
 * Proves the cloud-brain rule tests fail when each rule is broken.
 *
 * For each mutation it breaks one invariant in cloud-brain/src, runs the test
 * file that covers it, and requires a non-zero exit. Source is restored after
 * every case, including on failure.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const MUTATIONS = [
  {
    name: 'token auth accepts any bearer token',
    file: 'cloud-brain/src/auth.ts',
    find: 'if (!constantTimeEqual(supplied, expected)) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/01-auth-and-mcp.test.ts',
  },
  {
    name: 'missing GEMINI_API_KEY stops refusing loudly',
    file: 'cloud-brain/src/gemini.ts',
    find: 'if (providers.length === 0) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/02-gemini.test.ts',
  },
  {
    name: 'patch may touch protected money paths',
    file: 'cloud-brain/src/gemini.ts',
    find: 'if (PROTECTED_PATHS.some((p) => path === p || path.startsWith(p))) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/02-gemini.test.ts',
  },
  {
    name: 'predicted crossing clock time is wrong',
    file: 'cloud-brain/src/foresight.ts',
    find: 'const hours = (health - HEALTH_CROSS) / -ratePerHour;',
    replace: 'const hours = 1;',
    test: 'cloud-brain/test/03-foresight.test.ts',
  },
  {
    name: 'shadow profit ignores gas and flip costs',
    file: 'cloud-brain/src/shadow.ts',
    find: 'const netUsd = grossBonusUsd - input.gasUsd - input.flipCostUsd;',
    replace: 'const netUsd = grossBonusUsd;',
    test: 'cloud-brain/test/04-shadow.test.ts',
  },
  {
    name: 'missed profit ignores the unfunded keeper',
    file: 'cloud-brain/src/shadow.ts',
    find: 'const unfunded = cur.keeperFunded === false;',
    replace: 'const unfunded = false;',
    test: 'cloud-brain/test/04-shadow.test.ts',
  },
  {
    name: 'money table write allowlist is not enforced',
    file: 'cloud-brain/src/memory.ts',
    find: 'if (MONEY_TABLES.has(table)) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/05-memory.test.ts',
  },
  {
    name: 'shared memory write succeeds without a key',
    file: 'cloud-brain/src/memory.ts',
    find: "if (!key) {\n        return {\n          ok: false,\n          status: 'FAILED',\n          dedupeKey: k,",
    replace: "if (false) {\n        return {\n          ok: false,\n          status: 'FAILED',\n          dedupeKey: k,",
    test: 'cloud-brain/test/05-memory.test.ts',
  },
  {
    name: 'still-red patch is committed anyway',
    file: 'cloud-brain/src/self-heal.ts',
    find: 'if (green.exitCode !== 0) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/06-self-heal.test.ts',
  },
  {
    name: 'empty watch read is accepted as zero accounts',
    file: 'cloud-brain/src/watch.ts',
    find: 'if (accounts.length === 0) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/07-watch-alerts-tick.test.ts',
  },
  {
    name: 'ntfy HTTP failure is reported as sent',
    file: 'cloud-brain/src/alerts.ts',
    find: 'if (!res.ok) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/07-watch-alerts-tick.test.ts',
  },
  {
    name: 'deploy accepts a missing CLOUDFLARE_TOKEN',
    file: 'cloud-brain/src/deploy-check.ts',
    find: 'const missingToken = !nonEmpty(input.token);',
    replace: 'const missingToken = false;',
    test: 'cloud-brain/test/08-deploy-check.test.ts',
  },
  {
    name: 'deploy accepts a malformed CLOUDFLARE_TOKEN',
    file: 'cloud-brain/src/deploy-check.ts',
    find: 'const malformedToken = !missingToken && !isCloudflareTokenShape(input.token);',
    replace: 'const malformedToken = false;',
    test: 'cloud-brain/test/08-deploy-check.test.ts',
  },
  {
    name: 'deploy ignores missing Worker secrets',
    file: 'cloud-brain/src/deploy-check.ts',
    find: 'if (presentName === undefined && !accepted.some((candidate) => remote.has(candidate))) missingSecrets.push(name);',
    replace: 'if (false) missingSecrets.push(name);',
    test: 'cloud-brain/test/08-deploy-check.test.ts',
  },
  {
    name: 'deploy output redaction is a no-op',
    file: 'cloud-brain/src/deploy-check.ts',
    find: 'out = out.split(trimmed).join(\'***\');',
    replace: 'out = out;',
    test: 'cloud-brain/test/08-deploy-check.test.ts',
  },
  {
    name: 'watch source echoes the full WATCH_SOURCE_URL',
    file: 'cloud-brain/src/watch.ts',
    find: 'const source = `watch_url:${hostOnly(url, env)}`;',
    replace: 'const source = `watch_url:${url}`;',
    test: 'cloud-brain/test/07-watch-alerts-tick.test.ts',
  },
  {
    name: 'RPC source echoes the full ETH_RPC_URL',
    file: 'cloud-brain/src/watch.ts',
    find: 'const source = `aave_v3_mainnet:${hostOnly(rpc, env)}`;',
    replace: 'const source = `aave_v3_mainnet:${rpc}`;',
    test: 'cloud-brain/test/07-watch-alerts-tick.test.ts',
  },
  {
    name: 'URL env link secrets are not added to baseSecrets',
    file: 'cloud-brain/src/redact.ts',
    find: 'return Array.isArray(env) ? env : [...secretValues(env), ...linkSecrets(env)];',
    replace: 'return Array.isArray(env) ? env : secretValues(env);',
    test: 'cloud-brain/test/07-watch-alerts-tick.test.ts',
  },
  {
    name: 'upstream error redaction is a no-op',
    file: 'cloud-brain/src/redact.ts',
    find: "let out = input === null || input === undefined ? '' : String(input);\n  const secrets = [...baseSecrets(env), ...urlSecrets(out)];",
    replace: "let out = input === null || input === undefined ? '' : String(input);\n  return out;\n  const secrets = [...baseSecrets(env), ...urlSecrets(out)];",
    test: 'cloud-brain/test/02-gemini.test.ts',
  },
  {
    name: '/_cron route accepts an unauthenticated request',
    file: 'cloud-brain/src/worker.ts',
    find: "if (request.method === 'POST' && url.pathname === '/_cron') {\n    const auth = authorize(request, env.BRAIN_TOKEN);\n    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);",
    replace: "if (request.method === 'POST' && url.pathname === '/_cron') {",
    test: 'cloud-brain/test/01-auth-and-mcp.test.ts',
  },
  {
    name: '/_heartbeat route accepts an unauthenticated write',
    file: 'cloud-brain/src/worker.ts',
    find: "if (request.method === 'POST' && url.pathname === '/_heartbeat') {\n    const auth = authorize(request, env.BRAIN_TOKEN);\n    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);",
    replace: "if (request.method === 'POST' && url.pathname === '/_heartbeat') {",
    test: 'cloud-brain/test/12-heartbeat-kv.test.ts',
  },
  {
    name: 'KV heartbeat ignores the 2-minute throttle',
    file: 'cloud-brain/src/heartbeat.ts',
    find: 'if (elapsedMs < KV_MIN_WRITE_INTERVAL_MS) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/12-heartbeat-kv.test.ts',
  },
  {
    name: 'KV heartbeat ignores the 720-per-day cap',
    file: 'cloud-brain/src/heartbeat.ts',
    find: 'if (writesToday >= KV_MAX_WRITES_PER_DAY) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/12-heartbeat-kv.test.ts',
  },
  {
    name: 'KV heartbeat write skips the missing-binding check',
    file: 'cloud-brain/src/heartbeat.ts',
    find: 'const kv = args.env.KEEPER_KV;\n  if (!kv) {',
    replace: 'const kv = args.env.KEEPER_KV!;\n  if (false) {',
    test: 'cloud-brain/test/12-heartbeat-kv.test.ts',
  },
  {
    name: 'send lock lets a second caller take a live lock',
    file: 'cloud-brain/src/send-lock.ts',
    find: 'if (current !== null && isLive(current, nowMs)) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/13-send-lock.test.ts',
  },
  {
    name: 'send lock check does not detect a lost lock',
    file: 'cloud-brain/src/send-lock.ts',
    find: 'if (lock.owner !== owner) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/13-send-lock.test.ts',
  },
  {
    name: 'send lock alarm releases a live lock on an early alarm',
    file: 'cloud-brain/src/send-lock.ts',
    find: 'if (isLive(lock, nowMs)) {',
    replace: 'if (false) {',
    test: 'cloud-brain/test/13-send-lock.test.ts',
  },
  {
    name: 'self-heal CLI output redaction is a no-op',
    file: 'cloud-brain/scripts/self-heal.ts',
    find: 'return redactText(text, [...secretValues(env), ...linkSecrets(env), ...urlSecrets(repoArg)]);',
    replace: 'return text;',
    test: 'cloud-brain/test/06-self-heal.test.ts',
  },
  {
    name: 'deploy accepts a missing watch source',
    file: 'cloud-brain/src/deploy-check.ts',
    find: 'const missingWatchSource = watchSourceNames.length === 0 && !WATCH_SOURCE_VARS.some((name) => remote.has(name));',
    replace: 'const missingWatchSource = false;',
    test: 'cloud-brain/test/08-deploy-check.test.ts',
  },
  {
    name: 'deploy-check CLI exits zero with missing names',
    file: 'cloud-brain/scripts/deploy-check.ts',
    find: 'process.exit(check.exitCode);',
    replace: 'process.exit(0);',
    test: 'cloud-brain/test/09-deploy-script.test.ts',
  },
  {
    name: 'preflight accepts a missing Supabase table as existing',
    file: 'cloud-brain/src/preflight.ts',
    find: "if (res.status === 404 || code === 'PGRST205' || code === '42P01') {",
    replace: 'if (false) {',
    test: 'cloud-brain/test/10-preflight.test.ts',
  },
  {
    name: 'preflight ignores missing Worker secret names',
    file: 'cloud-brain/src/preflight.ts',
    find: 'names.push(...check.missingSecrets);',
    replace: 'void check.missingSecrets;',
    test: 'cloud-brain/test/10-preflight.test.ts',
  },
  {
    name: 'preflight accepts a missing watch source',
    file: 'cloud-brain/src/preflight.ts',
    find: 'const watchSourceMissing = missingWatchSource(env);',
    replace: 'const watchSourceMissing = false;',
    test: 'cloud-brain/test/10-preflight.test.ts',
  },
  {
    name: 'preflight passes when the table read failed',
    file: 'cloud-brain/src/preflight.ts',
    find: "const ok = table.status === 'exists' && missingNames.length === 0 && !watchSourceMissing;",
    replace: "const ok = table.status !== 'missing' && missingNames.length === 0 && !watchSourceMissing;",
    test: 'cloud-brain/test/10-preflight.test.ts',
  },
];

let survived = 0;

for (const mutation of MUTATIONS) {
  const original = readFileSync(mutation.file, 'utf8');
  if (!original.includes(mutation.find)) {
    console.error(`mutation "${mutation.name}" cannot be applied: pattern not found in ${mutation.file}`);
    survived += 1;
    continue;
  }
  try {
    writeFileSync(mutation.file, original.replace(mutation.find, mutation.replace));
    const result = spawnSync('node', ['--import', 'tsx', '--test', mutation.test], {
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
    });
    if (result.status === 0) {
      console.error(`SURVIVED  ${mutation.name} — ${mutation.test} still passed`);
      survived += 1;
    } else {
      console.log(`killed    ${mutation.name} — ${mutation.test} failed as it should`);
    }
  } finally {
    writeFileSync(mutation.file, original);
  }
}

if (survived > 0) {
  console.error(`\n${survived} mutation(s) survived; the tests do not constrain that behaviour.`);
  process.exit(1);
}
console.log(`\ncloud-brain mutation check OK: ${MUTATIONS.length} rules, every one caught by its test`);
