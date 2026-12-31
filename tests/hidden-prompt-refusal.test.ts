// PURPOSE: Test file that checks hidden prompt refusal.test for aave-keeper-base.
/**
 * The hidden prompt refuses a malformed fake key on a real pseudo-terminal,
 * exits 1, and never prints the typed value.
 *
 * The real deploy/termux/finish-mainnet.sh and scripts/finish-mainnet.ts run
 * under `script` (util-linux, a real pty) against a local fake JSON-RPC server
 * and a temporary HOME. The fake key 0xnotakey123 is typed only after the
 * hidden prompt appears, like a person typing, so raw mode is already on.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { encodeFunctionData, parseAbi } from 'viem';
import { privateKeyFromEnv } from '../src/config.js';
import { HiddenInputFilter } from '../src/hidden-input.js';
import { FINISH_OPERATOR, FINISH_OWNER } from '../src/phone-finish.js';

const PROMPT = 'Operator private key (hidden; paste or type, then Enter): ';
const FAKE_BAD_KEY = '0xnotakey123';
const REFUSAL =
  'finish: operator key refused: PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix. Nothing was sent and nothing was written.';
const ROLES_ABI = parseAbi(['function owner() view returns (address)', 'function operator() view returns (address)']);
const OWNER_CALL = encodeFunctionData({ abi: ROLES_ABI, functionName: 'owner' });
const OPERATOR_CALL = encodeFunctionData({ abi: ROLES_ABI, functionName: 'operator' });
const OPERATOR_BALANCE_WEI = 6_881_669_985_099_840n;
const OWNER_BALANCE_WEI = 182_879_385_719_561n;
const GAS_PRICE_WEI = 20_000_000_000n;

function hexQuantity(value: bigint): string {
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
  sends: () => number;
  close: () => Promise<void>;
}

async function startFakeRpc(): Promise<FakeRpc> {
  let sends = 0;
  const answer = (request: Record<string, unknown>): Record<string, unknown> => {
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
        return ok(hexQuantity(1n));
      case 'eth_blockNumber':
        return ok('0x1');
      case 'eth_getCode':
        return ok('0x6001600055');
      case 'eth_call': {
        const first: unknown = params[0];
        const data = isRecord(first) && typeof first.data === 'string' ? first.data.toLowerCase() : '';
        if (data.startsWith(OWNER_CALL.toLowerCase())) return ok(encodeAddress(FINISH_OWNER));
        if (data.startsWith(OPERATOR_CALL.toLowerCase())) return ok(encodeAddress(FINISH_OPERATOR));
        return bad('unknown eth_call data');
      }
      case 'eth_getBalance': {
        const address = String(params[0] ?? '').toLowerCase();
        if (address === FINISH_OWNER.toLowerCase()) return ok(hexQuantity(OWNER_BALANCE_WEI));
        if (address === FINISH_OPERATOR.toLowerCase()) return ok(hexQuantity(OPERATOR_BALANCE_WEI));
        return ok('0x0');
      }
      case 'eth_gasPrice':
        return ok(hexQuantity(GAS_PRICE_WEI));
      case 'eth_sendRawTransaction':
        sends += 1;
        return ok(`0x${'ab'.repeat(32)}`);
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
        // strict: a malformed request gets a JSON-RPC parse error and the test server keeps serving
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
    sends: () => sends,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  };
}

function createFinishFixture(prefix: string): string {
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
  cpSync('scripts/stop-old-keeper.mjs', join(root, 'scripts', 'stop-old-keeper.mjs'));
  writeFileSync(join(root, 'scripts', 'preflight.ts'), "console.log('READINESS: FAIL 0/40');\n");
  return root;
}

function cleanEnv(home: string, rpcUrl: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '',
    HOME: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    AUDIT_LOG: join(home, 'audit.jsonl'),
    TERMUX_VERSION: '1',
    LIVE: '1',
    RPC_URL: rpcUrl,
    LANG: 'C.UTF-8',
  };
}

interface PtyResult {
  status: number | null;
  output: string;
  promptSeen: boolean;
}

function runFinishUnderPty(cwd: string, env: NodeJS.ProcessEnv, typed: string): Promise<PtyResult> {
  return new Promise<PtyResult>((resolveRun) => {
    const child = spawn('script', ['-qec', 'bash deploy/termux/finish-mainnet.sh', '/dev/null'], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    let promptSeen = false;
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    const onData = (chunk: Buffer | string): void => {
      output += chunk.toString();
      if (!promptSeen && output.includes(PROMPT)) {
        promptSeen = true;
        // Type after the prompt appears, like a person, so raw mode is already on.
        setTimeout(() => child.stdin.write(`${typed}\r`), 250);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveRun({ status: null, output: `${output}${error.message}`, promptSeen });
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({ status, output, promptSeen });
    });
  });
}

describe('the hidden prompt refuses a malformed key on a real pseudo-terminal', () => {
  it('exits 1, prints the refusal, and never shows the typed fake key', async () => {
    const root = createFinishFixture('hidden-prompt-root-');
    const home = mkdtempSync(join(tmpdir(), 'hidden-prompt-home-'));
    const rpc = await startFakeRpc();
    try {
      const result = await runFinishUnderPty(root, cleanEnv(home, rpc.url), FAKE_BAD_KEY);
      assert.equal(result.promptSeen, true, `the hidden prompt must appear: ${result.output}`);
      assert.equal(result.status, 1, `a malformed fake key must exit 1: ${result.output}`);
      assert.ok(result.output.includes(PROMPT), 'the hidden prompt label must be printed');
      assert.ok(result.output.includes(REFUSAL), `the exact refusal line must be printed: ${result.output}`);
      assert.equal(
        result.output.includes(FAKE_BAD_KEY),
        false,
        'the typed fake key must never appear in terminal output',
      );
      const afterPrompt = result.output.slice(result.output.indexOf(PROMPT) + PROMPT.length);
      assert.match(
        afterPrompt,
        /^\r?\nfinish: operator key refused: PRIVATE_KEY must be a 32-byte hex string/,
        'the refusal must follow the prompt with no echo of the typed key',
      );
      assert.equal(
        existsSync(join(home, 'config', 'aave-keeper', 'secrets.env')),
        false,
        'a refused key must write no secret file',
      );
      assert.equal(rpc.sends(), 0, 'a refused key must send no transaction');
    } finally {
      await rpc.close();
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('refuses the same malformed key in the shared parser and keeps it intact through the filter', () => {
    assert.equal(new HiddenInputFilter().push(`${FAKE_BAD_KEY}\r`).value, FAKE_BAD_KEY);
    assert.throws(
      () => privateKeyFromEnv(FAKE_BAD_KEY, 'PRIVATE_KEY'),
      /PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix/,
    );
  });
});
