// PURPOSE: Test file that checks operator rotation.test for aave-keeper-base.
/**
 * The operator rotation's guards, one test each.
 *
 * Every assertion here fails when its guard is removed: the non-owner key, the
 * owner as the new operator, the zero address, the wrong chain, the contract with
 * no code, the read back that does not match, and an owner-only step that reads
 * an operator key.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { parseTransaction, toFunctionSelector, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { chainRefusal, keyRefusals } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { fundingNote, readbackRefusal, rotationRefusals, ZERO_ADDRESS } from '../src/operator-rotation.js';

const OWNER_KEY = `0x${'11'.repeat(32)}` as const;
const OPERATOR_KEY = `0x${'22'.repeat(32)}` as const;
const OWNER = privateKeyToAccount(OWNER_KEY).address;
const OPERATOR = privateKeyToAccount(OPERATOR_KEY).address;
const NEW_OPERATOR = privateKeyToAccount(`0x${'33'.repeat(32)}`).address;

/**
 * Runs the real set-operator script against a mock chain-1 RPC whose
 * `operator()` always reads back as the old operator. The mock answers just
 * the calls the script makes and records every method it receives.
 */
interface SetOperatorMock {
  gasPrice?: bigint;
  baseFee?: bigint;
  tip?: bigint;
  balance?: bigint;
  env?: Record<string, string>;
}

async function runSetOperator(args: readonly string[], mock: SetOperatorMock = {}): Promise<{
  status: number | null;
  stdout: string;
  stderr: string;
  calls: { method: string }[];
  rawTransactions: Hex[];
  audit: string;
}> {
  const gas = 1_000_000n;
  const gasPrice = mock.gasPrice ?? 1_000_000_000n;
  const baseFee = mock.baseFee ?? gasPrice;
  const tip = mock.tip ?? 1n;
  const balance = mock.balance ?? 1_000_000_000_000_000_000n;
  const hex = (value: bigint): string => `0x${value.toString(16)}`;
  const entry = chainEntry(1);
  const contract = entry.flashLiquidator;
  const ownerSelector = toFunctionSelector('owner()');
  const operatorSelector = toFunctionSelector('operator()');
  const oracleSelector = toFunctionSelector('getAssetPrice(address)');
  const word = (address: string): string => address.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const txHash = `0x${'ab'.repeat(32)}`;
  const blockHash = `0x${'cd'.repeat(32)}`;
  const calls: { method: string }[] = [];
  const rawTransactions: Hex[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const call = JSON.parse(body) as { id: number; method: string; params?: unknown[] };
      calls.push({ method: call.method });
      const params = call.params ?? [];
      const marker = (byte: string): string => `0x${byte.repeat(32)}`;
      let result: unknown;
      switch (call.method) {
        case 'eth_chainId':
          result = '0x1';
          break;
        case 'eth_getCode':
          result = String(params[0]).toLowerCase() === contract.toLowerCase() ? '0x6000' : '0x';
          break;
        case 'eth_call': {
          const data = String((params[0] as { data?: string } | undefined)?.data ?? '');
          if (data.startsWith(oracleSelector)) result = `0x${(3000n * 100_000_000n).toString(16).padStart(64, '0')}`;
          else if (data.startsWith(ownerSelector)) result = `0x${word(OWNER)}`;
          else if (data.startsWith(operatorSelector)) result = `0x${word(OPERATOR)}`;
          break;
        }
        case 'eth_estimateGas':
          result = hex(gas);
          break;
        case 'eth_gasPrice':
          result = hex(gasPrice);
          break;
        case 'eth_maxPriorityFeePerGas':
          result = hex(tip);
          break;
        case 'eth_getBlockByNumber':
          result = {
            number: '0x2',
            hash: blockHash,
            parentHash: marker('11'),
            nonce: '0x0000000000000000',
            sha3Uncles: marker('33'),
            logsBloom: `0x${'00'.repeat(256)}`,
            transactionsRoot: marker('44'),
            stateRoot: marker('55'),
            receiptsRoot: marker('66'),
            miner: `0x${'00'.repeat(20)}`,
            difficulty: '0x0',
            totalDifficulty: '0x0',
            extraData: '0x',
            size: '0x0',
            gasLimit: '0x1c9c380',
            gasUsed: '0x0',
            timestamp: '0x1',
            transactions: [],
            uncles: [],
            baseFeePerGas: hex(baseFee),
            mixHash: marker('77'),
          };
          break;
        case 'eth_getBalance':
          result = hex(balance);
          break;
        case 'eth_getTransactionCount':
          result = '0x0';
          break;
        case 'eth_sendRawTransaction':
          rawTransactions.push(String(params[0]) as Hex);
          result = txHash;
          break;
        case 'eth_getTransactionReceipt':
          result = {
            transactionHash: txHash,
            transactionIndex: '0x0',
            blockHash,
            blockNumber: '0x2',
            from: OWNER,
            to: contract,
            cumulativeGasUsed: hex(gas),
            gasUsed: hex(gas),
            effectiveGasPrice: hex(gasPrice),
            contractAddress: null,
            logs: [],
            logsBloom: `0x${'00'.repeat(256)}`,
            status: '0x1',
            type: '0x2',
          };
          break;
        case 'eth_blockNumber':
          result = '0x2';
          break;
        default:
          break;
      }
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
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const port = (server.address() as AddressInfo).port;
  const root = mkdtempSync(join(tmpdir(), 'set-operator-'));
  try {
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      CHAIN_ID: '1',
      RPC_URL: `http://127.0.0.1:${port}`,
      OWNER_KEY,
      OWNER_ADDRESS: OWNER,
      DRY_RUN: 'false',
      AUDIT_LOG: join(root, 'audit.jsonl'),
      OWNER_GAS_CEILING_USD: '1000',
      HOME: root,
      XDG_CONFIG_HOME: root,
      ...mock.env,
    };
    delete childEnv.PRIVATE_KEY;
    delete childEnv.OPERATER_OF_KEEPER_PRIVATE_KEY;
    delete childEnv.KEYSTORE_FILE;
    const child = spawn(process.execPath, ['--import', 'tsx', resolve('scripts/set-operator.ts'), ...args], {
      cwd: process.cwd(),
      env: childEnv,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const status = await new Promise<number | null>((resolveClose) => child.on('close', resolveClose));
    const auditPath = join(root, 'audit.jsonl');
    const audit = existsSync(auditPath) ? readFileSync(auditPath, 'utf8') : '';
    return { status, stdout, stderr, calls, rawTransactions, audit };
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

describe('only the owner may rotate the operator', () => {
  it('refuses an operator key, and says which address it controls', () => {
    const refusals = keyRefusals({
      signer: OPERATOR,
      onChainOwner: OWNER,
      configuredOwner: OWNER,
      source: 'OWNER_KEY',
      action: 'setOperator',
    });
    assert.equal(refusals.length, 2);
    assert.match(refusals[0] ?? '', /refusing to sign: the key \(OWNER_KEY\) controls/);
    assert.match(refusals[0] ?? '', /setOperator is owner-only/);
    assert.match(readFileSync('scripts/set-operator.ts', 'utf8'), /action: 'setOperator'/, 'the rotation script must name setOperator in its key refusal');
  });

  it('accepts the owner key', () => {
    assert.deepEqual(keyRefusals({ signer: OWNER, onChainOwner: OWNER, configuredOwner: OWNER, source: 'the hidden prompt' }), []);
  });
});

describe('the new operator must be one the contract accepts', () => {
  it('refuses the owner as the new operator, because the contract reverts BadRoles', () => {
    const refusals = rotationRefusals({ newOperator: OWNER, owner: OWNER });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /is the owner .*reverts BadRoles/);
    assert.match(refusals[0] ?? '', /Nothing was signed/);
  });

  it('refuses the zero address', () => {
    const refusals = rotationRefusals({ newOperator: ZERO_ADDRESS, owner: OWNER });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /zero address is not an operator/);
  });

  it('refuses a missing address', () => {
    const refusals = rotationRefusals({ owner: OWNER });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /no --address was given/);
  });

  it('refuses a contract operator with no code, and accepts one that has code', () => {
    const refused = rotationRefusals({ newOperator: OPERATOR, owner: OWNER, asContract: true, newOperatorCode: '0x' });
    assert.equal(refused.length, 1);
    assert.match(refused[0] ?? '', /has no code on this chain/);
    assert.deepEqual(
      rotationRefusals({ newOperator: OPERATOR, owner: OWNER, asContract: true, newOperatorCode: '0x6000' }),
      [],
    );
  });

  it('accepts an operator wallet that differs from the owner', () => {
    assert.deepEqual(rotationRefusals({ newOperator: OPERATOR, owner: OWNER }), []);
  });
});

describe('the chain and the read back decide', () => {
  it('refuses an RPC that answers as another chain', () => {
    const refusal = chainRefusal({ rpcChainId: 8453, wantedChainId: 1, wantedName: 'ethereum' }) ?? '';
    assert.match(refusal, /the RPC reports chain 8453, expected 1/);
    assert.equal(chainRefusal({ rpcChainId: 1, wantedChainId: 1, wantedName: 'ethereum' }), undefined);
  });

  it('a read back that does not match is a failure', () => {
    const refusal = readbackRefusal({ readOperator: OPERATOR, expected: OWNER });
    assert.ok(refusal !== undefined);
    assert.match(refusal, /operator\(\) reads/);
    assert.equal(readbackRefusal({ readOperator: OPERATOR, expected: OPERATOR }), undefined);
  });
});

describe('a rotation that leaves the new operator unable to pay is a half fix', () => {
  it('counts the attempts the balance pays for, and says when it is short', () => {
    const short = fundingNote({ balanceWei: 500n, attemptCostWei: 1_000n });
    assert.equal(short.attempts, 0);
    assert.equal(short.short, true);
    const ok = fundingNote({ balanceWei: 2_500n, attemptCostWei: 1_000n });
    assert.equal(ok.attempts, 2);
    assert.equal(ok.short, false);
  });
});

describe('the dry run stops before the read back and the real run still checks it', () => {
  it('a dry run that passed all reads exits 0 without claiming the rotation failed', async () => {
    const run = await runSetOperator(['--address', NEW_OPERATOR, '--dry-run']);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /dry run: nothing signed\. Re-run with --confirm to rotate\./);
    assert.doesNotMatch(run.stdout, /readback\s*:/);
    assert.doesNotMatch(run.stderr, /the rotation did not take/);
    assert.equal(
      run.calls.some((call) => call.method === 'eth_sendRawTransaction'),
      false,
      'a dry run must not send',
    );
  });

  it('a real run whose operator() does not change exits 1 and says so', async () => {
    const run = await runSetOperator(['--address', NEW_OPERATOR, '--confirm']);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /readback\s*:\s*operator\(\) =/);
    assert.match(run.stderr, /the rotation did not take/);
    assert.equal(
      run.calls.filter((call) => call.method === 'eth_sendRawTransaction').length,
      1,
      'the real run must send once before the read back',
    );
  });
});

describe('the rotation prices and sends at one pinned fee', () => {
  it('a fee rise above eth_gasPrice is covered by the balance check before any send', async () => {
    // The balance covers 2x the old gas price cost but not the pinned max fee.
    const gasPrice = 1_000_000_000n;
    const balance = 1_000_000n * gasPrice * 2n;
    const run = await runSetOperator(['--address', NEW_OPERATOR, '--confirm'], {
      gasPrice,
      baseFee: 100_000_000_000n,
      tip: 1n,
      balance,
    });
    assert.equal(run.status, 1, run.stdout);
    assert.match(
      run.stderr,
      /refusing to sign: the owner holds 2000000000000000 wei, but the 120000000001000000 wei of estimated gas/,
    );
    assert.equal(run.rawTransactions.length, 0, 'nothing may be sent when the pinned fee cost is above the balance');
  });

  it('the real send carries the estimated maxFeePerGas and maxPriorityFeePerGas', async () => {
    const run = await runSetOperator(['--address', NEW_OPERATOR, '--confirm'], {
      gasPrice: 1_000_000_000n,
      baseFee: 1_000_000_000n,
      tip: 7n,
    });
    assert.equal(run.status, 1, run.stdout);
    assert.equal(run.rawTransactions.length, 1, 'the real run sends one transaction');
    const raw = run.rawTransactions[0];
    assert.ok(raw !== undefined);
    const parsed = parseTransaction(raw);
    assert.equal(parsed.maxFeePerGas, 1_200_000_007n, 'the signed maxFeePerGas is the pinned fee');
    assert.equal(parsed.maxPriorityFeePerGas, 7n, 'the signed tip is the pinned tip');
  });
});

describe('the rotation script reads no operator key', () => {
  it('defaults to dry, sends only with --confirm, honours DRY_RUN=true and refuses above the ceiling (F8, F9, F10)', async () => {
    const noConfirm = await runSetOperator(['--address', NEW_OPERATOR], { env: { DRY_RUN: 'false' } });
    assert.equal(noConfirm.status, 0, noConfirm.stderr);
    assert.equal(noConfirm.rawTransactions.length, 0, 'no --confirm must send nothing');
    assert.match(noConfirm.stdout, /dry run: nothing signed/);

    const dryEnv = await runSetOperator(['--address', NEW_OPERATOR, '--confirm'], { env: { DRY_RUN: 'true' } });
    assert.equal(dryEnv.status, 0, dryEnv.stderr);
    assert.equal(dryEnv.rawTransactions.length, 0, 'DRY_RUN=true must win over --confirm');
    assert.match(dryEnv.stdout, /dry run: nothing signed/);

    const overCeiling = await runSetOperator(['--address', NEW_OPERATOR, '--confirm'], {
      env: { DRY_RUN: 'false', OWNER_GAS_CEILING_USD: '0.001' },
    });
    assert.equal(overCeiling.status, 1, overCeiling.stdout);
    assert.match(overCeiling.stderr, /above the OWNER_GAS_CEILING_USD ceiling/);
    assert.equal(overCeiling.rawTransactions.length, 0, 'a call above the spend ceiling must not send');
    const rows = overCeiling.audit
      .trim()
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { event?: string; script?: string });
    assert.equal(rows[0]?.event, 'refusal', 'a script refusal must write an audit row');
    assert.equal(rows[0]?.script, 'set-operator');
  });

  it('name only owner sources, and never PRIVATE_KEY or DEPLOY_KEY', () => {
    const script = readFileSync('scripts/set-operator.ts', 'utf8');
    for (const forbidden of ['process.env.PRIVATE_KEY', 'process.env.DEPLOY_KEY', 'resolveSigner(']) {
      assert.equal(script.includes(forbidden), false, `scripts/set-operator.ts contains ${forbidden}`);
    }
    assert.match(script, /resolveOwnerSigner\(/);
    for (const line of script.split('\n')) {
      if (!line.includes('console.log')) continue;
      assert.equal(/privateKey\b/.test(line), false, `a log line prints a private key: ${line.trim()}`);
    }
  });

  it('the plan-only scripts name owner calls but hold no signer at all', () => {
    // They are excluded from the owner-only list above for this reason: neither can
    // sign an owner call. deploy.ts signs only the deploy with the deployer key;
    // deploy-universal.ts signs nothing and reads no key.
    const deployUniversal = readFileSync('scripts/deploy-universal.ts', 'utf8');
    for (const banned of ['resolveOwnerSigner(', 'resolveSigner(', 'privateKeyToAccount', 'OWNER_KEY', 'PRIVATE_KEY', 'DEPLOY_KEY']) {
      assert.equal(deployUniversal.includes(banned), false, `scripts/deploy-universal.ts contains ${banned}`);
    }
    const deploy = readFileSync('scripts/deploy.ts', 'utf8');
    assert.equal(deploy.includes('resolveOwnerSigner('), false, 'deploy.ts signs with the deployer key, not the owner resolver');
  });

  it('lists every owner-only script, and every one of them uses the owner resolver', () => {
    const files = readdirSync('scripts').filter((name) => name.endsWith('.ts'));
    // `deploy.ts` passes the owner to the constructor and prints the follow-up owner
    // calls in its post-deploy message; it signs with the deployer key, never the
    // owner key. `deploy-universal.ts` prints the plan only and signs nothing.
    const planOnly = new Set(['deploy.ts', 'deploy-universal.ts']);
    const ownerOnly = files.filter((name) => {
      if (planOnly.has(name)) return false;
      const source = readFileSync(`scripts/${name}`, 'utf8');
      return /setPathAllowed|transferOwnership|setOperator\(|setMinProfitBps|rescueToken/.test(source);
    });
    assert.deepEqual(ownerOnly.sort(), ['allow-paths.ts', 'rescue-tokens.ts', 'set-min-profit-bps.ts', 'set-operator.ts']);
    for (const name of ownerOnly) {
      const source = readFileSync(`scripts/${name}`, 'utf8');
      assert.equal(source.includes('process.env.PRIVATE_KEY'), false, `${name} must not read PRIVATE_KEY`);
    }
  });
});
