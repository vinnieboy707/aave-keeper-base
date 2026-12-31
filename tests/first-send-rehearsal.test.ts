// PURPOSE: Test file that checks first send rehearsal.test for aave-keeper-base.
/**
 * The first-send rehearsal: one simulated liquidation on a local mainnet fork.
 *
 * Every refusal path is proved by breaking one field of a valid input in a
 * scratch copy first, then requiring the rehearsal to exit 1 with its named
 * code and never print a pass. The fork itself is injected, so this suite never
 * starts anvil, reads a key or sends anything.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  REHEARSAL_CHAIN_ID,
  REHEARSAL_CONTRACT,
  REHEARSAL_OPERATOR,
  REHEARSAL_OWNER,
  formatUsd8,
  runFirstSendRehearsal,
  usdToUsd8,
  type RehearsalDeps,
} from '../src/first-send-rehearsal.js';

const SCRIPT = 'scripts/rehearse-first-send.ts';

interface ScratchInput {
  env: Record<string, string>;
  localUrl: string;
  readinessStatus: number | null;
  readinessOutput: string;
  identity: {
    chainId: number;
    blockNumber: string;
    codeBytes: number;
    owner?: string;
    operator?: string;
    paused?: boolean;
  };
  identityError?: string;
  preparationError?: string;
  preparation: {
    accountFound: boolean;
    pathFound: boolean;
    pathAllowed: boolean;
    debtToCover: string;
    summary?: string;
  };
  simulation: { ok: boolean; error?: string };
  simulationError?: string;
  outcome: {
    receiptStatus: string;
    liquidated: boolean;
    profitTokenWei: string;
    ownerDeltaTokenWei: string;
    contractBalanceWei: string;
    profitUsd8: string;
    gasCostUsd8: string;
    bonusUsd8: string;
    gasUsed: string;
    effectiveGasPriceWei: string;
    gasCostWei: string;
    collateralUsd8?: string;
    coveredUsd8?: string;
  };
  executeError?: string;
  minProfitOverGasUsd8: string;
  policyError?: string;
  startError?: string;
}

const GOOD_INPUT: ScratchInput = {
  env: { MAINNET_FORK_RPC_URL: 'https://ethereum-rpc.publicnode.com' },
  localUrl: 'http://127.0.0.1:8548',
  readinessStatus: 0,
  readinessOutput: [
    'PASS  chain is ethereum mainnet  1',
    'PASS  signer key  0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f (PRIVATE_KEY)',
    'READINESS: PASS 40/40 (policy a9214d25a13e)',
  ].join('\n'),
  identity: {
    chainId: REHEARSAL_CHAIN_ID,
    blockNumber: '26700000',
    codeBytes: 7678,
    owner: REHEARSAL_OWNER,
    operator: REHEARSAL_OPERATOR,
    paused: false,
  },
  preparation: {
    accountFound: true,
    pathFound: true,
    pathAllowed: true,
    debtToCover: '5000000000',
    summary: 'account 0x0000000000000000000000000000000000000001 health 0.998000 after 12 day(s)',
  },
  simulation: { ok: true },
  outcome: {
    receiptStatus: 'success',
    liquidated: true,
    profitTokenWei: '1000000',
    ownerDeltaTokenWei: '1000000',
    contractBalanceWei: '0',
    profitUsd8: '100000000',
    gasCostUsd8: '5000000',
    bonusUsd8: '150000000',
    gasUsed: '100000',
    effectiveGasPriceWei: '100000000',
    gasCostWei: '10000000000000',
    collateralUsd8: '200000000',
    coveredUsd8: '50000000',
  },
  minProfitOverGasUsd8: '0',
};

function makeDeps(input: ScratchInput): { deps: RehearsalDeps; logs: string[]; errors: string[]; calls: string[] } {
  const logs: string[] = [];
  const errors: string[] = [];
  const calls: string[] = [];
  const deps: RehearsalDeps = {
    env: input.env,
    now: () => new Date('2026-12-19T12:00:00Z'),
    log: (line) => {
      logs.push(line);
    },
    logError: (line) => {
      errors.push(line);
    },
    minProfitOverGasUsd8: () => {
      calls.push('policy');
      if (input.policyError !== undefined) throw new Error(input.policyError);
      return BigInt(input.minProfitOverGasUsd8);
    },
    startFork: async () => {
      calls.push('startFork');
      if (input.startError !== undefined) throw new Error(input.startError);
      return {
        localUrl: input.localUrl,
        stop: () => {
          calls.push('stop');
        },
      };
    },
    runReadiness: (url) => {
      calls.push(`readiness:${url}`);
      return { status: input.readinessStatus, output: input.readinessOutput };
    },
    readForkIdentity: async () => {
      calls.push('identity');
      if (input.identityError !== undefined) throw new Error(input.identityError);
      return {
        chainId: input.identity.chainId,
        blockNumber: BigInt(input.identity.blockNumber),
        codeBytes: input.identity.codeBytes,
        owner: input.identity.owner,
        operator: input.identity.operator,
        paused: input.identity.paused,
      };
    },
    prepareFork: async () => {
      calls.push('prepare');
      if (input.preparationError !== undefined) throw new Error(input.preparationError);
      return {
        accountFound: input.preparation.accountFound,
        pathFound: input.preparation.pathFound,
        pathAllowed: input.preparation.pathAllowed,
        debtToCover: BigInt(input.preparation.debtToCover),
        summary: input.preparation.summary,
      };
    },
    simulateLiquidation: async () => {
      calls.push('simulate');
      if (input.simulationError !== undefined) throw new Error(input.simulationError);
      return input.simulation.ok ? { ok: true } : { ok: false, error: input.simulation.error ?? '' };
    },
    executeLiquidation: async () => {
      calls.push('execute');
      if (input.executeError !== undefined) throw new Error(input.executeError);
      const outcome = input.outcome;
      return {
        receiptStatus: outcome.receiptStatus === 'success' ? 'success' : 'reverted',
        liquidated: outcome.liquidated,
        profitTokenWei: BigInt(outcome.profitTokenWei),
        ownerDeltaTokenWei: BigInt(outcome.ownerDeltaTokenWei),
        contractBalanceWei: BigInt(outcome.contractBalanceWei),
        profitUsd8: BigInt(outcome.profitUsd8),
        gasCostUsd8: BigInt(outcome.gasCostUsd8),
        bonusUsd8: BigInt(outcome.bonusUsd8),
        gasUsed: BigInt(outcome.gasUsed),
        effectiveGasPriceWei: BigInt(outcome.effectiveGasPriceWei),
        gasCostWei: BigInt(outcome.gasCostWei),
        collateralUsd8: outcome.collateralUsd8 === undefined ? undefined : BigInt(outcome.collateralUsd8),
        coveredUsd8: outcome.coveredUsd8 === undefined ? undefined : BigInt(outcome.coveredUsd8),
      };
    },
  };
  return { deps, logs, errors, calls };
}

interface RefusalCase {
  name: string;
  breakInput: (input: ScratchInput) => void;
  expectedCode: string;
  expectedText?: string[];
  forbids?: string[];
  forbidsText?: string[];
}

const FAILED_READINESS = [
  'FAIL  signer key                                  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY',
  'FAIL  keeper funded                               cannot check without a signer',
  'FAIL  signer is the contract operator             no signer',
  'FAIL  keeper authorised                           no signer',
  'FAIL  owner separated from keeper                 owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none',
  'READINESS: FAIL 35/40 (policy a9214d25a13e)',
].join('\n');

const REFUSALS: RefusalCase[] = [
  {
    name: 'FORK_RPC_UNSET',
    breakInput: (input) => {
      delete input.env.MAINNET_FORK_RPC_URL;
    },
    expectedCode: 'FORK_RPC_UNSET',
    forbids: ['startFork', 'readiness', 'prepare', 'simulate', 'execute'],
  },
  {
    name: 'FORK_RPC_INVALID',
    breakInput: (input) => {
      input.env.MAINNET_FORK_RPC_URL = 'ftp://mainnet.example';
    },
    expectedCode: 'FORK_RPC_INVALID',
    forbids: ['startFork', 'readiness', 'execute'],
  },
  {
    name: 'FORK_BLOCK_INVALID',
    breakInput: (input) => {
      input.env.MAINNET_FORK_BLOCK = 'not-a-block';
    },
    expectedCode: 'FORK_BLOCK_INVALID',
    forbids: ['startFork', 'readiness', 'execute'],
  },
  {
    name: 'FORK_START_FAILED',
    breakInput: (input) => {
      input.startError = 'anvil did not start: spawn anvil ENOENT';
    },
    expectedCode: 'FORK_START_FAILED',
    forbids: ['readiness', 'prepare', 'simulate', 'execute'],
  },
  {
    name: 'FORK_NOT_LOCAL',
    breakInput: (input) => {
      input.localUrl = 'https://ethereum-rpc.publicnode.com';
    },
    expectedCode: 'FORK_NOT_LOCAL',
    forbids: ['readiness', 'prepare', 'simulate', 'execute'],
  },
  {
    name: 'READINESS_REFUSED with 35/40',
    breakInput: (input) => {
      input.readinessStatus = 1;
      input.readinessOutput = FAILED_READINESS;
    },
    expectedCode: 'READINESS_REFUSED',
    expectedText: ['FAIL  signer key', 'READINESS: FAIL 35/40'],
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'READINESS_REFUSED with a skipped check',
    breakInput: (input) => {
      input.readinessStatus = 0;
      input.readinessOutput = 'READINESS: PASS 40/40 (1 skipped) (policy a9214d25a13e)';
    },
    expectedCode: 'READINESS_REFUSED',
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'FORK_READ_FAILED on identity',
    breakInput: (input) => {
      input.identityError = 'eth_call owner() failed: HTTP 503';
    },
    expectedCode: 'FORK_READ_FAILED',
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'FORK_CHAIN_REFUSED',
    breakInput: (input) => {
      input.identity.chainId = 8453;
    },
    expectedCode: 'FORK_CHAIN_REFUSED',
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'CONTRACT_MISSING',
    breakInput: (input) => {
      input.identity.codeBytes = 0;
    },
    expectedCode: 'CONTRACT_MISSING',
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'CONTRACT_STATE_REFUSED wrong owner',
    breakInput: (input) => {
      input.identity.owner = '0x1111111111111111111111111111111111111111';
    },
    expectedCode: 'CONTRACT_STATE_REFUSED',
    expectedText: ['expected 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a'],
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'CONTRACT_STATE_REFUSED wrong operator',
    breakInput: (input) => {
      input.identity.operator = '0x2222222222222222222222222222222222222222';
    },
    expectedCode: 'CONTRACT_STATE_REFUSED',
    expectedText: ['expected 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f'],
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'CONTRACT_STATE_REFUSED paused',
    breakInput: (input) => {
      input.identity.paused = true;
    },
    expectedCode: 'CONTRACT_STATE_REFUSED',
    expectedText: ['is paused'],
    forbids: ['prepare', 'simulate', 'execute'],
  },
  {
    name: 'FORK_READ_FAILED on prepare',
    breakInput: (input) => {
      input.preparationError = 'reserve reads failed: HTTP 503';
    },
    expectedCode: 'FORK_READ_FAILED',
    forbids: ['simulate', 'execute'],
  },
  {
    name: 'NO_LIQUIDATABLE_ACCOUNT',
    breakInput: (input) => {
      input.preparation.accountFound = false;
    },
    expectedCode: 'NO_LIQUIDATABLE_ACCOUNT',
    forbids: ['simulate', 'execute'],
  },
  {
    name: 'NO_SWAP_PATH',
    breakInput: (input) => {
      input.preparation.pathFound = false;
    },
    expectedCode: 'NO_SWAP_PATH',
    forbids: ['simulate', 'execute'],
  },
  {
    name: 'PATH_NOT_ALLOWED',
    breakInput: (input) => {
      input.preparation.pathAllowed = false;
    },
    expectedCode: 'PATH_NOT_ALLOWED',
    forbids: ['simulate', 'execute'],
  },
  {
    name: 'NO_LIQUIDATABLE_ACCOUNT when debtToCover is zero',
    breakInput: (input) => {
      input.preparation.debtToCover = '0';
    },
    expectedCode: 'NO_LIQUIDATABLE_ACCOUNT',
    forbids: ['simulate', 'execute'],
  },
  {
    name: 'SIMULATION_REVERTED',
    breakInput: (input) => {
      input.simulation = { ok: false, error: 'execution reverted: NotOperator' };
    },
    expectedCode: 'SIMULATION_REVERTED',
    forbids: ['execute'],
  },
  {
    name: 'SIMULATION_REVERTED when the call throws',
    breakInput: (input) => {
      input.simulationError = 'eth_call failed: connection refused';
    },
    expectedCode: 'SIMULATION_REVERTED',
    forbids: ['execute'],
  },
  {
    name: 'LIQUIDATION_REVERTED when the transaction reverts',
    breakInput: (input) => {
      input.outcome.receiptStatus = 'reverted';
    },
    expectedCode: 'LIQUIDATION_REVERTED',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'LIQUIDATION_REVERTED when execute throws',
    breakInput: (input) => {
      input.executeError = 'eth_sendTransaction failed: nonce too low';
    },
    expectedCode: 'LIQUIDATION_REVERTED',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'NO_LIQUIDATED_EVENT',
    breakInput: (input) => {
      input.outcome.liquidated = false;
    },
    expectedCode: 'NO_LIQUIDATED_EVENT',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'OWNER_NOT_PAID',
    breakInput: (input) => {
      input.outcome.ownerDeltaTokenWei = '999999';
    },
    expectedCode: 'OWNER_NOT_PAID',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'CONTRACT_BALANCE_NOT_EMPTY',
    breakInput: (input) => {
      input.outcome.contractBalanceWei = '1';
    },
    expectedCode: 'CONTRACT_BALANCE_NOT_EMPTY',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'PROFIT_NOT_POSITIVE',
    breakInput: (input) => {
      input.outcome.profitTokenWei = '0';
      input.outcome.ownerDeltaTokenWei = '0';
      input.outcome.profitUsd8 = '0';
    },
    expectedCode: 'PROFIT_NOT_POSITIVE',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'BONUS_NOT_POSITIVE',
    breakInput: (input) => {
      input.outcome.bonusUsd8 = '0';
    },
    expectedCode: 'BONUS_NOT_POSITIVE',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'FLOOR_POLICY_REFUSED when policy reads fail',
    breakInput: (input) => {
      input.policyError = 'policy.json minProfitOverGasUsd is not readable';
    },
    expectedCode: 'FLOOR_POLICY_REFUSED',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'FLOOR_POLICY_REFUSED when the margin is negative',
    breakInput: (input) => {
      input.minProfitOverGasUsd8 = '-1';
    },
    expectedCode: 'FLOOR_POLICY_REFUSED',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'FLOOR_POLICY_REFUSED when the margin is above zero',
    breakInput: (input) => {
      input.minProfitOverGasUsd8 = '1000000';
    },
    expectedCode: 'FLOOR_POLICY_REFUSED',
    forbidsText: ['gas cost:', 'bonus:', 'floor:', 'net:'],
  },
  {
    name: 'NET_BELOW_FLOOR',
    breakInput: (input) => {
      input.outcome.gasCostUsd8 = '100000000';
      input.outcome.profitUsd8 = '100000000';
    },
    expectedCode: 'NET_BELOW_FLOOR',
    expectedText: [
      'gas cost: 100000 gas * 100000000 wei/gas = 10000000000000 wei = $1.00',
      'bonus: $1.50',
      'floor: $0.00 (zero line; net after gas must be above zero)',
      'net: $0.00 (profit $1.00 - gas $1.00)',
    ],
  },
];

describe('first-send rehearsal', () => {
  it('pins the live mainnet contract, chain and roles, and formats USD8', () => {
    assert.equal(REHEARSAL_CHAIN_ID, 1);
    assert.equal(REHEARSAL_CONTRACT, '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa');
    assert.equal(REHEARSAL_OWNER, '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a');
    assert.equal(REHEARSAL_OPERATOR, '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f');
    assert.equal(usdToUsd8(0.01, 'margin'), 1_000_000n);
    assert.equal(formatUsd8(1_000_000n), '$0.01');
    assert.equal(formatUsd8(100_000_000n), '$1.00');
    assert.throws(() => usdToUsd8(-1, 'margin'), /non-negative/);
    assert.throws(() => usdToUsd8(Number.NaN, 'margin'), /finite/);
    const script = readFileSync(SCRIPT, 'utf8');
    assert.match(script, /REHEARSAL_CONTRACT/);
    assert.match(script, /THIS SCRIPT SENDS NOTHING ON MAINNET/);
  });

  it('passes with a valid input and prints the banner, gas cost, bonus, floor and net', async () => {
    const harness = makeDeps(GOOD_INPUT);
    const code = await runFirstSendRehearsal(harness.deps);
    assert.equal(code, 0, [...harness.logs, ...harness.errors].join('\n'));
    const output = harness.logs.join('\n');
    assert.match(output, /FIRST-SEND REHEARSAL — LOCAL MAINNET FORK ONLY/);
    assert.match(output, /THIS SCRIPT SENDS NOTHING ON MAINNET/);
    assert.match(output, /readiness: PASS 40\/40, 0 skipped/);
    assert.match(output, /gas cost: 100000 gas \* 100000000 wei\/gas = 10000000000000 wei = \$0\.05/);
    assert.match(output, /bonus: \$1\.50 \(collateral \$2\.00 - debt \$0\.50\)/);
    assert.match(output, /floor: \$0\.00 \(zero line; net after gas must be above zero\)/);
    assert.match(output, /net: \$0\.95 \(profit \$1\.00 - gas \$0\.05\)/);
    assert.match(output, /REHEARSAL PASSED/);
    assert.equal(harness.errors.length, 0);
    assert.equal(harness.calls.filter((call) => call === 'simulate').length, 1);
    assert.equal(harness.calls.filter((call) => call === 'execute').length, 1);
    assert.equal(harness.calls.at(-1), 'stop', 'the local fork must be stopped after the run');
  });

  it('refuses every path after breaking one field in a scratch copy', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'first-send-rehearsal-'));
    const goodPath = join(dir, 'good-input.json');
    writeFileSync(goodPath, `${JSON.stringify(GOOD_INPUT, null, 2)}\n`);
    try {
      for (const [index, testCase] of REFUSALS.entries()) {
        const brokenPath = join(dir, `broken-${index}.json`);
        copyFileSync(goodPath, brokenPath);
        const broken = JSON.parse(readFileSync(brokenPath, 'utf8')) as ScratchInput;
        testCase.breakInput(broken);
        writeFileSync(brokenPath, `${JSON.stringify(broken, null, 2)}\n`);
        const input = JSON.parse(readFileSync(brokenPath, 'utf8')) as ScratchInput;
        const harness = makeDeps(input);
        const code = await runFirstSendRehearsal(harness.deps);
        const output = [...harness.logs, ...harness.errors].join('\n');
        assert.equal(code, 1, `${testCase.name} must exit 1, output: ${output}`);
        assert.match(output, new RegExp(testCase.expectedCode), `${testCase.name} must name ${testCase.expectedCode}`);
        assert.equal(output.includes('REHEARSAL PASSED'), false, `${testCase.name} must never print a pass`);
        for (const text of testCase.expectedText ?? []) {
          assert.ok(output.includes(text), `${testCase.name} must print "${text}", output: ${output}`);
        }
        for (const text of testCase.forbidsText ?? []) {
          assert.equal(output.includes(text), false, `${testCase.name} must not print "${text}" after a refusal`);
        }
        for (const forbidden of testCase.forbids ?? []) {
          assert.equal(
            harness.calls.some((call) => call === forbidden || call.startsWith(`${forbidden}:`)),
            false,
            `${testCase.name} must not reach ${forbidden}`,
          );
        }
        if (input.startError === undefined && harness.calls.includes('startFork')) {
          assert.ok(harness.calls.includes('stop'), `${testCase.name} must stop the local fork`);
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints FORK_RPC_UNSET as a refusal when no fork RPC is configured, never a pass', () => {
    const env = { ...process.env };
    delete env.MAINNET_FORK_RPC_URL;
    delete env.MAINNET_FORK_BLOCK;
    delete env.MAINNET_FORK_PORT;
    const result = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT], {
      cwd: resolve('.'),
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    assert.equal(result.status, 1, output);
    assert.match(output, /FIRST-SEND REHEARSAL — LOCAL MAINNET FORK ONLY/);
    assert.match(output, /THIS SCRIPT SENDS NOTHING ON MAINNET/);
    assert.match(output, /REFUSED: FORK_RPC_UNSET/);
    assert.doesNotMatch(output, /REHEARSAL PASSED/);
  });
});
