export const SCOUT_TARGETS_PATH: string;
export const SCOUT_TARGETS_SCHEMA: string;

export type ScoutAddressStatus = 'CONFIRMED' | 'FAILED-READ';

export interface ScoutEvidence {
  chainId: number;
  block: number;
  method: string;
  source: string;
  readAtPt: string;
}

export interface ConfirmedAddress {
  address: `0x${string}`;
  status: 'CONFIRMED';
  evidence: ScoutEvidence;
}

export interface FailedReadAddress {
  address: null;
  status: 'FAILED-READ';
  reason: string;
  fix: string;
  failedAtPt: string;
  candidateAddress?: `0x${string}`;
}

export type ScoutAddress = ConfirmedAddress | FailedReadAddress;

export interface ScoutApiSource {
  url: string;
  host?: string;
  status: ScoutAddressStatus;
  evidence?: { chainId?: number; block?: number; method: string; source: string; readAtPt: string };
  reason?: string;
  fix?: string;
  failedAtPt?: string;
}

export interface ScoutBorrowLog {
  chunkBlocks: number | null;
  scoutStartChunkBlocks: number | null;
  scoutMinChunkBlocks: number | null;
  fallbackHosts: string[];
  status: ScoutAddressStatus;
  evidence?: ScoutEvidence;
  reason?: string;
  fix?: string;
  failedAtPt?: string;
}

export interface ScoutFeeTiers {
  units: number[];
  tickSpacing: Record<string, number>;
  status: 'CONFIRMED';
  evidence: ScoutEvidence;
}

export interface EvmScoutEntry {
  chain: 'ethereum' | 'base' | 'arbitrum';
  family: 'evm';
  chainId: number;
  blockTimeSeconds: number;
  rpc: {
    callHosts: string[];
    logHosts: string[];
    status: 'CONFIRMED';
    evidence: ScoutEvidence;
  };
  borrowLog: ScoutBorrowLog;
  lending: {
    protocol: 'aave-v3';
    pool: ScoutAddress;
    dataProvider: ScoutAddress;
    oracle: ScoutAddress;
  };
  tokens: { WETH: ScoutAddress; USDC: ScoutAddress };
  venues: {
    uniswapV3Factory: ScoutAddress;
    uniswapV3Router: ScoutAddress;
    uniswapV3QuoterV2?: ScoutAddress;
    uniswapV4PoolManager?: ScoutAddress;
    balancerVault: ScoutAddress;
    balancerCollector?: ScoutAddress;
    morphoBlue?: ScoutAddress;
    compoundComet?: ScoutAddress;
    eulerEweth?: ScoutAddress;
    eulerEusdc?: ScoutAddress;
    uniswapV2Factory?: ScoutAddress;
    [key: string]: ScoutAddress | undefined;
  };
  uniswapV3FeeTiers: ScoutFeeTiers;
  apiSources: Record<string, ScoutApiSource>;
}

export interface SolanaVenue {
  id: string;
  kind: string;
  name: string;
  programId: string | null;
  status: ScoutAddressStatus;
  evidence?: { method: string; source: string; readAtPt: string };
  reason?: string;
  fix?: string;
  failedAtPt?: string;
}

export interface SolanaScoutEntry {
  chain: 'solana';
  family: 'solana';
  chainId: string;
  chainIdKind: 'genesis-hash';
  rpc: {
    env: 'SOL_RPC';
    url: string;
    host: string;
    status: 'CONFIRMED';
    evidence: { method: string; source: string; slot: number; readAtPt: string };
  };
  apiSources: { jupiterQuote: ScoutApiSource };
  tokens: Record<'SOL' | 'USDC', { mint: string; decimals: number; status: 'CONFIRMED'; evidence: { method: string; source: string; readAtPt: string } }>;
  venues: SolanaVenue[];
}

export type ScoutEntry = EvmScoutEntry | SolanaScoutEntry;

export interface ScoutRegistry {
  schema: string;
  purpose: string;
  entries: ScoutEntry[];
}

export function validateScoutTargets(doc: unknown): ScoutRegistry;
export function loadScoutTargets(root?: string): ScoutRegistry;
export function scoutTargetsRegistry(): ScoutRegistry;
export function evmScoutTargets(chainId: number): EvmScoutEntry;
export function solanaScoutTargets(): SolanaScoutEntry;
export function assertScoutChain(entry: EvmScoutEntry, rpcChainId: number): void;
export function requireConfirmed(place: ScoutAddress, what: string, chain: string): ConfirmedAddress;
