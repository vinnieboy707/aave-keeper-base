// PURPOSE: One per-chain registry of the places the opportunity scouts read.
/**
 * One per-chain registry of the places the opportunity scouts read.
 *
 * The registry lives in config/scout-targets.json. Every EVM address is
 * confirmed for its own chain by a live read or vendor document, with chain,
 * block, source and a California read time. A value that is not confirmed is
 * FAILED-READ with its reason and fix step and is never handed back as a target.
 *
 * Plain ESM so `node` scripts (liquidation-scout, liquidation-watch) and `tsx`
 * TypeScript modules (borrowers, universe, pool-scan, path-scan, solana) read
 * the same file. Types are in scout-targets.d.mts.
 */
import { isAddress } from 'viem';
import { readFileSync } from 'node:fs';

export const SCOUT_TARGETS_PATH = 'config/scout-targets.json';
export const SCOUT_TARGETS_SCHEMA = 'scout-targets/1';

const PST = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? PST$/;
const EXPECTED_EVM = new Map([
  ['ethereum', 1],
  ['base', 8453],
  ['arbitrum', 42161],
]);
const REQUIRED_ADDRESS_FIELDS = [
  'lending.pool',
  'lending.dataProvider',
  'lending.oracle',
  'tokens.WETH',
  'tokens.USDC',
  'venues.uniswapV3Factory',
  'venues.uniswapV3Router',
  'venues.balancerVault',
];

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isPositiveInt(value) {
  return Number.isInteger(value) && value > 0;
}

function isHttps(value) {
  if (!isText(value)) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    // strict: a malformed URL is not an https URL; the caller treats it as a failed read
    return false;
  }
}

function evidenceProblem(evidence, chainId, what) {
  if (!isObject(evidence)) return `${what}: evidence missing`;
  if (evidence.chainId !== chainId) {
    return `${what}: evidence chainId ${String(evidence.chainId)} does not match this chain (${chainId}); a value confirmed on another chain is not a confirmation for this chain`;
  }
  if (!isPositiveInt(evidence.block)) return `${what}: evidence block must be a positive integer`;
  if (!isText(evidence.method)) return `${what}: evidence method missing`;
  if (!isText(evidence.source)) return `${what}: evidence source missing`;
  if (!PST.test(String(evidence.readAtPt))) return `${what}: evidence readAtPt must be a California PST time`;
  return undefined;
}

function confirmedAddressProblem(value, chainId, what) {
  if (!isObject(value)) return `${what}: address entry missing`;
  if (value.status !== 'CONFIRMED') return undefined;
  if (typeof value.address !== 'string' || !isAddress(value.address, { strict: false })) {
    return `${what}: CONFIRMED address is not a valid address`;
  }
  if (value.address.toLowerCase() === '0x0000000000000000000000000000000000000000') {
    return `${what}: CONFIRMED address is the zero address`;
  }
  return evidenceProblem(value.evidence, chainId, what);
}

function failedProblem(value, what, timeKey = 'failedAtPt') {
  if (!isObject(value)) return `${what}: value missing`;
  if (!isText(value.reason)) return `${what}: FAILED-READ needs a reason`;
  if (!isText(value.fix)) return `${what}: FAILED-READ needs a fix step`;
  if (!PST.test(String(value[timeKey]))) return `${what}: FAILED-READ needs ${timeKey} as a California PST time`;
  return undefined;
}

/** Validates one address entry: CONFIRMED needs its own-chain evidence; FAILED-READ never carries an address. */
function addressProblem(value, chainId, what) {
  if (!isObject(value)) return `${what}: address entry missing`;
  if (value.status === 'CONFIRMED') return confirmedAddressProblem(value, chainId, what);
  if (value.status === 'FAILED-READ') {
    if (value.address !== null) return `${what}: FAILED-READ address must be null, never a guess or a zero`;
    return failedProblem(value, what);
  }
  return `${what}: status must be CONFIRMED or FAILED-READ, got ${String(value.status)}`;
}

function validateEvmEntry(entry, problems, seenLending) {
  const where = `scout ${String(entry.chain)}`;
  const expectedId = EXPECTED_EVM.get(entry.chain);
  if (expectedId === undefined) {
    problems.push(`${where}: unknown EVM chain name; expected ethereum, base or arbitrum`);
    return;
  }
  if (entry.chainId !== expectedId) {
    problems.push(`${where}: chainId ${String(entry.chainId)} does not match ${entry.chain} (${expectedId})`);
  }
  if (typeof entry.blockTimeSeconds !== 'number' || !Number.isFinite(entry.blockTimeSeconds) || entry.blockTimeSeconds <= 0) {
    problems.push(`${where}: blockTimeSeconds must be a positive number`);
  }

  // RPC hosts.
  const rpc = entry.rpc;
  if (!isObject(rpc)) problems.push(`${where}: rpc missing`);
  else {
    for (const key of ['callHosts', 'logHosts']) {
      const hosts = rpc[key];
      if (!Array.isArray(hosts) || hosts.length === 0) problems.push(`${where}: rpc.${key} must list at least one https host`);
      else {
        for (const host of hosts) if (!isHttps(host)) problems.push(`${where}: rpc.${key} host ${String(host)} must be https`);
      }
    }
    if (rpc.status !== 'CONFIRMED') problems.push(`${where}: rpc.status must be CONFIRMED`);
    const evProblem = evidenceProblem(rpc.evidence, entry.chainId, `${where} rpc`);
    if (evProblem !== undefined) problems.push(evProblem);
  }

  // Borrow log window.
  const log = entry.borrowLog;
  if (!isObject(log)) problems.push(`${where}: borrowLog missing`);
  else if (log.status === 'FAILED-READ') {
    if (log.chunkBlocks !== null || log.scoutStartChunkBlocks !== null || log.scoutMinChunkBlocks !== null) {
      problems.push(`${where}: borrowLog FAILED-READ must not carry a chunk number; use null and a fix step`);
    }
    const p = failedProblem(log, `${where} borrowLog`);
    if (p !== undefined) problems.push(p);
  } else if (log.status === 'CONFIRMED') {
    for (const key of ['chunkBlocks', 'scoutStartChunkBlocks', 'scoutMinChunkBlocks']) {
      if (!isPositiveInt(log[key])) problems.push(`${where}: borrowLog.${key} must be a positive integer`);
    }
    if (!Array.isArray(log.fallbackHosts)) problems.push(`${where}: borrowLog.fallbackHosts must be an array`);
    else for (const host of log.fallbackHosts) if (!isHttps(host)) problems.push(`${where}: borrowLog fallback host ${String(host)} must be https`);
    const evProblem = evidenceProblem(log.evidence, entry.chainId, `${where} borrowLog`);
    if (evProblem !== undefined) problems.push(evProblem);
  } else {
    problems.push(`${where}: borrowLog.status must be CONFIRMED or FAILED-READ`);
  }

  // Aave lending places.
  const lending = entry.lending;
  if (!isObject(lending) || lending.protocol !== 'aave-v3') problems.push(`${where}: lending.protocol must be aave-v3`);
  else {
    for (const key of ['pool', 'dataProvider', 'oracle']) {
      const what = `${where} lending.${key}`;
      const problem = addressProblem(lending[key], entry.chainId, what);
      if (problem !== undefined) problems.push(problem);
      else if (lending[key].status === 'CONFIRMED') {
        const addr = String(lending[key].address).toLowerCase();
        const prior = seenLending.get(addr);
        if (prior !== undefined) {
          problems.push(`${what}: address ${addr} is already the ${prior} address on another chain; a chain-specific contract cannot be copied from another chain without its own confirmation`);
        } else {
          seenLending.set(addr, `${entry.chain}.lending.${key}`);
        }
      }
    }
  }

  // Tokens.
  const tokens = entry.tokens;
  if (!isObject(tokens)) problems.push(`${where}: tokens missing`);
  else {
    for (const symbol of ['WETH', 'USDC']) {
      const problem = addressProblem(tokens[symbol], entry.chainId, `${where} tokens.${symbol}`);
      if (problem !== undefined) problems.push(problem);
    }
    if (
      isObject(tokens.WETH) &&
      isObject(tokens.USDC) &&
      tokens.WETH.status === 'CONFIRMED' &&
      tokens.USDC.status === 'CONFIRMED' &&
      String(tokens.WETH.address).toLowerCase() === String(tokens.USDC.address).toLowerCase()
    ) {
      problems.push(`${where}: WETH and USDC must be two different token addresses`);
    }
  }

  // Venues.
  const venues = entry.venues;
  if (!isObject(venues)) problems.push(`${where}: venues missing`);
  else {
    for (const key of ['uniswapV3Factory', 'uniswapV3Router', 'balancerVault']) {
      const what = `${where} venues.${key}`;
      const problem = addressProblem(venues[key], entry.chainId, what);
      if (problem !== undefined) problems.push(problem);
      else if (venues[key].status !== 'CONFIRMED') problems.push(`${what}: required venue must be CONFIRMED`);
    }
    for (const [key, value] of Object.entries(venues)) {
      if (key === 'uniswapV3Factory' || key === 'uniswapV3Router' || key === 'balancerVault') continue;
      const problem = addressProblem(value, entry.chainId, `${where} venues.${key}`);
      if (problem !== undefined) problems.push(problem);
    }
  }

  // Uniswap V3 fee tiers.
  const tiers = entry.uniswapV3FeeTiers;
  if (!isObject(tiers)) problems.push(`${where}: uniswapV3FeeTiers missing`);
  else {
    if (!Array.isArray(tiers.units) || tiers.units.length === 0 || !tiers.units.every(isPositiveInt)) {
      problems.push(`${where}: uniswapV3FeeTiers.units must be positive integers`);
    }
    if (!isObject(tiers.tickSpacing)) problems.push(`${where}: uniswapV3FeeTiers.tickSpacing missing`);
    else {
      for (const unit of Array.isArray(tiers.units) ? tiers.units : []) {
        if (!isPositiveInt(tiers.tickSpacing[String(unit)])) problems.push(`${where}: uniswapV3FeeTiers.tickSpacing.${unit} must be a positive integer`);
      }
    }
    if (tiers.status !== 'CONFIRMED') problems.push(`${where}: uniswapV3FeeTiers.status must be CONFIRMED`);
    const evProblem = evidenceProblem(tiers.evidence, entry.chainId, `${where} uniswapV3FeeTiers`);
    if (evProblem !== undefined) problems.push(evProblem);
  }

  // API sources: URL + evidence, never silently assumed.
  const apis = entry.apiSources;
  if (!isObject(apis)) problems.push(`${where}: apiSources missing`);
  else {
    for (const [key, value] of Object.entries(apis)) {
      const what = `${where} apiSources.${key}`;
      if (!isObject(value)) {
        problems.push(`${what}: missing`);
        continue;
      }
      if (value.status === 'FAILED-READ') {
        const p = failedProblem(value, what);
        if (p !== undefined) problems.push(p);
        continue;
      }
      if (value.status !== 'CONFIRMED') {
        problems.push(`${what}: status must be CONFIRMED or FAILED-READ`);
        continue;
      }
      if (!isHttps(value.url)) problems.push(`${what}: CONFIRMED URL must be https`);
      const p = evidenceProblem(value.evidence, entry.chainId, what);
      if (p !== undefined) problems.push(p);
    }
  }

  // Required confirmed fields.
  const get = (path) => path.split('.').reduce((value, key) => (isObject(value) ? value[key] : undefined), entry);
  for (const path of REQUIRED_ADDRESS_FIELDS) {
    const value = get(path);
    if (!isObject(value)) problems.push(`${where}: required ${path} is missing`);
    else if (value.status !== 'CONFIRMED') problems.push(`${where}: required ${path} must be CONFIRMED, got ${String(value.status)}`);
  }
}

function validateSolanaEntry(entry, problems) {
  const where = 'scout solana';
  if (!isText(entry.chainId)) problems.push(`${where}: chainId (genesis hash) missing`);
  if (entry.chainIdKind !== 'genesis-hash') problems.push(`${where}: chainIdKind must be genesis-hash`);

  const rpc = entry.rpc;
  if (!isObject(rpc)) problems.push(`${where}: rpc missing`);
  else {
    if (rpc.env !== 'SOL_RPC') problems.push(`${where}: rpc.env must be SOL_RPC`);
    if (rpc.status !== 'CONFIRMED') problems.push(`${where}: rpc.status must be CONFIRMED`);
    if (!isHttps(rpc.url)) problems.push(`${where}: rpc.url must be https`);
    if (!isText(rpc.host)) problems.push(`${where}: rpc.host missing`);
    if (!isObject(rpc.evidence) || !isText(rpc.evidence.method) || !isText(rpc.evidence.source)) {
      problems.push(`${where}: rpc.evidence needs method and source`);
    } else if (!PST.test(String(rpc.evidence.readAtPt))) problems.push(`${where}: rpc.evidence.readAtPt must be a California PST time`);
    if (isObject(rpc.evidence) && !isPositiveInt(rpc.evidence.slot)) problems.push(`${where}: rpc.evidence.slot must be a positive integer`);
  }

  const jupiter = entry.apiSources?.jupiterQuote;
  if (!isObject(jupiter)) problems.push(`${where}: apiSources.jupiterQuote missing`);
  else {
    if (jupiter.status !== 'CONFIRMED') problems.push(`${where}: jupiterQuote must be CONFIRMED`);
    if (!isHttps(jupiter.url)) problems.push(`${where}: jupiterQuote.url must be https`);
    if (!isObject(jupiter.evidence) || !isText(jupiter.evidence.method) || !isText(jupiter.evidence.source)) {
      problems.push(`${where}: jupiterQuote.evidence needs method and source`);
    } else if (!PST.test(String(jupiter.evidence.readAtPt))) problems.push(`${where}: jupiterQuote.evidence.readAtPt must be a California PST time`);
  }

  const tokens = entry.tokens;
  if (!isObject(tokens)) problems.push(`${where}: tokens missing`);
  else {
    for (const symbol of ['SOL', 'USDC']) {
      const token = tokens[symbol];
      const what = `${where} tokens.${symbol}`;
      if (!isObject(token)) {
        problems.push(`${what}: missing`);
        continue;
      }
      if (token.status !== 'CONFIRMED') problems.push(`${what}: must be CONFIRMED`);
      if (!isText(token.mint)) problems.push(`${what}: mint missing`);
      if (!isPositiveInt(token.decimals)) problems.push(`${what}: decimals must be a positive integer`);
      if (!isObject(token.evidence) || !isText(token.evidence.method) || !isText(token.evidence.source) || !PST.test(String(token.evidence.readAtPt))) {
        problems.push(`${what}: evidence needs method, source and a California PST read time`);
      }
    }
  }

  const venues = entry.venues;
  if (!Array.isArray(venues) || venues.length === 0) problems.push(`${where}: venues must list at least one lending venue`);
  else {
    let confirmed = 0;
    for (const venue of venues) {
      const what = `${where} venue ${String(isObject(venue) ? venue.id : venue)}`;
      if (!isObject(venue)) {
        problems.push(`${what}: not an object`);
        continue;
      }
      if (!isText(venue.id) || !isText(venue.kind) || !isText(venue.name)) {
        problems.push(`${what}: needs id, kind and name`);
        continue;
      }
      if (venue.status === 'CONFIRMED') {
        confirmed += 1;
        if (!isText(venue.programId)) problems.push(`${what}: CONFIRMED venue needs a programId`);
        if (!isObject(venue.evidence) || !isText(venue.evidence.method) || !isText(venue.evidence.source) || !PST.test(String(venue.evidence.readAtPt))) {
          problems.push(`${what}: CONFIRMED venue needs evidence with method, source and a California PST read time`);
        }
      } else if (venue.status === 'FAILED-READ') {
        if (venue.programId !== null) problems.push(`${what}: FAILED-READ venue programId must be null, never a guess`);
        const p = failedProblem(venue, what);
        if (p !== undefined) problems.push(p);
      } else {
        problems.push(`${what}: status must be CONFIRMED or FAILED-READ`);
      }
    }
    if (confirmed === 0) problems.push(`${where}: at least one confirmed lending venue is required`);
  }
}

/** Validates a whole registry object and returns it typed; throws on the first list of problems. */
export function validateScoutTargets(doc) {
  const problems = [];
  if (!isObject(doc)) throw new Error('scout registry refused: document must be an object');
  if (doc.schema !== SCOUT_TARGETS_SCHEMA) problems.push(`scout registry refused: schema must be ${SCOUT_TARGETS_SCHEMA}`);
  if (!Array.isArray(doc.entries)) {
    problems.push('scout registry refused: entries must be an array');
    throw new Error(problems.join('; '));
  }
  const seenChains = new Set();
  const seenLending = new Map();
  let solanaCount = 0;
  for (const entry of doc.entries) {
    if (!isObject(entry)) {
      problems.push('scout registry: entry must be an object');
      continue;
    }
    if (!isText(entry.chain)) {
      problems.push('scout registry: every entry needs a chain name');
      continue;
    }
    if (seenChains.has(entry.chain)) problems.push(`scout registry: duplicate chain ${entry.chain}`);
    seenChains.add(entry.chain);
    if (entry.family === 'evm') validateEvmEntry(entry, problems, seenLending);
    else if (entry.family === 'solana') {
      solanaCount += 1;
      validateSolanaEntry(entry, problems);
    } else problems.push(`scout ${entry.chain}: family must be evm or solana`);
  }
  for (const chain of EXPECTED_EVM.keys()) {
    if (!seenChains.has(chain)) problems.push(`scout registry: missing EVM entry for ${chain}`);
  }
  if (solanaCount !== 1) problems.push('scout registry: exactly one solana entry is required');
  if (problems.length > 0) throw new Error(`scout registry refused:\n- ${problems.join('\n- ')}`);
  return doc;
}

/** Loads the committed registry from a clone root. Throws when any rule fails. */
export function loadScoutTargets(root = process.cwd()) {
  const raw = readFileSync(`${root}/${SCOUT_TARGETS_PATH}`, 'utf8');
  return validateScoutTargets(JSON.parse(raw));
}

let cached;
/** The validated registry for the current process. */
export function scoutTargetsRegistry() {
  if (cached === undefined) cached = loadScoutTargets();
  return cached;
}

/** The EVM entry for one chain id. A Solana or unknown chain is refused by name. */
export function evmScoutTargets(chainId) {
  const entry = scoutTargetsRegistry().entries.find((item) => item.family === 'evm' && item.chainId === chainId);
  if (entry === undefined) {
    const known = scoutTargetsRegistry()
      .entries.filter((item) => item.family === 'evm')
      .map((item) => `${item.chainId} (${item.chain})`)
      .join(', ');
    throw new Error(`scout registry: chain ${String(chainId)} has no EVM entry; known EVM chains: ${known}. Solana has its own entry and no Aave V3 Pool.`);
  }
  return entry;
}

/** The Solana entry, with its own venue and Jupiter places, never EVM addresses. */
export function solanaScoutTargets() {
  const entry = scoutTargetsRegistry().entries.find((item) => item.family === 'solana');
  if (entry === undefined) throw new Error('scout registry: no solana entry');
  return entry;
}

/** Guard: the RPC must answer as the chain whose places were loaded. */
export function assertScoutChain(entry, rpcChainId) {
  if (entry === null || typeof entry !== 'object' || entry.family !== 'evm') {
    throw new Error('scout registry: assertScoutChain needs an EVM entry; Solana has no numeric chain id');
  }
  if (rpcChainId !== entry.chainId) {
    throw new Error(
      `scout registry: RPC answers as chain ${String(rpcChainId)}, but the ${entry.chain} targets are confirmed for chain ${entry.chainId}. Refusing to use this chain's places.`,
    );
  }
}

/** Returns a confirmed address or throws: an unconfirmed place is never used as a target. */
export function requireConfirmed(place, what, chain) {
  if (!isObject(place)) throw new Error(`FAILED-READ ${what} on ${chain}: place missing`);
  if (place.status !== 'CONFIRMED') {
    const reason = isText(place.reason) ? place.reason : 'not confirmed';
    const fix = isText(place.fix) ? place.fix : 'confirm it on chain and record evidence';
    throw new Error(`FAILED-READ ${what} on ${chain}: ${reason}. Fix: ${fix}`);
  }
  const problem = confirmedAddressProblem(place, Number.isInteger(place.evidence?.chainId) ? place.evidence.chainId : -1, what);
  if (problem !== undefined) throw new Error(`${what} on ${chain}: ${problem}`);
  return place;
}
