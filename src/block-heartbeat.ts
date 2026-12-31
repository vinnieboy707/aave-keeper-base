// PURPOSE: Block heartbeat scheduler.
/**
 * Block heartbeat scheduler.
 *
 * One new block on any watched chain triggers one all-chain sweep. Each chain
 * polls on its own staggered cadence, so a Base block does not wait for an
 * Ethereum slot. While a sweep is running, newer heads are coalesced into the
 * next sweep; a repeated block number is a duplicate and is ignored. Every
 * sweep records its heads, trigger, compute time and the chosen off-chain
 * budget so a slow sweep is visible, never quiet.
 *
 * The cadence figures are research inputs, not a guarantee of inclusion:
 *   Ethereum 12 s slots; Base 200 ms blocks; Arbitrum ~250 ms nominal L2 blocks
 *   (Solidity block.number is the L1 block; block.timestamp is L2 time); Solana
 *   ~200 ms target slots after reduced slot times, with empty slots possible.
 * Sources are listed in docs/research/block-heartbeat-2026-12-27.md.
 */
export type HeartbeatChain = 'ethereum' | 'base' | 'arbitrum' | 'solana';

export interface ChainBlockProfile {
  chain: HeartbeatChain;
  nominalBlockMs: number;
  staggerOffsetMs: number;
  blockNumberMeaning: string;
  source: string;
}

export const HEARTBEAT_CHAINS: readonly HeartbeatChain[] = ['ethereum', 'base', 'arbitrum', 'solana'];

export const CHAIN_BLOCK_PROFILES: Readonly<Record<HeartbeatChain, ChainBlockProfile>> = {
  ethereum: {
    chain: 'ethereum',
    nominalBlockMs: 12_000,
    staggerOffsetMs: 150,
    blockNumberMeaning: 'L1 execution block',
    source: 'https://ethereum.org/developers/docs/blocks',
  },
  base: {
    chain: 'base',
    nominalBlockMs: 200,
    staggerOffsetMs: 0,
    blockNumberMeaning: 'Base L2 block',
    source: 'https://docs.base.org/upgrades/denim/200ms-blocks',
  },
  arbitrum: {
    chain: 'arbitrum',
    nominalBlockMs: 250,
    staggerOffsetMs: 50,
    blockNumberMeaning: 'block.number is the L1 block; block.timestamp is L2 time',
    source: 'https://docs.arbitrum.io/arbitrum-essentials/arbitrum-vs-ethereum/block-numbers-and-time',
  },
  solana: {
    chain: 'solana',
    nominalBlockMs: 200,
    staggerOffsetMs: 100,
    blockNumberMeaning: 'slot; empty slots are possible and getBlockTime is estimated',
    source: 'https://solana.com/en/upgrades/reduced-slot-times',
  },
};

/** Chosen off-chain compute budgets in milliseconds. A measured sweep over its budget is marked slow. */
export const OFFCHAIN_COMPUTE_BUDGET_MS: Readonly<Record<HeartbeatChain, number>> = {
  ethereum: 1000,
  base: 60,
  arbitrum: 80,
  solana: 60,
};

export interface BlockObservation {
  chain: HeartbeatChain;
  blockNumber: number | string;
  observedAt: number;
}

export interface HeartbeatHead {
  chain: HeartbeatChain;
  block: string;
  observedAt: number;
}

export interface SweepPlan {
  sweepId: string;
  triggerChain: HeartbeatChain;
  triggerBlock: string;
  heads: HeartbeatHead[];
  plannedAt: number;
  budgetMs: number;
}

export interface SweepOutcome {
  ok: boolean;
  error?: string;
}

export interface SweepResult {
  sweepId: string;
  triggerChain: HeartbeatChain;
  triggerBlock: string;
  heads: HeartbeatHead[];
  startedAt: number;
  finishedAt: number;
  computeMs: number;
  budgetMs: number;
  withinBudget: boolean;
  ok: boolean;
  error?: string;
  coalescedBlocks: number;
}

export interface AcceptResult {
  accepted: boolean;
  duplicate: boolean;
  reason?: string;
  sweep?: SweepPlan;
}

export interface FinishResult {
  result: SweepResult;
  next?: SweepPlan;
}

export interface HeartbeatGateSnapshot {
  running: boolean;
  activeSweepId?: string;
  pendingHeads: HeartbeatHead[];
  lastSeen: Partial<Record<HeartbeatChain, string>>;
  sweepsStarted: number;
  sweepsFinished: number;
  duplicateBlocks: number;
  coalescedBlocks: number;
  lastResult?: SweepResult;
}

function isChain(value: unknown): value is HeartbeatChain {
  return typeof value === 'string' && (HEARTBEAT_CHAINS as readonly string[]).includes(value);
}

function headKey(chain: HeartbeatChain, block: string): string {
  return `${chain}:${block}`;
}

/** Delay before the next poll of one chain. The first poll uses the chain's stagger offset. */
export function nextPollDelayMs(chain: HeartbeatChain, nowMs: number, lastPollMs?: number): number {
  if (!isChain(chain)) throw new Error(`unknown heartbeat chain ${String(chain)}`);
  const profile = CHAIN_BLOCK_PROFILES[chain];
  if (lastPollMs === undefined) return Math.max(0, profile.staggerOffsetMs);
  const due = lastPollMs + profile.nominalBlockMs;
  return Math.max(0, due - nowMs);
}

export function heartbeatBudgetMs(chain: HeartbeatChain): number {
  if (!isChain(chain)) throw new Error(`unknown heartbeat chain ${String(chain)}`);
  return OFFCHAIN_COMPUTE_BUDGET_MS[chain];
}

export function withinComputeBudget(computeMs: number, triggerChain: HeartbeatChain): boolean {
  if (!Number.isFinite(computeMs) || computeMs < 0) return false;
  return computeMs <= heartbeatBudgetMs(triggerChain);
}

/**
 * Accepts block observations and opens one all-chain sweep at a time.
 * A head that arrives during a sweep is kept for the next sweep.
 */
export class BlockHeartbeatGate {
  private readonly seen = new Map<HeartbeatChain, string>();
  private readonly pending = new Map<HeartbeatChain, HeartbeatHead>();
  private active?: SweepPlan;
  private sweepsStarted = 0;
  private sweepsFinished = 0;
  private duplicateBlocks = 0;
  private coalescedBlocks = 0;
  private lastResult?: SweepResult;

  acceptBlock(observation: BlockObservation): AcceptResult {
    if (!isChain(observation.chain)) {
      return { accepted: false, duplicate: false, reason: `unknown chain ${String(observation.chain)}` };
    }
    const block = String(observation.blockNumber).trim();
    if (block === '') return { accepted: false, duplicate: false, reason: 'block number is empty' };
    if (!Number.isFinite(observation.observedAt)) {
      return { accepted: false, duplicate: false, reason: 'observedAt must be a finite epoch millisecond' };
    }
    const key = headKey(observation.chain, block);
    if (this.seen.get(observation.chain) === key) {
      this.duplicateBlocks += 1;
      return { accepted: false, duplicate: true, reason: `duplicate block ${block} on ${observation.chain}` };
    }
    this.seen.set(observation.chain, key);
    this.pending.set(observation.chain, { chain: observation.chain, block, observedAt: observation.observedAt });
    if (this.active !== undefined) {
      this.coalescedBlocks += 1;
      this.chainCoalesced += 1;
      return { accepted: true, duplicate: false, reason: 'coalesced for the next sweep while a sweep is running' };
    }
    const sweep = this.startSweep(observation.chain, block, observation.observedAt);
    return { accepted: true, duplicate: false, sweep };
  }

  private startSweep(triggerChain: HeartbeatChain, triggerBlock: string, at: number): SweepPlan {
    this.sweepsStarted += 1;
    const heads = [...this.pending.values()].sort((a, b) => a.chain.localeCompare(b.chain));
    this.pending.clear();
    const plan: SweepPlan = {
      sweepId: `sweep-${String(this.sweepsStarted).padStart(6, '0')}`,
      triggerChain,
      triggerBlock,
      heads,
      plannedAt: at,
      budgetMs: heartbeatBudgetMs(triggerChain),
    };
    this.active = plan;
    return plan;
  }

  /** Finish the running sweep. Newer heads queued during the run open the next sweep at once. */
  finishSweep(finishedAt: number, outcome: SweepOutcome): FinishResult {
    const active = this.active;
    if (active === undefined) throw new Error('REFUSED finishSweep called with no running sweep');
    if (!Number.isFinite(finishedAt) || finishedAt < active.plannedAt) {
      throw new Error('REFUSED finishSweep time is before the sweep started');
    }
    const computeMs = finishedAt - active.plannedAt;
    const result: SweepResult = {
      sweepId: active.sweepId,
      triggerChain: active.triggerChain,
      triggerBlock: active.triggerBlock,
      heads: active.heads,
      startedAt: active.plannedAt,
      finishedAt,
      computeMs,
      budgetMs: active.budgetMs,
      withinBudget: withinComputeBudget(computeMs, active.triggerChain),
      ok: outcome.ok,
      coalescedBlocks: this.chainCoalesced,
      ...(outcome.error === undefined ? {} : { error: outcome.error }),
    };
    this.sweepsFinished += 1;
    this.lastResult = result;
    this.active = undefined;
    this.chainCoalesced = 0;
    if (this.pending.size === 0) return { result };
    const nextHeads = [...this.pending.values()].sort((a, b) => a.chain.localeCompare(b.chain));
    const trigger = nextHeads[0];
    if (trigger === undefined) return { result };
    const next = this.startSweep(trigger.chain, trigger.block, finishedAt);
    return { result, next };
  }

  private chainCoalesced = 0;

  snapshot(): HeartbeatGateSnapshot {
    const lastSeen: Partial<Record<HeartbeatChain, string>> = {};
    for (const [chain, key] of this.seen) lastSeen[chain] = key.slice(chain.length + 1);
    const pendingHeads = [...this.pending.values()].sort((a, b) => a.chain.localeCompare(b.chain));
    return {
      running: this.active !== undefined,
      ...(this.active === undefined ? {} : { activeSweepId: this.active.sweepId }),
      pendingHeads,
      lastSeen,
      sweepsStarted: this.sweepsStarted,
      sweepsFinished: this.sweepsFinished,
      duplicateBlocks: this.duplicateBlocks,
      coalescedBlocks: this.coalescedBlocks,
      ...(this.lastResult === undefined ? {} : { lastResult: this.lastResult }),
    };
  }
}

/** One pair edge used for multihop cycle discovery. Symbols are compared inside one chain. */
export interface TokenPairEdge {
  pairId: string;
  chain: string;
  a: string;
  b: string;
}

export interface TokenCycle {
  chain: string;
  start: string;
  path: string[];
  pairIds: string[];
  hops: number;
}

/**
 * Find simple same-chain token cycles of 3 or 4 hops among the configured pairs.
 * This finds candidates only: a candidate is not a quote and never counts as a
 * proven opportunity until every leg is quoted and the eight-term net is above zero.
 */
export function discoverTokenCycles(edges: readonly TokenPairEdge[], minHops = 3, maxHops = 4): TokenCycle[] {
  const min = Math.max(3, minHops);
  const max = Math.max(min, Math.min(4, maxHops));
  const byChain = new Map<string, TokenPairEdge[]>();
  for (const edge of edges) {
    if (edge.a === edge.b) continue;
    const list = byChain.get(edge.chain) ?? [];
    list.push(edge);
    byChain.set(edge.chain, list);
  }
  const out: TokenCycle[] = [];
  const seen = new Set<string>();
  for (const [chain, chainEdges] of [...byChain.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const adjacency = new Map<string, Array<{ to: string; pairId: string }>>();
    const tokens = new Set<string>();
    for (const edge of [...chainEdges].sort((a, b) => a.pairId.localeCompare(b.pairId))) {
      tokens.add(edge.a);
      tokens.add(edge.b);
      const left = adjacency.get(edge.a) ?? [];
      left.push({ to: edge.b, pairId: edge.pairId });
      adjacency.set(edge.a, left);
      const right = adjacency.get(edge.b) ?? [];
      right.push({ to: edge.a, pairId: edge.pairId });
      adjacency.set(edge.b, right);
    }
    for (const row of adjacency.values()) row.sort((a, b) => a.to.localeCompare(b.to) || a.pairId.localeCompare(b.pairId));
    const walk = (start: string, current: string, path: string[], pairIds: string[]): void => {
      for (const edge of adjacency.get(current) ?? []) {
        if (edge.to === start) {
          if (path.length < min) continue;
          const next = path[1];
          const last = path[path.length - 1];
          if (next === undefined || last === undefined) continue;
          if (start !== [...path].sort()[0]) continue;
          if (!(next < last)) continue;
          const key = `${chain}:${path.join('>')}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ chain, start, path: [...path, start], pairIds: [...pairIds, edge.pairId], hops: path.length });
          continue;
        }
        if (path.length >= max || path.includes(edge.to)) continue;
        walk(start, edge.to, [...path, edge.to], [...pairIds, edge.pairId]);
      }
    };
    for (const token of [...tokens].sort()) walk(token, token, [token], []);
  }
  return out;
}

export function formatTokenCycle(cycle: TokenCycle): string {
  return `${cycle.chain} ${cycle.hops}-hop ${cycle.path.join(' -> ')} via ${cycle.pairIds.join(' ; ')} (candidate: needs a quote on every leg)`;
}
