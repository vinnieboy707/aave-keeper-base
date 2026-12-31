// PURPOSE: Lender rules, pair rows and the rule-filtered scan over both directions.
/**
 * Lender rules, pair rows and the rule-filtered scan over both directions.
 *
 * Read-only: this module never signs, sends, reads a key or changes a contract.
 * Every row it consumes carries its own source and California read time. A
 * lender enters a chain's ranking only when the contract path exists, the chain
 * enables that provider id, the lender document supports the chain, the fee is
 * known or measured, and a live read shows the lender holds the debt asset.
 * Everything that fails a rule is returned with a named reason, never dropped.
 */
export type ChainName = 'ethereum' | 'base' | 'arbitrum';
export const LENDER_CHAINS: readonly ChainName[] = ['ethereum', 'base', 'arbitrum'];

export type LenderRuleStatus = 'supported' | 'refused' | 'not_a_lender';
export type LenderFeeStatus = 'known' | 'unknown';

export interface LenderDocRule {
  providerId: number;
  matrixId: string;
  name: string;
  supportedChains: ChainName[];
  callback: string;
  repayment: string;
  feeFormula: string;
  contractPath: string;
  docUrl: string;
  docReadAtPt: string;
  status: LenderRuleStatus;
  reason?: string;
}

export interface TokenCapacity {
  symbol: string;
  token: string;
  decimals: number | null;
  raw: string | null;
  capacity: number | null;
  capacityUsd: number | null;
  status: 'OK' | 'FAILED' | 'UNSUPPORTED';
  source: string;
  readAtPt: string;
  reason?: string;
}

export interface LenderInstance {
  address: string;
  kind: 'protocol' | 'pool' | 'pair' | 'vault';
  pair?: string;
  feeBps: number | null;
  feeStatus: LenderFeeStatus;
  feeSource: string;
  feeReadAtPt: string;
  capacities: TokenCapacity[];
}

export interface LenderChainRow {
  providerId: number;
  name: string;
  chain: ChainName;
  enabledByConfig: boolean;
  ruleStatus: LenderRuleStatus;
  supportedOnChain: boolean;
  eligible: boolean;
  reason?: string;
  instances: LenderInstance[];
  source: string;
  readAtPt: string;
}

export interface PairRow {
  id: string;
  chain: ChainName;
  venue: string;
  venueKind: string;
  pair: string;
  tokenA: { symbol: string; address: string };
  tokenB: { symbol: string; address: string };
  pool: string;
  feeBps: number | null;
  liquidity: string | null;
  source: string;
  readAtPt: string;
  status: 'OK' | 'FAILED';
  reason?: string;
}

export interface ChainLenderData {
  chain: ChainName;
  chainId: number;
  block: number;
  host: string;
  readAtPt: string;
  enabledProviders: number[];
  pairCount: number;
  lenderRows: LenderChainRow[];
  pairs: PairRow[];
  counts: {
    pairs: number;
    byVenue: Record<string, number>;
    lendersEligible: number;
    lenderNamesEligible: string[];
    lendersRejected: number;
  };
}

export interface LenderPairData {
  schema: 'lender-pair-rules/v1';
  generatedAtPt: string;
  readOnly: true;
  source: string;
  lenders: LenderDocRule[];
  chains: Record<ChainName, ChainLenderData>;
  scan: {
    notionalUsd: number;
    directions: 2;
    pairRowsScanned: number;
    combinationsEvaluated: number;
    combinationsEligible: number;
    combinationsRejected: number;
    countsByChain: Record<ChainName, { pairs: number; venues: number; lenders: number }>;
    countsByLender: Record<string, { name: string; eligiblePairs: number; rejectedPairs: number }>;
    workedExample: WorkedExample;
  };
}

export interface DirectionCandidate {
  providerId: number;
  name: string;
  instanceAddress: string;
  pair?: string;
  feeBps: number;
  capacity: number;
  capacityUsd: number | null;
  feeSource: string;
  source: string;
  readAtPt: string;
  venueFeeBps: number;
  netBps: number;
  netUsd: number;
}

export interface DirectionRejection {
  providerId: number;
  name: string;
  reason: string;
  detail: string;
}

export interface DirectionScan {
  pairId: string;
  chain: ChainName;
  pair: string;
  direction: string;
  debtSymbol: string;
  debtToken: string;
  venue: string;
  venueFeeBps: number;
  candidates: DirectionCandidate[];
  rejected: DirectionRejection[];
}

export interface WorkedExample {
  chain: ChainName;
  pair: PairRow;
  notionalUsd: number;
  directions: DirectionScan[];
}

const PT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? PST$/;

function tokAddr(value: string): string {
  return value.toLowerCase();
}

export function findRule(data: LenderPairData, providerId: number): LenderDocRule | undefined {
  return data.lenders.find((rule) => rule.providerId === providerId);
}

/**
 * Validates the generated data against the contract provider ids, the chain
 * config enabled lists and the fee/read-time rules. Returns every violation.
 */
export function validateLenderPairData(
  data: LenderPairData,
  contractText: string,
  chainConfigs: Record<ChainName, { configureUniversal?: { providers?: number[] } }>,
): string[] {
  const failures: string[] = [];
  const contractIds = new Set(
    Array.from(contractText.matchAll(/uint8 (?:public|internal) constant PROVIDER_\w+ = (\d+);/g), (m) => Number(m[1])),
  );
  if (contractIds.size !== 18) failures.push(`contract defines ${contractIds.size} PROVIDER_ ids, expected 18`);
  if (data.lenders.length !== 18) failures.push(`data has ${data.lenders.length} lender rules, expected 18`);
  for (let id = 1; id <= 18; id += 1) {
    const rule = data.lenders.find((entry) => entry.providerId === id);
    if (rule === undefined) {
      failures.push(`provider id ${id} has no lender rule row`);
      continue;
    }
    if (!contractIds.has(id)) failures.push(`provider id ${id} is not wired in contracts/FlashLiquidator.sol`);
    if (rule.status === 'refused' && rule.providerId !== 10) failures.push(`provider ${id} carries refused status`);
    if (rule.providerId === 10 && rule.status !== 'refused') {
      failures.push('provider id 10 (dYdX Solo) must stay refused: contract reverts UnsupportedProvider');
    }
    if (rule.providerId === 5 && rule.status !== 'not_a_lender') {
      failures.push('provider id 5 (Compound V3 Comet) must stay not_a_lender: docs show no flashLoan');
    }
    if (!PT_RE.test(rule.docReadAtPt)) failures.push(`provider ${id} docReadAtPt is not California time`);
    if (!/^https:\/\//.test(rule.docUrl)) failures.push(`provider ${id} docUrl must be https`);
    if (rule.callback.trim() === '') failures.push(`provider ${id} callback is empty`);
    if (rule.repayment.trim() === '') failures.push(`provider ${id} repayment rule is empty`);
    if (rule.feeFormula.trim() === '') failures.push(`provider ${id} fee formula is empty`);
    if (rule.contractPath.trim() === '') failures.push(`provider ${id} contract path is empty`);
  }
  for (const chain of LENDER_CHAINS) {
    const chainData = data.chains[chain];
    if (chainData === undefined) {
      failures.push(`chain ${chain} is missing from the data`);
      continue;
    }
    const enabled = chainConfigs[chain]?.configureUniversal?.providers;
    if (!Array.isArray(enabled)) {
      failures.push(`config/chains/${chain}.json has no configureUniversal.providers`);
      continue;
    }
    for (const id of enabled) {
      const row = chainData.lenderRows.find((entry) => entry.providerId === id);
      if (row === undefined) {
        failures.push(`${chain}: enabled wired provider ${id} has no lender row (missing wired lender)`);
        continue;
      }
      const rule = findRule(data, id);
      if (rule === undefined) failures.push(`${chain}: enabled provider ${id} has no doc rule`);
      else if (row.ruleStatus !== rule.status) failures.push(`${chain}: provider ${id} ruleStatus disagrees with its rule`);
    }
    for (const row of chainData.lenderRows) {
      if (row.eligible) {
        if (row.ruleStatus !== 'supported') failures.push(`${chain}: provider ${row.providerId} is eligible while ${row.ruleStatus}`);
        if (!row.enabledByConfig) failures.push(`${chain}: provider ${row.providerId} is eligible while not enabled on chain`);
        if (!row.supportedOnChain) failures.push(`${chain}: provider ${row.providerId} is eligible while not supported on chain`);
        if (row.reason !== undefined) failures.push(`${chain}: eligible provider ${row.providerId} carries a rejection reason`);
        const hasFee = row.instances.some((inst) => inst.feeStatus === 'known' && inst.feeBps !== null);
        if (!hasFee) failures.push(`${chain}: provider ${row.providerId} is eligible while its fee is unknown`);
      } else if (row.reason === undefined || row.reason.trim() === '') {
        failures.push(`${chain}: rejected provider ${row.providerId} has no reason`);
      }
      for (const inst of row.instances) {
        if (!PT_RE.test(inst.feeReadAtPt)) failures.push(`${chain}: provider ${row.providerId} feeReadAtPt is not California time`);
        if (inst.feeStatus === 'unknown' && inst.feeBps !== null) {
          failures.push(`${chain}: provider ${row.providerId} has feeStatus unknown with a numeric fee`);
        }
        if (inst.feeStatus === 'known' && (inst.feeBps === null || !Number.isFinite(inst.feeBps))) {
          failures.push(`${chain}: provider ${row.providerId} has feeStatus known with no finite fee`);
        }
        for (const cap of inst.capacities) {
          if (!PT_RE.test(cap.readAtPt)) failures.push(`${chain}: provider ${row.providerId} capacity readAtPt is not California time`);
          if (cap.status === 'OK' && (cap.capacity === null || cap.capacity < 0)) {
            failures.push(`${chain}: provider ${row.providerId} has an OK capacity with no number`);
          }
          if (cap.status !== 'OK' && cap.capacity !== null) {
            failures.push(`${chain}: provider ${row.providerId} has a non-OK capacity with a number`);
          }
        }
      }
    }
    if (!Array.isArray(chainData.pairs) || chainData.pairs.length === 0) {
      failures.push(`${chain}: pair list is empty`);
    }
    for (const pair of chainData.pairs) {
      if (pair.source.trim() === '') failures.push(`${chain}: pair ${pair.id} has no source`);
      if (!PT_RE.test(pair.readAtPt)) failures.push(`${chain}: pair ${pair.id} readAtPt is not California time`);
      if (!/^0x[0-9a-fA-F]{40}$/.test(pair.pool)) failures.push(`${chain}: pair ${pair.id} has no pool address`);
      if (pair.status === 'OK' && (pair.feeBps === null || !Number.isFinite(pair.feeBps))) {
        failures.push(`${chain}: pair ${pair.id} is OK with no fee`);
      }
      if (pair.status === 'FAILED' && (pair.reason ?? '').trim() === '') {
        failures.push(`${chain}: FAILED pair ${pair.id} has no reason`);
      }
    }
  }
  return failures;
}

/**
 * Ranks every enabled lender for one debt asset at a notional. Refused and
 * not-a-lender rows, unknown fees, missing assets, hooked vaults and short live
 * capacity are rejected with a stable reason. Matched rows are ordered by fee,
 * then by live capacity, then by name.
 */
export function rankLendersForDebt(input: {
  chain: ChainName;
  debtSymbol: string;
  chainData: ChainLenderData;
  notionalUsd: number;
  venueFeeBps: number;
}): { candidates: DirectionCandidate[]; rejected: DirectionRejection[] } {
  const { chain, debtSymbol, chainData, notionalUsd, venueFeeBps } = input;
  const candidates: DirectionCandidate[] = [];
  const rejected: DirectionRejection[] = [];
  const wanted = debtSymbol.toLowerCase();
  for (const row of chainData.lenderRows) {
    const name = row.name;
    if (row.ruleStatus === 'refused') {
      rejected.push({
        providerId: row.providerId,
        name,
        reason: 'refused-by-contract',
        detail: row.reason ?? 'the contract refuses this provider with UnsupportedProvider',
      });
      continue;
    }
    if (row.ruleStatus === 'not_a_lender') {
      rejected.push({
        providerId: row.providerId,
        name,
        reason: 'not-a-flash-lender',
        detail: row.reason ?? 'the lender docs state no flash-loan function',
      });
      continue;
    }
    if (!row.supportedOnChain) {
      rejected.push({ providerId: row.providerId, name, reason: 'not-supported-on-chain', detail: row.reason ?? `no ${chain} deployment` });
      continue;
    }
    if (!row.enabledByConfig) {
      rejected.push({ providerId: row.providerId, name, reason: 'not-enabled-on-chain', detail: row.reason ?? `provider ${row.providerId} is not enabled in config/chains/${chain}.json` });
      continue;
    }
    if (!row.eligible) {
      rejected.push({ providerId: row.providerId, name, reason: row.reason === undefined ? 'rule-rejected' : 'rule-rejected', detail: row.reason ?? 'lender row is not eligible' });
      continue;
    }
    let matched = 0;
    let unknownFee = 0;
    let short = 0;
    let assetMissing = 0;
    let sawNumber = false;
    for (const inst of row.instances) {
      const caps = inst.capacities.filter((cap) => tokAddr(cap.token) === wanted || cap.symbol.toLowerCase() === wanted);
      if (caps.length === 0) {
        assetMissing += 1;
        continue;
      }
      sawNumber = true;
      const cap = caps.reduce((best, current) =>
        (current.capacity ?? -1) > (best.capacity ?? -1) ? current : best,
      );
      if (inst.feeStatus !== 'known' || inst.feeBps === null) {
        unknownFee += 1;
        continue;
      }
      if (cap.status === 'UNSUPPORTED' || (cap.status === 'OK' && cap.capacity !== null && cap.capacity > 0) === false) {
        if (cap.status === 'UNSUPPORTED') assetMissing += 1;
        else short += 1;
        continue;
      }
      const capacity = cap.capacity as number;
      const capacityUsd = cap.capacityUsd;
      if (capacityUsd !== null && capacityUsd < notionalUsd) {
        short += 1;
        continue;
      }
      matched += 1;
      candidates.push({
        providerId: row.providerId,
        name,
        instanceAddress: inst.address,
        ...(inst.pair === undefined ? {} : { pair: inst.pair }),
        feeBps: inst.feeBps,
        capacity,
        capacityUsd,
        feeSource: inst.feeSource,
        source: cap.source,
        readAtPt: cap.readAtPt,
        venueFeeBps,
        netBps: -(inst.feeBps + venueFeeBps),
        netUsd: -((inst.feeBps + venueFeeBps) / 10_000) * notionalUsd,
      });
    }
    if (matched > 0) {
      // Keep the best instance for this provider for this debt asset.
      const best = candidates
        .filter((c) => c.providerId === row.providerId)
        .sort((a, b) => a.feeBps - b.feeBps || (b.capacityUsd ?? -1) - (a.capacityUsd ?? -1))[0];
      for (let i = candidates.length - 1; i >= 0; i -= 1) {
        if (candidates[i]?.providerId === row.providerId && candidates[i] !== best) candidates.splice(i, 1);
      }
      continue;
    }
    if (unknownFee > 0) {
      rejected.push({ providerId: row.providerId, name, reason: 'fee-unknown', detail: `${name} fee is not known or measured; refusing to rank it` });
    } else if (short > 0) {
      rejected.push({ providerId: row.providerId, name, reason: 'insufficient-liquidity', detail: `${name} holds less than the $${notionalUsd} notional of ${debtSymbol}` });
    } else if (sawNumber) {
      rejected.push({ providerId: row.providerId, name, reason: 'asset-not-held', detail: `${name} holds no live balance of ${debtSymbol}` });
    } else {
      rejected.push({ providerId: row.providerId, name, reason: 'asset-not-supported', detail: assetMissing > 0 ? `${name} has no live read or scope for ${debtSymbol} on ${chain}` : `${name} does not support ${debtSymbol}` });
    }
  }
  candidates.sort((a, b) => a.feeBps - b.feeBps || (b.capacityUsd ?? -1) - (a.capacityUsd ?? -1) || a.name.localeCompare(b.name));
  return { candidates, rejected };
}

/** Scans one pair in both directions across every lender row on its chain. */
export function scanPair(pair: PairRow, chainData: ChainLenderData, notionalUsd: number): DirectionScan[] {
  const venueFeeBps = pair.feeBps ?? 0;
  const directions = [
    { direction: `${pair.tokenA.symbol}->${pair.tokenB.symbol}`, debt: pair.tokenA, other: pair.tokenB },
    { direction: `${pair.tokenB.symbol}->${pair.tokenA.symbol}`, debt: pair.tokenB, other: pair.tokenA },
  ];
  return directions.map((d) => {
    const { candidates, rejected } = rankLendersForDebt({
      chain: pair.chain,
      debtSymbol: d.debt.symbol,
      chainData,
      notionalUsd,
      venueFeeBps,
    });
    return {
      pairId: pair.id,
      chain: pair.chain,
      pair: pair.pair,
      direction: d.direction,
      debtSymbol: d.debt.symbol,
      debtToken: d.debt.address,
      venue: pair.venue,
      venueFeeBps,
      candidates,
      rejected,
    };
  });
}
