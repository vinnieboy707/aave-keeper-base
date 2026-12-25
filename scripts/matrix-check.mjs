#!/usr/bin/env node
/**
 * Lender and chain coverage matrix, enforced.
 *
 *   node scripts/matrix-check.mjs            check (exit 1 on any drift)
 *   node scripts/matrix-check.mjs --write    regenerate the markdown table from
 *                                            data/lender-chain-matrix.json
 *
 * Fails when a provider id 1..18 or an enabled chain provider id is missing
 * from the matrix, when a code anchor, test, policy value, URL or read time is
 * wrong, or when the markdown table disagrees with the JSON rows. No network.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MATRIX_PATH = 'data/lender-chain-matrix.json';
export const DOC_PATH = 'docs/research/lender-chain-coverage-matrix-2026-12-25.md';
export const CONTRACT_PATH = 'contracts/FlashLiquidator.sol';
export const LIQUIDATION_PATH = 'docs/LIQUIDATION.md';
export const CHAIN_FILES = ['ethereum', 'base', 'arbitrum'];
export const SOLANA_CONFIG = 'config/solana/liquidation.json';
const START = '<!-- matrix:start -->';
const END = '<!-- matrix:end -->';
const STATUSES = ['PASS', 'FAIL', 'FAILED-READ', 'NOT-APPLICABLE'];
const GAP_IDS = [3, 6, 9, 10, 13, 14, 17, 18];
const DOC_HOSTS = [
  'aave.com',
  'docs.aave.com',
  'docs-v2.balancer.fi',
  'docs.balancer.fi',
  'docs.morpho.org',
  'docs.euler.finance',
  'docs.compound.finance',
  'docs.compound.xyz',
  'eips.ethereum.org',
  'ethereum.org',
  'docs.uniswap.org',
  'developers.uniswap.org',
  'docs.pancake.xyz',
  'docs.pancakeswap.finance',
  'docs.dodoex.io',
  'docs.fluid.instadapp.io',
  'developers.skyeco.com',
  'docs.spark.finance',
  'docs.equalizer.exchange',
  'docs.dydx.xyz',
  'docs.kamino.com',
  'solana.com',
  'docs.arbitrum.io',
  'docs.base.org',
  'docs.flashbots.net',
];

function clean(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The generated markdown block for the current rows. */
export function renderBlock(rows) {
  const counts = {};
  for (const status of STATUSES) counts[status] = 0;
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  const lines = [
    '| ID | Kind | Lender / chain | Provider id | Enabled chains | Requirement | Quote | Source (URL, read PT) | Code | Policy | Fee value | Status | Test | Note |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const chains = Array.isArray(row.chains) && row.chains.length > 0 ? row.chains.join(', ') : 'none';
    const quote = row.quote === null || row.quote === undefined || row.quote === '' ? '—' : `"${row.quote}"`;
    lines.push(
      `| ${[
        row.id,
        row.kind,
        row.name,
        row.providerId === null || row.providerId === undefined ? '—' : row.providerId,
        chains,
        row.requirement,
        quote,
        `${row.url} (read ${row.readAtPt})`,
        row.codeRef,
        row.policyRef,
        row.feeValue,
        row.status,
        row.testRef,
        row.note,
      ]
        .map(clean)
        .join(' | ')} |`,
    );
  }
  lines.push('');
  lines.push(
    `Counts: PASS=${counts.PASS}, FAIL=${counts.FAIL}, FAILED-READ=${counts['FAILED-READ']}, NOT-APPLICABLE=${counts['NOT-APPLICABLE']}; rows=${rows.length}, providers=${rows.filter((r) => r.kind === 'provider').length}, chain rows=${rows.filter((r) => r.kind === 'chain').length}.`,
  );
  return lines.join('\n');
}

function readJson(root, file) {
  return JSON.parse(readFileSync(join(root, file), 'utf8'));
}

function pathValue(obj, path) {
  let current = obj;
  for (const part of path.split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}

export function loadInputs(root = process.cwd()) {
  const chainConfigs = {};
  for (const chain of CHAIN_FILES) chainConfigs[chain] = readJson(root, `config/chains/${chain}.json`);
  return {
    matrix: readJson(root, MATRIX_PATH),
    doc: readFileSync(join(root, DOC_PATH), 'utf8'),
    contractText: readFileSync(join(root, CONTRACT_PATH), 'utf8'),
    liquidationDoc: readFileSync(join(root, LIQUIDATION_PATH), 'utf8'),
    policy: readJson(root, 'policy.json'),
    solanaConfig: readJson(root, SOLANA_CONFIG),
    chainConfigs,
  };
}

/**
 * Pure checks against in-memory inputs plus files selected by inputs.root.
 * Returns named violations; empty means the matrix agrees with the code.
 */
export function validateMatrix(inputs) {
  const violations = [];
  const fail = (message) => violations.push(message);
  const { matrix, doc, contractText, liquidationDoc, solanaConfig, chainConfigs } = inputs;
  const root = inputs.root ?? process.cwd();

  if (matrix === null || typeof matrix !== 'object' || !Array.isArray(matrix.rows)) {
    return ['matrix JSON has no rows array'];
  }
  const rows = matrix.rows;
  const providerRows = rows.filter((row) => row.kind === 'provider');
  const chainRows = rows.filter((row) => row.kind === 'chain');
  if (providerRows.length === 0) fail('matrix has no provider rows');

  const contractIds = new Set();
  for (const match of contractText.matchAll(/uint8 (?:public|internal) constant PROVIDER_(\w+) = (\d+);/g)) {
    contractIds.add(Number(match[2]));
  }
  if (contractIds.size !== 18) fail(`${CONTRACT_PATH} defines ${contractIds.size} PROVIDER_* constants, expected 18`);

  const seenIds = new Set();
  const providerIds = new Set();
  for (const row of rows) {
    if (typeof row.id !== 'string' || row.id.trim() === '') {
      fail('a matrix row has no id');
      continue;
    }
    if (seenIds.has(row.id)) fail(`duplicate matrix row id ${row.id}`);
    seenIds.add(row.id);
    if (!['provider', 'chain'].includes(row.kind)) fail(`${row.id}: kind must be provider or chain`);
    if (!STATUSES.includes(row.status)) fail(`${row.id}: status "${row.status}" is not one of ${STATUSES.join(', ')}`);
    if (typeof row.requirement !== 'string' || row.requirement.trim().length < 10) {
      fail(`${row.id}: requirement text is missing`);
    }
    if (typeof row.url !== 'string' || !row.url.startsWith('https://')) {
      fail(`${row.id}: url must be https`);
    } else {
      let host = '';
      try {
        host = new URL(row.url).hostname;
      } catch {
        fail(`${row.id}: url does not parse: ${row.url}`);
      }
      if (host !== '' && !DOC_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
        fail(`${row.id}: source host ${host} is not an allowed lender or chain documentation host`);
      }
    }
    if (typeof row.readAtPt !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(row.readAtPt)) {
      fail(`${row.id}: readAtPt must start with a date and time in California time`);
    }
    if (typeof row.codeRef !== 'string' || !/[^\s]+\s+—\s+\S+/.test(row.codeRef)) {
      fail(`${row.id}: codeRef must be "file — symbol"`);
    } else {
      const match = /^([^\s]+)\s+—\s+(\S+)$/.exec(row.codeRef);
      const file = match[1];
      const symbol = match[2];
      if (!existsSync(join(root, file))) {
        fail(`${row.id}: codeRef file ${file} does not exist`);
      } else if (!readFileSync(join(root, file), 'utf8').includes(symbol)) {
        fail(`${row.id}: codeRef symbol ${symbol} is not in ${file}`);
      }
    }
    if (typeof row.policyRef !== 'string' || row.policyRef.trim() === '') {
      fail(`${row.id}: policyRef is missing`);
    } else {
      for (const part of row.policyRef.split(';').map((value) => value.trim()).filter((value) => value !== '')) {
        if (!part.includes('=')) continue;
        const match = /^([\w./-]+\.json)\s+([\w.]+)=(\S+)$/.exec(part);
        if (match === null) {
          fail(`${row.id}: policyRef token "${part}" is not "file.json path=value"`);
          continue;
        }
        const [, file, path, expected] = match;
        let source;
        try {
          source = readJson(root, file);
        } catch {
          fail(`${row.id}: policyRef file ${file} cannot be read`);
          continue;
        }
        const actual = pathValue(source, path);
        if (String(actual) !== expected) {
          fail(`${row.id}: policyRef ${file} ${path} is ${String(actual)}, matrix claims ${expected}`);
        }
      }
    }
    if (typeof row.feeValue !== 'string' || row.feeValue.trim() === '') fail(`${row.id}: feeValue is missing`);
    if (typeof row.testRef !== 'string' || !row.testRef.includes(' :: ')) {
      fail(`${row.id}: testRef must be "file :: test name"`);
    } else {
      const [file, title] = row.testRef.split(' :: ');
      if (!existsSync(join(root, file))) {
        fail(`${row.id}: testRef file ${file} does not exist`);
      } else {
        const text = readFileSync(join(root, file), 'utf8');
        if (file.endsWith('.sol')) {
          if (!text.includes(`function ${title}(`)) fail(`${row.id}: Solidity test ${title} is not in ${file}`);
        } else if (!text.includes(`test('${title}'`) && !text.includes(`it('${title}'`)) {
          fail(`${row.id}: test "${title}" is not in ${file}`);
        }
      }
    }
    if (row.kind === 'provider') {
      if (!Number.isInteger(row.providerId) || !contractIds.has(row.providerId)) {
        fail(`${row.id}: providerId ${row.providerId} has no PROVIDER_* constant in ${CONTRACT_PATH}`);
      } else {
        if (providerIds.has(row.providerId)) fail(`${row.id}: duplicate provider id ${row.providerId}`);
        providerIds.add(row.providerId);
      }
      if (!Array.isArray(row.chains)) fail(`${row.id}: chains must be an array`);
      if (GAP_IDS.includes(row.providerId) && !/NOT STATED|NOT A FLASH LENDER/i.test(row.feeValue)) {
        fail(`${row.id}: gap lender ${row.providerId} must say NOT STATED or NOT A FLASH LENDER for its fee, never a made-up number`);
      }
      if ([3, 6, 13, 14, 17, 18].includes(row.providerId)) {
        if (!/NOT STATED/i.test(row.feeValue)) fail(`${row.id}: fee is not stated by the vendor, so feeValue must say NOT STATED`);
      }
    }
    if (row.kind === 'chain' && row.status === 'FAILED-READ' && !/FAILED|HTTP|410|failed/i.test(row.note)) {
      fail(`${row.id}: FAILED-READ row must name the failed read in note`);
    }
  }

  for (const id of Array.from({ length: 18 }, (_all, index) => index + 1)) {
    if (!providerIds.has(id)) fail(`provider id ${id} has no matrix row`);
  }
  for (const id of providerIds) {
    if (!contractIds.has(id)) fail(`matrix has provider id ${id}, and the contract does not`);
  }

  // Enabled provider ids per chain must match config/chains/*.json exactly.
  for (const chain of CHAIN_FILES) {
    const config = chainConfigs[chain];
    if (config === undefined) {
      fail(`missing config/chains/${chain}.json`);
      continue;
    }
    const enabled = config.configureUniversal?.providers;
    if (!Array.isArray(enabled)) {
      fail(`config/chains/${chain}.json has no configureUniversal.providers array`);
      continue;
    }
    const expected = providerRows
      .filter((row) => Array.isArray(row.chains) && row.chains.includes(chain))
      .map((row) => row.providerId)
      .sort((a, b) => a - b);
    const actual = [...enabled].sort((a, b) => a - b);
    if (expected.join(',') !== actual.join(',')) {
      fail(`${chain}: enabled provider ids in config are [${actual.join(',')}], matrix rows list [${expected.join(',')}]`);
    }
    const chainRow = chainRows.find((row) => row.chainId === config.chainId);
    if (chainRow === undefined) fail(`chain ${chain} (chainId ${config.chainId}) has no chain row`);
    else if (!Array.isArray(chainRow.chains) || !chainRow.chains.includes(chain)) {
      fail(`chain row ${chainRow.id} does not list chain ${chain}`);
    }
  }
  if (!chainRows.some((row) => Array.isArray(row.chains) && row.chains.includes('solana'))) {
    fail('Solana has no chain row');
  }
  if (solanaConfig.chain !== 'solana') fail(`${SOLANA_CONFIG} is not the Solana config`);
  if (solanaConfig.sameTransactionRepayment?.required !== true) {
    fail(`${SOLANA_CONFIG} no longer requires same-transaction repayment; matrix chain row C04 claims it does`);
  }

  // Cross-check the provider table in docs/LIQUIDATION.md.
  const providerBlock = liquidationDoc.slice(
    liquidationDoc.indexOf('<!-- providers:start -->'),
    liquidationDoc.indexOf('<!-- providers:end -->'),
  );
  for (let id = 1; id <= 18; id += 1) {
    if (!new RegExp(`^\\| ${id} \\|`, 'm').test(providerBlock)) {
      fail(`docs/LIQUIDATION.md provider table does not list id ${id}`);
    }
  }

  // The markdown table block must equal the JSON rows exactly.
  const from = doc.indexOf(START);
  const to = doc.indexOf(END);
  if (from < 0 || to < 0 || to < from) {
    fail(`${DOC_PATH} is missing the ${START} / ${END} markers`);
  } else {
    const block = doc.slice(from + START.length, to).trim();
    const expected = renderBlock(rows).trim();
    if (block !== expected) {
      fail(`${DOC_PATH} matrix block is stale or disagrees with ${MATRIX_PATH} — run node scripts/matrix-check.mjs --write`);
    }
  }

  // No gap lender may carry a numeric bps claim in its requirement.
  for (const id of GAP_IDS) {
    const row = providerRows.find((candidate) => candidate.providerId === id);
    if (row !== undefined && /\d+\s*bps/.test(row.requirement) && !/NOT STATED/i.test(row.requirement)) {
      fail(`${row.id}: gap lender requirement carries a bps number; the vendor states no numeric fee`);
    }
  }
  return violations;
}

export function checkMatrix(root = process.cwd(), overrides = {}) {
  const base = loadInputs(root);
  const inputs = {
    ...base,
    root,
    ...(overrides.matrix !== undefined ? { matrix: overrides.matrix } : {}),
    ...(overrides.doc !== undefined ? { doc: overrides.doc } : {}),
    ...(overrides.chainConfigs !== undefined ? { chainConfigs: overrides.chainConfigs } : {}),
  };
  const violations = validateMatrix(inputs);
  const rows = Array.isArray(inputs.matrix?.rows) ? inputs.matrix.rows : [];
  return {
    violations,
    rows,
    counts: {
      providers: rows.filter((row) => row.kind === 'provider').length,
      chainRows: rows.filter((row) => row.kind === 'chain').length,
      pass: rows.filter((row) => row.status === 'PASS').length,
      failedRead: rows.filter((row) => row.status === 'FAILED-READ').length,
    },
  };
}

export function writeBlock(root = process.cwd()) {
  const matrix = readJson(root, MATRIX_PATH);
  const doc = readFileSync(join(root, DOC_PATH), 'utf8');
  const from = doc.indexOf(START);
  const to = doc.indexOf(END);
  if (from < 0 || to < 0 || to < from) {
    throw new Error(`${DOC_PATH} is missing the ${START} / ${END} markers`);
  }
  const block = `\n${renderBlock(matrix.rows)}\n`;
  const next = `${doc.slice(0, from + START.length)}${block}${doc.slice(to)}`;
  writeFileSync(join(root, DOC_PATH), next);
  return matrix.rows.length;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--write')) {
    try {
      const count = writeBlock(process.cwd());
      console.log(`matrix written: ${count} row(s) in ${DOC_PATH}`);
      return;
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
      return;
    }
  }
  const result = checkMatrix(process.cwd());
  if (result.violations.length > 0) {
    console.error(`\n${result.violations.length} lender-chain matrix violation(s):`);
    for (const message of result.violations) console.error(`- ${message}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `matrix OK: ${result.counts.providers} provider rows, ${result.counts.chainRows} chain rows, 4 chains covered, ` +
      `${result.counts.pass} PASS, ${result.counts.failedRead} failed read, every anchor, test, policy value and doc row agrees`,
  );
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) main();
