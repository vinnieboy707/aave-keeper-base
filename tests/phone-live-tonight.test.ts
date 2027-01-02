// PURPOSE: Test file that checks phone live tonight.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import {
  balanceRefusal,
  firstMissingLive,
  operatorBalanceLine,
  parseKeyAddress,
  readOperatorBalance,
} from '../scripts/phone-live.js';

const ROOT = process.cwd();
const STOP_SCRIPT = fileURLToPath(new URL('../scripts/stop-old-keeper.mjs', import.meta.url));
const FAKE_KEY = `0x${'11'.repeat(32)}` as const;
const FAKE_ADDRESS = privateKeyToAccount(FAKE_KEY).address;
const LIVE_ENV: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  RPC_URL: 'https://ethereum-rpc.publicnode.com',
  OWNER_ADDRESS: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
  OPERATOR_ADDRESS: FAKE_ADDRESS,
  OPERATOR_PRIVATE_KEY: FAKE_KEY,
  KEEPER_WEBHOOK_TOKEN: 'fake-token',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_KEY: 'fake-service-key',
  DRY_RUN: '1',
};

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch { return false; }
}
function waitGone(pid: number): boolean {
  const end = Date.now() + 2000;
  while (Date.now() < end) { if (!alive(pid)) return true; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); }
  return !alive(pid);
}

describe('mainnet live tonight guards', () => {
  it('readOperatorBalance reads chain 1 and the balance from a local JSON-RPC stub and refuses another chain', async () => {
    const methods: string[] = [];
    let chain = '0x1';
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        const call = JSON.parse(body) as { id: number; method: string };
        methods.push(call.method);
        let result: unknown;
        if (call.method === 'eth_chainId') result = chain;
        else if (call.method === 'eth_getBalance') result = '0x1234';
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify(
            result === undefined
              ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
              : { jsonrpc: '2.0', id: call.id, result },
          ),
        );
      });
    });
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const port = (server.address() as AddressInfo).port;
    try {
      const wei = await readOperatorBalance(`http://127.0.0.1:${port}`, FAKE_ADDRESS);
      assert.equal(wei, 0x1234n, 'the balance is the hex quantity the RPC returned');
      assert.deepEqual(methods.slice(0, 2), ['eth_chainId', 'eth_getBalance']);
      chain = '0x2105';
      await assert.rejects(
        () => readOperatorBalance(`http://127.0.0.1:${port}`, FAKE_ADDRESS),
        /RPC chain id is 8453, expected 1/,
        'a non-mainnet RPC must be refused, never read as a balance',
      );
    } finally {
      server.close();
    }
  });

  it('finish-mainnet stops a stale raw keeper before live start so it cannot block', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stale-keeper-'));
    const script = join(dir, 'src', 'index.ts');
    const lock = join(dir, 'keeper.lock');
    const pidFile = join(dir, 'keeper.pid');
    spawnSync('mkdir', ['-p', join(dir, 'src')]);
    writeFileSync(script, 'setInterval(() => {}, 1000);\n');
    const child = spawn(process.execPath, [script], { cwd: ROOT, stdio: 'ignore' });
    try {
      await new Promise((r) => setTimeout(r, 250));
      assert.equal(alive(child.pid!), true, 'fake stale keeper is running');
      writeFileSync(lock, `${child.pid} started=1\n`);
      writeFileSync(pidFile, `${child.pid}\n`);
      const result = spawnSync('bash', ['deploy/termux/finish-mainnet.sh'], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, TERMUX_VERSION: 'test', LIVE: '1', DRY_RUN: 'false', RPC_URL: 'https://ethereum-rpc.publicnode.com', FINISH_STOP_ONLY: '1', KEEPER_LOCK_FILE: lock, KEEPER_PID_FILE: pidFile },
      });
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      assert.equal(waitGone(child.pid!), true, 'finish-mainnet stopped the stale keeper; keeper live cannot be blocked');
      assert.match(`${result.stdout}${result.stderr}`, /old keeper/);
    } finally {
      try { process.kill(child.pid!, 'SIGKILL'); } catch { /* strict: test cleanup only */ }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('stop-old-keeper ignores a keeper process whose cwd is unreadable or in another repo', () => {
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', "import { belongsToRepo } from './scripts/stop-old-keeper.mjs'; console.log(JSON.stringify([belongsToRepo(undefined, process.cwd()), belongsToRepo('/tmp/other-chat', process.cwd()), belongsToRepo(process.cwd(), process.cwd())]));"],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(JSON.parse(result.stdout.trim()), [false, false, true], 'only a readable cwd equal to the repo root is this repo');
  });

  it('stop-old-keeper deletes pm2 keeper apps and checks pm2 jlist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-pm2-'));
    const bin = join(dir, 'bin');
    const logFile = join(dir, 'pm2.log');
    try {
      spawnSync('mkdir', ['-p', bin]);
      const pm2 = join(bin, 'pm2');
      writeFileSync(pm2, `#!/usr/bin/env bash\necho "$@" >> "${logFile}"\nif [ "$1" = "jlist" ]; then echo '[{"name":"aave-keeper-supervisor"},{"name":"other-app"}]'; fi\nexit 0\n`);
      chmodSync(pm2, 0o755);
      const result = spawnSync(process.execPath, [STOP_SCRIPT], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KEEPER_LOCK_FILE: join(dir, 'none.lock'), KEEPER_PID_FILE: join(dir, 'none.pid') } });
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      const log = readFileSync(logFile, 'utf8');
      assert.match(log, /^jlist$/m);
      assert.match(log, /^delete aave-keeper-supervisor$/m);
      assert.equal(log.includes('other-app'), false, 'unrelated pm2 app is not deleted');
      assert.match(result.stdout, /old keeper pm2 stopped: aave-keeper-supervisor/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('offline live rehearsal refuses with the exact missing name and starts in dry mode with a fake key and no network', () => {
    const noKey = { ...LIVE_ENV };
    delete noKey.OPERATOR_PRIVATE_KEY;
    const refused = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/phone-live.ts', '--offline-rehearsal'], { cwd: ROOT, encoding: 'utf8', env: noKey });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^FAILED phone live: missing OPERATOR_PRIVATE_KEY$/m);
    assert.equal(refused.stderr.includes(FAKE_KEY), false);

    const started = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/phone-live.ts', '--offline-rehearsal'], { cwd: ROOT, encoding: 'utf8', env: LIVE_ENV });
    assert.equal(started.status, 0, `${started.stdout}\n${started.stderr}`);
    assert.match(started.stdout, /operator ETH balance: 0\.006 ETH \(6000000000000000 wei\)/);
    assert.match(started.stdout, /DRY RUN START OK: .* no network, no send/);
    assert.equal(`${started.stdout}${started.stderr}`.includes(FAKE_KEY), false, 'fake key value is never printed');

    const poor = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/phone-live.ts', '--offline-rehearsal', '--offline-balance-wei', '4000000000000000'], { cwd: ROOT, encoding: 'utf8', env: LIVE_ENV });
    assert.equal(poor.status, 1);
    assert.match(poor.stderr, /FAILED REFUSED: operator ETH balance 0\.004 ETH \(4000000000000000 wei\).*is below 0\.005 ETH\. Nothing was sent/);
    assert.match(poor.stderr, /FAILED STOP: operator below 0\.005 ETH\. No keeper was started and nothing was sent/);
  });

  it('phone sql and phone jobs refuse missing env names before any work', () => {
    const noToken: NodeJS.ProcessEnv = { PATH: process.env.PATH };
    const sql = spawnSync(process.execPath, ['scripts/phone-sql.mjs'], { cwd: ROOT, encoding: 'utf8', env: noToken });
    assert.equal(sql.status, 1);
    assert.match(sql.stderr, /^FAILED phone sql: missing SUPABASE_ACCESS_TOKEN$/m);
    const jobs = spawnSync(process.execPath, ['scripts/phone-jobs.mjs'], { cwd: ROOT, encoding: 'utf8', env: noToken });
    assert.equal(jobs.status, 1);
    assert.match(jobs.stderr, /^FAILED phone jobs: missing SUPABASE_URL$/m);
    const jobsNoKey = spawnSync(process.execPath, ['scripts/phone-jobs.mjs'], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, SUPABASE_URL: 'https://example.supabase.co' } });
    assert.equal(jobsNoKey.status, 1);
    assert.match(jobsNoKey.stderr, /^FAILED phone jobs: missing SUPABASE_SERVICE_KEY$/m);
  });

  it('PHONE-LINES has three single-line commands with no heredoc or continuation', () => {
    const doc = readFileSync('docs/PHONE-LINES.md', 'utf8');
    const blocks = [...doc.matchAll(/```bash\n([^\n]+)\n```/g)].map((m) => m[1]!);
    for (const line of blocks) {
      assert.equal(line.includes('<<'), false);
      assert.equal(/\\\s*$/.test(line), false);
      assert.equal(line.includes('!'), false);
    }
    assert.ok(blocks.includes('cd "$HOME/aave-keeper-base" && npm run -s phone:sql'));
    assert.ok(blocks.includes('cd "$HOME/aave-keeper-base" && npm run -s phone:jobs'));
    assert.ok(blocks.includes('cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run -s phone:live'));
    assert.ok(existsSync('db/shared_ledger_v1.sql'));
  });

  it('pure phone-live guards name the missing env, floor refusal and key address', () => {
    assert.equal(firstMissingLive({}), 'RPC_URL');
    assert.equal(firstMissingLive(LIVE_ENV), undefined);
    assert.match(operatorBalanceLine(FAKE_ADDRESS, 6_000_000_000_000_000n), /operator ETH balance: 0\.006 ETH/);
    assert.equal(balanceRefusal(FAKE_ADDRESS, 6_000_000_000_000_000n), undefined);
    assert.match(balanceRefusal(FAKE_ADDRESS, 4_000_000_000_000_000n) ?? '', /^FAILED REFUSED/);
    assert.equal(parseKeyAddress(FAKE_KEY), FAKE_ADDRESS);
    assert.equal(parseKeyAddress('0xnotakey'), undefined);
  });
});
