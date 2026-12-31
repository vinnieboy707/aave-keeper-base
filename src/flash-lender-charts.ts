// PURPOSE: Flash-lender charts: one row for each provider id 1..18, with the venues and.
/**
 * Flash-lender charts: one row for each provider id 1..18, with the venues and
 * tokens or pairs the lender accepts, the fee, the combine or nest rule, and
 * the lender document URL with its California read time. Every value is drawn
 * from the cited lender document. Where the document does not state a fee, the
 * row says UNKNOWN and the runner keeps refusing that loan.
 */
export const FLASH_LENDER_CHART_SCHEMA = 'flash-lender-charts/v1';

export type CombineRule = 'allowed_documented' | 'not_stated' | 'forbidden_documented';
export type FeeStatus = 'known' | 'pool_specific' | 'unknown' | 'not_a_lender';

export interface FlashLenderChartRow {
  providerId: number;
  family: string;
  venues: string[];
  pairs: string[];
  fee: string;
  feeStatus: FeeStatus;
  combine: CombineRule;
  combineNote: string;
  allowedCombinations: string[];
  callback: string;
  url: string;
  readAtPt: string;
  claim: string;
}

export interface FlashLenderChartsFile {
  schema: string;
  builtAtPt: string;
  purpose: string;
  rows: FlashLenderChartRow[];
}

export const CHART_DOC_HOSTS = [
  'aave.com',
  'docs-v2.balancer.fi',
  'docs.balancer.fi',
  'docs.morpho.org',
  'docs.compound.finance',
  'docs.euler.finance',
  'docs.spark.finance',
  'developers.uniswap.org',
  'docs.uniswap.org',
  'docs.equalizer.exchange',
  'docs.dydx.xyz',
  'developers.skyeco.com',
  'docs.pancakeswap.finance',
  'docs.dodoex.io',
  'docs.fluid.instadapp.io',
];

const PT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} PST$/;
/** Provider ids whose cited lender docs state no numeric fee; a known value here would be guessed. */
const DOC_UNKNOWN_FEE_IDS: readonly number[] = [4, 6, 7, 9, 10, 11, 13, 14, 17, 18];
const COMBINE_RULES: CombineRule[] = ['allowed_documented', 'not_stated', 'forbidden_documented'];
const FEE_STATUSES: FeeStatus[] = ['known', 'pool_specific', 'unknown', 'not_a_lender'];

function isAllowedChartHost(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') return false;
  return CHART_DOC_HOSTS.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
}

/** Validates all 18 chart rows against the contract provider ids and canon claims. */
export function validateFlashLenderCharts(
  rows: readonly FlashLenderChartRow[],
  options: { providerIds: readonly number[]; claims: ReadonlySet<string> },
): string[] {
  const failures: string[] = [];
  if (rows.length !== 18) failures.push(`charts must hold 18 rows, got ${rows.length}`);
  const seen = new Set<number>();
  const expected = Array.from({ length: 18 }, (_, index) => index + 1);
  for (const id of expected) {
    if (!options.providerIds.includes(id)) failures.push(`contract has no PROVIDER_ constant for id ${id}`);
  }
  for (const row of rows) {
    const label = `provider ${row.providerId}`;
    if (!Number.isInteger(row.providerId) || row.providerId < 1 || row.providerId > 18) {
      failures.push(`${label}: providerId must be an integer 1..18`);
    }
    if (seen.has(row.providerId)) failures.push(`${label}: duplicate providerId`);
    seen.add(row.providerId);
    if (row.family.trim() === '') failures.push(`${label}: family is empty`);
    if (!Array.isArray(row.venues) || row.venues.length === 0 || row.venues.some((item) => item.trim() === '')) {
      failures.push(`${label}: venues must list at least one venue or NOT STATED`);
    }
    if (!Array.isArray(row.pairs) || row.pairs.length === 0 || row.pairs.some((item) => item.trim() === '')) {
      failures.push(`${label}: pairs must list at least one pair/token or NOT STATED`);
    }
    if (row.fee.trim() === '') failures.push(`${label}: fee is empty`);
    if (!FEE_STATUSES.includes(row.feeStatus)) failures.push(`${label}: feeStatus "${String(row.feeStatus)}" is not known, pool_specific, unknown or not_a_lender`);
    if (row.feeStatus === 'unknown' && !/UNKNOWN/.test(row.fee)) {
      failures.push(`${label}: an UNKNOWN fee row must say UNKNOWN and keep refusing`);
    }
    if (DOC_UNKNOWN_FEE_IDS.includes(row.providerId) && row.feeStatus !== 'unknown') {
      failures.push(`${label}: docs state no numeric fee, so feeStatus must stay unknown and refused`);
    }
    if (!DOC_UNKNOWN_FEE_IDS.includes(row.providerId) && row.feeStatus === 'unknown') {
      failures.push(`${label}: docs state a fee value or not-a-lender status, so feeStatus must not be unknown`);
    }
    if (row.feeStatus !== 'unknown' && /UNKNOWN/.test(row.fee)) {
      failures.push(`${label}: a non-unknown fee row must not carry UNKNOWN in its fee text`);
    }
    if (row.feeStatus === 'not_a_lender' && !/NOT A FLASH LENDER/.test(`${row.family} ${row.fee} ${row.pairs.join(' ')}`)) {
      failures.push(`${label}: a not_a_lender row must say NOT A FLASH LENDER`);
    }
    if (!COMBINE_RULES.includes(row.combine)) failures.push(`${label}: combine "${String(row.combine)}" is not allowed_documented, not_stated or forbidden_documented`);
    if (row.combine !== 'allowed_documented' && row.allowedCombinations.length > 0) {
      failures.push(`${label}: allowedCombinations must be empty unless the docs state a combination`);
    }
    if (row.combine === 'allowed_documented' && row.allowedCombinations.length === 0) {
      failures.push(`${label}: allowed_documented requires at least one documented combination`);
    }
    if (row.combineNote.trim() === '') failures.push(`${label}: combineNote is empty`);
    if (!isAllowedChartHost(row.url)) failures.push(`${label}: source URL ${row.url} is not an allowed https lender document URL`);
    if (!PT_RE.test(row.readAtPt)) failures.push(`${label}: readAtPt "${row.readAtPt}" is not a California read time`);
    if (!options.claims.has(row.claim)) failures.push(`${label}: claim ${row.claim} is not in docs/canon/claims.md`);
  }
  for (const id of expected) {
    if (!seen.has(id)) failures.push(`charts have no row for provider id ${id}`);
  }
  return failures;
}

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function renderFlashLenderChartsTable(rows: readonly FlashLenderChartRow[]): string {
  const lines = [
    '| Provider id | Lender family | Venues the lender accepts | Tokens or pairs the lender accepts | Fee from lender docs | Combine or nest rule from lender docs | Allowed combinations | Source URL and California read time | Canon claim |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const combos = row.allowedCombinations.length === 0 ? 'None stated' : row.allowedCombinations.join('; ');
    lines.push(
      `| ${[
        String(row.providerId),
        row.family,
        row.venues.join('; '),
        row.pairs.join('; '),
        row.fee,
        `${row.combine}: ${row.combineNote}`,
        combos,
        `${row.url} (read ${row.readAtPt})`,
        row.claim,
      ]
        .map(cell)
        .join(' | ')} |`,
    );
  }
  return lines.join('\n');
}

export function renderFlashLenderChartsDoc(file: FlashLenderChartsFile): string {
  const unknown = file.rows.filter((row) => row.feeStatus === 'unknown').map((row) => row.providerId);
  const poolSpecific = file.rows.filter((row) => row.feeStatus === 'pool_specific').map((row) => row.providerId);
  const notLender = file.rows.filter((row) => row.feeStatus === 'not_a_lender').map((row) => row.providerId);
  const allowed = file.rows.filter((row) => row.combine === 'allowed_documented').map((row) => row.providerId);
  return `# Flash lender charts for every provider

This page is generated from \`data/flash-lender-charts.json\` by \`npm run check:flash-charts -- --write\` and checked by the same command. Every row covers one provider id from 1 to 18. The venues, accepted tokens or pairs, fee, combine rule, URL and California read time come only from the cited lender document or its canon claim. A lender document that states no fee is marked UNKNOWN, and the runner refuses that loan rather than guessing zero.

## What the charts say in plain words

- Combining or nesting two flash lenders: no cited lender document in the canon states that its loan can be combined or nested with another lender. Every row is \`not_stated\`, so no combination is allowed and the runner keeps single-lender only. Allowed combinations are listed for provider ids: ${allowed.length === 0 ? 'none' : allowed.join(', ')}.
- Unknown numeric fee, keep refusing: provider ids ${unknown.length === 0 ? 'none' : unknown.join(', ')}.
- Pool-specific fee that must be read live before use: provider ids ${poolSpecific.length === 0 ? 'none' : poolSpecific.join(', ')}.
- Not a flash lender, do not request a loan: provider ids ${notLender.length === 0 ? 'none' : notLender.join(', ')}.

## Charts for every flash lender

${renderFlashLenderChartsTable(file.rows)}

## How the runner uses these charts

The runner takes an opportunity only when the flash lender is matched and the fee is known from a live read or a numeric lender document value. An UNKNOWN fee stays refused, the route is backed off for 60 minutes and zero is never assumed. No chart row allows a nested or combined loan, so the runner takes one lender per flash loan. Where a document lists accepted tokens or pools instead of fixed pairs, the chart says so and does not invent a pair list.
`;
}
