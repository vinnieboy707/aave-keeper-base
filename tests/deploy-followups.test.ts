// PURPOSE: Test file that checks deploy followups.test for aave-keeper-base.
/**
 * Deploy follow-up commands and off-Base RPC selection.
 *
 * The plan tool must print follow-up commands for the chain it plans, never a
 * hardcoded chain 1 command. `deploy.ts` must not pick a stale BASE_RPC_URL on
 * chain 1 or 42161: only the chain's own resolved RPC list is used.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import { formatPlan, type Artifact } from '../scripts/deploy-universal.js';
import type { ChainConfig } from '../scripts/chains-config-check.js';
import { readSpec } from '../src/spec.js';

const { spec } = readSpec('.');
const deploySource = readFileSync('scripts/deploy.ts', 'utf8');
const planSource = readFileSync('scripts/deploy-universal.ts', 'utf8');

const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const;
const key = `0x${'0'.repeat(63)}1` as const;
const signer = privateKeyToAccount(key).address;

/** A minimal 7-argument constructor ABI: enough for formatPlan to encode. */
const syntheticArtifact: Artifact = {
  abi: [
    {
      type: 'constructor',
      stateMutability: 'nonpayable',
      inputs: [
        { name: 'owner_', type: 'address' },
        { name: 'operator_', type: 'address' },
        { name: 'vault_', type: 'address' },
        { name: 'pool_', type: 'address' },
        { name: 'router_', type: 'address' },
        { name: 'oracle_', type: 'address' },
        { name: 'minProfitBps_', type: 'uint256' },
      ],
    },
  ],
  bytecode: '0x6000',
};

function loadConfig(name: string): ChainConfig {
  return JSON.parse(readFileSync(`config/chains/${name}.json`, 'utf8')) as ChainConfig;
}

describe('deploy-universal follow-up commands carry the chain id', () => {
  it('prints CHAIN_ID=<id> npm run ready on every chain', () => {
    for (const [name, id] of [
      ['ethereum', 1],
      ['base', 8453],
      ['arbitrum', 42161],
    ] as const) {
      const plan = formatPlan(loadConfig(name), spec, syntheticArtifact);
      assert.ok(plan.includes(`CHAIN_ID=${id} npm run ready`), `${name} plan must print CHAIN_ID=${id} npm run ready`);
    }
  });

  it('prints allow:paths with chain 1 and 42161, and none on Base', () => {
    const ethereum = formatPlan(loadConfig('ethereum'), spec, syntheticArtifact);
    const base = formatPlan(loadConfig('base'), spec, syntheticArtifact);
    const arbitrum = formatPlan(loadConfig('arbitrum'), spec, syntheticArtifact);
    assert.ok(ethereum.includes('CHAIN_ID=1 npm run allow:paths -- --dry-run'));
    assert.ok(arbitrum.includes('CHAIN_ID=42161 npm run allow:paths -- --dry-run'));
    assert.equal(arbitrum.includes('CHAIN_ID=1 npm run allow:paths'), false, 'Arbitrum must not print the chain 1 allow command');
    assert.equal(base.includes('allow:paths -- --dry-run'), false, 'Base uses the spec bytes and prints no allow:paths dry run');
  });

  it('deploy.ts prints chain-aware follow-up commands', () => {
    assert.ok(deploySource.includes('CHAIN_ID=${cfg.chainId} npm run ready'));
    assert.ok(deploySource.includes('CHAIN_ID=${cfg.chainId} npm run allow:paths -- --dry-run'));
    assert.ok(planSource.includes('CHAIN_ID=${cfg.chainId} npm run ready'));
  });
});

describe('deploy.ts never reads BASE_RPC_URL off Base', () => {
  for (const [chainId, label] of [
    [1, 'chain 1'],
    [42161, 'chain 42161'],
  ] as const) {
    it(`${label} uses its own RPC list and sends zero calls to BASE_RPC_URL`, async () => {
      let baseHits = 0;
      let ownHits = 0;
      const makeServer = (onHit: () => void, chainIdHex: string) =>
        createServer((request, response) => {
          let body = '';
          request.on('data', (chunk: Buffer) => {
            body += chunk.toString();
          });
          request.on('end', () => {
            onHit();
            const call = JSON.parse(body) as { id: number; method: string };
            const result =
              call.method === 'eth_chainId'
                ? chainIdHex
                : call.method === 'eth_getCode'
                  ? '0x'
                  : undefined;
            response.setHeader('content-type', 'application/json');
            response.end(
              JSON.stringify(
                result === undefined
                  ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
                  : { jsonrpc: '2.0', id: call.id, result },
              ),
            );
          });
        });
      const own = makeServer(() => {
        ownHits += 1;
      }, `0x${chainId.toString(16)}`);
      const staleBase = makeServer(() => {
        baseHits += 1;
      }, '0x2105');
      await new Promise<void>((resolve) => own.listen(0, '127.0.0.1', resolve));
      await new Promise<void>((resolve) => staleBase.listen(0, '127.0.0.1', resolve));
      const ownPort = (own.address() as AddressInfo).port;
      const stalePort = (staleBase.address() as AddressInfo).port;
      const dir = mkdtempSync(join(tmpdir(), 'deploy-rpc-'));
      try {
        const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/deploy.ts'], {
          env: {
            PATH: process.env.PATH ?? '',
            HOME: dir,
            XDG_CONFIG_HOME: join(dir, 'xdg'),
            CHAIN_ID: String(chainId),
            RPC_URLS: `http://127.0.0.1:${ownPort}`,
            BASE_RPC_URL: `http://127.0.0.1:${stalePort}`,
            WS_RPC_URL: '',
            BASE_WS_RPC_URL: '',
            DEPLOY_KEY: key,
            PRIVATE_KEY: '',
            KEYSTORE_FILE: '',
            DEPLOY_KEYSTORE_FILE: '',
            DEPLOY_KEYSTORE_PASSWORD: '',
            DEPLOY_KEYSTORE_PASSWORD_FILE: '',
            DEPLOYER_ADDRESS: signer,
            OWNER_ADDRESS: OWNER,
            OPERATOR_ADDRESS: signer,
            DRY_RUN: 'true',
            DEPLOY_MAX_USD: '',
            AUDIT_LOG: join(dir, 'audit.jsonl'),
          },
        });
        let stderr = '';
        child.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        const status = await new Promise<number | null>((resolve) => child.on('close', resolve));
        assert.notEqual(status, 0, 'the run stops before any artifact or send');
        assert.ok(ownHits > 0, `${label} must call its own RPC list, stderr: ${stderr}`);
        assert.equal(baseHits, 0, `${label} must never call a stale BASE_RPC_URL, stderr: ${stderr}`);
      } finally {
        own.close();
        staleBase.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});
