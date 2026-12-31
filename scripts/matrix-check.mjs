#!/usr/bin/env node
// PURPOSE: Operator script that runs matrix check for aave-keeper-base.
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
const FEE_READ_IDS = [3, 6, 13, 14, 17, 18];
const NOT_STATED_IDS = [9, 10];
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
  'docs.instadapp.io',
  'github.com',
  'raw.githubusercontent.com',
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

const PT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? PST$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

function isAllowedHttpsSource(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false;
  try {
    const host = new URL(value).hostname;
    return DOC_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    // strict: a malformed URL cannot be an allowed source; false is the explicit refusal result
    return false;
  }
}

function validateChainRead(label, chainRead, fail) {
  if (chainRead === null || typeof chainRead !== 'object') {
    fail(`${label}: has no confirming chain read`);
    return;
  }
  if (typeof chainRead.host !== 'string' || chainRead.host.trim() === '') fail(`${label}: chain read has no host`);
  if (!Number.isInteger(chainRead.block) || chainRead.block <= 0) fail(`${label}: chain read has no block`);
  if (!ADDRESS_RE.test(String(chainRead.address ?? ''))) fail(`${label}: chain read has no contract address`);
  if (!Number.isInteger(chainRead.codeBytes) || chainRead.codeBytes <= 0) {
    fail(`${label}: chain read has no code bytes`);
  }
  if (!PT_RE.test(String(chainRead.readAtPt ?? ''))) fail(`${label}: chain read has no California read time`);
  if (chainRead.implementation !== undefined) {
    if (!ADDRESS_RE.test(String(chainRead.implementation?.address ?? ''))) {
      fail(`${label}: implementation read has no contract address`);
    }
    if (!Number.isInteger(chainRead.implementation?.codeBytes) || chainRead.implementation.codeBytes <= 0) {
      fail(`${label}: implementation read has no code bytes`);
    }
  }
  if (chainRead.extraRead !== undefined) {
    const extra = chainRead.extraRead;
    if (!ADDRESS_RE.test(String(extra?.address ?? ''))) fail(`${label}: extra read has no contract address`);
    if (typeof extra?.function !== 'string' || extra.function.trim() === '') fail(`${label}: extra read has no function`);
    if (typeof extra?.raw !== 'string' || !extra.raw.startsWith('0x')) fail(`${label}: extra read has no raw result`);
    if (!PT_RE.test(String(extra?.readAtPt ?? ''))) fail(`${label}: extra read has no California read time`);
  }
}

function validateFeeReads(row, fail) {
  const chains = Array.isArray(row.chains) ? row.chains : [];
  if (!Array.isArray(row.feeReads) || row.feeReads.length === 0) {
    fail(`${row.id}: feeReads is missing`);
    return;
  }
  for (const chain of chains) {
    if (!row.feeReads.some((feeRead) => feeRead?.chain === chain)) {
      fail(`${row.id}: feeReads has no ${chain} entry`);
    }
  }
  for (const feeRead of row.feeReads) {
    if (feeRead === null || typeof feeRead !== 'object') {
      fail(`${row.id}: a fee read entry is not an object`);
      continue;
    }
    const label = `${row.id}: fee read for ${String(feeRead.chain)}`;
    if (!chains.includes(feeRead.chain)) fail(`${label} is not a chain the row lists`);
    if (!['OK', 'FAILED-READ'].includes(feeRead.status)) fail(`${label} has invalid status ${String(feeRead.status)}`);
    if (!isAllowedHttpsSource(feeRead.sourceUrl)) fail(`${label} has no allowed https source`);
    if (typeof feeRead.quote !== 'string' || feeRead.quote.trim().length < 10) {
      fail(`${label} has no quoted source line`);
    }
    if (!PT_RE.test(String(feeRead.readAtPt ?? ''))) fail(`${label} has no California read time`);
    if (typeof feeRead.value !== 'string' || feeRead.value.trim() === '') fail(`${label} has no value text`);
    if (feeRead.status === 'FAILED-READ') {
      if (feeRead.valueBps !== null && feeRead.valueBps !== undefined) {
        fail(`${label} is FAILED-READ and carries valueBps; a failed read is never a guessed number`);
      }
      if (/\d+\s*bps/i.test(String(feeRead.value ?? ''))) {
        fail(`${label} is FAILED-READ and carries a numeric bps value`);
      }
      if (typeof feeRead.note !== 'string' || feeRead.note.trim() === '') {
        fail(`${label} is FAILED-READ and has no reason`);
      }
    } else if (feeRead.valueBps !== null && feeRead.valueBps !== undefined && !Number.isFinite(feeRead.valueBps)) {
      fail(`${label} has a non-finite valueBps`);
    }
    validateChainRead(label, feeRead.chainRead, fail);
    if (feeRead.calls !== undefined) {
      if (!Array.isArray(feeRead.calls) || feeRead.calls.length === 0) {
        fail(`${label}: calls must be a non-empty array when present`);
      } else {
        for (const call of feeRead.calls) {
          if (typeof call?.host !== 'string' || call.host.trim() === '') fail(`${label}: call has no host`);
          if (!Number.isInteger(call?.block) || call.block <= 0) fail(`${label}: call has no block`);
          if (!ADDRESS_RE.test(String(call?.address ?? ''))) fail(`${label}: call has no contract address`);
          if (typeof call?.function !== 'string' || call.function.trim() === '') fail(`${label}: call has no function`);
          if (typeof call?.calldata !== 'string' || !call.calldata.startsWith('0x')) fail(`${label}: call has no calldata`);
          if (typeof call?.raw !== 'string' || !call.raw.startsWith('0x')) fail(`${label}: call has no raw result`);
          if (typeof call?.value !== 'string' || call.value.trim() === '') fail(`${label}: call has no decoded value`);
          if (!PT_RE.test(String(call?.readAtPt ?? ''))) fail(`${label}: call has no California read time`);
        }
      }
    }
    if (feeRead.method?.includes('eth_call') && !Array.isArray(feeRead.calls)) {
      fail(`${label}: eth_call method has no calls record`);
    }
  }
}

function validateAddressRead(row, fail) {
  const addressRead = row.addressRead;
  const label = `${row.id}: addressRead`;
  if (addressRead === null || typeof addressRead !== 'object') {
    fail(`${label} is not an object`);
    return;
  }
  if (addressRead.status !== 'CONFIRMED') fail(`${label} status must be CONFIRMED`);
  if (typeof addressRead.address !== 'string' || addressRead.address.trim() === '') {
    fail(`${label} has no address`);
    return;
  }
  if (!Array.isArray(addressRead.confirmations) || addressRead.confirmations.length < 2) {
    fail(`${label} needs at least two different confirming methods`);
    return;
  }
  const methods = new Set();
  let rpcReads = 0;
  let documentedReads = 0;
  for (const confirmation of addressRead.confirmations) {
    if (confirmation === null || typeof confirmation !== 'object') {
      fail(`${label} has a non-object confirmation`);
      continue;
    }
    const method = String(confirmation.method ?? '');
    methods.add(method);
    if (!PT_RE.test(String(confirmation.readAtPt ?? ''))) {
      fail(`${label} confirmation ${method} has no California read time`);
    }
    if (method === 'solana-rpc') {
      rpcReads += 1;
      if (confirmation.address !== addressRead.address) fail(`${label} Solana RPC read address does not match ${addressRead.address}`);
      if (confirmation.executable !== true) fail(`${label} Solana RPC read does not show an executable program account`);
      if (!String(confirmation.owner ?? '').startsWith('BPFLoaderUpgrade')) fail(`${label} Solana RPC read owner is not a BPF loader`);
      if (typeof confirmation.host !== 'string' || confirmation.host.trim() === '') fail(`${label} Solana RPC read has no host`);
      if (confirmation.rpcMethod !== 'getAccountInfo') fail(`${label} Solana RPC read method must be getAccountInfo`);
      if (!Number.isInteger(confirmation.slot) || confirmation.slot <= 0) fail(`${label} Solana RPC read has no slot`);
      if (typeof confirmation.data !== 'string' || confirmation.data.length === 0) fail(`${label} Solana RPC read has no account data`);
    } else if (method === 'official-docs' || method === 'official-github') {
      documentedReads += 1;
      if (!isAllowedHttpsSource(confirmation.sourceUrl)) fail(`${label} ${method} has no allowed https source`);
      if (typeof confirmation.quote !== 'string' || !confirmation.quote.includes(addressRead.address)) {
        fail(`${label} ${method} quote does not name ${addressRead.address}`);
      }
    } else {
      fail(`${label} has an unknown confirmation method ${method}`);
    }
  }
  if (rpcReads === 0) fail(`${label} has no confirming Solana RPC account read`);
  if (documentedReads === 0) fail(`${label} has no confirming official docs or GitHub source`);
  if (methods.size < 2) fail(`${label} needs two different confirmation methods`);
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
      if (NOT_STATED_IDS.includes(row.providerId) && !/NOT STATED|NOT A FLASH LENDER/i.test(row.feeValue)) {
        fail(`${row.id}: gap lender ${row.providerId} must say NOT STATED or NOT A FLASH LENDER for its fee, never a made-up number`);
      }
      if (FEE_READ_IDS.includes(row.providerId)) {
        if (typeof row.feeValue !== 'string' || /\bUNKNOWN\b|not made in m355|not read in m355/i.test(row.feeValue)) {
          fail(`${row.id}: feeValue must carry the cited fee read, not UNKNOWN or an unread note`);
        }
        validateFeeReads(row, fail);
      }
    }
    if (row.kind === 'chain' && row.status === 'FAILED-READ' && !/FAILED|HTTP|410|failed/i.test(row.note ?? '')) {
      fail(`${row.id}: FAILED-READ row must name the failed read in note`);
    }
    if (row.addressRead !== undefined) validateAddressRead(row, fail);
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
  const kaminoConfig = Array.isArray(solanaConfig.venues)
    ? solanaConfig.venues.find((venue) => venue?.id === 'kamino')
    : undefined;
  const kaminoRow = chainRows.find(
    (row) => Array.isArray(row.chains) && row.chains.includes('solana') && /kamino/i.test(row.name),
  );
  if (kaminoRow === undefined) {
    fail('Solana Kamino chain row is missing');
  } else {
    const addressRead = kaminoRow.addressRead;
    if (addressRead === undefined) {
      fail(`${kaminoRow.id}: Kamino row has no addressRead confirming the program address`);
    } else if (kaminoRow.status === 'FAILED-READ') {
      fail(`${kaminoRow.id}: a confirmed Kamino address row cannot stay FAILED-READ`);
    } else if (kaminoConfig?.programId !== addressRead.address) {
      fail(`${kaminoRow.id}: addressRead ${String(addressRead?.address)} does not match ${SOLANA_CONFIG} kamino programId ${String(kaminoConfig?.programId)}`);
    }
    const configEvidence = kaminoConfig?.programIdEvidence;
    if (configEvidence === undefined) {
      fail(`${SOLANA_CONFIG}: kamino has no programIdEvidence`);
    } else if (
      addressRead !== undefined &&
      (configEvidence.address !== addressRead.address ||
        JSON.stringify(configEvidence.confirmations) !== JSON.stringify(addressRead.confirmations))
    ) {
      fail(`${SOLANA_CONFIG}: kamino programIdEvidence disagrees with matrix row ${kaminoRow.id}`);
    }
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
