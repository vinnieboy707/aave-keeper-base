// PURPOSE: Test file that checks startup operator.test for aave-keeper-base.
/**
 * Startup operator() proof on every chain with a deployed contract.
 *
 * The proof used to run only on chain 1. On Base and Arbitrum a wrong signer
 * started, signed and paid gas for transactions that always revert. This runs
 * the real entry point against a scripted RPC whose operator() is another key
 * and requires the start to be refused on both chains.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encodeAbiParameters } from 'viem';
import { chainEntry } from '../src/chains.js';

const ROOT = process.cwd();
const TSX_LOADER = join(ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs');
const INDEX = join(ROOT, 'src', 'index.ts');
const TEST_KEY = `0x${'0'.repeat(63)}1`;
const WRONG_OPERATOR = '0x000000000000000000000000000000000000bEEF';

const REQUIRED_ENV = {
  CLOSE_FACTOR_BPS: '5000',
  DRY_RUN: 'true',
  GAS_LIMIT: '2500000',
  MIN_SIGNER_ETH: '0.005',
  OWNER_GAS_CEILING_USD: '1',
  PRIORITY_FEE_GWEI: '0.3',
  SANCTIONS_FILE: 'data/sanctions.txt',
  SLIPPAGE_BPS: '30',
  SWEEP_KEEP_ETH: '0.005',
} as const;

function startRpc(chainId: number): Promise<{ url: string; close: () => void }> {
  const word = `0x${WRONG_OPERATOR.slice(2).toLowerCase().padStart(64, '0')}` as `0x${string}`;
  // createClient batches readContract through Multicall3 aggregate3; answer the
  // batch with one successful (true, returnData) tuple whose bytes are the
  // operator() address word.
  const aggregate = encodeAbiParameters(
    [{ type: 'tuple[]', components: [{ name: 'success', type: 'bool' }, { name: 'returnData', type: 'bytes' }] }],
    [[{ success: true, returnData: word }]],
  );
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const parsed = JSON.parse(body) as
        | { id?: unknown; method?: string; params?: Array<{ data?: string }> }
        | Array<{ id?: unknown; method?: string; params?: Array<{ data?: string }> }>;
      const one = (call: { id?: unknown; method?: string; params?: Array<{ data?: string }> }) => {
        const data = call.params?.[0]?.data ?? '';
        const result =
          call.method === 'eth_chainId'
            ? `0x${chainId.toString(16)}`
            : call.method === 'eth_call' && data.startsWith('0x82ad56cb')
              ? aggregate
              : call.method === 'eth_call'
                ? word
                : '0x';
        return { jsonrpc: '2.0', id: call.id ?? 1, result };
      };
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(Array.isArray(parsed) ? parsed.map(one) : one(parsed)));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ url: `http://127.0.0.1:${port}`, close: () => server.close() });
    });
  });
}

for (const [chainId, name] of [
  [42161, 'arbitrum'],
  [8453, 'base'],
] as const) {
  test(`startup on ${chainId} (${name}) refuses a signer that is not the contract operator`, async () => {
    assert.equal(chainEntry(chainId).name, name, `chain ${chainId} entry must be ${name}`);
    const rpc = await startRpc(chainId);
    const dir = mkdtempSync(join(tmpdir(), `keeper-start-${chainId}-`));
    try {
      // The keeper reads its env canon and rate table from cwd; the test host
      // 127.0.0.1 is added as an explicit operator-budget row so the router
      // can call the scripted RPC.
      mkdirSync(join(dir, 'data'), { recursive: true });
      cpSync(join(ROOT, 'config'), join(dir, 'config'), { recursive: true });
      copyFileSync(join(ROOT, 'data', 'env-canon.json'), join(dir, 'data', 'env-canon.json'));
      const rate = JSON.parse(readFileSync(join(ROOT, 'config', 'rate-budget.json'), 'utf8')) as {
        hosts: Array<Record<string, unknown>>;
      };
      const sample = rate.hosts[0] ?? {};
      const localHost = new URL(rpc.url).host;
      rate.hosts.push({
        ...sample,
        id: `test-${localHost}`,
        host: localHost,
        calledFor: 'test scripted RPC',
        fallbacks: [],
        liveState: 'test scripted RPC',
      });
      writeFileSync(join(dir, 'config', 'rate-budget.json'), JSON.stringify(rate));

      const child = spawn(process.execPath, ['--import', TSX_LOADER, INDEX, '--once'], {
        cwd: dir,
        env: {
          PATH: process.env.PATH ?? '',
          HOME: dir,
          ...REQUIRED_ENV,
          CHAIN_ID: String(chainId),
          RPC_URL: rpc.url,
          BASE_RPC_URL: '',
          BASE_WS_RPC_URL: '',
          WS_RPC_URL: '',
          FLASH_LIQUIDATOR: '',
          PRIVATE_KEY: TEST_KEY,
          KEYSTORE_FILE: '',
          AUDIT_LOG: join(dir, 'audit.jsonl'),
          KEEPER_LOCK_FILE: join(dir, 'keeper.lock'),
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const status = await new Promise<number | null>((resolveClose, reject) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          reject(new Error(`startup on ${name} timed out`));
        }, 60_000);
        child.on('close', (code) => {
          clearTimeout(timer);
          resolveClose(code);
        });
      });
      const output = `${stdout}\n${stderr}`;
      assert.notEqual(status, 0, `startup on ${name} with a wrong signer must exit non-zero:\n${output}`);
      assert.match(output, new RegExp(`refusing to start on ${name}: the signing key is`), output);
      assert.match(output, /as operator\(\)/, output);
      assert.match(output, new RegExp(WRONG_OPERATOR, 'i'), output);
    } finally {
      rpc.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
