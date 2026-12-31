// PURPOSE: Operator script that runs loop for aave-keeper-base.
/**
 * The loop, from the operator's side.
 *
 *   npm run loop              read the open instructions for block_recovery and print them
 *   npm run loop -- --write   also write one heartbeat and one test row of each kind, then read them back
 *
 * Nothing here signs, sends or touches the contract. It is the prove-it command
 * for `docs/LOOP.md`. When the URL or the key is not in the environment it says
 * so and writes nothing: a fake row is worse than a missing one.
 */
import { LOOP_PROJECT, emit, keeperVersion, readInstructions, type LoopInstruction } from '../src/loop.js';

const write = process.argv.includes('--write');

function show(rows: readonly LoopInstruction[]): void {
  console.log(`loop: ${rows.length} open instruction(s) for ${LOOP_PROJECT}`);
  for (const row of rows) {
    const id = row.id === undefined ? '?' : String(row.id);
    const subject = typeof row.subject === 'string' ? row.subject : '';
    const body =
      typeof row.instruction === 'string'
        ? row.instruction
        : typeof row.text === 'string'
          ? row.text
          : JSON.stringify(row);
    console.log(`  #${id}${subject === '' ? '' : ` ${subject}`} — ${body}`);
  }
}

async function main(): Promise<void> {
  const first = await readInstructions(LOOP_PROJECT);
  if (!first.ok) {
    console.log(`loop: NOT CONNECTED — ${first.reason}`);
    console.log('loop: no row was written and no instruction was read.');
    console.log('loop: set the Supabase URL and key in the environment, then run this again.');
    process.exitCode = 1;
    return;
  }
  show(first.rows);

  if (!write) return;

  const heartbeat = await emit(LOOP_PROJECT, 'heartbeat', 'info', process.env.FLASH_LIQUIDATOR ?? 'no-contract', {
    contract: process.env.FLASH_LIQUIDATOR ?? null,
    chainId: 8453,
    operator: process.env.OPERATOR_ADDRESS ?? null,
    version: keeperVersion(),
    test: false,
  });
  console.log(`loop: heartbeat ${heartbeat.ok ? 'written' : `not written — ${heartbeat.reason}`}`);

  const tests: readonly { kind: string; severity: 'info' | 'warn' | 'fatal'; subject: string; detail: Record<string, unknown> }[] = [
    {
      kind: 'fill',
      severity: 'info',
      subject: 'test fill',
      detail: { test: true, txHash: null, path: 'WETH>USDC', amountIn: '1', amountOut: '1', gasUsed: '0', profit: '0' },
    },
    {
      kind: 'revert',
      severity: 'warn',
      subject: 'test revert',
      detail: { test: true, txHash: null, reason: 'test row: no transaction was sent', twoRevertRule: 'first of two: the route pauses for 2 s' },
    },
    {
      kind: 'gas_top_up',
      severity: 'info',
      subject: 'test top-up',
      detail: { test: true, balanceAfterWei: '0' },
    },
    {
      kind: 'stopped',
      severity: 'fatal',
      subject: 'test stop',
      detail: { test: true, reason: 'test row: the keeper was not running' },
    },
  ];

  for (const row of tests) {
    const result = await emit(LOOP_PROJECT, row.kind, row.severity, row.subject, row.detail);
    console.log(`loop: ${row.kind} ${result.ok ? 'written' : `not written — ${result.reason}`}`);
  }

  const again = await readInstructions(LOOP_PROJECT);
  if (!again.ok) {
    console.log(`loop: cannot read the rows back: ${again.reason}`);
    process.exitCode = 1;
    return;
  }
  console.log(`loop: read back ${again.rows.length} open instruction(s) after the write`);
  console.log('loop: nothing was signed and nothing was sent');
}

main().catch((err: unknown) => {
  console.error(`loop: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
  process.exitCode = 1;
});
