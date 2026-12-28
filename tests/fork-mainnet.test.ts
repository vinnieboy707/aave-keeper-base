/**
 * The mainnet fork rehearsal's own gate: it must refuse to look like a pass.
 *
 * `npm run fork:mainnet` moves money on a fork, so it cannot run inside the unit
 * suite. What can run here is its front door: with no fork URL it exits non-zero
 * and names the variable and the command, so a run that never reached a fork can
 * never be reported as a green rehearsal. The second test holds the one command
 * to its promise: `test:fork` names the mainnet suite.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { flashLiquidatorAbi } from '../src/abi.js';
import { chainEntry } from '../src/chains.js';

const SCRIPT = 'scripts/fork-mainnet.ts';
const HARNESS = 'scripts/test-fork.mjs';

describe('the mainnet fork rehearsal', () => {
  it('refuses to run without a fork URL, and names the variable and the command', () => {
    const env = { ...process.env };
    delete env.MAINNET_FORK_RPC_URL;
    const result = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT], { encoding: 'utf8', env, timeout: 60_000 });
    assert.equal(result.status, 1, 'a rehearsal with no fork must not exit 0');
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    assert.match(output, /SKIPPED: MAINNET_FORK_RPC_URL is not set/);
    assert.match(output, /MAINNET_FORK_RPC_URL=.*npm run fork:mainnet/);
    assert.doesNotMatch(output, /PASSED/);
  });

  it('is wired into npm run test:fork, and names both forks', () => {
    const harness = readFileSync(HARNESS, 'utf8');
    assert.match(harness, /npm', \['run', 'fork:mainnet'\]/);
    assert.match(harness, /MAINNET_FORK_RPC_URL/);
    assert.match(harness, /FORK_RPC_URL/);
    assert.match(harness, /SKIPPED: neither FORK_RPC_URL nor MAINNET_FORK_RPC_URL is set/);
    assert.match(harness, /ARBITRUM_FORK_RPC_URL/);
    assert.match(harness, /UniversalLiquidationArbitrum\.fork\.t\.sol/);
    assert.match(harness, /LenderConformanceMainnet\.fork\.t\.sol/);
  });

  it('targets the contract the chain entry names, with the ABI the keeper signs', () => {
    const text = readFileSync(SCRIPT, 'utf8');
    const mainnet = chainEntry(1);
    assert.ok(text.includes(mainnet.flashLiquidator), `${SCRIPT} does not name ${mainnet.flashLiquidator}`);
    assert.ok(text.includes(mainnet.pool), `${SCRIPT} does not name the Aave pool ${mainnet.pool}`);
    assert.ok(
      flashLiquidatorAbi.some((entry) => entry.type === 'function' && entry.name === 'liquidate'),
      'the ABI the rehearsal signs with has no liquidate function',
    );
  });

  it('holds the rehearsal to its assertions: the profit, the owner and the empty contract', () => {
    const text = readFileSync(SCRIPT, 'utf8');
    for (const line of [
      "if (ownerAfter - ownerBefore !== event.profit)",
      "if (contractAfter !== 0n)",
      "if (event.profit === 0n)",
      "import { loadPolicy } from '../src/policy.js';",
      "const policy = loadPolicy();",
      "const marginUsd8 = BigInt(Math.round(policy.minProfitOverGasUsd * 100_000_000));",
      "if (netProfitUsd < gasUsd + marginUsd8) {",
      "fail(`the liquidation net after gas is below the floor: net $${usd(netProfitUsd)} < gas $${usd(gasUsd)} + margin $${usd(marginUsd8)}`);",
      "if (receipt.status !== 'success')",
      "if (pathAllowed !== true)",
    ]) {
      assert.ok(text.includes(line), `${SCRIPT} does not assert: ${line}`);
    }
  });

  it('reads receipt gas, profit and the owner credit before it prints a pass', () => {
    const text = readFileSync(SCRIPT, 'utf8');
    for (const line of [
      'const receipt = await client.waitForTransactionReceipt({ hash });',
      'gas used ${receipt.gasUsed}  gas price ${receipt.effectiveGasPrice} wei',
      'const gasCost = receipt.gasUsed * receipt.effectiveGasPrice;',
      'const event = liquidated.args;',
      'const ownerBefore = await readLiquidator({',
      'const ownerAfter = await readLiquidator({',
      "args: [EXPECTED_OWNER],",
      'const profitUsd = (event.profit * debtPrice) / 10n ** BigInt(debtReserve.decimals);',
      'const gasUsd = (gasCost * debtPrice) / 10n ** 18n;',
      'const netProfitUsd = profitUsd - gasUsd;',
      'net after gas       $${usd(netProfitUsd)}',
      'owner balance       ${ownerBefore} -> ${ownerAfter} ${debtReserve.symbol} (delta ${ownerAfter - ownerBefore})',
    ]) {
      assert.ok(text.includes(line), `${SCRIPT} does not read the proof field: ${line}`);
    }
    // The owner credit is read for the contract owner before and after the send,
    // not computed from the event alone.
    assert.equal((text.match(/args: \[EXPECTED_OWNER\],/g) ?? []).length >= 2, true, `${SCRIPT} must read the owner balance twice`);
  });
});
