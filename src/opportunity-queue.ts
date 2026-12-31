// PURPOSE: One opportunity queue for every liquidation and swap route.
/**
 * One opportunity queue for every liquidation and swap route.
 *
 * Every item names the chain, its venue and its flash lender. A match is made
 * only from the recorded catalog: the venue must cover the chain and the lender
 * must be approved and able to fund on that chain. An unmatched item stays in
 * the queue with `UNMATCHED` and the reason, never silently dropped. Every
 * status change is appended to the item's history until it is `done` or
 * `failed`, and the queue head is the oldest matched queued item.
 */
export const OPPORTUNITY_QUEUE_SCHEMA = 'opportunity-queue/v1';

export type OpportunityKind = 'liquidation' | 'swap_route';
export type OpportunityStatus = 'unmatched' | 'queued' | 'executing' | 'done' | 'failed';

export interface VenueCatalogRow {
  id: string;
  chains: readonly string[];
  coverage: 'covered' | 'partial';
}

export interface LenderCatalogRow {
  id: string;
  chains: readonly string[];
  approved: boolean;
  canFundOneTx: boolean;
  /** Numeric fee bps when a live read or vendor doc states it; null means UNKNOWN, never zero. */
  feeBps: number | null;
  source: string;
}

export interface OpportunityQueueItem {
  id: string;
  kind: OpportunityKind;
  chain: string;
  subject: string;
  rule: string;
  assets: string[];
  legs: { asset: string; side: 'input' | 'output' }[];
  venue: string | null;
  venueMatch: 'MATCHED' | 'UNMATCHED';
  flashLender: string | null;
  flashLenderMatch: 'MATCHED' | 'UNMATCHED';
  flashFeeBps: number | null;
  trueNetReady: boolean;
  status: OpportunityStatus;
  reason: string;
  createdAtMs: number;
  updatedAtMs: number;
  firstPriceBlock: string | null;
  history: { atMs: number; status: OpportunityStatus; note: string }[];
}

export interface OpportunityQueue {
  schema: typeof OPPORTUNITY_QUEUE_SCHEMA;
  updatedAtMs: number;
  items: OpportunityQueueItem[];
}

export interface OpportunityCatalog {
  venues: readonly VenueCatalogRow[];
  lenders: readonly LenderCatalogRow[];
}

/** Sources: config/opportunity-radar.json venues and data/discovery/venue-lender-matrix-2026-12-23.json. */
export const DEFAULT_OPPORTUNITY_CATALOG: OpportunityCatalog = {
  venues: [
    { id: 'aave-v3', chains: ['ethereum', 'base', 'arbitrum'], coverage: 'covered' },
    { id: 'uniswap-v3', chains: ['ethereum', 'base', 'arbitrum'], coverage: 'covered' },
    { id: 'aerodrome', chains: ['base'], coverage: 'partial' },
    { id: 'pancakeswap', chains: ['ethereum', 'base', 'arbitrum'], coverage: 'partial' },
    { id: 'sushiswap', chains: ['ethereum'], coverage: 'partial' },
    { id: 'curve', chains: ['ethereum', 'arbitrum'], coverage: 'partial' },
    { id: 'balancer-v2', chains: ['ethereum', 'base', 'arbitrum'], coverage: 'partial' },
    { id: 'balancer-v3', chains: ['ethereum', 'base', 'arbitrum'], coverage: 'partial' },
    { id: 'camelot', chains: ['arbitrum'], coverage: 'partial' },
    { id: 'morpho', chains: ['ethereum', 'base'], coverage: 'partial' },
    { id: 'euler', chains: ['ethereum', 'base'], coverage: 'partial' },
    { id: 'fluid', chains: ['ethereum'], coverage: 'partial' },
    { id: 'spark', chains: ['ethereum'], coverage: 'partial' },
    { id: 'dodo', chains: ['ethereum'], coverage: 'partial' },
  ],
  lenders: [
    {
      id: 'aave-v3-pool',
      chains: ['ethereum', 'base', 'arbitrum'],
      approved: true,
      canFundOneTx: true,
      feeBps: null,
      source: 'Aave V3 Pool FLASHLOAN_PREMIUM_TOTAL must be read live; fee UNKNOWN here, never zero',
    },
    {
      id: 'balancer-v2-vault',
      chains: ['ethereum', 'base', 'arbitrum'],
      approved: true,
      canFundOneTx: true,
      feeBps: 0,
      source: 'data/discovery/venue-lender-matrix-2026-12-23.json: Vault flash fee 0 bps live read on Ethereum',
    },
  ],
};

export function emptyOpportunityQueue(nowMs = 0): OpportunityQueue {
  return { schema: OPPORTUNITY_QUEUE_SCHEMA, updatedAtMs: nowMs, items: [] };
}

function venueFor(chain: string, catalog: OpportunityCatalog, requested: string | null | undefined, kind: OpportunityKind) {
  if (requested !== undefined && requested !== null && requested !== '') {
    const row = catalog.venues.find((venue) => venue.id === requested);
    if (row === undefined) return { venue: requested, ok: false, reason: `venue ${requested} is not in the catalog` };
    if (!row.chains.includes(chain)) {
      return { venue: requested, ok: false, reason: `venue ${requested} does not cover ${chain}` };
    }
    return { venue: requested, ok: true, reason: `${requested} covers ${chain} (${row.coverage})` };
  }
  if (kind === 'liquidation') {
    const liquidation = catalog.venues.find((venue) => venue.id === 'aave-v3' && venue.chains.includes(chain));
    if (liquidation !== undefined) return { venue: liquidation.id, ok: true, reason: `aave-v3 covers ${chain}` };
    return { venue: null, ok: false, reason: `no default liquidation venue for ${chain}` };
  }
  const routeVenue = catalog.venues.find((venue) => venue.id === 'uniswap-v3' && venue.chains.includes(chain));
  if (routeVenue !== undefined) return { venue: routeVenue.id, ok: true, reason: `uniswap-v3 covers ${chain}` };
  return { venue: null, ok: false, reason: `no default swap venue for ${chain}` };
}

function lenderFor(chain: string, catalog: OpportunityCatalog, requested?: string | null) {
  if (requested !== undefined && requested !== null && requested !== '') {
    const row = catalog.lenders.find((lender) => lender.id === requested);
    if (row === undefined) return { lender: requested, ok: false, feeBps: null, reason: `lender ${requested} is not approved in the catalog` };
    if (!row.approved || !row.canFundOneTx) return { lender: requested, ok: false, feeBps: row.feeBps, reason: `lender ${requested} cannot fund a one-transaction flash loan` };
    if (!row.chains.includes(chain)) return { lender: requested, ok: false, feeBps: row.feeBps, reason: `lender ${requested} does not fund ${chain}` };
    return { lender: requested, ok: true, feeBps: row.feeBps, reason: `${requested} funds ${chain}; fee ${row.feeBps === null ? 'UNKNOWN' : `${row.feeBps} bps`}` };
  }
  const candidates = catalog.lenders.filter((lender) => lender.approved && lender.canFundOneTx && lender.chains.includes(chain));
  if (candidates.length === 0) return { lender: null, ok: false, feeBps: null, reason: `no approved lender can fund ${chain}` };
  const known = candidates.filter((lender) => lender.feeBps !== null).sort((a, b) => (a.feeBps ?? 0) - (b.feeBps ?? 0));
  const selected = known[0] ?? candidates[0];
  return {
    lender: selected?.id ?? null,
    ok: selected !== undefined,
    feeBps: selected?.feeBps ?? null,
    reason: `selected ${selected?.id ?? 'none'} for ${chain}; fee ${selected?.feeBps === null || selected === undefined ? 'UNKNOWN' : `${selected.feeBps} bps`}`,
  };
}

export interface EnqueueInput {
  id: string;
  kind: OpportunityKind;
  chain: string;
  subject: string;
  rule: string;
  assets?: readonly string[];
  legs?: readonly { asset: string; side: 'input' | 'output' }[];
  venue?: string | null;
  flashLender?: string | null;
  nowMs: number;
  catalog?: OpportunityCatalog;
}

export function enqueueOpportunity(queue: OpportunityQueue, input: EnqueueInput): { queue: OpportunityQueue; item: OpportunityQueueItem; added: boolean } {
  const existing = queue.items.find((item) => item.id === input.id);
  if (existing !== undefined) return { queue, item: existing, added: false };
  const catalog = input.catalog ?? DEFAULT_OPPORTUNITY_CATALOG;
  const venue = venueFor(input.chain, catalog, input.venue, input.kind);
  const lender = lenderFor(input.chain, catalog, input.flashLender);
  const matched = venue.ok && lender.ok;
  const status: OpportunityStatus = matched ? 'queued' : 'unmatched';
  const reason = matched
    ? `${venue.reason}; ${lender.reason}`
    : [venue.ok ? '' : venue.reason, lender.ok ? '' : lender.reason].filter(Boolean).join('; ');
  const item: OpportunityQueueItem = {
    id: input.id,
    kind: input.kind,
    chain: input.chain,
    subject: input.subject,
    rule: input.rule,
    assets: [...(input.assets ?? [])],
    legs: [...(input.legs ?? [])],
    venue: venue.venue,
    venueMatch: venue.ok ? 'MATCHED' : 'UNMATCHED',
    flashLender: lender.lender,
    flashLenderMatch: lender.ok ? 'MATCHED' : 'UNMATCHED',
    flashFeeBps: lender.feeBps,
    trueNetReady: matched && lender.feeBps !== null,
    status,
    reason,
    createdAtMs: input.nowMs,
    updatedAtMs: input.nowMs,
    firstPriceBlock: null,
    history: [{ atMs: input.nowMs, status, note: reason }],
  };
  return {
    queue: { ...queue, updatedAtMs: input.nowMs, items: [...queue.items, item] },
    item,
    added: true,
  };
}

export function queueHead(queue: OpportunityQueue): OpportunityQueueItem | undefined {
  return queue.items.find((item) => item.status === 'queued');
}

export function advanceOpportunity(
  queue: OpportunityQueue,
  id: string,
  status: OpportunityStatus,
  note: string,
  nowMs: number,
): { queue: OpportunityQueue; item: OpportunityQueueItem | undefined } {
  let changed: OpportunityQueueItem | undefined;
  const items = queue.items.map((item) => {
    if (item.id !== id) return item;
    changed = {
      ...item,
      status,
      reason: note,
      updatedAtMs: nowMs,
      history: [...item.history, { atMs: nowMs, status, note }],
    };
    return changed;
  });
  if (changed === undefined) return { queue, item: undefined };
  return { queue: { ...queue, updatedAtMs: nowMs, items }, item: changed };
}

export function setFirstPriceBlock(
  queue: OpportunityQueue,
  id: string,
  block: string,
  nowMs: number,
): OpportunityQueue {
  return {
    ...queue,
    updatedAtMs: nowMs,
    items: queue.items.map((item) =>
      item.id === id
        ? { ...item, firstPriceBlock: block, updatedAtMs: nowMs, history: [...item.history, { atMs: nowMs, status: item.status, note: `first all-price read at block ${block}` }] }
        : item,
    ),
  };
}

export function parseOpportunityQueue(text: string): OpportunityQueue {
  const parsed = JSON.parse(text) as Partial<OpportunityQueue> | null;
  if (parsed === null || typeof parsed !== 'object' || parsed.schema !== OPPORTUNITY_QUEUE_SCHEMA) {
    throw new Error(`opportunity queue must have schema ${OPPORTUNITY_QUEUE_SCHEMA}`);
  }
  if (!Array.isArray(parsed.items)) throw new Error('opportunity queue has no items array');
  return parsed as OpportunityQueue;
}

export function serializeOpportunityQueue(queue: OpportunityQueue): string {
  return `${JSON.stringify(queue, null, 2)}\n`;
}

/** Turns radar alert candidates into queue items, one deduped id per rule/chain/subject/day. */
export function queueFromRadarAlerts(
  queue: OpportunityQueue,
  alerts: readonly {
    rule: string;
    chain: string;
    subject: string;
    numbers: Record<string, string | number | boolean | null>;
    readAtPt: string;
  }[],
  nowMs: number,
  catalog: OpportunityCatalog = DEFAULT_OPPORTUNITY_CATALOG,
): OpportunityQueue {
  let next = queue;
  for (const alert of alerts) {
    const liquidation = alert.rule.startsWith('liquidation_');
    const route = alert.rule.startsWith('route_');
    if (!liquidation && !route) continue;
    const day = alert.readAtPt.slice(0, 10);
    const id = `${alert.rule}:${alert.chain}:${alert.subject}:${day}`;
    const venue = liquidation ? 'aave-v3' : undefined;
    const flashLender = undefined;
    next = enqueueOpportunity(next, {
      id,
      kind: liquidation ? 'liquidation' : 'swap_route',
      chain: alert.chain,
      subject: alert.subject,
      rule: alert.rule,
      assets: typeof alert.numbers.asset === 'string' ? [alert.numbers.asset] : [],
      legs: typeof alert.numbers.asset === 'string' ? [{ asset: alert.numbers.asset, side: 'output' }] : [],
      ...(venue === undefined ? {} : { venue }),
      ...(flashLender === undefined ? {} : { flashLender }),
      nowMs,
      catalog,
    }).queue;
  }
  return next;
}
