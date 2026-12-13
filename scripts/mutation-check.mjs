/**
 * Proves the tests can fail.
 *
 * For each mutation it breaks one invariant in the source, runs the test file
 * that is supposed to cover it, and requires a non-zero exit. A mutation that
 * still passes means the test describes the code instead of constraining it.
 *
 * The source is restored after every case, including on failure.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const MUTATIONS = [
  {
    name: 'fee ceiling ignores the profit budget',
    file: 'src/gas-bid.ts',
    find: 'const maxFeePerGas = profitCapWei < input.policyMaxFeeWei ? profitCapWei : input.policyMaxFeeWei;',
    replace: 'const maxFeePerGas = input.policyMaxFeeWei;',
    test: 'tests/gas-bid.test.ts',
  },
  {
    name: 'tip is chosen above the room left by the base fee',
    file: 'src/gas-bid.ts',
    find: 'const maxPriorityFeePerGas = roomWei < allowedTipWei ? roomWei : allowedTipWei;',
    replace: 'const maxPriorityFeePerGas = allowedTipWei > roomWei ? allowedTipWei : roomWei;',
    test: 'tests/gas-bid.test.ts',
  },
  {
    name: 'payout is accepted without checking the owner balance',
    file: 'src/payout.ts',
    find: 'ok: paidOut,',
    replace: 'ok: true,',
    test: 'tests/payout.test.ts',
  },
  {
    name: 'armed signature never expires',
    file: 'src/prepared.ts',
    find: 'if (age > ttlMs) {',
    replace: 'if (age > ttlMs * 1000) {',
    test: 'tests/prepared.test.ts',
  },
  {
    name: 'small positions lose the whole-debt close factor',
    file: 'src/liquidation-math.ts',
    find: 'if (!largeOnBothSides || input.healthFactor <= CLOSE_FACTOR_HF_THRESHOLD) return input.reserveDebt;',
    replace: 'if (input.healthFactor <= CLOSE_FACTOR_HF_THRESHOLD) return input.reserveDebt;',
    test: 'tests/liquidation-math.test.ts',
  },
  {
    name: 'sanctions screening is skipped',
    file: 'src/policy.ts',
    find: 'if (policy.blockSanctionedBorrowers) {',
    replace: 'if (false) {',
    test: 'tests/policy.test.ts',
  },
  {
    name: 'bonus floor is not enforced',
    file: 'src/policy.ts',
    find: 'if (opp.bonusBps < policy.minBonusBps) {',
    replace: 'if (opp.bonusBps < 0) {',
    test: 'tests/policy.test.ts',
  },
  // Deploy guards: each one is removed and the chain-entry suite must go red.
  {
    name: 'deploy accepts an RPC on another chain',
    file: 'src/chains.ts',
    find: 'if (rpcChainId === expectedChainId) return undefined;',
    replace: 'if (rpcChainId >= 0) return undefined;',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy accepts a zero constructor address',
    file: 'src/chains.ts',
    find: 'if (zero.length === 0) return undefined;',
    replace: 'if (true) return undefined;',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy accepts a signer that is not the configured deployer',
    file: 'src/chains.ts',
    find: 'if (signer.toLowerCase() !== deployerAddress.toLowerCase()) {',
    replace: "if (signer.toLowerCase() === '0x0000000000000000000000000000000000000000') {",
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy accepts constructor addresses from another chain',
    file: 'src/chains.ts',
    find: 'if (got === undefined || want === undefined || got.toLowerCase() !== want.toLowerCase()) {',
    replace: 'if (got === undefined) {',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy ignores the gas floor',
    file: 'src/chains.ts',
    find: 'if (input.signerBalanceWei >= need) return undefined;',
    replace: 'if (input.signerBalanceWei >= 0n) return undefined;',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'gas floor is judged on the cold owner instead of the signer',
    file: 'src/chains.ts',
    find: 'signerBalanceWei: input.signerBalanceWei,',
    replace: 'signerBalanceWei: input.ownerBalanceWei,',
    test: 'tests/chains.test.ts',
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

console.log(`\nmutation check OK: ${MUTATIONS.length} mutations, every one caught by its test`);
