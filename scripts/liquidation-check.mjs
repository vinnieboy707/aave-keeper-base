#!/usr/bin/env node
// PURPOSE: Operator script that runs liquidation check for aave-keeper-base.
/**
 * The liquidation document, enforced.
 *
 *   npm run check:liquidation
 *
 * `docs/LIQUIDATION.md` holds one row per lender requirement: the document it comes
 * from, the code that satisfies it, the test that proves it, and whether it is met
 * or open. A table like that rots in five ways, and each one is a failed build here:
 *
 *   1. links       a row's document is not an https link to a vendor docs host;
 *   2. anchors     the file or the function a row names no longer has it;
 *   3. tests       the named Solidity or TypeScript test no longer exists;
 *   4. coverage    a lender group or one of the eighteen provider ids lost its row,
 *                  or a provider's entry point or callback is not a function in
 *                  the canonical contract any more;
 *   5. live state  the live address in the page is not the live deployment in
 *                  `spec/keeper.spec.json`.
 *
 * It also holds the open items to the same count: every `open` and every
 * `not-needed` row has one entry in the open table, every entry there names such
 * a row, and a `not-needed` entry carries the proof that no contract can meet it.
 *
 * No network, no write.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const DOC = 'docs/LIQUIDATION.md';
const CONTRACT = 'contracts/FlashLiquidator.sol';
const SPEC = 'spec/keeper.spec.json';
const TEST_DIR = 'contracts/test';

/** The vendors a requirement may be quoted from. A blog is not a lender document. */
const DOC_HOSTS = [
  'aave.com',
  'docs.aave.com',
  'docs-v2.balancer.fi',
  'docs.balancer.fi',
  'docs.morpho.org',
  'docs.euler.finance',
  'docs.compound.finance',
  'eips.ethereum.org',
  'docs.uniswap.org',
  'developers.uniswap.org',
  'github.com',
  'docs.pancakeswap.finance',
  'docs.dodoex.io',
  'docs.fluid.instadapp.io',
  'developers.skyeco.com',
  'docs.spark.finance',
];

/** Every lender the document must cover, as the Lender column spells it. */
const LENDERS = [
  'Aave V3',
  'Aave V3 flash loan',
  'Balancer V2 Vault',
  'Balancer V3 Vault',
  'Morpho Blue',
  'Euler V2',
  'Compound V3 Comet',
  'Uniswap V3 SwapRouter02',
  'Uniswap V3 pool',
  'Uniswap V4 PoolManager',
  'Uniswap V2 pair',
  'PancakeSwap V2 pair',
  'PancakeSwap V3 pool',
  'DODO pool',
  'Fluid (Instadapp)',
  'Maker DssFlash',
  'Spark pool',
];

const failures = [];
const fail = (message) => failures.push(message);
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

if (!existsSync(join(ROOT, DOC))) {
  console.error(`${DOC} is missing: the liquidation requirements have no document`);
  process.exit(1);
}
if (!existsSync(join(ROOT, CONTRACT))) {
  console.error(`${CONTRACT} is missing: the canonical contract is the other half of this check`);
  process.exit(1);
}

const doc = read(DOC);
const contract = read(CONTRACT);
const spec = JSON.parse(read(SPEC));

/** The rows between two markers, as arrays of trimmed cells. */
function tableBetween(text, name) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from < 0 || to < 0 || to < from) {
    fail(`${DOC} is missing the ${name}:start / ${name}:end markers`);
    return [];
  }
  const rows = [];
  for (const line of text.slice(from + start.length, to).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.slice(1, -1).split('|').map((cell) => cell.trim());
    // The header row and the `| --- |` separator are not requirements.
    if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
    if (cells[0] === 'ID' || cells[0] === 'id') continue;
    rows.push(cells);
  }
  return rows;
}

// 1. Requirement rows ---------------------------------------------------------
const rows = tableBetween(doc, 'requirements');
if (rows.length === 0) fail(`${DOC} has no requirement rows`);

const ids = new Set();
const lendersSeen = new Set();
const statuses = new Map();
const openIds = new Set();
const notNeededIds = new Set();

for (const cells of rows) {
  if (cells.length !== 7) {
    fail(`${DOC}: a requirement row has ${cells.length} cells, expected 7 (ID, Lender, Document, Requirement, Code, Test, Status): ${cells[0] ?? '(no id)'}`);
    continue;
  }
  const [id, lender, document, requirement, code, test, status] = cells;

  // 2. Identity --------------------------------------------------------------
  if (!/^[A-Z]{3}-\d{2}$/.test(id)) fail(`${DOC}: "${id}" is not an id of the form AAA-01`);
  if (ids.has(id)) fail(`${DOC}: duplicate requirement id ${id}`);
  ids.add(id);
  if (lender === '') fail(`${id} has no lender`);
  lendersSeen.add(lender);
  if (requirement.trim() === '') fail(`${id} has no requirement sentence`);
  if (!['met', 'open', 'not-needed'].includes(status)) fail(`${id} has status "${status}", expected met, open or not-needed`);
  statuses.set(id, status);
  if (status === 'open') openIds.add(id);
  if (status === 'not-needed') notNeededIds.add(id);

  // 3. The document it comes from --------------------------------------------
  const link = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/.exec(document);
  if (link === null) {
    fail(`${id} has no https document link: "${document}"`);
  } else {
    let host = '';
    try {
      host = new URL(link[2]).hostname;
    } catch {
      fail(`${id} has a link that does not parse: ${link[2]}`);
    }
    if (host !== '' && !DOC_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
      fail(`${id} cites ${host}, which is not on the vendor document host list`);
    }
    if (link[1].trim() === '') fail(`${id} has a document link with no label`);
  }

  // 4. The code that satisfies it --------------------------------------------
  const anchor = /`([^`]+)`\s*—\s*`([^`]+)`/.exec(code);
  if (anchor === null) {
    fail(`${id} has no "file — anchor" code cell: "${code}"`);
  } else {
    const [, file, symbol] = anchor;
    if (!existsSync(join(ROOT, file))) {
      fail(`${id} names ${file}, which does not exist`);
    } else if (!read(file).includes(symbol)) {
      fail(`${id} names ${symbol} in ${file}, and ${file} no longer contains it`);
    }
  }

  // 5. The test that proves it -----------------------------------------------
  const testToken = /`([^`]+)`/.exec(test);
  if (testToken === null) {
    fail(`${id} has no test in backticks: "${test}"`);
    continue;
  }
  const named = testToken[1];
  if (named.startsWith('tests/')) {
    const [file, ...rest] = named.split(' :: ');
    const title = rest.join(' :: ');
    if (file === undefined || !existsSync(join(ROOT, file))) {
      fail(`${id} names ${file ?? '(no file)'}, which does not exist`);
    } else if (title === undefined || title.trim() === '') {
      fail(`${id} names ${file} without a test title`);
    } else if (!read(file).includes(`test('${title}'`)) {
      fail(`${id} names "${title}" in ${file}, and no test with that title is there`);
    }
  } else if (/^test\w+$/.test(named)) {
    const files = readdirSync(join(ROOT, TEST_DIR)).filter((name) => name.endsWith('.sol'));
    const present = files.some((name) => read(join(TEST_DIR, name)).includes(`function ${named}(`));
    if (!present) fail(`${id} names test ${named}, and no Solidity suite defines it`);
  } else {
    fail(`${id} has a test cell that is neither testName nor tests/file.test.ts :: title: "${named}"`);
  }
}

// 6. Lender coverage ----------------------------------------------------------
for (const lender of LENDERS) {
  if (!lendersSeen.has(lender)) fail(`${DOC} covers no requirement for ${lender}`);
}
for (const lender of lendersSeen) {
  if (!LENDERS.includes(lender)) {
    fail(`${DOC} has a row for "${lender}", which is not a lender in this check — add it to LENDERS or fix the spelling`);
  }
}

// 7. Provider coverage --------------------------------------------------------
const providerRows = tableBetween(doc, 'providers');
const constants = new Map();
for (const match of contract.matchAll(/uint8 (?:public|internal) constant PROVIDER_(\w+) = (\d+);/g)) {
  constants.set(Number(match[2]), match[1]);
}
if (constants.size !== 18) fail(`${CONTRACT} defines ${constants.size} PROVIDER_* constants, expected 18`);

for (const cells of providerRows) {
  if (cells.length !== 6) {
    fail(`${DOC}: a provider row has ${cells.length} cells, expected 6 (id, family, entry point, callback, liquidation path, state): ${cells[0] ?? '(no id)'}`);
    continue;
  }
  const [rawId, family, entry, callback] = cells;
  const id = Number(rawId);
  if (!Number.isInteger(id) || !constants.has(id)) {
    fail(`${DOC}: provider id "${rawId}" has no PROVIDER_* constant in ${CONTRACT}`);
    continue;
  }
  const name = constants.get(id) ?? '';
  if (family.trim() === '') fail(`provider ${id} has no family`);
  const symbols = [...entry.matchAll(/`([A-Za-z_]\w*)`/g), ...callback.matchAll(/`([A-Za-z_]\w*)`/g)];
  if (symbols.length === 0) {
    fail(`provider ${id} (${name}) names no entry point or callback`);
  }
  for (const symbol of symbols) {
    if (!contract.includes(`function ${symbol[1]}(`)) {
      fail(`provider ${id} (${name}) names ${symbol[1]}, and ${CONTRACT} has no such function`);
    }
  }
}
const idsInDoc = providerRows.map((cells) => Number(cells[0])).sort((a, b) => a - b);
const expectedIds = Array.from({ length: 18 }, (_all, index) => index + 1);
if (idsInDoc.join(',') !== expectedIds.join(',')) {
  fail(`${DOC} lists provider ids ${idsInDoc.join(',') || 'none'}, and the executor serves 1 to 18`);
}

// 8. Open items ---------------------------------------------------------------
const openRows = tableBetween(doc, 'open');
const documentedOpen = new Set(openRows.map((cells) => cells[0]));
for (const id of [...openIds, ...notNeededIds]) {
  if (!documentedOpen.has(id)) fail(`${id} is ${statuses.get(id)} in the requirement table but has no open-items entry`);
}
for (const cells of openRows) {
  const id = cells[0] ?? '';
  if (!openIds.has(id) && !notNeededIds.has(id)) {
    fail(`${DOC}: the open-items entry ${id} does not match an open or not-needed requirement row`);
  }
  if (cells.length !== 3) fail(`${DOC}: open-items entry ${id} has ${cells.length} cells, expected 3`);
  const [, why, safe] = cells;
  if ((why ?? '').trim() === '') fail(`open item ${id} does not say why it cannot be met in code`);
  if ((safe ?? '').trim() === '') fail(`open item ${id} does not say what the system does instead`);
  if (notNeededIds.has(id) && !/NOT NEEDED/.test(why ?? '')) {
    fail(`not-needed item ${id} does not carry its NOT NEEDED proof in the Why column`);
  }
}

// 9. The live address in the page is the live deployment in the spec ----------
const live = Object.values(spec.deployments ?? {}).find((entry) => String(entry.state).startsWith('live'));
if (live === undefined) {
  fail(`${SPEC} has no deployment whose state starts with "live"`);
} else if (!doc.toLowerCase().includes(String(live.address).toLowerCase())) {
  fail(`${DOC} does not name the live address ${live.address} from ${SPEC}`);
}

// Report ----------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} liquidation-document violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  const met = [...statuses.values()].filter((status) => status === 'met').length;
  const open = [...statuses.values()].filter((status) => status === 'open').length;
  const notNeeded = [...statuses.values()].filter((status) => status === 'not-needed').length;
  console.log(
    `liquidation OK: ${rows.length} requirements (${met} met, ${open} open, ${notNeeded} not-needed), ${LENDERS.length} lender groups, ` +
      `${providerRows.length} provider ids, ${openRows.length} open-items entries, every anchor, test and link present`,
  );
}
