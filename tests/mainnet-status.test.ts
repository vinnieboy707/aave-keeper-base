// PURPOSE: Test file that checks mainnet status.test for aave-keeper-base.
/**
 * The read-only mainnet status command.
 *
 * Three rules are pinned here:
 *   1. the status shortfall arithmetic is the finish command's arithmetic on the
 *      recorded 16:20:50 UTC inputs, through one shared helper and not a copy;
 *   2. a failed RPC read prints FAILED with the reason and exits non-zero, never
 *      zero and never a made-up balance;
 *   3. the script contains no send, key or write call and only names read-only
 *      JSON-RPC methods.
 *
 * A fourth test pins the documented one-line command and sample output.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { encodeFunctionData, parseAbi } from 'viem';
import {
  FINISH_CHAIN_ID,
  FINISH_CONTRACT,
  FINISH_OPERATOR,
  FINISH_OWNER,
  FINISH_TARGET_WEI,
  FINISH_TRANSFER_GAS,
  planFunding as sharedPlanFunding,
} from '../src/finish-plan.mjs';
import {
  FINISH_CHAIN_ID as PHONE_CHAIN_ID,
  FINISH_CONTRACT as PHONE_CONTRACT,
  FINISH_OPERATOR as PHONE_OPERATOR,
  FINISH_OWNER as PHONE_OWNER,
  FINISH_TARGET_WEI as PHONE_TARGET_WEI,
  FINISH_TRANSFER_GAS as PHONE_TRANSFER_GAS,
  planFunding as finishPlanFunding,
} from '../src/phone-finish.js';

const ROOT = resolve('.');
const ROLES_ABI = parseAbi([
  'function owner() view returns (address)',
  'function operator() view returns (address)',
]);
const OWNER_CALL = encodeFunctionData({ abi: ROLES_ABI, functionName: 'owner' });
const OPERATOR_CALL = encodeFunctionData({ abi: ROLES_ABI, functionName: 'operator' });
const READ_METHODS = new Set([
  'eth_chainId',
  'eth_blockNumber',
  'eth_call',
  'eth_getBalance',
  'eth_getTransactionCount',
  'eth_gasPrice',
]);

function hexQuantity(value: bigint | number): string {
  return `0x${BigInt(value).toString(16)}`;
}

function encodeAddress(address: string): string {
  return `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

interface FakeRpc {
  url: string;
  methods: string[];
  close: () => Promise<void>;
}

async function startFakeRpc(failMethod: string, failMessage: string): Promise<FakeRpc> {
  const methods: string[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer | string) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      let payload: unknown;
      try {
        payload = JSON.parse(body) as unknown;
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"parse error"}}');
        return;
      }
      const request = isRecord(payload) ? payload : {};
      const id = request.id ?? null;
      const method = typeof request.method === 'string' ? request.method : '';
      const params = Array.isArray(request.params) ? request.params : [];
      methods.push(method);
      const ok = (result: unknown): Record<string, unknown> => ({ jsonrpc: '2.0', id, result });
      const fail = (): Record<string, unknown> => ({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: failMessage },
      });
      let reply: Record<string, unknown>;
      if (method === failMethod) {
        reply = fail();
      } else if (method === 'eth_chainId') {
        reply = ok(hexQuantity(FINISH_CHAIN_ID));
      } else if (method === 'eth_blockNumber') {
        reply = ok(hexQuantity(26_651_721));
      } else if (method === 'eth_call') {
        const first: unknown = params[0];
        const data = isRecord(first) && typeof first.data === 'string' ? first.data.toLowerCase() : '';
        if (data.startsWith(OWNER_CALL.toLowerCase())) reply = ok(encodeAddress(FINISH_OWNER));
        else if (data.startsWith(OPERATOR_CALL.toLowerCase())) reply = ok(encodeAddress(FINISH_OPERATOR));
        else reply = fail();
      } else if (method === 'eth_getBalance') {
        const address = String(params[0] ?? '').toLowerCase();
        reply =
          address === FINISH_OWNER.toLowerCase()
            ? ok(hexQuantity(182_879_385_719_561n))
            : ok(hexQuantity(6_881_669_985_099_840n));
      } else if (method === 'eth_getTransactionCount') {
        reply = ok('0x2');
      } else if (method === 'eth_gasPrice') {
        reply = ok(hexQuantity(285_329_931n));
      } else {
        reply = fail();
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string', 'the fake RPC must have a local port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    methods,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  };
}

function runStatus(rpcUrl: string): Promise<{ status: number | null; output: string }> {
  return new Promise((resolveRun) => {
    const env: NodeJS.ProcessEnv = { ...process.env, RPC_URL: rpcUrl };
    const child = spawn(process.execPath, ['scripts/mainnet-status.mjs'], {
      cwd: ROOT,
      env,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveRun({ status: null, output: `${stdout}${stderr}${error.message}` });
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({ status, output: `${stdout}${stderr}` });
    });
  });
}

describe('mainnet status', () => {
  it('uses the one shared finish funding helper and requires zero from the owner when the operator is funded', () => {
    assert.equal(sharedPlanFunding, finishPlanFunding, 'phone-finish.ts must re-export the one shared planFunding');
    assert.equal(FINISH_CHAIN_ID, PHONE_CHAIN_ID);
    assert.equal(FINISH_CONTRACT, PHONE_CONTRACT);
    assert.equal(FINISH_OWNER, PHONE_OWNER);
    assert.equal(FINISH_OPERATOR, PHONE_OPERATOR);
    assert.equal(FINISH_TARGET_WEI, PHONE_TARGET_WEI);
    assert.equal(FINISH_TRANSFER_GAS, PHONE_TRANSFER_GAS);

    const recorded = {
      ownerBalanceWei: 182_879_385_719_561n,
      operatorBalanceWei: 6_881_669_985_099_840n,
      gasPriceWei: 1_148_426_445n,
    };
    const shared = sharedPlanFunding(recorded);
    const finish = finishPlanFunding(recorded);
    assert.deepEqual(shared, finish, 'the status and finish commands must compute the same plan');
    assert.equal(shared.gasWei, 0n);
    assert.equal(shared.requiredOwnerWei, 0n);
    assert.equal(shared.shortfallWei, 0n);
    assert.equal(shared.sendWei, 0n);
    assert.equal(shared.ownerSufficient, true);
    assert.equal(shared.operatorAlreadyFunded, true);

    const needsSendInput = { ...recorded, operatorBalanceWei: 1_000_000_000_000_000n };
    const sharedSend = sharedPlanFunding(needsSendInput);
    const finishSend = finishPlanFunding(needsSendInput);
    assert.deepEqual(sharedSend, finishSend);
    assert.equal(sharedSend.sendWei, 4_000_000_000_000_000n);
    assert.equal(sharedSend.gasWei, 24_116_955_345_000n);
    assert.equal(sharedSend.requiredOwnerWei, 4_024_116_955_345_000n);
    assert.equal(sharedSend.shortfallWei, 3_841_237_569_625_439n);
    assert.equal(sharedSend.ownerSufficient, false);

    const phoneSource = readFileSync(join(ROOT, 'src', 'phone-finish.ts'), 'utf8');
    assert.match(phoneSource, /from '\.\/finish-plan\.mjs'/, 'phone-finish.ts must import the shared helper');
    assert.equal(
      /export function planFunding\s*\(/.test(phoneSource),
      false,
      'phone-finish.ts must not carry its own copy of planFunding',
    );
    const statusSource = readFileSync(join(ROOT, 'scripts', 'mainnet-status.mjs'), 'utf8');
    assert.match(statusSource, /from '\.\.\/src\/finish-plan\.mjs'/, 'the status script must import the shared helper');
    assert.match(statusSource, /planFunding\(\{/, 'the status script must call the shared funding plan');
    assert.equal(
      /requiredOwnerWei\s*=/.test(statusSource),
      false,
      'the status script must not copy the shortfall formula',
    );
  });

  it('prints FAILED with the reason and exits non-zero on a failed RPC read, never zero', async () => {
    const rpc = await startFakeRpc('eth_getBalance', 'fake balance read failed');
    try {
      const result = await runStatus(rpc.url);
      assert.notEqual(result.status, 0, `a failed read must exit non-zero: ${result.output}`);
      assert.match(result.output, /owner balance\s*: FAILED — fake balance read failed — source http:\/\/127\.0\.0\.1:\d+ — read \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:PST|PDT)\)/);
      assert.match(result.output, /owner funding target\s*: FAILED — fake balance read failed/);
      assert.match(result.output, /owner shortfall\s*: FAILED — fake balance read failed/);
      assert.match(result.output, /readiness\s*: FAILED — not run because a chain read failed/);
      assert.equal(
        /owner balance\s*:\s*0 wei/.test(result.output),
        false,
        'a failed balance read must never be reported as zero',
      );
      assert.match(result.output, /chain id\s*: 1 \(Ethereum mainnet\)/, 'reads before the failure must still print');
      assert.ok(rpc.methods.length > 0, 'the status command must have made RPC reads');
      for (const method of rpc.methods) {
        assert.ok(READ_METHODS.has(method), `status called a non-read method: ${method}`);
      }
    } finally {
      await rpc.close();
    }
  });

  it('every operator and scan read time prints Pacific time beside UTC and the scan scripts call the shared PT formatter', () => {
    const status = readFileSync(join(ROOT, 'scripts', 'mainnet-status.mjs'), 'utf8');
    assert.match(status, /import \{ formatLosAngelesPst \} from '\.\/borrower-buckets-lib\.mjs'/, 'status must use the shared PT formatter');
    assert.match(status, /export function formatWhen\(date\)/, 'status must export the dual-time formatter');
    assert.match(status, /formatWhen\(readAt\)/, 'status lines must print UTC and PT beside each other');
    const gate = readFileSync(join(ROOT, 'scripts', 'gate-100.mjs'), 'utf8');
    assert.match(gate, /formatWhen\(line\.readAt\)/, 'gate-100 lines must print UTC and PT beside each other');
    const expectations: readonly (readonly [string, string])[] = [
      ['scripts/borrower-buckets-enrich.mjs', 'formatLosAngelesPst(nowIso)'],
      ['scripts/competition.mjs', 'formatLosAngelesPst(headIso)'],
      ['scripts/liquidation-scout.mjs', 'formatLosAngelesPst(readAt)'],
      ['scripts/status.ts', 'ptTime(ms)'],
    ];
    for (const [file, needle] of expectations) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      assert.ok(source.includes(needle), `${file} must print Pacific time with ${needle}`);
    }
    const statusTs = readFileSync(join(ROOT, 'scripts', 'status.ts'), 'utf8');
    assert.match(statusTs, /timeZone: 'America\/Los_Angeles'/, 'status.ts must format Pacific time from America/Los_Angeles');
  });

  it('contains no send, key or write call and only names read-only RPC methods', () => {
    const source = readFileSync(join(ROOT, 'scripts', 'mainnet-status.mjs'), 'utf8');
    const banned = [
      /eth_sendRawTransaction|eth_sendTransaction|eth_sign|sendTransaction|sendRawTransaction|writeContract|signMessage|signTypedData/,
      /privateKey|PRIVATE_KEY|KEYSTORE|keystore|readHiddenLine|decryptKeystore|createWalletClient|viem\/accounts/,
      /node:fs|readFileSync|writeFileSync|appendFileSync|mkdirSync|renameSync|rmSync|unlinkSync|createWriteStream|\bBun\.write\b/,
    ];
    for (const pattern of banned) {
      assert.equal(pattern.test(source), false, `scripts/mainnet-status.mjs must not contain ${pattern}`);
    }
    const methods = [...source.matchAll(/\beth_[A-Za-z]+/g)].map((match) => match[0]);
    assert.ok(methods.length >= READ_METHODS.size, 'the status script must name its RPC read methods');
    for (const method of methods) {
      assert.ok(READ_METHODS.has(method), `scripts/mainnet-status.mjs names a non-read RPC method: ${method}`);
    }
    assert.match(source, /process\.exitCode = 1/, 'a failed read must set a non-zero exit code');
  });

  it('pins the one-line status command and the sample output labelled with read time in the docs', () => {
    const doc = readFileSync(join(ROOT, 'docs', 'PHONE-COMPLETE-STEPS.md'), 'utf8');
    const command = 'cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run status:mainnet';
    assert.match(doc, /## Read-only status command/);
    assert.ok(doc.includes('```bash\n' + command + '\n```'), 'the docs must carry the one-line status command');
    assert.match(
      doc,
      /Read-only status run on \d{4}-\d{2}-\d{2} at \d{2}:\d{2}:\d{2}–\d{2}:\d{2}:\d{2} UTC/,
      'the sample output must be labelled with its UTC read time',
    );
    const block = /## Read-only status command[\s\S]*?```text\n([\s\S]*?)\n```/.exec(doc);
    assert.ok(block !== null, 'the status section must have a sample text output block');
    const output = block[1] ?? '';
    assert.ok(output.includes(FINISH_OWNER), 'the sample output must name the owner address');
    assert.ok(output.includes(FINISH_OPERATOR), 'the sample output must name the operator address');
    for (const label of ['chain id', 'block', 'owner', 'owner balance', 'operator', 'operator balance', 'operator nonce', 'owner funding target', 'owner shortfall', 'readiness']) {
      assert.match(output, new RegExp(`^${label}\\s+: `, 'm'), `the sample output must carry the ${label} line`);
    }
    assert.match(output, /source https:\/\/ethereum-rpc\.publicnode\.com — read \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/);
    const targetLine = /^owner funding target\s*: 0 wei = 0 wei send \+ 0 wei gas \(operator holds (\d+) wei, at or above the (\d+) wei target \(0\.005 ETH\); no funding transaction is sent\)/m.exec(output);
    assert.ok(targetLine !== null, 'the sample target line must keep the no-send format');
    const [namedOperatorHolds, target] = (targetLine?.slice(1) ?? []).map((value) => BigInt(value));
    assert.ok((namedOperatorHolds ?? 0n) >= (target ?? 0n), 'the sample operator must already hold the target');
    assert.equal(target, FINISH_TARGET_WEI);
    const shortfallLine = /^owner shortfall\s*: (\d+) wei \(owner holds (\d+) wei; needs (\d+) wei\)/m.exec(output);
    assert.ok(shortfallLine !== null, 'the sample shortfall line must keep the arithmetic format');
    const [shortfall, holds, needed] = (shortfallLine?.slice(1) ?? []).map((value) => BigInt(value));
    assert.equal(needed, 0n);
    assert.equal(shortfall, 0n);
    assert.ok((holds ?? 0n) >= 0n);
    const readinessLine = /^readiness\s*: (PASS|FAIL) (\d+)\/(\d+) — pass (\d+), fail (\d+) — failing rows: ([^—]*) —/m.exec(output);
    assert.ok(readinessLine !== null, 'the sample readiness line must show counts and row names');
    const passed = Number(readinessLine?.[2] ?? '0');
    const total = Number(readinessLine?.[3] ?? '0');
    const passCount = Number(readinessLine?.[4] ?? '0');
    const failCount = Number(readinessLine?.[5] ?? '0');
    const names = (readinessLine?.[6] ?? '').trim();
    assert.equal(passCount, passed);
    assert.equal(total, passCount + failCount);
    assert.equal(failCount === 0 ? names : names.split(', ').length, failCount > 0 ? failCount : 0);
  });

  it('is wired as npm run status:mainnet and named in the runbook', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    assert.equal(pkg.scripts?.['status:mainnet'], 'node scripts/mainnet-status.mjs');
    const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
    assert.ok(runbook.includes('npm run status:mainnet'), 'docs/RUNBOOK.md must name npm run status:mainnet');
  });
});
