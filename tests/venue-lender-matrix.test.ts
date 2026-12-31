// PURPOSE: Test file that checks venue lender matrix.test for aave-keeper-base.
/**
 * Pins the m346 venue and flash-lender matrix.
 *
 * data/discovery/venue-lender-matrix-2026-12-23.json and
 * docs/research/venue-lender-matrix-2026-12-23.md must keep, for all four
 * chains, every lender family with its on-chain evidence and fee citation or
 * UNKNOWN reason, every venue with router/factory code evidence, every cell of
 * the venue x lender reachability grid with its reason, and the measured
 * two-venue quotes with their arithmetic, sizes and top-3 ranking. A lost
 * chain, lender, venue or evidence row fails here, and so does a lender fee
 * that drifts from its cited claim in docs/canon/claims.md or from its live
 * raw value.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const DATA_URL = '../data/discovery/venue-lender-matrix-2026-12-23.json';
const DOC_URL = '../docs/research/venue-lender-matrix-2026-12-23.md';
const CANON_URL = '../data/canon/arbitrage.json';
const CLAIMS_URL = '../docs/canon/claims.md';
const RAW = JSON.parse(readFileSync(new URL(DATA_URL, import.meta.url), 'utf8')) as MatrixData;
const DOC = readFileSync(new URL(DOC_URL, import.meta.url), 'utf8');
const CANON = JSON.parse(readFileSync(new URL(CANON_URL, import.meta.url), 'utf8')) as {
  lenders: { providerId: number; name: string; fee: { bps: number | null; canonClaim: string; docUrl: string; docReadAtPt: string; liveReads?: { chain?: string; raw: string | null; bps?: number; unit: string; error?: string }[] } }[];
};
const CLAIMS_TEXT = readFileSync(new URL(CLAIMS_URL, import.meta.url), 'utf8');

const EVM = ['ethereum', 'base', 'arbitrum'] as const;
const CHAINS = ['ethereum', 'base', 'arbitrum', 'solana'] as const;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const HOSTS: Record<string, string> = {
  ethereum: 'eth.drpc.org',
  base: 'base.drpc.org',
  arbitrum: 'arb1.arbitrum.io',
  solana: 'api.mainnet-beta.solana.com',
};
const REQUIRED_VENUES: Record<string, string[]> = {
  ethereum: ['ethereum-uniswap-v3', 'ethereum-uniswap-v4', 'ethereum-curve', 'ethereum-balancer', 'ethereum-pancakeswap-v3', 'ethereum-sushiswap'],
  base: ['base-aerodrome-slipstream', 'base-uniswap-v3', 'base-pancakeswap-v3', 'base-baseswap'],
  arbitrum: ['arbitrum-uniswap-v3', 'arbitrum-camelot-v2', 'arbitrum-camelot-v3', 'arbitrum-ramses', 'arbitrum-curve', 'arbitrum-balancer'],
  solana: ['solana-raydium', 'solana-orca-whirlpool', 'solana-meteora', 'solana-phoenix'],
};

interface VenueAddr { status: string; address: string | null; codeBytes: number | null; readAtPt: string; host: string | null; reason?: string }
interface LenderChain {
  status: string; address: string | null; codeBytes: number | null; readAtPt: string; host: string | null; block: number | null; reason?: string;
  fee: { status: string; bps: number | null; text: string; method?: string; raw?: string; readAtPt?: string; host?: string; block?: number; canonClaim: string; docUrl: string; docReadAtPt: string; error?: string };
  cap: { status: string; reads: { symbol: string; contract: string; method: string; raw: string; decimals: number; formatted: string; readAtPt: string; host: string; block: number; status: string; error?: string }[]; note: string };
}
interface Lender { providerId: number; name: string; entry: string; callback: string; canonClaim: string; canonText: string; docUrl: string; docReadAtPt: string; canFundOneTx: boolean; canFundNote: string; chains: Record<string, LenderChain> }
interface Venue {
  id: string; chain: string; chainId: number | null; name: string; version: string; family: string;
  router: VenueAddr; factory: VenueAddr; supporting: { role: string; address: string; codeBytes: number; readAtPt: string; host: string; note?: string }[];
  feeTiers: string; quoteMethod: string; liveReach: { status: string; text: string }; whatNeededToReach: string;
  docs: { url: string; readAtPt: string }[]; block: number | null; host: string; readAtPt: string;
}
interface Chain { id: string; name: string; family: string; chainId: number | null; block?: number; blockHash?: string; baseFeeWei?: string; slot?: number; genesisHash?: string; host: string; url: string; readAtPt: string; wethUsd?: number; usdcUsd?: number; solUsd?: number; oracle?: { address: string; readAtPt: string; host: string }; priorityFee?: { status: string; readAtPt: string; host: string } }
interface Leg { venueId: string; venueName: string; side: string; status: string; tokenIn: string; tokenOut: string; amountIn: string | null; amountOut: string | null; gasEstimate: string | null; feeBps: number | null; readAtPt: string; host: string; block: number | null; reason?: string }
interface Cycle { id: string; chain: string; pair: string; sizeId: string; sizeValueUsd: number | null; direction: string; legs: Leg[]; status: string; grossGapUsd: number | null; grossGapBps: number | null; venueFeeBpsBoth: number | null; lenderFeeBps: number | null; lenderFeeUsd: number | null; networkFeeUsd: number | null; priorityFeeUsd: number | null; netUsd: number | null; netBps: number | null; gasUnits: string | null; note: string; lender: string }
interface Quote { chain: string; pair: string; block: number | null; slot?: number; host: string; readAtPt: string; price: { source: string; readAtPt: string }; venues: { id: string; name: string; feeBps: number | null; feeStatus: string; feeReadAtPt?: string }[]; cycles: Cycle[]; top3: { rank: number; cycleId: string; netBps: number; netUsd: number; grossGapBps: number; direction: string; sizeId: string }[]; summary: { ok: number; failed: number; positive: number; zeroOrNegative: number; text: string } }
interface MatrixData {
  version: number; task: string; startedAtPt: string; finishedAtPt: string;
  rules: Record<string, unknown>;
  chains: Chain[]; lenders: Lender[]; venues: Venue[];
  reachability: { statuses: string[]; grid: { chain: string; venueId: string; venue: string; cells: Record<string, { status: string; reason: string }> }[] };
  quotes: Quote[];
  failures: { chain: string; subject: string; reason: string; fix: string; readAtPt: string }[];
  hostLimitsHit: { chain: string; host: string; method: string; readAtPt: string; note: string }[];
  hostCalls: { total: number; ok: number; error: number; limit: number; solana: number };
}

const LENDERS = new Map(RAW.lenders.map((l) => [l.providerId, l]));
const CANON_LENDERS = new Map(CANON.lenders.map((l) => [l.providerId, l]));
const VENUES = new Map(RAW.venues.map((v) => [v.id, v]));
const CHAIN = new Map(RAW.chains.map((c) => [c.id, c]));
const QUOTES = new Map(RAW.quotes.map((q) => [q.chain, q]));

function parseClaims(): Map<string, { value: string; url: string; readAtPt: string }> {
  const map = new Map<string, { value: string; url: string; readAtPt: string }>();
  for (const line of CLAIMS_TEXT.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
    if (cells.length < 6) continue;
    const id = (cells[0] ?? '').replace(/`/g, '');
    if (!/^[A-Z][A-Z0-9]*-[0-9]+$/.test(id)) continue;
    map.set(id, { value: cells[1] ?? '', url: (cells[4] ?? '').replace(/^<|>$/g, ''), readAtPt: cells[5] ?? '' });
  }
  return map;
}
const CLAIMS = parseClaims();
const near = (a: number, b: number, eps = 0.02): boolean => Math.abs(a - b) <= eps;

test('four chains keep their pinned block or slot, host and read time', () => {
  assert.equal(RAW.version, 1);
  assert.equal(RAW.task, 'm346');
  assert.deepEqual([...RAW.chains.map((c) => c.id)].sort(), [...CHAINS].sort());
  assert.ok(RAW.startedAtPt.includes('PST') && RAW.finishedAtPt.includes('PST'), 'run needs PT start and finish times');
  for (const id of CHAINS) {
    const c = CHAIN.get(id);
    assert.ok(c, `chain ${id} lost`);
    assert.equal(c.host, HOSTS[id], `${id} must use the m345 fastest host first`);
    assert.ok(c.readAtPt.length > 10 && c.readAtPt.includes('PST'), `${id} needs a PT read time`);
    if (id === 'solana') {
      assert.ok(Number.isInteger(c.slot) && (c.slot ?? 0) > 0, 'solana needs a pinned slot');
      assert.ok(typeof c.genesisHash === 'string' && c.genesisHash.length > 10, 'solana needs a genesis hash');
      assert.ok(typeof c.solUsd === 'number' && c.solUsd > 0, 'solana needs a SOL/USD read');
    } else {
      assert.ok(Number.isInteger(c.block) && (c.block ?? 0) > 0, `${id} needs a pinned block`);
      assert.match(String(c.blockHash), /^0x[0-9a-f]{64}$/, `${id} needs a block hash`);
      assert.match(String(c.baseFeeWei), /^\d+$/, `${id} needs a base fee`);
      assert.ok(typeof c.wethUsd === 'number' && c.wethUsd > 0 && typeof c.usdcUsd === 'number' && c.usdcUsd > 0, `${id} needs oracle prices`);
      assert.match(String(c.oracle?.address), ADDRESS_RE, `${id} needs the oracle address`);
      assert.ok((c.oracle?.readAtPt ?? '').includes('PST'), `${id} oracle read needs a PT time`);
    }
    assert.ok((c.priorityFee?.status ?? '') === 'OK' && c.priorityFee?.readAtPt.includes('PST'), `${id} needs a priority fee read`);
  }
});

test('all 18 lender families keep on-chain evidence on all four chains or an explicit UNKNOWN reason', () => {
  assert.equal(RAW.lenders.length, 18);
  assert.deepEqual([...LENDERS.keys()].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1));
  for (const [pid, l] of LENDERS) {
    const canon = CANON_LENDERS.get(pid);
    assert.ok(canon, `provider ${pid} missing from the canon`);
    assert.equal(l.name, canon.name, `provider ${pid} name drifted from canon`);
    assert.equal(l.docUrl, canon.fee.docUrl, `provider ${pid} doc URL drifted`);
    assert.equal(l.canonClaim, canon.fee.canonClaim, `provider ${pid} claim id drifted`);
    assert.equal(l.docReadAtPt, canon.fee.docReadAtPt, `provider ${pid} doc read time drifted`);
    assert.ok(l.canFundNote.length > 5, `provider ${pid} needs the one-transaction note`);
    for (const chain of CHAINS) {
      const lc = l.chains[chain];
      assert.ok(lc, `${l.name} lost its ${chain} row`);
      assert.ok(['LIVE', 'UNKNOWN', 'FAILED'].includes(lc.status), `${l.name} ${chain} status invalid`);
      assert.ok(lc.fee && lc.fee.text.length > 5, `${l.name} ${chain} lost its fee row`);
      assert.ok(lc.cap && typeof lc.cap.note === 'string', `${l.name} ${chain} lost its cap row`);
      if (chain === 'solana') {
        assert.equal(lc.status, 'UNKNOWN', `${l.name} must be UNKNOWN on Solana (no flash lender exists)`);
        assert.ok((lc.reason ?? '').length > 5, `${l.name} Solana UNKNOWN needs a reason`);
        assert.equal(lc.fee.bps, null, `${l.name} Solana fee must be null, not zero`);
        assert.equal(lc.cap.status, 'NOT_READ');
        continue;
      }
      const chainRow = CHAIN.get(chain);
      if (lc.status === 'LIVE') {
        assert.match(String(lc.address), ADDRESS_RE, `${l.name} ${chain} LIVE needs a contract address`);
        assert.ok((lc.codeBytes ?? 0) > 0, `${l.name} ${chain} LIVE needs code bytes above zero`);
        assert.equal(lc.block, chainRow?.block, `${l.name} ${chain} must be read at the pinned block`);
        assert.ok(lc.readAtPt.includes('PST') && (lc.host ?? '').length > 0, `${l.name} ${chain} code read needs host and PT time`);
        for (const r of lc.cap.reads) {
          assert.ok(r.status === 'OK' || r.status === 'FAILED', `${l.name} ${chain} cap read status invalid`);
          if (r.status === 'FAILED') assert.ok((r.error ?? '').length > 0, `${l.name} ${chain} failed cap needs a reason`);
          else {
            assert.match(r.raw, /^\d+$/, `${l.name} ${chain} cap raw must be an integer string`);
            assert.ok(r.formatted.length > 0 && r.readAtPt.includes('PST'), `${l.name} ${chain} cap read needs value and PT time`);
          }
        }
        if (lc.cap.status === 'OK') assert.ok(lc.cap.reads.length > 0, `${l.name} ${chain} OK cap needs reads`);
      } else {
        assert.ok((lc.reason ?? '').length > 5, `${l.name} ${chain} ${lc.status} needs a reason`);
        assert.equal(lc.fee.bps, null, `${l.name} ${chain} non-LIVE fee must stay null`);
      }
    }
  }
});

test('lender fees match their cited claim, cited read time and live raw value', () => {
  const citedNumeric: Record<number, number> = { 1: 5, 2: 0, 7: 0, 8: 30, 12: 5, 15: 25, 11: 0 };
  const claimMustContain: Record<string, string> = {
    'A08-1': '5 bps',
    'L01-1': '0 fees',
    'L13-1': '0.25%',
    'L14-1': '0.05% fee 500',
    'U02B-1': '0.30%',
  };
  for (const [claimId, needle] of Object.entries(claimMustContain)) {
    const claim = CLAIMS.get(claimId);
    assert.ok(claim, `claim ${claimId} missing from ${CLAIMS_URL}`);
    assert.ok(claim.value.includes(needle), `claim ${claimId} no longer states "${needle}", so the fee citation drifted`);
  }
  for (const [pid, l] of LENDERS) {
    const canon = CANON_LENDERS.get(pid);
    assert.ok(canon);
    const claim = CLAIMS.get(l.canonClaim);
    assert.ok(claim, `${l.name} cites claim ${l.canonClaim} which is not in ${CLAIMS_URL}`);
    assert.equal(claim.url, l.docUrl, `${l.name} cited URL drifted from claim ${l.canonClaim}`);
    assert.equal(claim.readAtPt, l.docReadAtPt, `${l.name} cited PT read time drifted from claim ${l.canonClaim}`);
    assert.equal(canon.fee.canonClaim, l.canonClaim);
    for (const chain of EVM) {
      const lc = l.chains[chain];
      assert.ok(lc, `${l.name} lost its ${chain} fee row`);
      const fee = lc.fee;
      assert.equal(fee.docUrl, l.docUrl, `${l.name} ${chain} fee URL drifted`);
      assert.equal(fee.docReadAtPt, l.docReadAtPt, `${l.name} ${chain} fee doc read time drifted`);
      assert.equal(fee.canonClaim, l.canonClaim, `${l.name} ${chain} fee claim id drifted`);
      assert.ok(fee.text.includes(claim.value.slice(0, 25)) || fee.text.includes(l.canonClaim), `${l.name} ${chain} fee text lost its citation`);
      if (fee.status === 'LIVE') {
        assert.ok(fee.raw !== undefined && /^\d+$/.test(fee.raw), `${l.name} ${chain} live fee needs an integer raw value`);
        assert.ok((fee.readAtPt ?? '').includes('PST'), `${l.name} ${chain} live fee needs a PT read time`);
        assert.equal(fee.block, CHAIN.get(chain)?.block, `${l.name} ${chain} live fee must be read at the pinned block`);
        const raw = BigInt(fee.raw);
        if (pid === 1 || pid === 7 || pid === 12) {
          assert.equal(fee.bps, Number(raw), `${l.name} ${chain} bps drifted from raw`);
          if (citedNumeric[pid] !== undefined && chain) {
            assert.equal(fee.bps, citedNumeric[pid], `${l.name} ${chain} live fee drifted from its cited ${citedNumeric[pid]} bps`);
          }
        } else if (pid === 2) {
          assert.equal(fee.bps, Number((raw * 10_000n) / 10n ** 18n), `Balancer ${chain} wad fee drifted`);
          assert.equal(fee.bps, 0, `Balancer ${chain} live fee must stay 0 bps as cited by L01-1`);
        } else if (pid === 4 || pid === 16) {
          assert.equal(fee.bps, Number(raw) / 100, `${l.name} ${chain} pool fee bps drifted from raw`);
          assert.equal(fee.bps, 5, `${l.name} ${chain} WETH/USDC 500 raw must stay 5 bps`);
        } else if (pid === 11) {
          assert.equal(fee.bps, raw === 0n ? 0 : Number(raw) / 1e14, `DssFlash ${chain} flashFee drifted`);
        }
        const canonReads: { chain?: string; raw: string | null; bps?: number; unit: string }[] = (canon.fee.liveReads ?? []).filter((r) => r.chain === chain && r.unit !== 'FAILED' && r.bps !== undefined);
        if (canonReads.length > 0) {
          assert.equal(fee.bps, canonReads[canonReads.length - 1]?.bps, `${l.name} ${chain} live fee drifted from the canon live read`);
        }
      } else if (fee.status === 'CITED') {
        assert.equal(fee.bps, pid === 8 ? 30 : 25, `${l.name} ${chain} cited fee drifted`);
        assert.equal(fee.bps, citedNumeric[pid], `${l.name} cited fee differs from the pinned table`);
      } else if (fee.status === 'UNKNOWN' || fee.status === 'NOT_A_LENDER') {
        assert.equal(fee.bps, null, `${l.name} ${chain} ${fee.status} fee must be null, never zero`);
      } else {
        assert.equal(fee.status, 'FAILED', `${l.name} ${chain} unexpected fee status ${fee.status}`);
        assert.ok((fee.error ?? '').length > 0, `${l.name} ${chain} FAILED fee needs a reason`);
      }
    }
  }
});

test('every required venue keeps router and factory code evidence and a reach note', () => {
  const expectedCount = Object.values(REQUIRED_VENUES).reduce((n, ids) => n + ids.length, 0);
  assert.equal(RAW.venues.length, expectedCount, 'venue count changed');
  for (const id of CHAINS) {
    for (const venueId of REQUIRED_VENUES[id] ?? []) {
      const v = VENUES.get(venueId);
      assert.ok(v, `venue ${venueId} lost`);
      assert.equal(v.chain, id, `${venueId} chain drifted`);
      for (const key of ['router', 'factory'] as const) {
        const a = v[key];
        if (a.status === 'READ_ON_CHAIN') {
          assert.match(String(a.address), ADDRESS_RE, `${venueId} ${key} needs an address`);
          assert.ok((a.codeBytes ?? 0) > 0, `${venueId} ${key} needs code bytes above zero`);
          assert.ok(a.readAtPt.includes('PST') && (a.host ?? '').length > 0, `${venueId} ${key} needs host and PT read time`);
        } else {
          assert.ok(['NONE', 'NONE_ONCHAIN'].includes(a.status) && (a.reason ?? '').length > 10, `${venueId} ${key} lost its NONE reason`);
        }
      }
      if (id === 'solana') {
        assert.equal(v.router.status, 'NONE_ONCHAIN');
        assert.equal(v.factory.status, 'NONE_ONCHAIN');
      } else {
        assert.ok(v.router.status === 'READ_ON_CHAIN' || v.router.status === 'NONE', `${venueId} router evidence status ${v.router.status}`);
        assert.ok(v.factory.status === 'READ_ON_CHAIN' || v.factory.status === 'NONE', `${venueId} factory evidence status ${v.factory.status}`);
        assert.equal(v.block, CHAIN.get(id)?.block, `${venueId} must be read at the pinned block`);
      }
      for (const s of v.supporting) {
        assert.match(s.address, ADDRESS_RE, `${venueId} supporting ${s.role} needs an address`);
        assert.ok(s.readAtPt.includes('PST'), `${venueId} supporting ${s.role} needs a PT read time`);
        if (s.note === 'lookup failed') assert.equal(s.codeBytes, 0, `${venueId} failed lookup must stay zero code bytes`);
        else assert.ok(s.codeBytes > 0, `${venueId} supporting ${s.role} needs code bytes above zero`);
      }
      assert.ok(v.feeTiers.length > 10 && v.quoteMethod.length > 10, `${venueId} lost fee tiers or quote method`);
      assert.ok(['REACHABLE_TODAY', 'NEEDS_WORK', 'NO'].includes(v.liveReach.status), `${venueId} reach status invalid`);
      assert.ok(v.liveReach.text.length > 10 && v.whatNeededToReach.length > 10, `${venueId} lost reach evidence or next step`);
      for (const d of v.docs) assert.ok(d.url.startsWith('https://') && d.readAtPt.includes('PST'), `${venueId} doc citation needs URL and PT time`);
    }
  }
  const ramses = VENUES.get('arbitrum-ramses');
  const ramsesLookup = ramses?.supporting.find((s) => s.note === 'lookup failed');
  assert.ok(ramsesLookup, 'the failed Ramses getPair lookup must stay recorded on the venue row');
  assert.ok(RAW.failures.some((f) => f.subject.includes('arbitrum-ramses')), 'the Ramses lookup FAILED row must be kept');
  assert.ok(RAW.failures.some((f) => f.subject.includes('solana-phoenix')), 'the Phoenix no-route FAILED row must be kept');
});

test('the reachability grid is complete and every cell follows the row evidence', () => {
  assert.deepEqual(RAW.reachability.statuses, ['reachable today', 'needs work', 'no']);
  assert.equal(RAW.reachability.grid.length, RAW.venues.length, 'one grid row per venue');
  const reachable: string[] = [];
  for (const g of RAW.reachability.grid) {
    const v = VENUES.get(g.venueId);
    assert.ok(v, `grid row ${g.venueId} has no venue row`);
    assert.equal(g.chain, v.chain);
    assert.equal(g.venue, v.name);
    assert.deepEqual(Object.keys(g.cells).map(Number).sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1), `${g.venueId} grid must have all 18 lender cells`);
    for (const [pidText, cell] of Object.entries(g.cells)) {
      const pid = Number(pidText);
      const l = LENDERS.get(pid);
      assert.ok(l, `grid cell ${g.venueId} x ${pid} has no lender`);
      const lc = l.chains[g.chain];
      assert.ok(lc, `grid cell ${g.venueId} x ${pid} has no lender row on ${g.chain}`);
      assert.ok(['reachable today', 'needs work', 'no'].includes(cell.status), `${g.venueId} x ${pid} status invalid`);
      assert.ok(cell.reason.length > 10, `${g.venueId} x ${pid} needs a backing reason`);
      if (g.chain === 'solana') {
        assert.equal(cell.status, 'no', 'no Solana cell can be reachable or needs work');
        assert.ok(cell.reason.includes('Solana'), 'Solana cell reason must name Solana');
      } else if (lc.status !== 'LIVE' || !l.canFundOneTx) {
        assert.equal(cell.status, 'no', `${g.venueId} x ${pid} must be no when the lender is ${lc.status} or cannot fund one transaction`);
        assert.ok(cell.reason.length > 10);
      } else if (cell.status === 'reachable today') {
        reachable.push(`${g.chain}:${g.venueId}:${pid}`);
        assert.equal(g.venueId, 'ethereum-uniswap-v3');
        assert.equal(pid, 2);
        assert.ok(cell.reason.includes('SwapRouter02') && cell.reason.includes('Balancer V2'), 'reachable-today cell needs the router and lender evidence');
      } else {
        assert.equal(cell.status, 'needs work', `${g.venueId} x ${pid} with a LIVE one-tx lender must be reachable today or needs work`);
        assert.ok(cell.reason.includes('LIVE'), `${g.venueId} x ${pid} needs-work cell must cite the lender LIVE row`);
        assert.ok(cell.reason.includes('needs'), `${g.venueId} x ${pid} needs-work cell must say what is needed`);
      }
    }
  }
  assert.deepEqual(reachable, ['ethereum:ethereum-uniswap-v3:2'], 'only mainnet SwapRouter02 x Balancer V2 may be marked reachable today');
});

test('measured quotes keep sizes, venues, arithmetic and top-3 ranking', () => {
  assert.equal(RAW.quotes.length, 4);
  for (const chain of CHAINS) {
    const q = QUOTES.get(chain);
    assert.ok(q, `quote for ${chain} lost`);
    const chainRow = CHAIN.get(chain);
    if (chain === 'solana') {
      assert.equal(q.pair, 'SOL/USDC');
      assert.ok((q.slot ?? 0) >= (chainRow?.slot ?? 0), 'solana quote slot must not be older than the chain row slot');
      assert.ok(q.readAtPt.includes('PST'));
    } else {
      assert.equal(q.pair, 'WETH/USDC');
      assert.equal(q.block, chainRow?.block, `${chain} quotes must be at the pinned block`);
      assert.equal(q.venues.length, 2, `${chain} needs two quoted venues`);
      for (const v of q.venues) {
        assert.equal(v.feeStatus, 'LIVE', `${chain} ${v.name} pool fee must be read live`);
        assert.ok(v.feeBps !== null && v.feeBps > 0, `${chain} ${v.name} needs a live fee bps`);
        assert.ok((v.feeReadAtPt ?? '').includes('PST'), `${chain} ${v.name} fee read needs a PT time`);
      }
    }
    assert.equal(q.cycles.length, 4, `${chain} needs four cycles (two sizes x two directions)`);
    const sizes = new Set(q.cycles.map((c) => c.sizeId));
    if (chain === 'solana') assert.deepEqual([...sizes].sort(), ['$10,000 USDC', '1 SOL']);
    else assert.deepEqual([...sizes].sort(), ['$10,000 USDC', '1 WETH']);
    for (const sizeId of sizes) {
      const dirs: Cycle[] = q.cycles.filter((c) => c.sizeId === sizeId);
      assert.equal(dirs.length, 2, `${chain} ${sizeId} needs both directions`);
      assert.notEqual(dirs[0]?.direction, dirs[1]?.direction, `${chain} ${sizeId} directions must differ`);
    }
    const ok = q.cycles.filter((c) => c.status === 'OK' || c.status === 'OK_NO_LENDER');
    assert.equal(ok.length, q.summary.ok, `${chain} summary ok count drifted`);
    assert.equal(q.cycles.length - ok.length, q.summary.failed, `${chain} summary failed count drifted`);
    assert.equal(q.summary.positive + q.summary.zeroOrNegative, q.summary.ok, `${chain} summary split drifted`);
    for (const c of q.cycles) {
      assert.equal(c.legs.length, 2, `${c.id} needs two legs`);
      for (const leg of c.legs) {
        assert.ok(leg.readAtPt.includes('PST'), `${c.id} leg needs a PT read time`);
        if (c.status === 'OK' || c.status === 'OK_NO_LENDER') {
          assert.equal(leg.status, 'OK', `${c.id} OK cycle needs OK legs`);
          assert.ok(leg.amountOut !== null && BigInt(leg.amountOut) > 0n, `${c.id} leg needs a positive amount out`);
        }
      }
      if (c.status === 'FAILED') {
        assert.equal(c.grossGapUsd, null);
        assert.equal(c.grossGapBps, null);
        assert.equal(c.netUsd, null, `${c.id} FAILED cycle must never show a zero net`);
        assert.equal(c.netBps, null, `${c.id} FAILED cycle must never show a zero net bps`);
        assert.ok(c.note.startsWith('FAILED'), `${c.id} FAILED cycle needs its reason`);
        continue;
      }
      assert.ok(c.sizeValueUsd !== null && c.sizeValueUsd > 0);
      assert.ok(c.grossGapUsd !== null && c.grossGapBps !== null, `${c.id} needs a gross gap`);
      assert.ok(near(c.grossGapBps, (c.grossGapUsd / c.sizeValueUsd) * 10_000, 0.05), `${c.id} gross gap bps drifted from USD`);
      if (chain === 'solana') {
        assert.equal(c.status, 'OK_NO_LENDER');
        assert.equal(c.lenderFeeBps, null, `${c.id} Solana lender fee must be null, not zero`);
        assert.equal(c.lenderFeeUsd, null);
        assert.ok(c.lender.includes('no Solana flash lender'));
        assert.ok(c.networkFeeUsd !== null && c.priorityFeeUsd !== null && c.netUsd !== null && c.netBps !== null);
        assert.ok(near(c.netUsd, c.grossGapUsd - c.networkFeeUsd - c.priorityFeeUsd, 0.0001), `${c.id} net arithmetic drifted`);
        assert.ok(near(c.netBps, (c.netUsd / c.sizeValueUsd) * 10_000, 0.05), `${c.id} net bps drifted`);
      } else {
        assert.equal(c.status, 'OK');
        const bal = LENDERS.get(2)?.chains[chain];
        assert.ok(bal && bal.status === 'LIVE');
        assert.equal(c.lenderFeeBps, bal.fee.bps, `${c.id} lender fee must equal the live Balancer V2 fee`);
        assert.ok(c.lenderFeeBps !== null && c.lenderFeeUsd !== null && c.networkFeeUsd !== null && c.priorityFeeUsd !== null && c.netUsd !== null && c.netBps !== null);
        assert.ok(c.gasUnits !== null && c.gasUnits.length > 0);
        assert.ok(near(c.lenderFeeUsd, (c.sizeValueUsd * c.lenderFeeBps) / 10_000, 0.02), `${c.id} lender fee USD drifted`);
        assert.ok(near(c.netUsd, c.grossGapUsd - c.lenderFeeUsd - c.networkFeeUsd - c.priorityFeeUsd, 0.02), `${c.id} net arithmetic drifted`);
        assert.ok(near(c.netBps, (c.netUsd / c.sizeValueUsd) * 10_000, 0.05), `${c.id} net bps drifted`);
        assert.ok(c.venueFeeBpsBoth !== null && c.venueFeeBpsBoth > 0, `${c.id} needs both venue fees recorded`);
      }
    }
    assert.equal(q.top3.length, Math.min(3, ok.length), `${chain} top 3 length drifted`);
    const sorted = [...ok].sort((a, b) => (b.netBps ?? -Infinity) - (a.netBps ?? -Infinity) || (b.netUsd ?? 0) - (a.netUsd ?? 0));
    q.top3.forEach((t, i) => {
      assert.equal(t.rank, i + 1);
      assert.equal(t.cycleId, sorted[i]?.id, `${chain} top 3 rank ${i + 1} is not the next best net`);
      assert.equal(t.netBps, sorted[i]?.netBps);
      assert.equal(t.netUsd, sorted[i]?.netUsd);
      assert.equal(t.grossGapBps, sorted[i]?.grossGapBps);
    });
    const plain = q.summary.ok === 0 ? 'FAILED' : 'zero or negative';
    assert.ok(q.summary.text.includes(plain), `${chain} summary must say plainly where net is zero or negative`);
  }
});

test('read-only rules, host limits and failures stay recorded', () => {
  assert.equal(RAW.rules.readOnly, true);
  assert.equal(RAW.rules.keysPrinted, 0);
  assert.equal(RAW.rules.deploy, false);
  assert.equal(RAW.rules.send, false);
  assert.equal(RAW.rules.pacedUnderHostLimit, true);
  assert.equal(RAW.rules.failedNeverZero, true);
  assert.ok(String(RAW.rules.netFormula).includes('net_usd = gross_gap_usd - lender_fee_usd - network_fee_usd - priority_fee_usd'));
  assert.ok(RAW.hostCalls.total > 0 && RAW.hostCalls.ok > 0);
  assert.equal(RAW.hostCalls.ok + RAW.hostCalls.error + RAW.hostCalls.limit, RAW.hostCalls.total, 'host call totals must add up');
  assert.equal(RAW.hostCalls.limit, RAW.hostLimitsHit.length, 'every limit hit must be recorded');
  for (const f of RAW.failures) {
    assert.ok(f.chain.length > 0 && f.subject.length > 0 && f.reason.length > 0 && f.fix.length > 0, 'a failure row lost its chain, subject, reason or fix');
    assert.ok(f.readAtPt.includes('PST'), 'a failure row lost its PT read time');
  }
  for (const h of RAW.hostLimitsHit) {
    assert.ok(h.chain.length > 0 && h.host.length > 0 && h.method.length > 0 && h.note.length > 0 && h.readAtPt.includes('PST'), 'a limit hit row lost its evidence');
  }
});

test('the report keeps the three tables per chain, every name, cited URL, PT time and the plain net statement', () => {
  for (const chain of CHAINS) {
    assert.ok(DOC.includes(CHAIN.get(chain)?.name ?? 'MISSING'), `doc drops chain name ${chain}`);
  }
  for (const count of ['### Lenders', '### Venues', '### Reachability grid', '### Measured gaps']) {
    const matches = DOC.split(count).length - 1;
    assert.equal(matches, 4, `doc must have ${count} once per chain, found ${matches}`);
  }
  for (const [, l] of LENDERS) {
    assert.ok(DOC.includes(l.name), `doc drops lender ${l.name}`);
    assert.ok(DOC.includes(l.docUrl), `doc drops cited URL ${l.docUrl}`);
    assert.ok(DOC.includes(l.docReadAtPt), `doc drops cited PT read time ${l.docReadAtPt} for ${l.name}`);
  }
  for (const [, v] of VENUES) {
    assert.ok(DOC.includes(v.name), `doc drops venue ${v.name}`);
    for (const d of v.docs) {
      assert.ok(DOC.includes(d.url), `doc drops venue URL ${d.url}`);
      assert.ok(DOC.includes(d.readAtPt), `doc drops venue PT time ${d.readAtPt}`);
    }
  }
  assert.ok(DOC.includes('https://solana.com/developers/docs/core/fees'), 'doc drops the Solana fee citation');
  for (const [, c] of CHAIN) {
    assert.ok(DOC.includes(c.readAtPt), `doc drops chain PT time ${c.readAtPt}`);
  }
  for (const [, q] of QUOTES) {
    assert.ok(DOC.includes(q.readAtPt), `doc drops quote PT time ${q.readAtPt}`);
    assert.ok(DOC.includes(q.price.readAtPt), `doc drops price PT time ${q.price.readAtPt}`);
  }
  for (const [, l] of LENDERS) {
    for (const chain of EVM) {
      const fee = l.chains[chain]?.fee;
      if (fee?.readAtPt) assert.ok(DOC.includes(fee.readAtPt), `doc drops live fee PT time ${fee.readAtPt} for ${l.name} ${chain}`);
    }
  }
  const plain = DOC.match(/Plainly: on [^.]*net zero or negative/g) ?? [];
  assert.equal(plain.length, 4, 'doc needs one plain zero-or-negative statement per chain');
  assert.ok(DOC.includes('net_usd = gross_gap_usd - lender_fee_usd - network_fee_usd - priority_fee_usd'), 'doc drops the net formula');
  assert.ok(DOC.includes('FAILED is never shown as zero') || DOC.includes('never shown as zero'), 'doc must say FAILED is never zero');
  for (const f of RAW.failures) assert.ok(DOC.includes(f.subject), `doc drops failure row ${f.subject}`);
  for (const t of RAW.quotes) for (const x of t.top3) assert.ok(DOC.includes(x.cycleId), `doc drops top-3 cycle ${x.cycleId}`);
  assert.ok(DOC.includes('Every cell is backed by the row evidence above'), 'doc drops the grid evidence note');
});
