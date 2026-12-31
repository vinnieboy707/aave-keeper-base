#!/usr/bin/env node
// PURPOSE: Keyless proof that the committed Standard JSON input compiles to the live.
/**
 * Keyless proof that the committed Standard JSON input compiles to the live
 * FlashLiquidator on Ethereum mainnet (chain id 1).
 *
 *   node docs/verification/check-source.mjs
 *
 * Read-only: it uses no key, sends nothing and writes nothing. It compiles the
 * exact input file with the pinned local solc 0.8.26, checks the deployment
 * transaction calldata, fills the immutable runtime slots from the constructor
 * arguments, and compares the result byte-for-byte with eth_getCode at the live
 * address. Exit 0 prints SOURCE MATCHES LIVE CONTRACT; any failure throws.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import { createPublicClient, decodeAbiParameters, encodeAbiParameters, getAddress, http, keccak256 } from 'viem';
import { mainnet } from 'viem/chains';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CONTRACT = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
const DEPLOY_TX = '0x8b68b9307ff511e39e0b63005c62fc49baa5706b8d6f08dcd6e9d8a74a982433';
const DEPLOY_BLOCK = 26624213n;
const RPC_URL = 'https://ethereum-rpc.publicnode.com';
const STANDARD_INPUT = 'docs/verification/flash-liquidator.standard-input.json';
const SOURCE = 'contracts/FlashLiquidator.sol';
const CONTRACT_KEY = `${SOURCE}:FlashLiquidator`;
const EXPECTED_COMPILER = '0.8.26+commit.8a97fa7a';

const ARG_TYPES = [
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'uint256' },
];
const EXPECTED_ARGS = [
  '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
  '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
  '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
  '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
  '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
  '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
  10n,
];
const ARG_NAMES = ['owner', 'operator', 'vault', 'pool', 'router', 'oracle', 'minProfitBps'];

function californiaTime(date) {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(date);
  return `${formatted} (${date.toISOString()})`;
}

async function main() {
  const standardText = readFileSync(`${ROOT}${STANDARD_INPUT}`, 'utf8');
  const standard = JSON.parse(standardText);
  const sourceText = readFileSync(`${ROOT}${SOURCE}`, 'utf8');

  if (standard.language !== 'Solidity') throw new Error(`language is ${String(standard.language)}, expected Solidity`);
  const sourceInput = standard.sources?.[SOURCE]?.content;
  if (typeof sourceInput !== 'string') throw new Error(`${STANDARD_INPUT} has no source ${SOURCE}`);
  if (sourceInput !== sourceText) throw new Error(`${STANDARD_INPUT} source does not equal ${SOURCE} on disk`);
  if (standard.settings?.optimizer?.enabled !== true || standard.settings?.optimizer?.runs !== 200) {
    throw new Error('standard input optimizer must be enabled with 200 runs');
  }
  if (standard.settings?.evmVersion !== 'cancun') throw new Error('standard input evmVersion must be cancun');

  const compilerVersion = solc.version();
  if (!compilerVersion.startsWith(EXPECTED_COMPILER)) {
    throw new Error(`local solc is ${compilerVersion}, expected ${EXPECTED_COMPILER}`);
  }

  const output = JSON.parse(solc.compile(standardText));
  const problems = output.errors ?? [];
  if (problems.length > 0) {
    const text = problems.map((entry) => entry.formattedMessage ?? entry.message).join('\n');
    throw new Error(`solc reported ${problems.length} error(s) or warning(s):\n${text}`);
  }
  const compiled = output.contracts?.[SOURCE]?.['FlashLiquidator'];
  if (compiled === undefined) throw new Error(`solc output has no ${CONTRACT_KEY}`);
  const creation = `0x${compiled.evm.bytecode.object}`;
  const runtime = Buffer.from(compiled.evm.deployedBytecode.object, 'hex');

  const client = createPublicClient({ chain: mainnet, transport: http(RPC_URL) });
  const chainId = await client.getChainId();
  if (chainId !== 1) throw new Error(`RPC answered chain id ${chainId}, expected 1`);
  const tx = await client.getTransaction({ hash: DEPLOY_TX });
  if (tx.blockNumber !== DEPLOY_BLOCK) {
    throw new Error(`deploy tx block is ${String(tx.blockNumber)}, expected ${DEPLOY_BLOCK.toString()}`);
  }
  if (tx.to !== null) throw new Error(`deploy tx has a recipient ${String(tx.to)}`);

  const argsHex = encodeAbiParameters(ARG_TYPES, EXPECTED_ARGS).slice(2);
  if (argsHex.length !== 448) throw new Error(`encoded arguments are ${argsHex.length} hex chars, expected 448`);
  const inputHex = tx.input.slice(2);
  if (inputHex.length !== creation.length - 2 + argsHex.length) {
    throw new Error(
      `deploy calldata is ${inputHex.length / 2} bytes, expected ${(creation.length - 2) / 2 + 224} bytes`,
    );
  }
  if (inputHex.slice(0, creation.length - 2) !== creation.slice(2)) {
    throw new Error(`compiled creation bytecode does not match the deploy tx prefix (${keccak256(creation)})`);
  }
  if (inputHex.slice(-448) !== argsHex) throw new Error('deploy tx constructor arguments do not match the documented ones');
  const decoded = decodeAbiParameters(ARG_TYPES, `0x${argsHex}`);
  decoded.forEach((value, index) => {
    const expected = EXPECTED_ARGS[index];
    const got = value.toString().toLowerCase();
    const want = expected.toString().toLowerCase();
    if (got !== want) throw new Error(`${ARG_NAMES[index]} is ${got}, expected ${want}`);
  });

  const readAt = new Date();
  const block = await client.getBlockNumber();
  const code = await client.getCode({ address: getAddress(CONTRACT) });
  if (code === undefined || code === '0x') throw new Error(`eth_getCode returned no code at ${CONTRACT}`);
  const live = Buffer.from(code.slice(2), 'hex');
  if (live.length !== runtime.length) {
    throw new Error(`live code is ${live.length} bytes, compiled runtime is ${runtime.length} bytes`);
  }

  const candidates = {
    owner: EXPECTED_ARGS[0],
    operator: EXPECTED_ARGS[1],
    vault: EXPECTED_ARGS[2],
    pool: EXPECTED_ARGS[3],
    router: EXPECTED_ARGS[4],
    oracle: EXPECTED_ARGS[5],
  };
  const filled = [];
  const immutableRefs = compiled.evm.deployedBytecode.immutableReferences ?? {};
  for (const [astId, refs] of Object.entries(immutableRefs)) {
    const first = refs[0];
    if (first === undefined) throw new Error(`immutable slot ${astId} has no reference`);
    const word = live.subarray(first.start, first.start + 32);
    const liveWord = `0x${word.toString('hex')}`;
    const match = Object.entries(candidates).find(([, value]) => {
      const wanted = `0x${value.slice(2).toLowerCase().padStart(64, '0')}`;
      return liveWord.toLowerCase() === wanted;
    });
    if (match === undefined) throw new Error(`immutable slot ${astId} does not match any constructor argument`);
    for (const ref of refs) word.copy(runtime, ref.start);
    filled.push(`${match[0]} (${refs.length})`);
  }
  const patched = `0x${runtime.toString('hex')}`;
  if (patched !== code) {
    throw new Error(`compiled runtime with immutables does not equal live code (${keccak256(patched)} != ${keccak256(code)})`);
  }

  for (const [index, name] of [
    [0, 'owner'],
    [2, 'vault'],
    [3, 'pool'],
    [4, 'router'],
    [5, 'oracle'],
  ]) {
    const got = await client.readContract({
      address: getAddress(CONTRACT),
      abi: compiled.abi,
      functionName: name,
    });
    const want = EXPECTED_ARGS[index];
    if (got.toLowerCase() !== want.toLowerCase()) throw new Error(`${name}() is ${got}, expected ${want}`);
  }

  console.log('SOURCE MATCHES LIVE CONTRACT');
  console.log(`contract        : ${CONTRACT} (chain ${chainId})`);
  console.log(`source          : ${SOURCE} equals ${STANDARD_INPUT} (${sourceText.length} characters)`);
  console.log(
    `compiler        : v${EXPECTED_COMPILER} (local ${compilerVersion}), optimizer enabled 200 runs, evmVersion cancun, 0 errors, 0 warnings`,
  );
  console.log(`deployment tx   : ${DEPLOY_TX} at block ${DEPLOY_BLOCK.toString()}, ${tx.input.length / 2 - 1} bytes = 8381 creation + 224 arguments`);
  console.log(`constructor args: ${ARG_NAMES.join(', ')} match the deploy tx in order`);
  console.log(`creation hash   : ${keccak256(creation)}`);
  console.log(`runtime code    : ${live.length} bytes, keccak256 ${keccak256(code)}`);
  console.log(`immutable slots : ${filled.join(', ')}`);
  console.log(`live read       : eth_getCode from ${RPC_URL} at block ${block.toString()}, read ${californiaTime(readAt)}`);
  console.log(`immutable reads : owner(), vault(), pool(), router(), oracle() match the constructor arguments`);
}

main().catch((err) => {
  console.error('SOURCE CHECK FAILED:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
