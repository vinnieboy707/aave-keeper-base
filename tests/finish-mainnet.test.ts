// PURPOSE: Test file that checks finish mainnet.test for aave-keeper-base.
/**
 * The one-paste finish command: dry run, wrong chain, wrong address, short
 * owner balance, missing env, send cap, secret env merge, redaction, live step
 * order and readiness refusal.
 *
 * The shell wrapper is exercised for real against a local fake JSON-RPC server,
 * so a wrong chain or a short balance is proven to stop before any prompt, any
 * write or any send. The live flow is exercised in-process with injected
 * dependencies so no phone terminal, real key or mainnet transaction is needed.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { encodeFunctionData, parseAbi, parseEther, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  FINISH_CHAIN_ID,
  FINISH_CONTRACT,
  FINISH_MAX_SEND_WEI,
  FINISH_OPERATOR,
  FINISH_OWNER,
  FINISH_TARGET_WEI,
  FINISH_TRANSFER_GAS,
  FINISH_WEBHOOK_URL,
  deployKeyProcessRefusal,
  extractDeployKeyLines,
  finishEnvRefusal,
  finishMode,
  finishResetKeys,
  identityRefusal,
  planFunding,
  readSavedFinishSecrets,
  redactSecrets,
  runFinishMainnet,
  updateSecretText,
  type FinishDeps,
} from '../src/phone-finish.js';
import { MIN_SIGNER_ETH_DEFAULT } from '../src/finish-plan.mjs';
import { signerFloorWei } from '../src/phone-command.js';
import { verifyAuditChain } from '../src/policy.js';

const ROLES_ABI = parseAbi([
  'function owner() view returns (address)',
  'function operator() view returns (address)',
]);
const OWNER_CALL = encodeFunctionData({ abi: ROLES_ABI, functionName: 'owner' });
const OPERATOR_CALL = encodeFunctionData({ abi: ROLES_ABI, functionName: 'operator' });
const OTHER_ADDRESS = '0x1111111111111111111111111111111111111111';
const GAS_PRICE_WEI = 20_000_000_000n;
const OPERATOR_START_WEI = 6_881_669_985_099_840n;
const OPERATOR_BELOW_WEI = 1_000_000_000_000_000n;
const OWNER_ENOUGH_WEI = 1_000_000_000_000_000_000n;
const CURRENT_OWNER_WEI = 182_879_385_719_561n;

function hexQuantity(value: bigint | number): string {
  return `0x${BigInt(value).toString(16)}`;
}

function encodeAddress(address: string): string {
  return `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;
}

interface FakeChain {
  chainId?: number;
  owner?: string;
  operator?: string;
  code?: string;
  ownerBalanceWei?: bigint;
  operatorBalanceWei?: bigint;
  gasPriceWei?: bigint;
}

interface FakeRpc {
  url: string;
  sends: string[];
  close: () => Promise<void>;
}

interface RpcRequest {
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function startFakeRpc(chain: FakeChain): Promise<FakeRpc> {
  const sends: string[] = [];
  const chainId = chain.chainId ?? 1;
  const owner = chain.owner ?? FINISH_OWNER;
  const operator = chain.operator ?? FINISH_OPERATOR;
  const code = chain.code ?? '0x6001600055';
  const ownerBalanceWei = chain.ownerBalanceWei ?? OWNER_ENOUGH_WEI;
  const operatorBalanceWei = chain.operatorBalanceWei ?? OPERATOR_START_WEI;
  const gasPriceWei = chain.gasPriceWei ?? GAS_PRICE_WEI;

  const answer = (request: RpcRequest): Record<string, unknown> => {
    const id = request.id ?? null;
    const method = typeof request.method === 'string' ? request.method : '';
    const params = Array.isArray(request.params) ? request.params : [];
    const ok = (result: unknown): Record<string, unknown> => ({ jsonrpc: '2.0', id, result });
    const bad = (message: string): Record<string, unknown> => ({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message },
    });
    switch (method) {
      case 'eth_chainId':
        return ok(hexQuantity(chainId));
      case 'eth_blockNumber':
        return ok('0x1');
      case 'eth_getCode':
        return ok(code);
      case 'eth_call': {
        const first: unknown = params[0];
        const data = isRecord(first) && typeof first.data === 'string' ? first.data.toLowerCase() : '';
        if (data.startsWith(OWNER_CALL.toLowerCase())) return ok(encodeAddress(owner));
        if (data.startsWith(OPERATOR_CALL.toLowerCase())) return ok(encodeAddress(operator));
        return bad('unknown eth_call data');
      }
      case 'eth_getBalance': {
        const address = String(params[0] ?? '').toLowerCase();
        if (address === owner.toLowerCase()) return ok(hexQuantity(ownerBalanceWei));
        if (address === operator.toLowerCase()) return ok(hexQuantity(operatorBalanceWei));
        return ok('0x0');
      }
      case 'eth_gasPrice':
        return ok(hexQuantity(gasPriceWei));
      case 'eth_sendRawTransaction': {
        sends.push(String(params[0] ?? ''));
        return ok(`0x${'ab'.repeat(32)}`);
      }
      default:
        return bad(`method ${method} is not supported by the fake RPC`);
    }
  };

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
      if (Array.isArray(payload)) {
        const replies = payload.map((entry) => answer(isRecord(entry) ? entry : {}));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(replies));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer(isRecord(payload) ? payload : {})));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string', 'the fake RPC must have a local port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    sends,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  };
}

function cleanEnv(home: string, rpcUrl: string | undefined, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    AUDIT_LOG: join(home, 'audit.jsonl'),
    TERMUX_VERSION: '1',
  };
  for (const name of [
    'RPC_URL',
    'LIVE',
    'DRY_RUN',
    'PRIVATE_KEY',
    'DEPLOY_KEY',
    'RESET_KEYS',
    'KEYSTORE_FILE',
    'KEYSTORE_PASSWORD',
    'KEYSTORE_PASSWORD_FILE',
    'KEEPER_WEBHOOK_URL',
    'KEEPER_WEBHOOK_TOKEN',
    'OWNER_KEY',
    'OWNER_KEYSTORE_FILE',
  ]) {
    delete env[name];
  }
  if (rpcUrl !== undefined) env.RPC_URL = rpcUrl;
  for (const [name, value] of Object.entries(extra)) env[name] = value;
  return env;
}

function runFinishShell(
  env: NodeJS.ProcessEnv,
  cwd: string = resolve('.'),
  args: readonly string[] = [],
): Promise<{ status: number | null; stdout: string; stderr: string; output: string }> {
  return new Promise((resolveRun) => {
    const child = spawn('bash', ['deploy/termux/finish-mainnet.sh', ...args], { cwd, env });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 300_000);
    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveRun({ status: null, stdout, stderr, output: `${stdout}${stderr}${error.message}` });
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({ status, stdout, stderr, output: `${stdout}${stderr}` });
    });
  });
}

function tempHome(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function createFinishFixture(prefix: string, operator: string = FINISH_OPERATOR): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(root, 'deploy', 'termux'), { recursive: true });
  cpSync('deploy/termux/finish-mainnet.sh', join(root, 'deploy', 'termux', 'finish-mainnet.sh'));
  chmodSync(join(root, 'deploy', 'termux', 'finish-mainnet.sh'), 0o755);
  cpSync('src', join(root, 'src'), { recursive: true });
  cpSync('package.json', join(root, 'package.json'));
  for (const tsconfig of ['tsconfig.json', 'tsconfig.scripts.json', 'tsconfig.tests.json']) {
    if (existsSync(tsconfig)) cpSync(tsconfig, join(root, tsconfig));
  }
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir');
  mkdirSync(join(root, 'scripts'));
  cpSync('scripts/finish-mainnet.ts', join(root, 'scripts', 'finish-mainnet.ts'));
  cpSync('scripts/keeper-command.ts', join(root, 'scripts', 'keeper-command.ts'));
  cpSync('scripts/keeper-alive.ts', join(root, 'scripts', 'keeper-alive.ts'));
  cpSync('scripts/stop-old-keeper.mjs', join(root, 'scripts', 'stop-old-keeper.mjs'));
  if (operator !== FINISH_OPERATOR) {
    const planPath = join(root, 'src', 'finish-plan.mjs');
    const planSource = readFileSync(planPath, 'utf8');
    const operatorLine = `export const FINISH_OPERATOR = '${FINISH_OPERATOR}';`;
    assert.ok(planSource.includes(operatorLine), 'the fake checkout must find the FINISH_OPERATOR line');
    writeFileSync(planPath, planSource.replace(operatorLine, `export const FINISH_OPERATOR = '${operator}';`));
  }
  return root;
}

function writePreflightStub(root: string): void {
  writeFileSync(
    join(root, 'scripts', 'preflight.ts'),
    [
      "const raw = process.env.FINISH_TEST_PREFLIGHT_B64 ?? '';",
      "const output = raw === '' ? '' : Buffer.from(raw, 'base64').toString('utf8');",
      "if (output !== '') process.stdout.write(output);",
      "process.exitCode = Number(process.env.FINISH_TEST_PREFLIGHT_STATUS ?? '0');",
      '',
    ].join('\n'),
  );
}

function writeHiddenInputStub(root: string): void {
  writeFileSync(
    join(root, 'src', 'hidden-input.ts'),
    [
      'let index = 0;',
      'export async function readHiddenLine(_label: string): Promise<string> {',
      "  const lines = (process.env.FINISH_TEST_HIDDEN_LINES ?? '').split('\\n');",
      "  const value = lines[index] ?? '';",
      '  index += 1;',
      '  return value;',
      '}',
      '',
    ].join('\n'),
  );
}

function writeDryKeeperStub(root: string): void {
  writeFileSync(
    join(root, 'src', 'index.ts'),
    [
      "import { acquireLock, releaseLock } from './lock.js';",
      "import { heartbeatPath, writeHeartbeat } from './heartbeat.js';",
      "const lock = acquireLock({ file: process.env.KEEPER_LOCK_FILE ?? 'state/keeper.lock' });",
      'const beat = (): void => {',
      '  writeHeartbeat(heartbeatPath(), { pid: process.pid, at: Date.now(), pass: 0, dryRun: true });',
      '};',
      'beat();',
      'const timer = setInterval(beat, 1_000);',
      'const stop = (): void => {',
      '  clearInterval(timer);',
      '  releaseLock(lock);',
      '  process.exit(0);',
      '};',
      "process.on('SIGTERM', stop);",
      "process.on('SIGINT', stop);",
      'setTimeout(() => {}, 1 << 30);',
      '',
    ].join('\n'),
  );
}

function writeLiveKeeperStub(root: string, marker: string): void {
  writeFileSync(
    join(root, 'scripts', 'keeper-command.ts'),
    [
      "import { appendFileSync } from 'node:fs';",
      "const mode = process.argv[2] ?? '';",
      "if (marker !== '') appendFileSync(marker, `${mode}\\n`);",
      "if (mode === 'live') console.log('keeper started in LIVE mode (DRY_RUN=false) (pid 1234).');",
      "if (mode === 'status') {",
      "  console.log('keeper process    : UP — pid 1234');",
      "  console.log('live mode         : READY — readiness PASS 40/40 and the operator is funded (keeper live checks again before it starts)');",
      '}',
      '',
    ].join('\n').replace("if (marker !== '')", `const marker = ${JSON.stringify(marker)}; if (marker !== '')`),
  );
  mkdirSync(join(root, 'logs'));
  writeFileSync(join(root, 'logs', 'keeper-live.log'), '{"msg":"keeper starting","mode":"LIVE"}\n');
}

function writeSavedSecrets(home: string, text: string): string {
  const dir = join(home, 'config', 'aave-keeper');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'secrets.env');
  writeFileSync(file, text, { mode: 0o600 });
  chmodSync(file, 0o600);
  return file;
}

function writeDeployKeyAwarePreflightStub(root: string): void {
  writeFileSync(
    join(root, 'scripts', 'preflight.ts'),
    [
      "if ((process.env.DEPLOY_KEY ?? '').trim() !== '') {",
      "  console.log('FAIL  cold deploy key removed  DEPLOY_KEY is still set after the deploy');",
      "  console.log('READINESS: FAIL 39/40 (policy a9214d25a13e)');",
      '  process.exitCode = 1;',
      '} else {',
      "  console.log('READINESS: PASS 40/40 (policy a9214d25a13e)');",
      '}',
      '',
    ].join('\n'),
  );
}

function writeKeeperAliveStub(root: string): void {
  writeFileSync(
    join(root, 'scripts', 'keeper-alive.ts'),
    [
      "console.log('keeper process    : UP — pid 1234');",
      "console.log('heartbeat age     : 1234 ms (1.2 s)');",
      "console.log('result            : ALIVE — keeper process pid 1234 is up and the heartbeat is fresh (age 1234 ms at or below threshold 120000 ms)');",
      '',
    ].join('\n'),
  );
}

describe('deploy/termux/finish-mainnet.sh', () => {
  it('dry-run runs the readiness gate, dry keeper start, keeper:alive with a real heartbeat age, stop and finish report end to end with nothing sent and no secret written', async () => {
    const home = tempHome('finish-dry-');
    const testOperator = privateKeyToAccount(FAKE_OPERATOR_KEY).address;
    const root = createFinishFixture('finish-dry-root-', testOperator);
    const rpc = await startFakeRpc({ operator: testOperator });
    const exactLine = 'READINESS: PASS 40/40 (policy a9214d25a13e)';
    try {
      writePreflightStub(root);
      writeDryKeeperStub(root);
      const result = await runFinishShell(
        cleanEnv(home, rpc.url, {
          DRY_RUN: '1',
          FINISH_TEST_PREFLIGHT_B64: Buffer.from(`${exactLine}\n`, 'utf8').toString('base64'),
          FINISH_TEST_PREFLIGHT_STATUS: '0',
        }),
        root,
      );
      assert.equal(result.status, 0, result.output);
      assert.match(result.output, /mode DRY RUN \(no key prompt, no secret file write, no transaction send\)/);
      assert.match(result.output, /chain 1 \(Ethereum mainnet\) — OK/);
      assert.ok(result.output.includes(FINISH_CONTRACT), 'the dry run must name the mainnet contract');
      assert.ok(result.output.includes(FINISH_OWNER), 'the dry run must name the owner');
      assert.ok(result.output.includes(testOperator), 'the dry run must name the operator');
      assert.ok(result.output.includes(`${FINISH_TARGET_WEI} wei`), 'the dry run must print the 0.005 ETH target in wei');
      assert.ok(
        result.output.includes('operator already holds 6881669985099840 wei'),
        'the dry run must show the operator already holds more than the 0.005 ETH target',
      );
      assert.ok(
        result.output.includes('owner needs 0 wei = 0 wei send + 0 wei gas'),
        'the owner must need nothing when the operator already holds the target',
      );
      assert.ok(
        result.output.includes('funding plan: send 0 wei from owner to operator'),
        'the dry run must print the exact funding amount 0 wei',
      );
      assert.equal(result.output.includes('finish: STOP —'), false, 'a funded operator must not stop on the owner balance');
      for (const step of ['step 1 — operator key', 'step 2 — funding', 'step 3 — webhook', 'step 4 — readiness']) {
        assert.ok(result.output.includes(step), `the dry run must print the plan for ${step}`);
      }
      assert.match(result.output, /DRY_RUN=1 — no key prompt, no secret file write, no transaction send/);
      assert.ok(result.output.includes(`finish: readiness gate — OK: ${exactLine}`), 'the strict readiness gate must print one clear OK line');
      assert.ok(
        result.output.includes('finish: keeper start plan — start the keeper in DRY RUN (DRY_RUN=true)'),
        'the keeper start plan must print one clear line',
      );
      const startMatch = /finish: keeper start — OK: DRY RUN \(DRY_RUN=true\), pid (\d+)\./.exec(result.output);
      assert.ok(startMatch !== null, `the dry keeper start must print one clear line: ${result.output}`);
      assert.match(result.output, /keeper started in DRY RUN \(DRY_RUN=true\) \(pid \d+\)\./);
      assert.match(result.output, /heartbeat detail\s+: pid \d+, pass 0, mode DRY RUN/);
      assert.match(result.output, /result\s+: ALIVE — keeper process pid \d+ is up and the heartbeat is fresh/);
      const ageMatch = /heartbeat age\s+: (\d+) ms \(\d+\.\d s\)/.exec(result.output);
      assert.ok(ageMatch !== null, `the liveness check must print a real heartbeat age: ${result.output}`);
      const ageMs = Number(ageMatch[1]);
      assert.ok(ageMs >= 1 && ageMs <= 120_000, `the heartbeat age must be real and fresh, got ${ageMs} ms`);
      assert.match(result.output, new RegExp(`finish: keeper liveness — ALIVE: pid ${startMatch[1]}, heartbeat age ${ageMs} ms, mode DRY RUN\\.`));
      assert.ok(result.output.includes('finish: dry keeper stop — OK: dry keeper stopped and lock released.'), 'the dry keeper must stop cleanly');
      assert.ok(
        result.output.includes(
          `finish: report — DRY RUN complete: readiness ${exactLine}, keeper started in DRY RUN (pid ${startMatch[1]}), liveness ALIVE (heartbeat age ${ageMs} ms), dry keeper stopped; no key was read, no secret file was written, no transaction was sent.`,
        ),
        'the finish report must print one clear line with the full proof',
      );
      const readinessAt = result.output.indexOf('finish: readiness gate — OK');
      const planAt = result.output.indexOf('finish: keeper start plan');
      const startAt = result.output.indexOf('finish: keeper start — OK');
      const aliveAt = result.output.indexOf('finish: keeper liveness — ALIVE');
      const reportAt = result.output.indexOf('finish: report — DRY RUN complete');
      assert.ok(
        readinessAt >= 0 && readinessAt < planAt && planAt < startAt && startAt < aliveAt && aliveAt < reportAt,
        `the steps must print in order: readiness, start plan, start, liveness, report: ${result.output}`,
      );
      const heartbeat = JSON.parse(readFileSync(join(root, 'state', 'keeper-heartbeat.json'), 'utf8')) as {
        pid: number;
        at: number;
        pass: number;
        dryRun: boolean;
      };
      assert.equal(heartbeat.pid, Number(startMatch[1]), 'the heartbeat must come from the started dry keeper pid');
      assert.equal(heartbeat.dryRun, true, 'the heartbeat must record DRY RUN');
      assert.ok(Date.now() - heartbeat.at <= 120_000, 'the heartbeat timestamp must be fresh');
      assert.equal(existsSync(join(root, 'state', 'keeper.lock')), false, 'the dry keeper stop must release the lock');
      assert.equal(rpc.sends.length, 0, 'dry run must never send a transaction');
      assert.equal(existsSync(join(home, 'config', 'aave-keeper', 'secrets.env')), false, 'dry run must write no secret file');
    } finally {
      await rpc.close();
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('refuses a wrong RPC chain id with a plain message and does nothing', async () => {
    const home = tempHome('finish-chain-');
    const rpc = await startFakeRpc({ chainId: 8453 });
    try {
      const result = await runFinishShell(cleanEnv(home, rpc.url, { DRY_RUN: '1' }));
      assert.notEqual(result.status, 0, 'a wrong chain id must exit non-zero');
      assert.match(result.output, /RPC chain id is 8453, expected 1 \(Ethereum mainnet\)\. Nothing was done\./);
      assert.equal(rpc.sends.length, 0, 'a wrong chain must never send');
      assert.equal(existsSync(join(home, 'config', 'aave-keeper', 'secrets.env')), false);
    } finally {
      await rpc.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('refuses a wrong owner or operator address before any send or write', async () => {
    for (const which of ['owner', 'operator'] as const) {
      const home = tempHome(`finish-address-${which}-`);
      const wrong = OTHER_ADDRESS;
      const rpc = await startFakeRpc(which === 'owner' ? { owner: wrong } : { operator: wrong });
      try {
        const result = await runFinishShell(cleanEnv(home, rpc.url, { DRY_RUN: '1' }));
        assert.notEqual(result.status, 0, `a wrong ${which} address must exit non-zero`);
        assert.ok(
          result.output.toLowerCase().includes(`contract ${which} is ${wrong.toLowerCase()}`),
          `the refusal must name the wrong ${which} address: ${result.output}`,
        );
        assert.ok(
          result.output.includes(`expected ${which === 'owner' ? FINISH_OWNER : FINISH_OPERATOR}`),
          `the refusal must name the expected ${which} address`,
        );
        assert.match(result.output, /Nothing was done\./);
        assert.equal(rpc.sends.length, 0, `a wrong ${which} address must never send`);
        assert.equal(existsSync(join(home, 'config', 'aave-keeper', 'secrets.env')), false);
      } finally {
        await rpc.close();
        rmSync(home, { recursive: true, force: true });
      }
    }
  });

  it('stops on a short owner balance and prints the exact shortfall in wei in dry and live mode', async () => {
    const home = tempHome('finish-short-');
    const ownerBalanceWei = 1_000_000_000_000_000n;
    const sendWei = FINISH_TARGET_WEI - OPERATOR_BELOW_WEI;
    const gasWei = FINISH_TRANSFER_GAS * GAS_PRICE_WEI;
    const requiredWei = sendWei + gasWei;
    const shortfallWei = requiredWei - ownerBalanceWei;
    const rpc = await startFakeRpc({ ownerBalanceWei, operatorBalanceWei: OPERATOR_BELOW_WEI });
    try {
      const modes: Record<string, string>[] = [{ DRY_RUN: '1' }, { LIVE: '1' }];
      for (const extra of modes) {
        const result = await runFinishShell(cleanEnv(home, rpc.url, extra));
        assert.notEqual(result.status, 0, `a short owner balance must exit non-zero in ${JSON.stringify(extra)}`);
        assert.ok(
          result.output.includes(`owner balance is short by ${shortfallWei} wei`),
          `the refusal must print the exact shortfall ${shortfallWei} wei: ${result.output}`,
        );
        assert.ok(result.output.includes(`holds ${ownerBalanceWei} wei`), 'the refusal must print the exact owner balance');
        assert.ok(result.output.includes(`needs ${requiredWei} wei`), 'the refusal must print the exact required balance');
        assert.ok(result.output.includes(`(${sendWei} wei send + ${gasWei} wei gas)`), 'the refusal must print the exact send plus gas arithmetic');
        assert.ok(result.output.includes(`${gasWei} wei gas`), 'the refusal must print the exact gas reserve');
        assert.equal(result.output.includes('no terminal for a hidden prompt'), false, 'the balance stop must happen before any prompt');
        assert.equal(rpc.sends.length, 0, 'a short owner balance must never send');
        assert.equal(existsSync(join(home, 'config', 'aave-keeper', 'secrets.env')), false, 'a short owner balance must write nothing');
      }
    } finally {
      await rpc.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('pins the dry-run shortfall output format and the documented what-you-should-see block', async () => {
    const home = tempHome('finish-format-');
    const ownerBalanceWei = CURRENT_OWNER_WEI;
    const gasPriceWei = 1_148_426_445n;
    const sendWei = FINISH_TARGET_WEI - OPERATOR_BELOW_WEI;
    const gasWei = FINISH_TRANSFER_GAS * gasPriceWei;
    const requiredWei = sendWei + gasWei;
    const shortfallWei = requiredWei - ownerBalanceWei;
    const rpc = await startFakeRpc({ ownerBalanceWei, operatorBalanceWei: OPERATOR_BELOW_WEI, gasPriceWei });
    try {
      const result = await runFinishShell(cleanEnv(home, rpc.url, { DRY_RUN: '1' }));
      assert.equal(result.status, 1, 'a short owner balance must exit 1');

      const expectedStopLine = `finish: STOP — owner balance is short by ${shortfallWei} wei: holds ${ownerBalanceWei} wei, needs ${requiredWei} wei (${sendWei} wei send + ${gasWei} wei gas). Fund ${FINISH_OWNER} first. Nothing was sent and nothing was written.`;
      const lines = result.output.trimEnd().split('\n');
      assert.equal(
        lines[lines.length - 1],
        expectedStopLine,
        'the last dry-run line must be the exact STOP line with the owner address and wei shortfall',
      );
      assert.ok(result.output.includes(`finish: owner ${FINISH_OWNER} — OK`), 'the output must name the owner address');
      assert.ok(result.output.includes(`finish: operator ${FINISH_OPERATOR} — OK`), 'the output must name the operator address');
      assert.ok(
        result.output.includes(`finish: contract ${FINISH_CONTRACT} — 5 bytes of code — OK`),
        'the output must name the contract address',
      );
      assert.ok(
        result.output.includes(
          `finish: owner needs ${requiredWei} wei = ${sendWei} wei send + ${gasWei} wei gas reserve (${FINISH_TRANSFER_GAS} gas x ${gasPriceWei} wei gas price) toward the ${FINISH_TARGET_WEI} wei target (0.005 ETH)`,
        ),
        'the output must print the exact send plus gas arithmetic',
      );

      const doc = readFileSync('docs/PHONE-COMPLETE-STEPS.md', 'utf8');
      assert.match(doc, /### What you should see today/);
      assert.match(doc, /Real keyless dry run on \d{4}-\d{2}-\d{2} at \d{2}:\d{2}:\d{2} to \d{2}:\d{2}:\d{2} PST/);
      const block = /### What you should see today[\s\S]*?```text\n([\s\S]*?)\n```/.exec(doc);
      assert.ok(block !== null, 'docs/PHONE-COMPLETE-STEPS.md must have a text block under What you should see today');
      const docOutput = block[1] ?? '';
      const docLines = docOutput.split('\n');
      assert.ok(docOutput.includes(`finish: owner ${FINISH_OWNER} — OK`), 'the documented output must name the owner');
      assert.ok(docOutput.includes(`finish: operator ${FINISH_OPERATOR} — OK`), 'the documented output must name the operator');
      assert.ok(docOutput.includes(`finish: contract ${FINISH_CONTRACT}`), 'the documented output must name the contract');

      assert.equal(docOutput.includes('finish: STOP —'), false, 'the documented dry run must show the funded-operator success, not a STOP');
      const docOwnerLine = docLines.find((line) => line.startsWith('finish: owner balance '));
      const docOperatorLine = docLines.find((line) => line.startsWith('finish: operator balance '));
      assert.ok(docOwnerLine !== undefined && docOperatorLine !== undefined, 'the documented output must include both balances');
      const docOwnerHolds = BigInt(/^finish: owner balance (\d+) wei/.exec(docOwnerLine)?.[1] ?? '0');
      const docOperatorHolds = BigInt(/^finish: operator balance (\d+) wei/.exec(docOperatorLine)?.[1] ?? '0');
      const docNeedsLine = docLines.find((line) => line.startsWith('finish: owner needs '));
      assert.ok(docNeedsLine !== undefined, 'the documented output must include the owner needs line');
      const docNeedsMatch = /^finish: owner needs 0 wei = 0 wei send \+ 0 wei gas \(operator already holds (\d+) wei, at or above the (\d+) wei target; nothing will be sent\)$/.exec(docNeedsLine);
      assert.ok(docNeedsMatch !== null, `the documented owner needs line must keep the output format: ${docNeedsLine}`);
      assert.equal(BigInt(docNeedsMatch[1] ?? '0'), docOperatorHolds, 'the documented owner needs line must name the current operator balance');
      assert.equal(BigInt(docNeedsMatch[2] ?? '0'), FINISH_TARGET_WEI, 'the documented target must be 0.005 ETH in wei');
      assert.ok(docOperatorHolds >= FINISH_TARGET_WEI, 'the documented sample must show a funded operator');
      const docPlanLine = docLines.find((line) => line.startsWith('finish: funding plan: '));
      assert.ok(
        docPlanLine !== undefined && docPlanLine.includes(`send 0 wei from owner to operator (at most ${FINISH_MAX_SEND_WEI} wei)`),
        'the documented funding plan must send 0 wei with the 0.005 ETH cap',
      );
      assert.ok(docOutput.includes('finish: mode DRY RUN (no key prompt, no secret file write, no transaction send)'), 'the documented dry run must show the dry-mode line');
      assert.ok(docOutput.includes('finish: DRY_RUN=1 — no key prompt, no secret file write, no transaction send; the dry keeper writes only its own lock, heartbeat, state and log files.'), 'the documented dry run must end with the dry-run line');
      assert.ok(docOutput.includes('finish: readiness check refused: readiness is FAIL 35/40 (policy a9214d25a13e) (failed: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper). The keeper was not started.'), 'the documented keyless dry run must stop at the strict readiness gate');
      assert.equal(docOutput.includes('finish: keeper start — OK'), false, 'the documented keyless dry run must start no keeper');
      assert.ok(docOutput.includes('finish: owner balance check — OK'), 'the documented dry run must show the owner balance check OK');
      const docPlan = planFunding({ ownerBalanceWei: docOwnerHolds, operatorBalanceWei: docOperatorHolds, gasPriceWei: 1n });
      assert.equal(docPlan.sendWei, 0n);
      assert.equal(docPlan.requiredOwnerWei, 0n);
      assert.equal(rpc.sends.length, 0, 'the dry run must never send a transaction');
      assert.equal(existsSync(join(home, 'config', 'aave-keeper', 'secrets.env')), false, 'the dry run must write no secret file');
    } finally {
      await rpc.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('refuses to run when RPC_URL is missing and names the env variable', async () => {
    const home = tempHome('finish-env-');
    try {
      const result = await runFinishShell(cleanEnv(home, undefined, { DRY_RUN: '1' }));
      assert.notEqual(result.status, 0, 'a missing RPC_URL must exit non-zero');
      assert.match(result.output, /RPC_URL is not set\. Set RPC_URL=https:\/\/ethereum-rpc\.publicnode\.com and run again\. Nothing was done\./);
      assert.equal(existsSync(join(home, 'config', 'aave-keeper', 'secrets.env')), false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('is a single-line command in the docs and the wrapper never echoes secrets', () => {
    const doc = readFileSync('docs/PHONE-COMPLETE-STEPS.md', 'utf8');
    const lines = doc.split('\n').filter((line) => line.includes('bash deploy/termux/finish-mainnet.sh'));
    assert.ok(lines.length >= 2, 'docs/PHONE-COMPLETE-STEPS.md must carry the dry-run and live finish lines');
    const dry = lines.find((line) => line.includes('DRY_RUN=1'));
    const live = lines.find((line) => line.includes('LIVE=1'));
    assert.ok(dry !== undefined, 'the docs must carry a DRY_RUN=1 finish line');
    assert.ok(live !== undefined, 'the docs must carry a LIVE=1 finish line');
    for (const line of lines) {
      assert.equal(line.includes('<<'), false, 'the finish line must not use a heredoc');
      assert.equal(line.includes('!'), false, 'the finish line must not contain !');
      assert.equal(/\\\s*$/.test(line), false, 'the finish line must not continue with a backslash');
      assert.match(line, /^cd "\$HOME\/aave-keeper-base" && git pull --ff-only && /);
      assert.match(line, /RPC_URL=https:\/\/ethereum-rpc\.publicnode\.com/);
    }

    const script = 'deploy/termux/finish-mainnet.sh';
    const syntax = spawnSync('bash', ['-n', script], { encoding: 'utf8' });
    assert.equal(syntax.status, 0, `${script} has a syntax error: ${syntax.stderr ?? ''}`);
    assert.notEqual(statSync(script).mode & 0o111, 0, `${script} must be executable`);
    const wrapper = readFileSync(script, 'utf8');
    assert.equal(wrapper.includes('set -x'), false, 'the wrapper must not trace commands');
    assert.match(wrapper, /exec node --import tsx scripts\/finish-mainnet\.ts/);

    for (const file of ['scripts/finish-mainnet.ts', 'src/phone-finish.ts']) {
      const source = readFileSync(file, 'utf8');
      assert.equal(
        /(?:console\.log|deps\.log|logLine|fail)\([^\n]*\$\{\s*(?:operatorKey|ownerKey|privateKey|opKey|token|password)\b/.test(source),
        false,
        `${file} must never put a secret in a log line`,
      );
    }
  });

  it('refuses live keeper start for FAIL 35/40, a missing line, empty output, FAIL beside PASS, trailing text and a missing policy suffix, and accepts only the exact full line', async () => {
    const testOperator = privateKeyToAccount(FAKE_OPERATOR_KEY).address;
    const root = createFinishFixture('finish-live-readiness-', testOperator);
    const home = tempHome('finish-live-readiness-home-');
    const rpc = await startFakeRpc({ operator: testOperator, operatorBalanceWei: OPERATOR_START_WEI });
    const marker = join(home, 'keeper-command-ran.txt');
    try {
      writeHiddenInputStub(root);
      writePreflightStub(root);
      writeKeeperAliveStub(root);
      writeFileSync(
        join(root, 'scripts', 'keeper-command.ts'),
        [
          "import { appendFileSync } from 'node:fs';",
          "const mode = process.argv[2] ?? '';",
          "const marker = process.env.FINISH_TEST_KEEPER_MARKER ?? '';",
          "if (marker !== '') appendFileSync(marker, `${mode}\\n`);",
          "if (mode === 'live') console.log('keeper started in LIVE mode (DRY_RUN=false) (pid 1234).');",
          "if (mode === 'status') {",
          "  console.log('keeper process    : UP — pid 1234');",
          "  console.log('live mode         : READY — readiness PASS 40/40 and the operator is funded (keeper live checks again before it starts)');",
          '}',
          '',
        ].join('\n'),
      );
      mkdirSync(join(root, 'logs'));
      writeFileSync(join(root, 'logs', 'keeper-live.log'), '{"msg":"keeper starting","mode":"LIVE"}\n');

      const baseEnv = (preflightOutput: string, status: string): NodeJS.ProcessEnv =>
        cleanEnv(home, rpc.url, {
          LIVE: '1',
          FINISH_TEST_PREFLIGHT_B64: Buffer.from(preflightOutput, 'utf8').toString('base64'),
          FINISH_TEST_PREFLIGHT_STATUS: status,
          FINISH_TEST_HIDDEN_LINES: `${FAKE_OPERATOR_KEY}\n${FAKE_TOKEN}`,
          FINISH_TEST_KEEPER_MARKER: marker,
        });

      const exactLine = 'READINESS: PASS 40/40 (policy a9214d25a13e)';
      const cases: { name: string; output: string; status: string; reason: RegExp; printed: string | undefined }[] = [
        {
          name: 'FAIL 35/40',
          output: 'FAIL  keeper funded  0.1 ETH short\nREADINESS: FAIL 35/40 (policy a9214d25a13e)',
          status: '1',
          reason: /finish: readiness check refused: readiness is FAIL 35\/40 \(policy a9214d25a13e\) \(failed: keeper funded\)\. The keeper was not started\./,
          printed: 'FAIL  keeper funded  0.1 ETH short',
        },
        {
          name: 'empty output',
          output: '',
          status: '0',
          reason: /finish: readiness check refused: readiness is UNKNOWN — no READINESS line was printed\. The keeper was not started\./,
          printed: undefined,
        },
        {
          name: 'missing READINESS line',
          output: 'PASS  signer key  0x0000000000000000000000000000000000000000\nPASS  chain 1 (ethereum mainnet)',
          status: '0',
          reason: /finish: readiness check refused: readiness is UNKNOWN — no READINESS line was printed\. The keeper was not started\./,
          printed: 'PASS  signer key',
        },
        {
          name: 'FAIL row beside PASS',
          output: `FAIL  keeper funded  0.1 ETH short\n${exactLine}`,
          status: '0',
          reason: /finish: readiness check refused: readiness claims PASS but 1 FAIL row\(s\) appear in the output \(failed: keeper funded\): PASS 40\/40 \(policy a9214d25a13e\)\. The keeper was not started\./,
          printed: 'FAIL  keeper funded  0.1 ETH short',
        },
        {
          name: 'trailing text',
          output: `${exactLine} trailing text`,
          status: '0',
          reason: /finish: readiness check refused: readiness line is invalid: PASS 40\/40 \(policy a9214d25a13e\) trailing text; there is trailing text or a malformed policy suffix; require READINESS: PASS 40\/40 \(policy <12 lowercase hex>\) with no trailing text\. The keeper was not started\./,
          printed: exactLine,
        },
        {
          name: 'missing policy suffix',
          output: 'READINESS: PASS 40/40',
          status: '0',
          reason: /finish: readiness check refused: readiness line is missing the required policy suffix: got PASS 40\/40, expected READINESS: PASS 40\/40 \(policy <12 lowercase hex>\)\. The keeper was not started\./,
          printed: undefined,
        },
      ];

      for (const entry of cases) {
        rmSync(marker, { force: true });
        rmSync(join(home, 'config'), { recursive: true, force: true });
        const result = await runFinishShell(baseEnv(entry.output, entry.status), root);
        assert.equal(result.status, 1, `${entry.name} must exit 1: ${result.output}`);
        assert.match(result.output, entry.reason, `${entry.name} must print the loud refusal reason: ${result.output}`);
        if (entry.printed !== undefined) {
          assert.ok(result.output.includes(entry.printed), `${entry.name} must print the preflight output: ${result.output}`);
        }
        assert.equal(existsSync(marker), false, `${entry.name} must not start the keeper or check status`);
        assert.equal(rpc.sends.length, 0, `${entry.name} must not send a transaction`);
        assert.equal(result.output.includes('keeper started in LIVE mode'), false, `${entry.name} must not print a keeper start`);
      }

      rmSync(marker, { force: true });
      const passed = await runFinishShell(baseEnv(exactLine, '0'), root);
      assert.equal(passed.status, 0, `exact ${exactLine} must allow the keeper live start: ${passed.output}`);
      assert.equal(readFileSync(marker, 'utf8'), 'live\nstatus\n', 'only the exact full PASS 40/40 line with its policy suffix may start the keeper');
      assert.match(
        passed.output,
        new RegExp(`finish: report — LIVE complete: readiness ${exactLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, keeper UP \\(pid 1234\\), liveness ALIVE \\(heartbeat age 1234 ms\\), log shows mode LIVE; all four steps are complete\\.`),
      );
    } finally {
      await rpc.close();
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });
  it('backs up and strips DEPLOY_KEY from repo .env and keeper env files when saved keys are used', async () => {
    const testOperator = privateKeyToAccount(FAKE_OPERATOR_KEY).address;
    const root = createFinishFixture('finish-deploy-files-', testOperator);
    const home = tempHome('finish-deploy-files-home-');
    const rpc = await startFakeRpc({ operator: testOperator, operatorBalanceWei: OPERATOR_START_WEI });
    const marker = join(home, 'keeper-command-ran.txt');
    const savedToken = 'saved-relay-token-333';
    try {
      writeKeeperAliveStub(root);
      writeLiveKeeperStub(root, marker);
      writeDeployKeyAwarePreflightStub(root);
      const userFile = writeSavedSecrets(
        home,
        [
          `PRIVATE_KEY=${FAKE_OPERATOR_KEY}`,
          'DEPLOY_KEY=test-user-deploy-value',
          `KEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL}`,
          `KEEPER_WEBHOOK_TOKEN=${savedToken}`,
          '',
        ].join('\n'),
      );
      const legacyFile = join(home, 'config', 'aave-keeper', '.env');
      writeFileSync(legacyFile, 'DEPLOY_KEY=test-legacy-deploy-value\nOTHER_LEGACY=1\n', { mode: 0o600 });
      chmodSync(legacyFile, 0o600);
      const projectFile = join(root, '.env');
      writeFileSync(projectFile, '# repo env\nOTHER_SETTING=keep-me\nDEPLOY_KEY=test-repo-deploy-value\n', { mode: 0o600 });
      chmodSync(projectFile, 0o600);

      const result = await runFinishShell(cleanEnv(home, rpc.url, { LIVE: '1', FINISH_TEST_KEEPER_MARKER: marker }), root);
      assert.equal(result.status, 0, result.output);
      assert.ok(
        result.output.includes(`finish: using saved operator key for ${testOperator.slice(0, 6)}...${testOperator.slice(-4)}`),
        result.output,
      );
      assert.ok(result.output.includes('finish: using saved relay token'), result.output);
      assert.equal(result.output.includes(FAKE_OPERATOR_KEY), false, 'the operator key must not be printed');
      assert.equal(result.output.includes(savedToken), false, 'the relay token must not be printed');
      for (const value of ['test-repo-deploy-value', 'test-user-deploy-value', 'test-legacy-deploy-value']) {
        assert.equal(result.output.includes(value), false, `the DEPLOY_KEY value must not be printed: ${value}`);
      }
      const checks: readonly (readonly [string, string, string])[] = [
        [projectFile, 'OTHER_SETTING=keep-me', 'test-repo-deploy-value'],
        [userFile, `PRIVATE_KEY=${FAKE_OPERATOR_KEY}`, 'test-user-deploy-value'],
        [legacyFile, 'OTHER_LEGACY=1', 'test-legacy-deploy-value'],
      ];
      for (const [file, keepLine, value] of checks) {
        const stripped = readFileSync(file, 'utf8');
        assert.equal(/^(?:export\s+)?DEPLOY_KEY\s*=/m.test(stripped), false, `${file} must have no active DEPLOY_KEY line`);
        assert.ok(stripped.includes(keepLine), `${file} must keep its unrelated lines`);
        assert.equal(statSync(file).mode & 0o777, 0o600, `${file} must stay at mode 600`);
        const backup = `${file}.deploy-key.bak`;
        assert.ok(existsSync(backup), `${file} must have a backup file`);
        assert.equal(statSync(backup).mode & 0o777, 0o600, `${backup} must be mode 600`);
        const backupText = readFileSync(backup, 'utf8');
        assert.ok(backupText.includes(`DEPLOY_KEY=${value}`), `${backup} must preserve the moved line`);
      }
      assert.equal(readFileSync(marker, 'utf8'), 'live\nstatus\n');
      assert.equal(rpc.sends.length, 0);
    } finally {
      await rpc.close();
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('backs up and strips exported DEPLOY_KEY lines from repo .env and secrets.env and keeps the mode 600 backup', async () => {
    const testOperator = privateKeyToAccount(FAKE_OPERATOR_KEY).address;
    const root = createFinishFixture('finish-export-deploy-', testOperator);
    const home = tempHome('finish-export-deploy-home-');
    const rpc = await startFakeRpc({ operator: testOperator, operatorBalanceWei: OPERATOR_START_WEI });
    const marker = join(home, 'keeper-command-ran.txt');
    const savedToken = 'saved-relay-token-555';
    const userExport = 'export DEPLOY_KEY=test-user-export-deploy-value';
    const repoExport = 'export DEPLOY_KEY=test-repo-export-deploy-value';
    try {
      writeKeeperAliveStub(root);
      writeLiveKeeperStub(root, marker);
      writeDeployKeyAwarePreflightStub(root);
      const userFile = writeSavedSecrets(
        home,
        [
          `PRIVATE_KEY=${FAKE_OPERATOR_KEY}`,
          `KEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL}`,
          `KEEPER_WEBHOOK_TOKEN=${savedToken}`,
          userExport,
          '',
        ].join('\n'),
      );
      const projectFile = join(root, '.env');
      writeFileSync(projectFile, `# repo env\nOTHER_SETTING=keep-me\n${repoExport}\n`, { mode: 0o600 });
      chmodSync(projectFile, 0o600);

      const env = cleanEnv(home, rpc.url, { LIVE: '1', FINISH_TEST_KEEPER_MARKER: marker });
      const first = await runFinishShell(env, root);
      assert.equal(first.status, 0, first.output);
      assert.equal(first.output.includes('test-user-export-deploy-value'), false, 'the exported user DEPLOY_KEY value must not be printed');
      assert.equal(first.output.includes('test-repo-export-deploy-value'), false, 'the exported repo DEPLOY_KEY value must not be printed');
      for (const [file, keepLine, movedLine] of [
        [projectFile, 'OTHER_SETTING=keep-me', repoExport],
        [userFile, `PRIVATE_KEY=${FAKE_OPERATOR_KEY}`, userExport],
      ] as const) {
        const stripped = readFileSync(file, 'utf8');
        assert.equal(/^(?:export\s+)?DEPLOY_KEY\s*=/m.test(stripped), false, `${file} must have no active DEPLOY_KEY line`);
        assert.ok(stripped.includes(keepLine), `${file} must keep its other lines`);
        assert.equal(statSync(file).mode & 0o777, 0o600, `${file} must stay at mode 600`);
        const backup = `${file}.deploy-key.bak`;
        assert.ok(existsSync(backup), `${backup} must exist after the first run`);
        assert.equal(statSync(backup).mode & 0o777, 0o600, `${backup} must be mode 600`);
        assert.equal(readFileSync(backup, 'utf8'), `${movedLine}\n`, `${backup} must preserve the exact exported line`);
      }
      const repoBackup = `${projectFile}.deploy-key.bak`;
      const userBackup = `${userFile}.deploy-key.bak`;
      const repoBackupBefore = readFileSync(repoBackup, 'utf8');
      const userBackupBefore = readFileSync(userBackup, 'utf8');

      const second = await runFinishShell(env, root);
      assert.equal(second.status, 0, second.output);
      assert.ok(existsSync(repoBackup), 'the repo backup must never be deleted');
      assert.ok(existsSync(userBackup), 'the user backup must never be deleted');
      assert.equal(readFileSync(repoBackup, 'utf8'), repoBackupBefore, 'a second run must not change the repo backup');
      assert.equal(readFileSync(userBackup, 'utf8'), userBackupBefore, 'a second run must not change the user backup');
      assert.equal(statSync(repoBackup).mode & 0o777, 0o600, 'the repo backup must stay mode 600');
      assert.equal(statSync(userBackup).mode & 0o777, 0o600, 'the user backup must stay mode 600');
      assert.equal(rpc.sends.length, 0);
    } finally {
      await rpc.close();
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('refuses DEPLOY_KEY from the process environment and names the parent shell source', async () => {
    const testOperator = privateKeyToAccount(FAKE_OPERATOR_KEY).address;
    const root = createFinishFixture('finish-deploy-env-', testOperator);
    const home = tempHome('finish-deploy-env-home-');
    const rpc = await startFakeRpc({ operator: testOperator, operatorBalanceWei: OPERATOR_START_WEI });
    const marker = join(home, 'keeper-command-ran.txt');
    try {
      writeKeeperAliveStub(root);
      writeLiveKeeperStub(root, marker);
      writeDeployKeyAwarePreflightStub(root);
      writeSavedSecrets(
        home,
        `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL}\nKEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}\n`,
      );
      const result = await runFinishShell(
        cleanEnv(home, rpc.url, {
          LIVE: '1',
          DEPLOY_KEY: 'test-process-deploy-value',
          FINISH_TEST_KEEPER_MARKER: marker,
        }),
        root,
      );
      assert.equal(result.status, 1, result.output);
      assert.ok(
        result.output.includes(
          'finish: DEPLOY_KEY is still set in the process environment (source: the parent shell). The finisher did not touch ~/.bashrc or ~/.profile. Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again. Nothing was sent and nothing was written.',
        ),
        result.output,
      );
      assert.equal(result.output.includes('test-process-deploy-value'), false, 'the DEPLOY_KEY value must not be printed');
      assert.equal(existsSync(marker), false, 'the keeper must not start when process env sets DEPLOY_KEY');
      assert.equal(existsSync(join(home, 'config', 'aave-keeper', 'secrets.env.deploy-key.bak')), false);
    } finally {
      await rpc.close();
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('accepts --reset-keys in the shell wrapper and refuses any other argument', async () => {
    const home = tempHome('finish-reset-flag-');
    try {
      const accepted = await runFinishShell(cleanEnv(home, undefined, { DRY_RUN: '1' }), resolve('.'), ['--reset-keys']);
      assert.equal(accepted.status, 1, accepted.output);
      assert.match(accepted.output, /RPC_URL is not set/, '--reset-keys must be accepted and reach the finisher');
      const refused = await runFinishShell(cleanEnv(home, undefined, { DRY_RUN: '1' }), resolve('.'), ['--bogus']);
      assert.equal(refused.status, 2, refused.output);
      assert.match(refused.output, /unknown argument/, 'an unknown argument must be refused');
      const refusedTwo = await runFinishShell(cleanEnv(home, undefined, { DRY_RUN: '1' }), resolve('.'), ['--reset-keys', '--bogus']);
      assert.equal(refusedTwo.status, 2, refusedTwo.output);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('writes one refusal audit row for an env refusal, an unknown argument and a returned fail (m307)', async () => {
    const home = tempHome('finish-audit-');
    const auditPath = join(home, 'audit.jsonl');
    const readRows = (): Array<Record<string, unknown>> =>
      existsSync(auditPath)
        ? readFileSync(auditPath, 'utf8')
            .trim()
            .split('\n')
            .filter((line) => line !== '')
            .map((line) => JSON.parse(line) as Record<string, unknown>)
        : [];
    try {
      const envRefused = await runFinishShell(cleanEnv(home, undefined, { DRY_RUN: '1' }));
      assert.equal(envRefused.status, 1, envRefused.output);
      let rows = readRows();
      assert.equal(rows.length, 1, 'an env refusal must write one refusal audit row');
      assert.equal(rows[0]?.event, 'refusal');
      assert.equal(rows[0]?.script, 'finish-mainnet');
      assert.match(String(rows[0]?.error ?? ''), /RPC_URL is not set/);
      assert.equal(verifyAuditChain(auditPath).ok, true, 'the env refusal row must join the hash chain');

      const argRefused = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/finish-mainnet.ts', '--bogus'], {
        cwd: resolve('.'),
        env: cleanEnv(home, undefined, { DRY_RUN: '1' }),
        encoding: 'utf8',
      });
      assert.equal(argRefused.status, 2, `${argRefused.stdout}\n${argRefused.stderr}`);
      rows = readRows();
      assert.equal(rows.length, 2, 'the unknown argument must write one refusal audit row');
      assert.equal(rows[1]?.event, 'refusal');
      assert.equal(rows[1]?.script, 'finish-mainnet');
      assert.match(String(rows[1]?.error ?? ''), /unknown argument/);
      assert.equal(verifyAuditChain(auditPath).ok, true, 'the argument refusal row must join the hash chain');

      const rpc = await startFakeRpc({ chainId: 8453 });
      try {
        const chainRefused = await runFinishShell(cleanEnv(home, rpc.url, { DRY_RUN: '1' }));
        assert.equal(chainRefused.status, 1, chainRefused.output);
        rows = readRows();
        assert.equal(rows.length, 3, 'a returned fail must write one refusal audit row');
        assert.equal(rows[2]?.event, 'refusal');
        assert.equal(rows[2]?.script, 'finish-mainnet');
        assert.match(String(rows[2]?.error ?? ''), /RPC chain id is 8453, expected 1/);
        assert.equal(verifyAuditChain(auditPath).ok, true, 'the returned refusal row must join the hash chain');
      } finally {
        await rpc.close();
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('finish-mainnet rules', () => {
  it('reads saved finish secrets and leaves missing values undefined', () => {
    const full = readSavedFinishSecrets(
      `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL}\nKEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}\n`,
    );
    assert.equal(full.operatorKeyRaw, FAKE_OPERATOR_KEY);
    assert.equal(full.token, FAKE_TOKEN);
    assert.equal(full.url, FINISH_WEBHOOK_URL);
    const partial = readSavedFinishSecrets('KEEPER_WEBHOOK_TOKEN=only-token\n');
    assert.equal(partial.operatorKeyRaw, undefined);
    assert.equal(partial.token, 'only-token');
    assert.equal(partial.url, undefined);
  });

  it('names the process environment as the DEPLOY_KEY source and ignores empty values', () => {
    assert.equal(deployKeyProcessRefusal({}), undefined);
    assert.equal(deployKeyProcessRefusal({ DEPLOY_KEY: '   ' }), undefined);
    const refusal = deployKeyProcessRefusal({ DEPLOY_KEY: 'fake-deploy-value' });
    assert.ok(refusal !== undefined);
    assert.ok(refusal.includes('DEPLOY_KEY is still set in the process environment (source: the parent shell).'));
    assert.ok(refusal.includes('The finisher did not touch ~/.bashrc or ~/.profile.'));
    assert.equal(refusal.includes('fake-deploy-value'), false, 'the DEPLOY_KEY value must not be printed');
  });

  it('extracts active DEPLOY_KEY lines and preserves comments and other settings', () => {
    const result = extractDeployKeyLines(
      '# comment DEPLOY_KEY=no\nA=1\nDEPLOY_KEY=fake-one\nexport DEPLOY_KEY=fake-two\nexport  DEPLOY_KEY = fake-three\nexportDEPLOY_KEY=keep\nEXPORTED_DEPLOY_KEY=keep-too\nB=2\n',
    );
    assert.equal(result.text, '# comment DEPLOY_KEY=no\nA=1\nexportDEPLOY_KEY=keep\nEXPORTED_DEPLOY_KEY=keep-too\nB=2\n');
    assert.deepEqual(result.moved, [
      'DEPLOY_KEY=fake-one',
      'export DEPLOY_KEY=fake-two',
      'export  DEPLOY_KEY = fake-three',
    ]);
    assert.deepEqual(extractDeployKeyLines('A=1\n'), { text: 'A=1\n', moved: [] });
  });

  it('treats RESET_KEYS=1 and true as reset and other values as false', () => {
    assert.equal(finishResetKeys({ RESET_KEYS: '1' }), true);
    assert.equal(finishResetKeys({ RESET_KEYS: 'true' }), true);
    assert.equal(finishResetKeys({ RESET_KEYS: '0' }), false);
    assert.equal(finishResetKeys({}), false);
  });

  it('pins the chain, contract and role addresses', () => {
    assert.equal(FINISH_CHAIN_ID, 1);
    assert.equal(FINISH_CONTRACT, '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa');
    assert.equal(FINISH_OWNER, '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a');
    assert.equal(FINISH_OPERATOR, '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f');
    assert.equal(FINISH_TARGET_WEI, 5_000_000_000_000_000n);
    assert.equal(FINISH_MAX_SEND_WEI, 5_000_000_000_000_000n);
    assert.equal(FINISH_TRANSFER_GAS, 21_000n);
    assert.equal(FINISH_WEBHOOK_URL, 'https://honeycomb-relay.chronos707.workers.dev/keeper');
  });

  it('pins the finish target to the shared MIN_SIGNER_ETH default and the signer floor', () => {
    assert.equal(MIN_SIGNER_ETH_DEFAULT, '0.005');
    assert.equal(parseEther(MIN_SIGNER_ETH_DEFAULT), FINISH_TARGET_WEI);
    assert.equal(signerFloorWei(undefined), FINISH_TARGET_WEI);
    assert.equal(FINISH_MAX_SEND_WEI, FINISH_TARGET_WEI);
    const configSource = readFileSync('src/config.ts', 'utf8');
    assert.match(configSource, /import \{ MIN_SIGNER_ETH_DEFAULT \} from '\.\/finish-plan\.mjs'/, 'src/config.ts must import the shared default');
    assert.match(configSource, /parseEther\(str\('MIN_SIGNER_ETH', MIN_SIGNER_ETH_DEFAULT\)\)/, 'src/config.ts must use the shared default');
    const commandSource = readFileSync('src/phone-command.ts', 'utf8');
    assert.match(commandSource, /import \{[^\n]*MIN_SIGNER_ETH_DEFAULT[^\n]*\} from '\.\/finish-plan\.mjs'/, 'src/phone-command.ts must import the shared default');
    assert.match(commandSource, /MIN_SIGNER_ETH_DEFAULT : raw\.trim\(\)/, 'signerFloorWei must use the shared default');
  });

  it('refuses a wrong chain, missing code, wrong owner or wrong operator', () => {
    const good = { chainId: 1, codeBytes: 7_678, owner: FINISH_OWNER, operator: FINISH_OPERATOR };
    assert.equal(identityRefusal(good), undefined);
    assert.match(identityRefusal({ ...good, chainId: 8453 }) ?? '', /RPC chain id is 8453, expected 1 \(Ethereum mainnet\)\. Nothing was done\./);
    assert.match(identityRefusal({ ...good, codeBytes: 0 }) ?? '', /no contract code at 0xeD36/);
    assert.match(identityRefusal({ ...good, owner: OTHER_ADDRESS }) ?? '', /contract owner is 0x1111.*expected 0xbdf5/);
    assert.match(identityRefusal({ ...good, operator: OTHER_ADDRESS }) ?? '', /contract operator is 0x1111.*expected 0x7e0E/);
  });

  it('refuses a missing, list or non-https RPC_URL without echoing the value', () => {
    assert.match(finishEnvRefusal({}) ?? '', /RPC_URL is not set/);
    assert.match(finishEnvRefusal({ RPC_URL: '   ' }) ?? '', /RPC_URL is not set/);
    assert.match(finishEnvRefusal({ RPC_URL: 'https://a.example,https://b.example' }) ?? '', /must be one URL/);
    assert.match(finishEnvRefusal({ RPC_URL: 'http://a.example/key' }) ?? '', /must be an https URL/);
    assert.equal(finishEnvRefusal({ RPC_URL: 'https://ethereum-rpc.publicnode.com' }), undefined);
    assert.equal(finishEnvRefusal({ RPC_URL: 'http://127.0.0.1:8545' }), undefined);
  });

  it('defaults to dry run, keeps DRY_RUN=1 on top of LIVE=1, and goes live only with LIVE=1', () => {
    assert.deepEqual(finishMode({}), { dryRun: true, live: false });
    assert.deepEqual(finishMode({ DRY_RUN: '1' }), { dryRun: true, live: false });
    assert.deepEqual(finishMode({ LIVE: '1' }), { dryRun: false, live: true });
    assert.deepEqual(finishMode({ LIVE: '1', DRY_RUN: '1' }), { dryRun: true, live: false });
  });

  it('requires only the actual send plus transfer gas and zero from the owner when the operator already holds the target', () => {
    const gasWei = 21_000n * GAS_PRICE_WEI;
    const sendWei = FINISH_TARGET_WEI - OPERATOR_BELOW_WEI;
    const required = sendWei + gasWei;
    const exact = planFunding({
      ownerBalanceWei: required,
      operatorBalanceWei: OPERATOR_BELOW_WEI,
      gasPriceWei: GAS_PRICE_WEI,
    });
    assert.equal(exact.requiredOwnerWei, required, 'the owner must hold only the send plus transfer gas');
    assert.equal(exact.gasWei, gasWei);
    assert.equal(exact.shortfallWei, 0n);
    assert.equal(exact.ownerSufficient, true);
    assert.equal(exact.sendWei, sendWei);
    assert.ok(exact.sendWei <= FINISH_MAX_SEND_WEI, 'the send must never exceed 5000000000000000 wei');

    const oneWeiShort = planFunding({
      ownerBalanceWei: required - 1n,
      operatorBalanceWei: OPERATOR_BELOW_WEI,
      gasPriceWei: GAS_PRICE_WEI,
    });
    assert.equal(oneWeiShort.shortfallWei, 1n);
    assert.equal(oneWeiShort.ownerSufficient, false);

    const unfunded = planFunding({
      ownerBalanceWei: FINISH_TARGET_WEI + gasWei,
      operatorBalanceWei: 0n,
      gasPriceWei: GAS_PRICE_WEI,
    });
    assert.equal(unfunded.sendWei, FINISH_MAX_SEND_WEI, 'an unfunded operator is sent at most 0.005 ETH');
    assert.equal(unfunded.requiredOwnerWei, FINISH_TARGET_WEI + gasWei);

    const alreadyFunded = planFunding({
      ownerBalanceWei: 0n,
      operatorBalanceWei: FINISH_TARGET_WEI,
      gasPriceWei: GAS_PRICE_WEI,
    });
    assert.equal(alreadyFunded.sendWei, 0n);
    assert.equal(alreadyFunded.gasWei, 0n);
    assert.equal(alreadyFunded.requiredOwnerWei, 0n, 'a funded operator must require zero from the owner, even with zero owner balance');
    assert.equal(alreadyFunded.shortfallWei, 0n);
    assert.equal(alreadyFunded.ownerSufficient, true);
    assert.equal(alreadyFunded.operatorAlreadyFunded, true);

    const current = planFunding({
      ownerBalanceWei: CURRENT_OWNER_WEI,
      operatorBalanceWei: OPERATOR_START_WEI,
      gasPriceWei: 348_931_590n,
    });
    assert.equal(current.sendWei, 0n);
    assert.equal(current.gasWei, 0n);
    assert.equal(current.requiredOwnerWei, 0n);
    assert.equal(current.shortfallWei, 0n);
    assert.equal(current.ownerSufficient, true, 'the current owner balance must not stop the finish command');
    assert.equal(current.operatorAlreadyFunded, true);

    assert.throws(
      () =>
        planFunding({
          ownerBalanceWei: OWNER_ENOUGH_WEI,
          operatorBalanceWei: 0n,
          gasPriceWei: GAS_PRICE_WEI,
          maxSendWei: FINISH_MAX_SEND_WEI + 1n,
        }),
      /cannot be above 0\.005 ETH/,
    );
  });

  it('writes the operator key and webhook pair once and removes the old keeper keystore names', () => {
    const operatorKey = `0x${'bb'.repeat(32)}`;
    const token = 'relay-token-xyz-12345';
    const start = [
      '# comment stays',
      'KEYSTORE_FILE=/old.json',
      'KEYSTORE_PASSWORD=old-password',
      'PRIVATE_KEY=0xold',
      'OTHER=1',
      '',
    ].join('\n');
    const afterOperator = updateSecretText(
      start,
      ['PRIVATE_KEY', 'KEYSTORE_FILE', 'KEYSTORE_PASSWORD', 'KEYSTORE_PASSWORD_FILE'],
      { PRIVATE_KEY: operatorKey },
    );
    assert.equal(afterOperator.includes('KEYSTORE_FILE='), false);
    assert.equal(afterOperator.includes('KEYSTORE_PASSWORD='), false);
    assert.equal(afterOperator.includes('PRIVATE_KEY=0xold'), false);
    assert.equal(afterOperator.split(`PRIVATE_KEY=${operatorKey}`).length - 1, 1);
    assert.match(afterOperator, /# comment stays/);
    assert.match(afterOperator, /OTHER=1/);
    assert.ok(afterOperator.endsWith('\n'));

    const afterWebhook = updateSecretText(afterOperator, ['KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN'], {
      KEEPER_WEBHOOK_URL: FINISH_WEBHOOK_URL,
      KEEPER_WEBHOOK_TOKEN: token,
    });
    assert.match(afterWebhook, new RegExp(`KEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.match(afterWebhook, new RegExp(`KEEPER_WEBHOOK_TOKEN=${token}`));
    assert.equal(afterWebhook.includes(`PRIVATE_KEY=${operatorKey}`), true);
    assert.match(afterWebhook, /OTHER=1/);
    assert.throws(() => updateSecretText('', [], { KEEPER_WEBHOOK_TOKEN: 'one\ntwo' }), /must be one non-empty line/);
    assert.throws(() => updateSecretText('', [], { KEEPER_WEBHOOK_TOKEN: '' }), /must be one non-empty line/);
  });

  it('redacts every known secret before a line is logged', () => {
    const key = `0x${'bb'.repeat(32)}`;
    const token = 'relay-token-xyz-12345';
    const text = `signer ${key} token ${token} normal`;
    const clean = redactSecrets(text, [key, token, '']);
    assert.equal(clean, 'signer [redacted] token [redacted] normal');
    assert.equal(redactSecrets('nothing here', []), 'nothing here');
  });
});

const FAKE_OWNER_KEY = `0x${'aa'.repeat(32)}` as const;
const FAKE_OPERATOR_KEY = `0x${'bb'.repeat(32)}` as const;
const FAKE_OTHER_KEY = `0x${'cc'.repeat(32)}` as const;
const FAKE_TOKEN = 'relay-token-xyz-12345';
const FAKE_WRONG_OPERATOR = '0x2222222222222222222222222222222222222222';
const FAKE_OWNER_RAW = 'owner-raw-secret';
const FAKE_OPERATOR_RAW = 'operator-raw-secret';

interface HarnessOptions {
  dryRun?: boolean;
  preflightOutput?: string;
  preflightStatus?: number;
  aliveOutput?: string;
  aliveStatus?: number;
  dryStartOutput?: string;
  dryStartStatus?: number;
  dryStopStatus?: number;
  ownerBalanceWei?: bigint;
  operatorBalanceWei?: bigint;
  operatorKeyRaw?: string;
  token?: string;
  ownerKeyRaw?: string;
  fundingPending?: { pending: boolean; detail?: string };
  savedSecretsText?: string;
  webhookUrlRaw?: string;
  envExtra?: Record<string, string>;
}

function makeHarness(options: HarnessOptions = {}) {
  const logs: string[] = [];
  const prompts: string[] = [];
  const order: string[] = [];
  const sendInputs: { ownerKey: Hex; to: string; valueWei: bigint; gasLimit: bigint; gasPriceWei: bigint }[] = [];
  const operatorStart = options.operatorBalanceWei ?? OPERATOR_START_WEI;
  let secretText = [
    'KEYSTORE_FILE=/old.json',
    'KEYSTORE_PASSWORD=old-password',
    'KEEPER_WEBHOOK_URL=https://old.example/keeper',
    'KEEPER_WEBHOOK_TOKEN=old-token',
    'OTHER=1',
    '',
  ].join('\n');
  let sentWei = 0n;
  const deps: FinishDeps = {
    env: options.dryRun
      ? { RPC_URL: 'https://example.invalid', DRY_RUN: '1', ...options.envExtra }
      : { RPC_URL: 'https://example.invalid', LIVE: '1', ...options.envExtra },
    userSecretsFile: '/tmp/test-secrets.env',
    readSavedSecrets: () => options.savedSecretsText ?? '',
    ownerKeystoreFile: '/tmp/test-owner-keystore.json',
    readSecret: async (label) => {
      prompts.push(label);
      if (label.startsWith('Operator private key')) return options.operatorKeyRaw ?? 'operator-raw';
      if (label.startsWith('Relay keeper token')) return options.token ?? FAKE_TOKEN;
      if (label.startsWith('Relay keeper webhook URL')) return options.webhookUrlRaw ?? 'https://prompted.example/keeper';
      if (label.startsWith('Owner private key')) return options.ownerKeyRaw ?? 'owner-raw';
      throw new Error(`unexpected prompt: ${label}`);
    },
    readOwnerKeystore: () => ({ file: '/tmp/test-owner-keystore.json' }),
    decryptOwnerKeystore: () => {
      throw new Error('owner keystore decrypt must not run in this test');
    },
    parsePrivateKey: (raw) => {
      if (raw === 'owner-raw' || raw === FAKE_OWNER_KEY) return FAKE_OWNER_KEY;
      if (raw === 'operator-raw' || raw === FAKE_OPERATOR_KEY) return FAKE_OPERATOR_KEY;
      if (raw === 'other-raw' || raw === FAKE_OTHER_KEY) return FAKE_OTHER_KEY;
      return undefined;
    },
    addressOf: (key) => {
      if (key === FAKE_OWNER_KEY) return FINISH_OWNER;
      if (key === FAKE_OPERATOR_KEY) return FINISH_OPERATOR;
      if (key === FAKE_OTHER_KEY) return FAKE_WRONG_OPERATOR;
      return OTHER_ADDRESS;
    },
    readChainIdentity: async () => ({
      chainId: 1,
      codeBytes: 7_678,
      owner: FINISH_OWNER,
      operator: FINISH_OPERATOR,
    }),
    readBalances: async () => ({
      ownerBalanceWei: options.ownerBalanceWei ?? OWNER_ENOUGH_WEI,
      operatorBalanceWei: operatorStart,
      gasPriceWei: GAS_PRICE_WEI,
    }),
    readFundingPending: async () => options.fundingPending ?? { pending: false },
    sendFunding: async (input) => {
      order.push('send');
      sendInputs.push(input);
      sentWei = input.valueWei;
      return { hash: `0x${'ab'.repeat(32)}`, status: 'success' };
    },
    readOperatorBalance: async () => operatorStart + sentWei,
    writeSecretUpdate: (update) => {
      order.push('write');
      secretText = update(secretText);
      return { file: '/tmp/test-secrets.env', mode: 0o600 };
    },
    cleanDeployKeyFiles: () => ({ notes: [] }),
    loadSecretsIntoEnv: () => {
      order.push('load');
    },
    runPreflight: () => {
      order.push('preflight');
      return {
        status: options.preflightStatus ?? 0,
        output:
          options.preflightOutput ??
          `PASS  signer key ${FAKE_OPERATOR_KEY}\nPASS  chain 1 (ethereum mainnet)\nREADINESS: PASS 40/40 (policy a9214d25a13e)`,
      };
    },
    runKeeperLive: () => {
      order.push('keeper-live');
      return { status: 0, output: 'keeper started in LIVE mode (DRY_RUN=false) (pid 1234).' };
    },
    runKeeperDry: () => {
      order.push('keeper-dry');
      return {
        status: options.dryStartStatus ?? 0,
        output: options.dryStartOutput ?? 'keeper started in DRY RUN (DRY_RUN=true) (pid 4321).',
      };
    },
    runKeeperAlive: () => {
      order.push('keeper-alive');
      return {
        status: options.aliveStatus ?? 0,
        output:
          options.aliveOutput ??
          'keeper process    : UP — pid 1234\nheartbeat age     : 1234 ms (1.2 s)\nresult            : ALIVE — keeper process pid 1234 is up and the heartbeat is fresh (age 1234 ms at or below threshold 120000 ms)',
      };
    },
    runKeeperStop: () => {
      order.push('keeper-stop');
      return { status: options.dryStopStatus ?? 0, output: 'keeper stopped (pid 4321).' };
    },
    runKeeperStatus: () => {
      order.push('status');
      return {
        status: 0,
        output:
          'keeper process    : UP — pid 1234\nlive mode         : READY — readiness PASS 40/40 and the operator is funded (keeper live checks again before it starts)',
      };
    },
    readKeeperLog: () => {
      order.push('log');
      return '{"msg":"keeper starting","mode":"LIVE"}\n';
    },
    log: (line) => {
      logs.push(line);
    },
  };
  return { deps, logs, prompts, order, sendInputs, secretText: () => secretText };
}

describe('finish-mainnet live flow', () => {
  it('sends at most 0.005 ETH, writes the operator key and webhook pair, runs readiness, then starts and verifies live', async () => {
    const harness = makeHarness({ operatorBalanceWei: OPERATOR_BELOW_WEI });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.deepEqual(harness.order, ['send', 'write', 'write', 'load', 'preflight', 'keeper-live', 'status', 'log', 'keeper-alive']);

    const expectedSendWei = FINISH_TARGET_WEI - OPERATOR_BELOW_WEI;
    assert.equal(harness.sendInputs.length, 1, 'live mode must send exactly one funding transaction');
    const send = harness.sendInputs[0];
    assert.ok(send !== undefined);
    assert.equal(send.ownerKey, FAKE_OWNER_KEY);
    assert.equal(send.to, FINISH_OPERATOR);
    assert.equal(send.valueWei, expectedSendWei);
    assert.ok(send.valueWei <= FINISH_MAX_SEND_WEI, 'the send must be at most 0.005 ETH');
    assert.equal(send.gasLimit, FINISH_TRANSFER_GAS);
    assert.equal(send.gasPriceWei, GAS_PRICE_WEI);

    const text = harness.secretText();
    assert.match(text, new RegExp(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`));
    assert.equal(text.includes('KEYSTORE_FILE=/old.json'), false);
    assert.equal(text.includes('KEYSTORE_PASSWORD=old-password'), false);
    assert.equal(text.includes('KEEPER_WEBHOOK_TOKEN=old-token'), false);
    assert.equal(text.includes('KEEPER_WEBHOOK_URL=https://old.example/keeper'), false);
    assert.match(text, new RegExp(`KEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.match(text, new RegExp(`KEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}`));
    assert.match(text, /OTHER=1/);
    assert.equal(text.split(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`).length - 1, 1, 'the operator key must appear once');

    const output = harness.logs.join('\n');
    assert.match(output, new RegExp(`step 2 — sent ${expectedSendWei} wei from owner to operator`));
    assert.match(output, /step 1 — wrote PRIVATE_KEY for 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f/);
    assert.match(output, /step 3 — wrote KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN/);
    assert.match(output, /finish: readiness gate — OK: READINESS: PASS 40\/40 \(policy a9214d25a13e\)/);
    assert.match(output, /finish: keeper start plan — start the keeper in LIVE mode \(DRY_RUN=false\)/);
    assert.match(output, /finish: keeper liveness — ALIVE: pid 1234, heartbeat age 1234 ms, mode LIVE\./);
    assert.match(
      output,
      /finish: report — LIVE complete: readiness READINESS: PASS 40\/40 \(policy a9214d25a13e\), keeper UP \(pid 1234\), liveness ALIVE \(heartbeat age 1234 ms\), log shows mode LIVE; all four steps are complete\./,
    );
    assert.ok(output.includes('PASS  signer key [redacted]'), 'preflight output must be redacted before printing');
    assert.ok(output.includes('PASS  chain 1 (ethereum mainnet)'), 'every preflight row must be printed');
    assert.ok(output.includes('READINESS: PASS 40/40'), 'the readiness line must be printed');
    for (const secret of [FAKE_OPERATOR_KEY, FAKE_OWNER_KEY, FAKE_TOKEN, FAKE_OWNER_RAW, FAKE_OPERATOR_RAW]) {
      assert.equal(output.includes(secret), false, `a secret leaked to the log: ${secret}`);
    }
  });

  it('refuses a live rerun while a prior funding transaction is pending', async () => {
    const harness = makeHarness({ operatorBalanceWei: OPERATOR_BELOW_WEI, fundingPending: { pending: true, detail: '1 pending transaction(s)' } });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 1);
    assert.equal(harness.sendInputs.length, 0, 'no second funding transaction is sent');
    assert.deepEqual(harness.order, [], 'no secret is written and no keeper is started');
    assert.equal(harness.prompts.length, 0, 'no key or token prompt runs');
    const output = harness.logs.join('\n');
    assert.match(
      output,
      /a prior funding transaction from 0xbdf5.* is still pending \(1 pending transaction\(s\)\); wait for it to confirm before running again\. Nothing was sent and nothing was written\./,
    );
  });

  it('refuses a wrong operator key before any send or write', async () => {
    const harness = makeHarness({ operatorKeyRaw: 'other-raw' });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 1);
    assert.deepEqual(harness.order, []);
    assert.equal(harness.sendInputs.length, 0);
    assert.equal(harness.prompts.length, 1);
    const output = harness.logs.join('\n');
    assert.ok(output.includes(`that key controls ${FAKE_WRONG_OPERATOR}, not the operator ${FINISH_OPERATOR}`));
    assert.ok(output.includes('Nothing was sent and nothing was written.'));
    assert.equal(output.includes(FAKE_WRONG_OPERATOR) || output.includes(FAKE_OTHER_KEY), true);
  });

  it('refuses a wrong owner key before any send or write', async () => {
    const harness = makeHarness({ operatorBalanceWei: OPERATOR_BELOW_WEI, ownerKeyRaw: 'other-raw' });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 1);
    assert.deepEqual(harness.order, []);
    assert.equal(harness.sendInputs.length, 0);
    const output = harness.logs.join('\n');
    assert.ok(output.includes(`that key controls ${FAKE_WRONG_OPERATOR}, not the owner ${FINISH_OWNER}`));
    assert.equal(output.includes(FAKE_OTHER_KEY), false);
  });

  it('sends nothing when the operator already holds 0.005 ETH, owner needs zero, then still writes the env and starts live', async () => {
    const harness = makeHarness({ operatorBalanceWei: OPERATOR_START_WEI, ownerBalanceWei: CURRENT_OWNER_WEI });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.sendInputs.length, 0, 'a funded operator must not receive another transaction');
    assert.deepEqual(harness.order, ['write', 'write', 'load', 'preflight', 'keeper-live', 'status', 'log', 'keeper-alive']);
    assert.equal(harness.prompts.length, 2, 'no owner key is asked for when nothing is sent');
    const output = harness.logs.join('\n');
    assert.match(output, /owner needs 0 wei = 0 wei send \+ 0 wei gas \(operator already holds 6881669985099840 wei, at or above the 5000000000000000 wei target; nothing will be sent\)/);
    assert.match(output, /operator already holds 6881669985099840 wei .*nothing was sent/);
    assert.match(output, /step 2 — funding: send 0 wei from owner .* \(target 0\.005 ETH; at most 0\.005 ETH\)/);
    assert.match(harness.secretText(), new RegExp(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}`));
  });

  it('uses saved operator key, relay token and webhook URL without prompting and names each saved value', async () => {
    const savedUrl = 'https://saved.example/keeper';
    const saved = `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_URL=${savedUrl}\nKEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 0, 'valid saved values must skip all hidden prompts');
    assert.deepEqual(harness.order, ['write', 'write', 'load', 'preflight', 'keeper-live', 'status', 'log', 'keeper-alive']);
    const output = harness.logs.join('\n');
    assert.ok(output.includes('finish: using saved operator key for 0x7e0E...350f'), output);
    assert.ok(output.includes('finish: using saved relay token'), output);
    assert.ok(output.includes('finish: using saved relay webhook URL'), output);
    assert.equal(output.includes(FAKE_OPERATOR_KEY), false, 'the saved operator key must not be printed');
    assert.equal(output.includes(FAKE_TOKEN), false, 'the saved relay token must not be printed');
    assert.equal(output.includes(savedUrl), false, 'the saved webhook URL must not be printed');
    assert.match(harness.secretText(), new RegExp(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_URL=${savedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  });

  it('prompts only for a missing operator key and reuses the saved relay token and webhook URL', async () => {
    const savedToken = 'saved-relay-token-111';
    const savedUrl = 'https://saved.example/keeper';
    const saved = `KEEPER_WEBHOOK_URL=${savedUrl}\nKEEPER_WEBHOOK_TOKEN=${savedToken}\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 1, 'only the missing operator key may be prompted');
    assert.match(harness.prompts[0] ?? '', /Operator private key/);
    const output = harness.logs.join('\n');
    assert.ok(output.includes('finish: using saved relay token'), output);
    assert.ok(output.includes('finish: using saved relay webhook URL'), output);
    assert.ok(output.includes('finish: saved operator key is missing; replacing it with a prompt.'), output);
    assert.equal(output.includes('prompting for the operator key.'), false, 'the saved-key line must not repeat prompt text');
    assert.equal(output.includes('finish: using saved operator key'), false);
    assert.match(harness.secretText(), new RegExp(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_TOKEN=${savedToken}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_URL=${savedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.equal(output.includes(savedToken), false, 'the saved relay token must not be printed');
    assert.equal(output.includes(savedUrl), false, 'the saved webhook URL must not be printed');
  });

  it('prompts only for a missing relay token and reuses the saved operator key and webhook URL', async () => {
    const savedUrl = 'https://saved.example/keeper';
    const saved = `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_URL=${savedUrl}\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 1, 'only the missing relay token may be prompted');
    assert.match(harness.prompts[0] ?? '', /Relay keeper token/);
    const output = harness.logs.join('\n');
    assert.ok(output.includes('finish: using saved operator key for 0x7e0E...350f'), output);
    assert.ok(output.includes('finish: using saved relay webhook URL'), output);
    assert.ok(output.includes('finish: saved relay token is missing; replacing it with a prompt.'), output);
    assert.equal(output.includes('finish: using saved relay token'), false);
    assert.match(harness.secretText(), new RegExp(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_URL=${savedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.equal(output.includes(FAKE_OPERATOR_KEY), false, 'the saved operator key must not be printed');
  });

  it('refuses a wrong saved operator key as not valid and replaces it with a prompt only for the operator key', async () => {
    const saved = `PRIVATE_KEY=other-raw\nKEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL}\nKEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
      operatorKeyRaw: 'operator-raw',
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 1, 'the wrong saved key must not skip the operator prompt');
    assert.match(harness.prompts[0] ?? '', /Operator private key/);
    const output = harness.logs.join('\n');
    assert.ok(
      output.includes(
        `finish: saved operator key is not valid: it controls ${FAKE_WRONG_OPERATOR}, not the operator ${FINISH_OPERATOR}; replacing it with a prompt.`,
      ),
      output,
    );
    assert.equal(output.includes('prompting for the operator key.'), false, 'the saved-key line must not repeat prompt text');
    assert.equal(output.includes('finish: using saved operator key'), false);
    assert.equal(output.includes('other-raw'), false, 'the wrong saved key text must not be printed');
    assert.equal(output.includes(FAKE_OTHER_KEY), false, 'the wrong saved key must not be printed');
    assert.match(harness.secretText(), new RegExp(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`));
    assert.equal(harness.secretText().includes('PRIVATE_KEY=other-raw'), false);
  });

  it('reports a malformed saved operator key as not valid and replaces it with one prompt', async () => {
    const saved = `PRIVATE_KEY=not-a-private-key\nKEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL}\nKEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
      operatorKeyRaw: 'operator-raw',
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 1, 'only the operator key may be prompted');
    assert.match(harness.prompts[0] ?? '', /Operator private key/);
    const output = harness.logs.join('\n');
    assert.ok(
      output.includes('finish: saved operator key is not valid: it is not a private key; replacing it with a prompt.'),
      output,
    );
    assert.equal(output.includes('prompting for the operator key.'), false, 'the saved-key line must not repeat prompt text');
    assert.ok(output.includes('finish: using saved relay token'), output);
    assert.ok(output.includes('finish: using saved relay webhook URL'), output);
  });

  it('reports a saved webhook URL that is not a valid URL as not valid and replaces it with a prompt', async () => {
    const saved = `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_URL=not-a-url\nKEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}\n`;
    const promptedUrl = 'https://prompted.example/keeper';
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
      webhookUrlRaw: promptedUrl,
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 1, 'only the invalid saved webhook URL may be prompted');
    assert.match(harness.prompts[0] ?? '', /Relay keeper webhook URL/);
    const output = harness.logs.join('\n');
    assert.ok(
      output.includes('finish: saved relay webhook URL is not valid: it is not a valid http or https URL; replacing it with a prompt.'),
      output,
    );
    assert.ok(output.includes('finish: using saved operator key for 0x7e0E...350f'), output);
    assert.ok(output.includes('finish: using saved relay token'), output);
    assert.equal(output.includes('finish: using saved relay webhook URL'), false);
    assert.equal(output.includes('not-a-url'), false, 'the invalid saved URL must not be printed');
    assert.equal(output.includes(promptedUrl), false, 'the prompted URL must not be printed');
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_URL=${promptedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.equal(harness.secretText().includes('KEEPER_WEBHOOK_URL=not-a-url'), false);
  });

  it('reports a missing saved webhook URL and replaces it with the fixed relay webhook URL without a URL prompt', async () => {
    const savedToken = 'saved-relay-token-444';
    const saved = `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_TOKEN=${savedToken}\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 0, 'a missing saved webhook URL must not add a prompt');
    const output = harness.logs.join('\n');
    assert.ok(
      output.includes('finish: saved relay webhook URL is missing; replacing it with the fixed relay webhook URL.'),
      output,
    );
    assert.ok(output.includes('finish: using saved operator key for 0x7e0E...350f'), output);
    assert.ok(output.includes('finish: using saved relay token'), output);
    assert.equal(output.includes('finish: using saved relay webhook URL'), false);
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  });

  it('reports a saved relay token with whitespace as not valid and replaces it with a prompt', async () => {
    const savedUrl = 'https://saved.example/keeper';
    const saved = `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_URL=${savedUrl}\nKEEPER_WEBHOOK_TOKEN=bad token with space\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 1, 'only the invalid saved relay token may be prompted');
    assert.match(harness.prompts[0] ?? '', /Relay keeper token/);
    const output = harness.logs.join('\n');
    assert.ok(
      output.includes('finish: saved relay token is not valid: it contains whitespace; replacing it with a prompt.'),
      output,
    );
    assert.ok(output.includes('finish: using saved relay webhook URL'), output);
    assert.equal(output.includes('finish: using saved relay token'), false);
    assert.equal(output.includes('bad token with space'), false, 'the invalid saved token must not be printed');
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_URL=${savedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  });

  it('RESET_KEYS forces both prompts even when valid saved keys exist', async () => {
    const savedToken = 'saved-relay-token-222';
    const saved = `PRIVATE_KEY=${FAKE_OPERATOR_KEY}\nKEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL}\nKEEPER_WEBHOOK_TOKEN=${savedToken}\n`;
    const harness = makeHarness({
      operatorBalanceWei: OPERATOR_START_WEI,
      ownerBalanceWei: CURRENT_OWNER_WEI,
      savedSecretsText: saved,
      envExtra: { RESET_KEYS: '1' },
      operatorKeyRaw: 'operator-raw',
      token: FAKE_TOKEN,
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.equal(harness.prompts.length, 2, 'RESET_KEYS must force both the operator and relay prompts');
    assert.match(harness.prompts[0] ?? '', /Operator private key/);
    assert.match(harness.prompts[1] ?? '', /Relay keeper token/);
    const output = harness.logs.join('\n');
    assert.ok(output.includes('finish: RESET_KEYS is set; prompting for the operator key and relay token again.'), output);
    assert.equal(output.includes('finish: using saved operator key'), false);
    assert.equal(output.includes('finish: using saved relay token'), false);
    assert.match(harness.secretText(), new RegExp(`PRIVATE_KEY=${FAKE_OPERATOR_KEY}`));
    assert.match(harness.secretText(), new RegExp(`KEEPER_WEBHOOK_TOKEN=${FAKE_TOKEN}`));
    assert.equal(harness.secretText().includes(savedToken), false, 'the prompted token must replace the saved token');
  });

  it('refuses live below readiness PASS 40/40 and prints every failed row without starting the keeper', async () => {
    const preflightOutput = [
      'FAIL  keeper funded  0.1 ETH short',
      'WARN  keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing',
      'READINESS: FAIL 39/40 (policy a9214d25a13e)',
    ].join('\n');
    const harness = makeHarness({ operatorBalanceWei: OPERATOR_BELOW_WEI, preflightOutput });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 1);
    assert.deepEqual(harness.order, ['send', 'write', 'write', 'load', 'preflight']);
    assert.equal(harness.order.includes('keeper-live'), false, 'a failed readiness must not start the keeper');
    const output = harness.logs.join('\n');
    assert.ok(output.includes('FAIL  keeper funded  0.1 ETH short'), 'the failed row must be printed');
    assert.ok(output.includes('WARN  keeper webhook'), 'the warning row must be printed');
    assert.match(output, /readiness check refused: readiness is FAIL 39\/40 \(policy a9214d25a13e\) \(failed: keeper funded\)\. The keeper was not started\./);
    for (const secret of [FAKE_OPERATOR_KEY, FAKE_OWNER_KEY, FAKE_TOKEN]) {
      assert.equal(output.includes(secret), false, `a secret leaked to the log: ${secret}`);
    }
  });

  it('runs the dry finish path in order: readiness gate, keeper start plan, liveness ALIVE with heartbeat age, stop and finish report', async () => {
    const harness = makeHarness({
      dryRun: true,
      preflightOutput: 'PASS  chain 1 (ethereum mainnet)\nREADINESS: PASS 40/40 (policy a9214d25a13e)',
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 0, harness.logs.join('\n'));
    assert.deepEqual(harness.order, ['preflight', 'keeper-dry', 'keeper-alive', 'keeper-stop']);
    assert.equal(harness.prompts.length, 0, 'dry run must ask for no key or token');
    assert.equal(harness.sendInputs.length, 0, 'dry run must send no transaction');
    const output = harness.logs.join('\n');
    assert.match(output, /finish: readiness gate — OK: READINESS: PASS 40\/40 \(policy a9214d25a13e\)/);
    assert.match(output, /finish: keeper start plan — start the keeper in DRY RUN \(DRY_RUN=true\)/);
    assert.match(output, /finish: keeper start — OK: DRY RUN \(DRY_RUN=true\), pid 4321\./);
    assert.match(output, /result\s+: ALIVE — keeper process pid 1234 is up and the heartbeat is fresh/);
    assert.match(output, /finish: keeper liveness — ALIVE: pid 4321, heartbeat age 1234 ms, mode DRY RUN\./);
    assert.match(output, /finish: dry keeper stop — OK: dry keeper stopped and lock released\./);
    assert.match(
      output,
      /finish: report — DRY RUN complete: readiness READINESS: PASS 40\/40 \(policy a9214d25a13e\), keeper started in DRY RUN \(pid 4321\), liveness ALIVE \(heartbeat age 1234 ms\), dry keeper stopped; no key was read, no secret file was written, no transaction was sent\./,
    );
    assert.equal(harness.secretText().includes('PRIVATE_KEY='), false, 'dry run must not write a secret');
    assert.equal(output.includes('finish: report — LIVE complete'), false);
  });

  it('stops the dry run at the strict readiness gate on a FAIL row before starting the keeper or running liveness', async () => {
    const exactLine = 'READINESS: PASS 40/40 (policy a9214d25a13e)';
    const cases: { name: string; output: string; reason: RegExp }[] = [
      {
        name: 'FAIL 35/40',
        output: 'FAIL  keeper funded  0.1 ETH short\nREADINESS: FAIL 35/40 (policy a9214d25a13e)',
        reason: /finish: readiness check refused: readiness is FAIL 35\/40 \(policy a9214d25a13e\) \(failed: keeper funded\)\. The keeper was not started\./,
      },
      {
        name: 'FAIL row beside PASS',
        output: `FAIL  keeper funded  0.1 ETH short\n${exactLine}`,
        reason: /finish: readiness check refused: readiness claims PASS but 1 FAIL row\(s\) appear in the output \(failed: keeper funded\): PASS 40\/40 \(policy a9214d25a13e\)\. The keeper was not started\./,
      },
    ];
    for (const entry of cases) {
      const harness = makeHarness({ dryRun: true, preflightOutput: entry.output });
      const code = await runFinishMainnet(harness.deps);
      assert.equal(code, 1, `${entry.name} must exit 1`);
      assert.deepEqual(harness.order, ['preflight'], `${entry.name} must not start the dry keeper or run liveness`);
      const output = harness.logs.join('\n');
      assert.match(output, entry.reason, `${entry.name} must print the loud refusal line`);
      assert.equal(output.includes('finish: keeper start plan'), false, `${entry.name} must not print a keeper start plan`);
      assert.equal(output.includes('keeper started in DRY RUN'), false, `${entry.name} must not print a keeper start`);
      assert.equal(output.includes('finish: keeper liveness'), false, `${entry.name} must not run liveness`);
      assert.equal(output.includes('finish: report'), false, `${entry.name} must not print a finish report`);
      assert.equal(harness.prompts.length, 0, `${entry.name} must ask for no key`);
    }
  });

  it('stops the dry run loudly when the dry keeper start fails and does not run liveness', async () => {
    const harness = makeHarness({
      dryRun: true,
      preflightOutput: 'PASS  chain 1 (ethereum mainnet)\nREADINESS: PASS 40/40 (policy a9214d25a13e)',
      dryStartStatus: 1,
      dryStartOutput: 'keeper: start refused: keeper is already running (pid 9). Nothing was started.',
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 1);
    assert.deepEqual(harness.order, ['preflight', 'keeper-dry']);
    const output = harness.logs.join('\n');
    assert.match(
      output,
      /finish: keeper start failed: keeper: start refused: keeper is already running \(pid 9\)\. Nothing was started\. The keeper liveness check was not run\./,
    );
    assert.equal(output.includes('finish: keeper liveness'), false);
    assert.equal(output.includes('finish: report'), false);
  });

  it('stops the dry run loudly when keeper:alive fails, stops the dry keeper and prints no finish report', async () => {
    const harness = makeHarness({
      dryRun: true,
      preflightOutput: 'PASS  chain 1 (ethereum mainnet)\nREADINESS: PASS 40/40 (policy a9214d25a13e)',
      aliveStatus: 1,
      aliveOutput:
        'keeper process    : FAILED — state/keeper.lock cannot be read: file is missing\nFAILED: keeper process state is UNKNOWN — state/keeper.lock cannot be read: file is missing\nresult            : FAILED — the keeper is not confirmed alive and beating',
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 1);
    assert.deepEqual(harness.order, ['preflight', 'keeper-dry', 'keeper-alive', 'keeper-stop']);
    const output = harness.logs.join('\n');
    assert.match(
      output,
      /finish: keeper liveness check failed: FAILED: keeper process state is UNKNOWN — state\/keeper\.lock cannot be read: file is missing\. The dry keeper was stopped and its lock released\./,
    );
    assert.equal(output.includes('finish: keeper liveness — ALIVE'), false);
    assert.equal(output.includes('finish: report'), false);
  });

  it('stops the live path loudly when keeper:alive fails after the live keeper starts', async () => {
    const harness = makeHarness({
      aliveStatus: 1,
      aliveOutput:
        'keeper process    : UP — pid 1234\nheartbeat age     : 180000 ms (180.0 s)\nFAILED: heartbeat is stale — age 180000 ms is above threshold 120000 ms\nresult            : FAILED — the keeper is not confirmed alive and beating',
    });
    const code = await runFinishMainnet(harness.deps);
    assert.equal(code, 1);
    assert.deepEqual(harness.order, ['write', 'write', 'load', 'preflight', 'keeper-live', 'status', 'log', 'keeper-alive']);
    const output = harness.logs.join('\n');
    assert.match(output, /finish: keeper liveness check failed: FAILED: heartbeat is stale — age 180000 ms is above threshold 120000 ms\./);
    assert.equal(output.includes('finish: keeper liveness — ALIVE'), false);
    assert.equal(output.includes('finish: report'), false);
  });
});
