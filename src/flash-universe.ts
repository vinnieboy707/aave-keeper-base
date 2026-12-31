// PURPOSE: The flash-loan search space, discovered rather than assumed.
/**
 * The flash-loan search space, discovered rather than assumed.
 *
 * A liquidation needs the debt asset before it can repay the debt, and every
 * provider prices that borrow differently: Aave charges 5 bps, Balancer 0, a
 * Uniswap V3 pool the pool fee, Morpho 0, and each has a different ceiling on how
 * much of a given asset it can actually lend at this instant. Hardcoding one
 * provider caps the trade at that provider's size and fee; hardcoding a list of
 * assets silently narrows the search space as the pool adds reserves.
 *
 * So the universe is a measurement, not a constant: `npm run universe` probes
 * each provider's own view functions on chain, records the call that proved it,
 * and writes the result to `state/flash-universe.json`. This module owns the
 * shape, the persistence and the selection; the script owns the network.
 *
 * Selection is deliberately boring: only providers that can lend the full amount
 * are candidates, and they are ordered by fee and then by size. A cheaper
 * provider that cannot cover the trade is not "cheaper", it is unavailable.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Address } from 'viem';

export type FlashProviderKind =
  | 'aave-v3'
  | 'balancer-v2'
  | 'morpho-blue'
  | 'uniswap-v3'
  | 'uniswap-v4'
  | 'compound-v3'
  | 'euler-v2'
  | 'spark'
  | 'uniswap-v2'
  | 'equalizer'
  | 'solo-margin'
  | 'dss-flash';

/** One asset a provider will lend, and how much of it is lendable now. */
export interface FlashAssetOffer {
  address: Address;
  symbol: string;
  decimals: number;
  /** The most this provider can lend in one flash loan, in token units. */
  availableWei: bigint;
  /** USD value at the discovery block, when a price was available. */
  availableUsd?: number;
}

export interface FlashProvider {
  kind: FlashProviderKind;
  name: string;
  address: Address;
  /** The fee this provider charges for a flash loan, in bps of the borrowed amount. */
  feeBps: number;
  /** The on-chain call that proved the provider is live and what it answered. */
  proof: { call: string; result: string };
  assets: FlashAssetOffer[];
  /** How the size was derived, when it is not simply a token balance. */
  sizeNote?: string;
}

/** A provider that was looked for and is not usable, with the reason it was dropped. */
export interface ExcludedProvider {
  name: string;
  address?: Address;
  reason: string;
}

export interface FlashUniverse {
  version: 1;
  chainId: number;
  block: number;
  discoveredAt: string;
  providers: FlashProvider[];
  excluded: ExcludedProvider[];
}

export interface SerializedUniverse {
  version: 1;
  chainId: number;
  block: number;
  discoveredAt: string;
  providers: (Omit<FlashProvider, 'assets'> & {
    assets: (Omit<FlashAssetOffer, 'availableWei'> & { availableWei: string })[];
  })[];
  excluded: ExcludedProvider[];
}

export function serializeUniverse(universe: FlashUniverse): SerializedUniverse {
  return {
    ...universe,
    providers: universe.providers.map((provider) => ({
      ...provider,
      assets: provider.assets.map((asset) => ({ ...asset, availableWei: asset.availableWei.toString() })),
    })),
  };
}

export function deserializeUniverse(stored: unknown): FlashUniverse {
  if (stored === null || typeof stored !== 'object') throw new Error('flash universe is not an object');
  const raw = stored as SerializedUniverse;
  if (raw.version !== 1) throw new Error(`unsupported flash universe version: ${String(raw.version)}`);
  if (!Array.isArray(raw.providers)) throw new Error('flash universe has no providers array');
  return {
    version: 1,
    chainId: raw.chainId,
    block: raw.block,
    discoveredAt: raw.discoveredAt,
    excluded: Array.isArray(raw.excluded) ? raw.excluded : [],
    providers: raw.providers.map((provider) => ({
      ...provider,
      assets: provider.assets.map((asset) => {
        // A string that is not an integer is a corrupted file, not a zero balance:
        // reading it as zero would silently remove an asset from the search space.
        if (!/^\d+$/.test(asset.availableWei)) {
          throw new Error(`flash universe asset ${asset.symbol} has a non-integer size: ${asset.availableWei}`);
        }
        return { ...asset, availableWei: BigInt(asset.availableWei) };
      }),
    })),
  };
}

export const UNIVERSE_PATH = process.env.FLASH_UNIVERSE_FILE ?? 'state/flash-universe.json';

export function loadUniverse(file = UNIVERSE_PATH): FlashUniverse {
  if (!existsSync(file)) {
    throw new Error(`flash universe not found: ${file} — run npm run universe to discover it`);
  }
  return deserializeUniverse(JSON.parse(readFileSync(file, 'utf8')));
}

export function saveUniverse(universe: FlashUniverse, file = UNIVERSE_PATH): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(serializeUniverse(universe), null, 2)}\n`);
  renameSync(tmp, file);
}

/**
 * A short fingerprint of the search space, written to the log and the audit
 * trail so a run can be tied to the universe it searched — the same reason the
 * policy digest exists.
 */
export function universeDigest(universe: FlashUniverse): string {
  return createHash('sha256').update(JSON.stringify(serializeUniverse(universe))).digest('hex').slice(0, 12);
}

export function offersForAsset(universe: FlashUniverse, asset: Address): { provider: FlashProvider; offer: FlashAssetOffer }[] {
  const wanted = asset.toLowerCase();
  const found: { provider: FlashProvider; offer: FlashAssetOffer }[] = [];
  for (const provider of universe.providers) {
    for (const offer of provider.assets) {
      if (offer.address.toLowerCase() === wanted) found.push({ provider, offer });
    }
  }
  return found;
}

export function distinctAssets(universe: FlashUniverse): number {
  return new Set(universe.providers.flatMap((provider) => provider.assets.map((asset) => asset.address.toLowerCase()))).size;
}

export function totalOffers(universe: FlashUniverse): number {
  return universe.providers.reduce((sum, provider) => sum + provider.assets.length, 0);
}

export interface ProviderCandidate {
  provider: FlashProvider;
  offer: FlashAssetOffer;
  feeBps: number;
  availableWei: bigint;
}

export interface ProviderRejection {
  provider: string;
  reason: string;
  detail: string;
}

export type ProviderChoice =
  | { ok: true; candidate: ProviderCandidate; rejected: ProviderRejection[] }
  | { ok: false; reason: string; rejected: ProviderRejection[] };

/**
 * The providers that can lend `amountWei` of `asset`, cheapest first, then by how
 * much more they can lend. Every excluded provider carries a named reason: "no
 * provider" is not an answer an operator can act on, "Aave offers 12,000 of the
 * 40,000 needed" is.
 */
export function rankProviders(
  universe: FlashUniverse,
  input: { asset: Address; amountWei: bigint; maxFeeBps?: number },
): { candidates: ProviderCandidate[]; rejected: ProviderRejection[] } {
  const rejected: ProviderRejection[] = [];
  const candidates: ProviderCandidate[] = [];

  if (universe.providers.length === 0) {
    return { candidates, rejected: [{ provider: '(none)', reason: 'empty-universe', detail: 'no provider was discovered' }] };
  }

  for (const provider of universe.providers) {
    const offers = provider.assets.filter((asset) => asset.address.toLowerCase() === input.asset.toLowerCase());
    if (offers.length === 0) {
      rejected.push({
        provider: provider.name,
        reason: 'asset-not-offered',
        detail: `${provider.name} does not lend this asset`,
      });
      continue;
    }
    const offer = offers.reduce((best, current) => (current.availableWei > best.availableWei ? current : best));
    if (input.maxFeeBps !== undefined && provider.feeBps > input.maxFeeBps) {
      rejected.push({
        provider: provider.name,
        reason: 'fee-above-cap',
        detail: `${provider.feeBps} bps exceeds the ${input.maxFeeBps} bps ceiling`,
      });
      continue;
    }
    if (offer.availableWei < input.amountWei) {
      rejected.push({
        provider: provider.name,
        reason: 'size-too-small',
        detail: `can lend ${offer.availableWei.toString()} of ${input.amountWei.toString()} needed`,
      });
      continue;
    }
    candidates.push({ provider, offer, feeBps: provider.feeBps, availableWei: offer.availableWei });
  }

  candidates.sort((a, b) => {
    if (a.feeBps !== b.feeBps) return a.feeBps - b.feeBps;
    if (a.availableWei !== b.availableWei) return a.availableWei > b.availableWei ? -1 : 1;
    return a.provider.name.localeCompare(b.provider.name);
  });

  return { candidates, rejected };
}

export function chooseProvider(
  universe: FlashUniverse,
  input: { asset: Address; amountWei: bigint; maxFeeBps?: number },
): ProviderChoice {
  const { candidates, rejected } = rankProviders(universe, input);
  const first = candidates[0];
  if (first === undefined) {
    const offered = universe.providers.some((provider) =>
      provider.assets.some((asset) => asset.address.toLowerCase() === input.asset.toLowerCase()),
    );
    return { ok: false, reason: offered ? 'no-provider-with-size' : 'no-provider-offers-asset', rejected };
  }
  return { ok: true, candidate: first, rejected };
}

/** One-line summary per provider, for the boot log and the analysis report. */
export function summariseUniverse(universe: FlashUniverse): string[] {
  return [
    `universe block ${universe.block}, ${universe.providers.length} providers, ${distinctAssets(universe)} assets, ${totalOffers(universe)} offers`,
    ...universe.providers.map(
      (provider) =>
        `${provider.name} ${provider.address} fee ${provider.feeBps} bps, ${provider.assets.length} assets: ` +
        `${provider.assets.map((asset) => asset.symbol).join(',')}`,
    ),
    ...universe.excluded.map((entry) => `excluded ${entry.name}: ${entry.reason}`),
  ];
}
