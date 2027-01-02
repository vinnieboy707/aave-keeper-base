// PURPOSE: Pure cursor and range logic for scripts/backfill-liquidations.ts so a re-run resumes from the last scanned block.
/**
 * Backfill cursor helpers.
 *
 * `keeper.liquidation_backfill_cursor` stores, per chain, the range that was
 * started (`from_block`), the last block fully scanned (`to_block`) and the
 * status (`running`, `complete` or `failed`). A re-run resumes at
 * `to_block + 1` so the already scanned range is not read again.
 */

export type BackfillCursorStatus = 'running' | 'complete' | 'failed';

export interface BackfillCursor {
  chain: string;
  chain_id: number;
  from_block: number | string;
  to_block: number | string;
  status: string;
}

export interface BackfillRange {
  /** First block to scan this run. May be greater than toBlock when nothing is left. */
  fromBlock: number;
  /** Last block to scan this run. */
  toBlock: number;
  /** True when the range starts after an existing cursor instead of the default window. */
  resumed: boolean;
}

export interface BackfillCursorUpdate {
  chain: string;
  chain_id: number;
  from_block: number;
  to_block: number;
  status: BackfillCursorStatus;
  updated_at: string;
}

/**
 * Decides the block range for one chain.
 *
 * An explicit --from-block always wins and restarts at that block. Otherwise
 * the range starts after the last scanned block in the cursor, never earlier
 * than the default lookback window. A failed scan keeps its last scanned block
 * so the next run resumes there too.
 */
export function resolveBackfillRange(input: {
  defaultFrom: number;
  requestedFrom: number | null;
  toBlock: number;
  cursor: BackfillCursor | null;
}): BackfillRange {
  const defaultFrom = Math.max(0, Math.floor(input.defaultFrom));
  const toBlock = Math.floor(input.toBlock);
  if (input.requestedFrom !== null) {
    return { fromBlock: Math.max(0, Math.floor(input.requestedFrom)), toBlock, resumed: false };
  }
  if (input.cursor === null) {
    return { fromBlock: defaultFrom, toBlock, resumed: false };
  }
  const lastScanned = Number(input.cursor.to_block);
  if (!Number.isFinite(lastScanned)) {
    return { fromBlock: defaultFrom, toBlock, resumed: false };
  }
  const next = Math.floor(lastScanned) + 1;
  if (next <= defaultFrom) {
    return { fromBlock: defaultFrom, toBlock, resumed: false };
  }
  return { fromBlock: next, toBlock, resumed: true };
}

/** Builds the cursor row to upsert. `lastScannedBlock` is the last fully scanned block, or `fromBlock - 1` before any chunk. */
export function advanceCursor(input: {
  chain: string;
  chainId: number;
  fromBlock: number;
  lastScannedBlock: number;
  status: BackfillCursorStatus;
  nowMs?: number;
}): BackfillCursorUpdate {
  return {
    chain: input.chain,
    chain_id: input.chainId,
    from_block: input.fromBlock,
    to_block: input.lastScannedBlock,
    status: input.status,
    updated_at: new Date(input.nowMs ?? Date.now()).toISOString(),
  };
}
