// PURPOSE: OFAC screening for the borrower side of a liquidation.
/**
 * OFAC screening for the borrower side of a liquidation.
 *
 * Source: the 0xB10C mirror of OFAC's designated digital-currency addresses
 * (ETH list), which is a plain text file, free, and reachable without a key.
 * Etherscan's metadata export is Enterprise-only and returns
 * `NOTOK-Access not allowed` on a free key, so it is not an option here.
 *
 * The list is chain-agnostic by construction: an address is a key, and the same
 * key controls the same address on Base. A refreshed copy is committed under
 * `data/sanctions.txt`, and `npm run sanctions:refresh` replaces it.
 *
 * Fail-closed: with `policy.blockSanctionedBorrowers` on, the keeper refuses to
 * start unless the list exists and parses to at least one address. Silence is
 * never treated as "nothing is sanctioned".
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAddress } from 'viem';

export const SANCTIONS_SOURCE =
  'https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_ETH.txt';

/**
 * Parses the list into lowercase addresses, ignoring comments and junk.
 *
 * Accepts a plain one-address-per-line list and Etherscan's metadata export
 * shape (`"0x…";"nametag";…;"reputation";…`), so an exported label set can be
 * dropped in unchanged. Only the first field is read; labels and reputation are
 * not used, because screening here is about the address alone.
 */
export function parseSanctions(text: string): Set<string> {
  const addresses = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;

    const candidate = line.startsWith('"') ? (line.split(';')[0] ?? line).replace(/^"/, '').replace(/"$/, '').trim() : line;
    if (!isAddress(candidate, { strict: false })) continue;
    addresses.add(candidate.toLowerCase());
  }
  return addresses;
}

/** Deterministic file body, so a refresh is a reviewable diff. */
export function buildSanctionsFile(
  raw: string,
  meta: { source: string; fetchedAt: string },
): { content: string; addresses: number } {
  const set = parseSanctions(raw);
  const sorted = [...set].sort();
  const header = [
    '# OFAC sanctioned digital-currency addresses (ETH).',
    `# source: ${meta.source}`,
    `# fetched: ${meta.fetchedAt}`,
    `# addresses: ${sorted.length}`,
    '# Refresh with: npm run sanctions:refresh',
    '',
  ].join('\n');
  return { content: `${header}${sorted.join('\n')}\n`, addresses: sorted.length };
}

export function loadSanctions(file: string): Set<string> {
  if (!existsSync(file)) {
    throw new Error(
      `sanctions list not found at ${file}; run npm run sanctions:refresh, or turn off policy.blockSanctionedBorrowers`,
    );
  }
  const set = parseSanctions(readFileSync(file, 'utf8'));
  if (set.size === 0) {
    throw new Error(`sanctions list at ${file} contains no addresses; refusing to run blind`);
  }
  return set;
}

/** Short fingerprint for the audit trail, so a run can be tied to one list. */
export function sanctionsDigest(set: ReadonlySet<string>): string {
  return createHash('sha256').update([...set].sort().join(',')).digest('hex').slice(0, 12);
}
