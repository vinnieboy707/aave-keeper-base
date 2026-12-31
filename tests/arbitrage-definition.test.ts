// PURPOSE: Test file that checks arbitrage definition.test for aave-keeper-base.
/**
 * Pins the m347 arbitrage definition.
 *
 * The machine file data/canon/arbitrage.json and the prose
 * docs/definitions/arbitrage.md must keep every cost term, every exclusion,
 * every chain/venue evidence read, every lender fee citation and its PT read
 * time, the named round-trip guard and its tests, and the optimal-size rule.
 * A dropped term, a drifted lender fee, or a chain/venue row without evidence
 * fails here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const DATA = JSON.parse(readFileSync(join(ROOT, 'data/canon/arbitrage.json'), 'utf8')) as ArbData;
const DOC_RAW = readFileSync(join(ROOT, 'docs/definitions/arbitrage.md'), 'utf8');
const DOC = DOC_RAW.replace(/\s+/g, ' ');
const CLAIMS_TEXT = readFileSync(join(ROOT, 'docs/canon/claims.md'), 'utf8');
const CONTRACT = readFileSync(join(ROOT, 'contracts/FlashLiquidator.sol'), 'utf8');
const EVM_CHAINS = ['ethereum', 'base', 'arbitrum'];
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

interface Term { id: string; op: string; meaning: string }
interface Exclusion { id: string; text: string }
interface Chain { id: string; name: string; family: string; chainId: number | null; block?: number; slot?: number; blockHash?: string; genesisHash?: string; host: string; readAtPt: string; readAtUtc?: string; method: string; failures?: unknown[] }
interface VenueRead { address: string; codeBytes: number; block?: number; host: string; readAtPt: string; role?: string; owner?: string; dataBytes?: number }
interface Venue {
  id: string; chain: string; chainId: number | null; name: string; version: string; family: string;
  routerAddress: string | null; routerStatus: string; routerUnknownReason?: string;
  routerRead?: VenueRead; supporting: VenueRead[]; evidence: VenueRead[]; probes?: VenueRead[];
  read: { block?: number; slot?: number; host: string; readAtPt: string; method?: string };
  reachableFromLiveContractToday: string; liveContractEvidence: Record<string, unknown>;
  needsNewContract: boolean; needsNewContractNote: string; confirmed: boolean;
}
interface LiveRead { chain?: string; block?: number; method: string; raw: string | null; unit: string; bps?: number; host?: string; readAtPt: string; error?: string }
interface Fee {
  kind: 'docs-fixed' | 'docs-formula' | 'unknown' | 'formula-and-unknown';
  bps: number | null; liveBpsAtRead?: number; formula?: string;
  canonClaim: string; canonText: string; docUrl: string; docReadAtPt: string;
  supportingClaims?: string[]; liveReads: LiveRead[]; note?: string;
}
interface Lender {
  providerId: number; name: string; entry: string; callback: string;
  liveChains: string[]; chainsUnknown: Record<string, string>;
  evidence: Record<string, Record<string, unknown>>;
  fee: Fee; canFundOneTx: boolean; canFundNote: string;
}
interface GuardCheck { symbol: string; line: number; condition: string; error: string }
interface GuardTest { file: string; name: string; line: number; proves: string }
interface ArbData {
  version: number; task: string;
  definition: {
    one_line: string; formula: string; terms: Term[]; required_term_ids: string[];
    profit_rule: { net_must_be: string; min_net_usd: number; dust_counts_as_profit: boolean; no_profit_floor_above_zero: boolean; text: string };
  };
  exclusions: Exclusion[];
  chains: Chain[];
  venues: Venue[];
  lenders: Lender[];
  round_trip_guard: { rule: string; source_file: string; checks: GuardCheck[]; tests: GuardTest[] };
  optimal_size: {
    rule: string; formula: string; constraints: string[]; no_fixed_cap: boolean; status: string;
    implementation?: {
      file: string; function: string; test: string; definition_test: string;
      terms: string[]; pool_reads: string[]; pool_reads_tick_crossing: string[];
      lender_capacity_reads: string[]; caps: string;
    };
  };
}

function parseClaims(): Map<string, { value: string; status: string; url: string; readAtPt: string }> {
  const map = new Map<string, { value: string; status: string; url: string; readAtPt: string }>();
  for (const line of CLAIMS_TEXT.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
    if (cells.length < 6) continue;
    const id = (cells[0] ?? '').replace(/`/g, '');
    if (!/^[A-Z][A-Z0-9]*-[0-9]+$/.test(id)) continue;
    map.set(id, {
      value: cells[1] ?? '',
      status: cells[2] ?? '',
      url: (cells[4] ?? '').replace(/^<|>$/g, ''),
      readAtPt: cells[5] ?? '',
    });
  }
  return map;
}

const CLAIMS = parseClaims();
const lines = (text: string) => text.split('\n');
const CA = lines(CONTRACT);

function checkFeeRead(entry: LiveRead): void {
  if (entry.unit === 'FAILED') {
    assert.equal(entry.raw, null, `FAILED live read ${entry.method} must keep raw null`);
    assert.ok(entry.error && entry.error.length > 0, `FAILED live read ${entry.method} needs a reason`);
    return;
  }
  assert.ok(entry.raw !== null, `live read ${entry.method} needs a raw value`);
  const web3 = /^\d+$/.test(entry.raw);
  if (entry.unit === 'bps') {
    assert.equal(Number(entry.raw), entry.bps, `bps read drift for ${entry.method}`);
    assert.ok(web3);
  } else if (entry.unit === 'wad') {
    assert.ok(web3, `wad read must be an integer string for ${entry.method}`);
    assert.equal(Number((BigInt(entry.raw) * 10_000n) / 10n ** 18n), entry.bps, `wad conversion drift for ${entry.method}`);
  } else if (entry.unit === 'pool-fee-raw') {
    assert.ok(web3, `pool fee read must be an integer string for ${entry.method}`);
    assert.equal(Number(entry.raw) / 100, entry.bps, `pool fee conversion drift for ${entry.method}`);
  } else if (entry.unit === 'flashFee') {
    assert.equal(entry.bps, entry.raw === '0' ? 0 : entry.bps, `flashFee read drift for ${entry.method}`);
  } else {
    assert.fail(`unknown live read unit ${entry.unit}`);
  }
  assert.ok(entry.readAtPt.length > 0, `live read ${entry.method} needs a PT read time`);
  assert.ok(entry.method.length > 0, 'live read needs a method');
  if (entry.block !== undefined) assert.ok(Number.isInteger(entry.block) && entry.block > 0, 'live read block must be positive');
}

test('definition keeps every cost term, the exact net formula and the above-zero dust rule', () => {
  const required = [
    'gross_output_usd', 'input_usd', 'flash_lender_fee_usd', 'swap_fee_leg_1_usd',
    'swap_fee_leg_2_usd', 'l2_l1_data_fee_usd', 'base_fee_usd', 'priority_fee_bid_usd',
  ];
  assert.deepEqual([...DATA.definition.required_term_ids].sort(), [...required].sort());
  assert.deepEqual(DATA.definition.terms.map((t) => t.id).sort(), [...required].sort());
  for (const term of DATA.definition.terms) {
    assert.ok(term.op === '+' || term.op === '-', `term ${term.id} needs a sign`);
    assert.ok(term.meaning.length > 10, `term ${term.id} needs a meaning`);
    assert.ok(DOC.includes(`\`${term.id}\``), `doc drops term ${term.id}`);
  }
  const expected = 'net_usd = gross_output_usd - input_usd - flash_lender_fee_usd - swap_fee_leg_1_usd - swap_fee_leg_2_usd - l2_l1_data_fee_usd - base_fee_usd - priority_fee_bid_usd';
  assert.equal(DATA.definition.formula, expected);
  assert.ok(DOC.includes(expected), 'doc formula drifted from the machine formula');
  assert.equal(DATA.definition.profit_rule.net_must_be, '> 0');
  assert.equal(DATA.definition.profit_rule.min_net_usd, 0);
  assert.equal(DATA.definition.profit_rule.dust_counts_as_profit, true);
  assert.equal(DATA.definition.profit_rule.no_profit_floor_above_zero, true);
  assert.ok(DOC.includes('net_usd > 0'), 'doc drops the strict above-zero rule');
  assert.ok(DOC.includes('Dust counts as profit'), 'doc drops the dust rule');
  assert.ok(DOC.includes('no profit floor other than above zero after all costs'), 'doc adds or drops a profit floor');
});

test('exclusions keep cross-chain, overnight inventory, liquidation bonus and unpriced legs', () => {
  const ids = DATA.exclusions.map((e) => e.id).sort();
  assert.deepEqual(ids, ['cross_chain_moves', 'liquidation_bonus', 'overnight_inventory', 'unpriced_leg']);
  for (const e of DATA.exclusions) {
    assert.ok(e.text.length > 20, `exclusion ${e.id} needs its rule text`);
    assert.ok(DOC.includes(`\`${e.id}\``), `doc drops exclusion ${e.id}`);
  }
  assert.match(DOC, /cross-chain/i);
  assert.match(DOC, /overnight/i);
  assert.match(DOC, /liquidation bonus/i);
  assert.match(DOC, /unpriced/i);
});

test('chains and venues keep block, host, PT read time and on-chain code evidence', () => {
  const chainIds = DATA.chains.map((c) => c.id);
  assert.deepEqual(chainIds, ['ethereum', 'base', 'arbitrum', 'solana']);
  for (const c of DATA.chains) {
    assert.ok(c.name.length > 0 && c.host.length > 0 && c.readAtPt.length > 0 && c.method.length > 0, `chain ${c.id} lost evidence`);
    if (c.family === 'evm') {
      assert.ok(Number.isInteger(c.block) && (c.block ?? 0) > 0, `chain ${c.id} needs a block`);
      assert.match(c.blockHash ?? '', /^0x[0-9a-f]{64}$/, `chain ${c.id} needs a block hash`);
      assert.ok(Number.isInteger(c.chainId), `chain ${c.id} needs a chain id`);
      const blockText = String(c.block).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      assert.ok(DOC.includes(blockText), `doc drops block ${c.block} for ${c.id}`);
    } else {
      assert.ok(Number.isInteger(c.slot) && (c.slot ?? 0) > 0, 'solana needs a slot');
      assert.match(c.genesisHash ?? '', /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'solana needs a genesis hash');
    }
    assert.ok(DOC.includes(c.host), `doc drops host ${c.host}`);
    assert.ok(DOC.includes(c.name), `doc drops chain name ${c.name}`);
  }
  const venueIds = new Set<string>();
  for (const v of DATA.venues) {
    assert.ok(!venueIds.has(v.id), `duplicate venue id ${v.id}`);
    venueIds.add(v.id);
    assert.ok(DATA.chains.some((c) => c.id === v.chain), `venue ${v.id} names unknown chain ${v.chain}`);
    assert.ok(v.name.length > 0 && v.version.length > 0, `venue ${v.id} lost name/version`);
    assert.ok(v.reachableFromLiveContractToday.length > 10, `venue ${v.id} lost reachability`);
    assert.ok(typeof v.needsNewContract === 'boolean', `venue ${v.id} lost needsNewContract`);
    assert.ok(v.needsNewContractNote.length > 5, `venue ${v.id} lost new-contract note`);
    assert.ok(v.read.host.length > 0 && v.read.readAtPt.length > 0, `venue ${v.id} lost read block/host/PT`);
    assert.ok(v.family === 'solana' ? Number.isInteger(v.read.slot) : Number.isInteger(v.read.block), `venue ${v.id} lost its read block or slot`);
    if (v.routerAddress !== null) {
      assert.match(v.routerAddress, ADDRESS_RE, `venue ${v.id} router is not a 40-hex address`);
      assert.ok(v.routerRead, `venue ${v.id} needs a router read`);
      assert.equal(v.routerRead?.address, v.routerAddress, `venue ${v.id} router read address differs`);
      assert.ok((v.routerRead?.codeBytes ?? 0) > 0, `venue ${v.id} router has no code evidence`);
      assert.ok(v.routerRead?.host && v.routerRead?.readAtPt, `venue ${v.id} router read lost host/PT`);
      assert.ok(DOC.includes(v.routerAddress), `doc drops router ${v.routerAddress} for ${v.id}`);
    } else {
      assert.ok((v.routerUnknownReason ?? '').length > 20, `venue ${v.id} dropped its router UNKNOWN/NONE_ONCHAIN reason`);
      assert.ok(['UNKNOWN', 'CANDIDATE_UNCONFIRMED', 'NONE_ONCHAIN'].includes(v.routerStatus), `venue ${v.id} router status is not explicit`);
      const first = v.supporting[0];
      assert.ok(first && first.address.length > 0, `venue ${v.id} needs at least one supporting on-chain read`);
      assert.ok(DOC.includes(first.address), `doc drops supporting address ${first.address} for ${v.id}`);
    }
    assert.ok(v.evidence.length > 0, `venue ${v.id} lost its evidence array`);
    for (const e of v.evidence) {
      assert.ok(e.host.length > 0 && e.readAtPt.length > 0, `venue ${v.id} evidence row lost host/PT`);
      if (v.family === 'evm') {
        assert.match(e.address, ADDRESS_RE, `venue ${v.id} evidence address invalid`);
        assert.ok(e.codeBytes > 0, `venue ${v.id} evidence ${e.address} has no code bytes`);
      } else {
        assert.ok(e.address.length > 0 && e.owner && (e.dataBytes ?? 0) > 0, `solana venue ${v.id} lost account evidence`);
      }
    }
    for (const p of v.probes ?? []) {
      assert.match(p.address, ADDRESS_RE, `venue ${v.id} probe address invalid`);
      assert.ok(p.readAtPt.length > 0, `venue ${v.id} probe lost PT time`);
    }
    assert.ok(DOC.includes(v.name), `doc drops venue ${v.name}`);
  }
  assert.ok(DATA.venues.some((v) => v.chain === 'ethereum'), 'no ethereum venue');
  assert.ok(DATA.venues.some((v) => v.chain === 'base'), 'no base venue');
  assert.ok(DATA.venues.some((v) => v.chain === 'arbitrum'), 'no arbitrum venue');
  assert.ok(DATA.venues.some((v) => v.chain === 'solana'), 'no solana venue');
  const ethV3 = DATA.venues.find((v) => v.id === 'ethereum-uniswap-v3');
  assert.ok(ethV3?.reachableFromLiveContractToday.startsWith('Swap leg only'), 'live mainnet V3 swap-leg reachability lost');
  assert.equal(ethV3?.needsNewContract, true);
  for (const v of DATA.venues.filter((x) => x.id !== 'ethereum-uniswap-v3')) {
    assert.ok(v.reachableFromLiveContractToday.startsWith('No'), `venue ${v.id} must not claim live arbitrage reachability`);
  }
});

test('all 18 lenders keep live-chain evidence, unknown chains and fee citations that match canon', () => {
  assert.deepEqual(DATA.lenders.map((l) => l.providerId).sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1));
  const seen = new Set<string>();
  for (const l of DATA.lenders) {
    assert.ok(l.name.length > 0 && l.entry.length > 0 && l.callback.length > 0, `lender ${l.providerId} lost entry/callback`);
    assert.ok(typeof l.canFundOneTx === 'boolean' && l.canFundNote.length > 10, `lender ${l.providerId} lost canFund answer`);
    const keys = Object.keys(l.evidence).sort();
    assert.deepEqual(keys, [...EVM_CHAINS].sort(), `lender ${l.providerId} must cover ethereum/base/arbitrum evidence`);
    for (const c of EVM_CHAINS) {
      const e = l.evidence[c] ?? {};
      if (l.liveChains.includes(c)) {
        assert.equal(e.status, 'live', `lender ${l.providerId} live chain ${c} lacks live status`);
        assert.match(String(e.address ?? ''), ADDRESS_RE, `lender ${l.providerId} ${c} address invalid`);
        assert.ok(Number(e.codeBytes) > 0, `lender ${l.providerId} ${c} lost code bytes`);
        assert.ok(Number.isInteger(e.block) && Number(e.block) > 0, `lender ${l.providerId} ${c} lost block`);
        assert.ok(String(e.host ?? '').length > 0 && String(e.readAtPt ?? '').length > 0, `lender ${l.providerId} ${c} lost host/PT`);
      } else {
        assert.ok((l.chainsUnknown[c] ?? '').length > 20, `lender ${l.providerId} ${c} must say UNKNOWN with a reason`);
        assert.equal(e.status, 'UNKNOWN', `lender ${l.providerId} ${c} must be UNKNOWN`);
      }
    }
    const fee = l.fee;
    assert.ok(fee.canonClaim.length > 0 && fee.canonText.length > 0 && fee.docUrl.length > 0 && fee.docReadAtPt.length > 0, `lender ${l.providerId} fee lost its citation`);
    const claimRow = CLAIMS.get(fee.canonClaim);
    assert.ok(claimRow, `lender ${l.providerId} cites missing claim ${fee.canonClaim}`);
    assert.ok(claimRow?.value.includes(fee.canonText), `lender ${l.providerId} fee text drifted from claim ${fee.canonClaim}`);
    assert.equal(claimRow?.url, fee.docUrl, `lender ${l.providerId} fee URL drifted from claim ${fee.canonClaim}`);
    assert.equal(claimRow?.readAtPt, fee.docReadAtPt, `lender ${l.providerId} fee PT read time drifted from claim ${fee.canonClaim}`);
    for (const id of fee.supportingClaims ?? []) {
      assert.ok(CLAIMS.has(id), `lender ${l.providerId} cites missing supporting claim ${id}`);
    }
    if (fee.kind === 'docs-fixed') {
      assert.ok(Number.isInteger(fee.bps), `fixed fee lender ${l.providerId} needs integer bps`);
      const bps = fee.bps as number;
      const pct = (bps / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
      const matches = bps === 0
        ? /\b0 fees?\b|\b0 bps\b/i.test(fee.canonText)
        : fee.canonText.includes(`${bps} bps`) || fee.canonText.includes(`${pct}%`);
      assert.ok(matches, `fixed fee lender ${l.providerId} bps ${bps} does not match cited text "${fee.canonText}"`);
      assert.ok(fee.liveReads.length > 0, `fixed fee lender ${l.providerId} needs a live read`);
      for (const lr of fee.liveReads) {
        checkFeeRead(lr);
        assert.equal(lr.bps, bps, `live fee read drifts from fixed fee for lender ${l.providerId}`);
      }
    } else if (fee.kind === 'docs-formula') {
      assert.equal(fee.bps, null, `formula fee lender ${l.providerId} must not carry a fixed bps`);
      assert.ok((fee.formula ?? '').length > 10, `formula fee lender ${l.providerId} lost its formula`);
      for (const lr of fee.liveReads) checkFeeRead(lr);
      if (fee.liveBpsAtRead !== undefined) {
        const liveReads = fee.liveReads.filter((x) => x.unit !== 'FAILED' && x.bps !== undefined);
        for (const lr of liveReads) {
          assert.equal(lr.bps, fee.liveBpsAtRead, `formula live read drift for lender ${l.providerId}`);
        }
        const pct = (fee.liveBpsAtRead / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
        if ([4, 8, 15, 16].includes(l.providerId)) {
          assert.ok(fee.canonText.includes(`${pct}%`) || fee.canonText.includes(`${fee.liveBpsAtRead} bps`), `formula lender ${l.providerId} live ${fee.liveBpsAtRead} bps does not match cited text "${fee.canonText}"`);
        }
      }
    } else if (fee.kind === 'unknown') {
      assert.equal(fee.bps, null, `UNKNOWN fee lender ${l.providerId} must not carry a guessed bps`);
      const supportsUnknown = claimRow?.status === 'NOT STATED'
        || /no (numeric )?(flash[- ]loan )?(fee|rate)|no fee|no flashLoan|no fee number|not a flash lender/i.test(claimRow?.value ?? '');
      assert.ok(supportsUnknown, `UNKNOWN fee lender ${l.providerId} cites a claim that states a fee`);
    } else if (fee.kind === 'formula-and-unknown') {
      assert.equal(fee.bps, null, `mixed fee lender ${l.providerId} must not carry a guessed bps`);
      assert.ok((fee.formula ?? '').length > 20, `mixed fee lender ${l.providerId} lost its formula`);
      assert.ok((fee.supportingClaims ?? []).length > 0, `mixed fee lender ${l.providerId} needs its supporting claim`);
      assert.match(fee.canonText, /0%.*100%.*0\.0001%/, 'mixed fee cited text lost the fee range');
    } else {
      assert.fail(`unknown fee kind ${String(fee.kind)} for lender ${l.providerId}`);
    }
    assert.ok(!seen.has(l.name), `duplicate lender name ${l.name}`);
    seen.add(l.name);
  }
  // Known structural answers must not silently flip.
  const byId = new Map(DATA.lenders.map((l) => [l.providerId, l]));
  assert.equal(byId.get(5)?.canFundOneTx, false, 'Compound V3 Comet must stay NOT A FLASH LENDER');
  assert.equal(byId.get(9)?.canFundOneTx, false, 'Equalizer has no deployment');
  assert.equal(byId.get(10)?.canFundOneTx, false, 'dYdX Solo markets are closing');
  assert.equal(byId.get(11)?.canFundOneTx, true);
  assert.deepEqual(byId.get(1)?.liveChains, ['ethereum', 'base', 'arbitrum']);
  assert.deepEqual(byId.get(2)?.liveChains, ['ethereum', 'base', 'arbitrum']);
  assert.deepEqual(byId.get(9)?.liveChains, []);
  assert.deepEqual(byId.get(11)?.liveChains, ['ethereum']);
  assert.deepEqual(byId.get(14)?.liveChains, ['ethereum', 'base']);
  assert.match(byId.get(11)?.chainsUnknown.arbitrum ?? '', /UNKNOWN/);
  const dss = byId.get(11)?.fee.liveReads ?? [];
  assert.ok(dss.some((r) => r.unit === 'FAILED' && r.method === 'toll()'), 'DssFlash toll() FAILED read must stay');
});

test('prose names every lender, fee source URL, venue and chain with a PT read time', () => {
  for (const l of DATA.lenders) {
    const shortName = l.name.split(' (')[0] ?? l.name;
    assert.ok(DOC.includes(shortName), `doc drops lender ${shortName}`);
    assert.ok(DOC.includes(l.fee.canonClaim), `doc drops fee claim ${l.fee.canonClaim} for ${l.name}`);
    assert.ok(DOC.includes(l.fee.docUrl), `doc drops fee source URL ${l.fee.docUrl}`);
    assert.ok(DOC.includes(l.fee.docReadAtPt), `doc drops fee PT read time ${l.fee.docReadAtPt} for ${l.name}`);
  }
  for (const v of DATA.venues) {
    assert.ok(DOC.includes(v.name), `doc drops venue ${v.name}`);
    for (const e of v.evidence) {
      if (v.family === 'evm') assert.ok(DOC.includes(e.address), `doc drops evidence address ${e.address} for ${v.id}`);
    }
  }
  for (const id of ['A08-3', 'L03-1', 'U01-1', 'L05-1', 'L08-2', 'L12-2', 'L18-1', 'L02-1', 'U03-1']) {
    assert.ok(DOC.includes(id), `doc drops supporting claim ${id}`);
  }
  assert.ok(DOC.includes('FAILED'), 'doc hides a FAILED read');
  assert.ok(DOC.includes('UNKNOWN'), 'doc hides an UNKNOWN value');
});

test('round-trip guard symbols, checks, errors and proving tests still exist at their pinned lines', () => {
  assert.ok(CONTRACT.includes('function _settleRoutePlan'));
  assert.ok(CONTRACT.includes('function _settleLiquidationPlan'));
  for (const check of DATA.round_trip_guard.checks) {
    const line = CA[check.line - 1] ?? '';
    const errorName = check.error.slice(0, check.error.indexOf('('));
    assert.ok(line.includes(`if (${check.condition}) revert ${errorName}(`), `guard check drifted at line ${check.line}: want ${check.condition} -> ${errorName}`);
    assert.ok(DOC.includes(errorName), `doc drops guard error ${errorName}`);
  }
  for (const t of DATA.round_trip_guard.tests) {
    const text = readFileSync(join(ROOT, t.file), 'utf8');
    const line = lines(text)[t.line - 1] ?? '';
    assert.ok(line.includes(`function ${t.name}(`), `proving test ${t.name} is not at ${t.file}:${t.line}`);
    assert.ok(DOC.includes(t.name), `doc drops proving test ${t.name}`);
  }
  assert.ok(DOC.includes('_settleRoutePlan') && DOC.includes('_settleLiquidationPlan'), 'doc drops the settlement guard symbols');
  assert.match(DOC, /inside the same callback/i);
  assert.match(DOC, /reverts by name/i);
  const ul = readFileSync(join(ROOT, 'contracts/test/UniversalLiquidation.t.sol'), 'utf8');
  const fl = readFileSync(join(ROOT, 'contracts/test/FlashLiquidator.t.sol'), 'utf8');
  assert.ok(ul.includes('NotProfitable.selector') && ul.includes('RepayShortfall.selector'), 'UniversalLiquidation tests lost named guard assertions');
  assert.ok(fl.includes('RepayShortfall.selector'), 'FlashLiquidator tests lost the named RepayShortfall assertion');
});

test('optimal-size rule keeps maximise net, flash fee, price impact, measured pool depth and no fixed cap', () => {
  const rule = DATA.optimal_size.rule.toLowerCase();
  for (const phrase of ['maximise net', 'flash', 'price impact', 'measured pool depth', 'no fixed cap']) {
    assert.ok(rule.includes(phrase), `optimal-size rule drops "${phrase}"`);
  }
  assert.equal(DATA.optimal_size.no_fixed_cap, true);
  assert.ok(DATA.optimal_size.constraints.length >= 2, 'optimal-size rule needs its feasibility constraints');
  const docLower = DOC.toLowerCase();
  for (const phrase of ['maximise net', 'flash fee', 'price impact', 'measured pool depth', 'no fixed cap']) {
    assert.ok(docLower.includes(phrase), `doc optimal-size rule drops "${phrase}"`);
  }
  assert.match(docLower, /argmax/);
});

test('optimal-size argmax is implemented in src/arb-size.ts with the listed pool reads and pinned tests', () => {
  const impl = DATA.optimal_size.implementation;
  assert.ok(impl, 'machine optimal_size implementation block is missing');
  assert.equal(impl?.file, 'src/arb-size.ts');
  assert.equal(impl?.function, 'optimiseArbSize');
  assert.equal(impl?.test, 'tests/arb-size.test.ts');
  assert.equal(impl?.definition_test, 'tests/arbitrage-definition.test.ts');
  assert.ok(DATA.optimal_size.status.includes('src/arb-size.ts'), 'machine status must name the implementation file');
  assert.ok(DATA.optimal_size.status.includes('optimiseArbSize'), 'machine status must name the implementation function');
  assert.ok(!/no argmax optimiser is implemented yet/i.test(DATA.optimal_size.status), 'stale gap text in optimal_size.status');
  const source = readFileSync(join(ROOT, 'src/arb-size.ts'), 'utf8');
  assert.ok(source.includes('export function optimiseArbSize('), 'src/arb-size.ts must export optimiseArbSize');
  assert.ok(source.includes('export async function readArbPoolDepth('), 'src/arb-size.ts must export readArbPoolDepth');
  assert.ok(source.includes('export const ARB_POOL_DEPTH_READS'), 'src/arb-size.ts must list the pool reads');
  assert.ok(source.includes('export const ARB_LENDER_CAPACITY_READS'), 'src/arb-size.ts must list the lender capacity reads');
  for (const term of [...DATA.definition.required_term_ids, 'price_impact_usd']) {
    assert.ok((impl?.terms ?? []).includes(term), `optimal-size implementation drops term ${term}`);
    assert.ok(source.includes(term), `src/arb-size.ts drops term ${term}`);
  }
  for (const read of impl?.pool_reads ?? []) {
    assert.ok(source.includes(`method: '${read}'`), `src/arb-size.ts drops pool read ${read}`);
    assert.ok(DOC.includes(read), `doc drops pool read ${read}`);
  }
  for (const read of impl?.pool_reads_tick_crossing ?? []) {
    const method = read.split('.')[0] ?? read;
    assert.ok(DOC.includes(method), `doc drops tick-crossing read ${method}`);
  }
  assert.ok((impl?.lender_capacity_reads ?? []).length >= 6, 'lender capacity reads must cover the lender families');
  assert.match(impl?.caps ?? '', /cap/i);
  assert.match(source, /safetyCapsUsd/);
  assert.match(source, /argmax/i);
  assert.match(source, /no fixed cap/i);
  assert.ok(DOC.includes('src/arb-size.ts') && DOC.includes('optimiseArbSize'), 'doc section 6 must name the implementation');
  assert.ok(DOC.includes('tests/arb-size.test.ts'), 'doc section 6 must name the pinned test');
  for (const read of ['slot0()', 'liquidity()', 'fee()', 'token0()', 'token1()', 'decimals()', 'tickSpacing()', 'tickBitmap(int16)', 'ticks(int24)']) {
    assert.ok(DOC.includes(read), `doc drops pool read ${read}`);
  }
});
