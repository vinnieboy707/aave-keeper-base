#!/usr/bin/env node
/**
 * Keyless proof that the committed Standard JSON input for the universal
 * FlashLiquidator compiles to the artifact this repository would deploy on
 * Ethereum mainnet (chain id 1).
 *
 *   npm run compile:contract && node docs/verification/check-universal-source.mjs
 *
 * Offline: it uses no key, sends nothing, calls no RPC and writes nothing. It
 * compiles the exact Standard JSON input with the pinned local solc 0.8.26,
 * checks the input source equals contracts/FlashLiquidator.sol byte-for-byte,
 * checks the compiled creation bytecode equals the compile:contract artifact,
 * checks the runtime size and ABI shape, and checks the seven mainnet
 * constructor arguments (minProfitBps 1) against the hex in ETHERSCAN.md.
 * Exit 0 prints SOURCE INPUT READY (NOT DEPLOYED); any failure throws.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import { decodeAbiParameters, encodeAbiParameters, getAddress, keccak256 } from 'viem';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const STANDARD_INPUT = 'docs/verification/flash-liquidator-universal.standard-input.json';
const SOURCE = 'contracts/FlashLiquidator.sol';
const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.bin';
const DOC = 'docs/verification/ETHERSCAN.md';
const CONTRACT_KEY = `${SOURCE}:FlashLiquidator`;
const EXPECTED_COMPILER = '0.8.26+commit.8a97fa7a';
const CREATION_BYTES = 48886;
const RUNTIME_BYTES = 22702;
const ABI_ENTRIES = 141;
const ABI_FUNCTIONS = 68;
const ABI_EVENTS = 21;
const ABI_ERRORS = 50;
const ALLOWED_WARNING_CODES = new Set(['2394']);

const ARG_TYPES = [
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'address' },
  { type: 'uint256' },
];
const ARG_NAMES = ['owner', 'operator', 'vault', 'pool', 'router', 'oracle', 'minProfitBps'];
const EXPECTED_ARGS = [
  '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
  '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
  '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
  '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
  '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
  '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
  1n,
];
const EXPECTED_ARGS_HEX =
  '000000000000000000000000bdf5cc5f73e81e5be2d495f04bac1a864372407a' +
  '0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f' +
  '000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c8' +
  '00000000000000000000000087870bca3f3fd6335c3f4ce8392d69350b4fa4e2' +
  '00000000000000000000000068b3465833fb72a70ecdf485e0e4c7bd8665fc45' +
  '00000000000000000000000054586be62e3c3580375ae3723c145253060ca0c2' +
  '0000000000000000000000000000000000000000000000000000000000000001';

function main() {
  const standardText = readFileSync(`${ROOT}${STANDARD_INPUT}`, 'utf8');
  const standard = JSON.parse(standardText);
  const sourceText = readFileSync(`${ROOT}${SOURCE}`, 'utf8');

  if (standard.language !== 'Solidity') throw new Error(`language is ${String(standard.language)}, expected Solidity`);
  const sourceKeys = Object.keys(standard.sources ?? {});
  if (sourceKeys.length !== 1 || sourceKeys[0] !== SOURCE) {
    throw new Error(`${STANDARD_INPUT} must hold only ${SOURCE}, found ${sourceKeys.join(', ')}`);
  }
  const sourceInput = standard.sources[SOURCE]?.content;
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
  const errors = problems.filter((entry) => entry.severity === 'error');
  const warnings = problems.filter((entry) => entry.severity !== 'error');
  if (errors.length > 0) {
    const text = errors.map((entry) => entry.formattedMessage ?? entry.message).join('\n');
    throw new Error(`solc reported ${errors.length} error(s):\n${text}`);
  }
  for (const warning of warnings) {
    const code = String(warning.errorCode ?? '');
    if (!ALLOWED_WARNING_CODES.has(code)) {
      throw new Error(`solc warning ${code} is not the documented transient-storage advisory: ${warning.message}`);
    }
  }
  const compiled = output.contracts?.[SOURCE]?.['FlashLiquidator'];
  if (compiled === undefined) throw new Error(`solc output has no ${CONTRACT_KEY}`);
  const creation = `0x${compiled.evm.bytecode.object}`;
  const runtime = `0x${compiled.evm.deployedBytecode.object}`;
  const creationBytes = (creation.length - 2) / 2;
  const runtimeBytes = (runtime.length - 2) / 2;
  if (creationBytes !== CREATION_BYTES) throw new Error(`compiled creation is ${creationBytes} bytes, expected ${CREATION_BYTES}`);
  if (runtimeBytes !== RUNTIME_BYTES) throw new Error(`compiled runtime is ${runtimeBytes} bytes, expected ${RUNTIME_BYTES}`);

  const abi = compiled.abi;
  const functions = abi.filter((item) => item.type === 'function').length;
  const events = abi.filter((item) => item.type === 'event').length;
  const errorItems = abi.filter((item) => item.type === 'error').length;
  if (abi.length !== ABI_ENTRIES || functions !== ABI_FUNCTIONS || events !== ABI_EVENTS || errorItems !== ABI_ERRORS) {
    throw new Error(
      `ABI is ${abi.length} entries / ${functions} functions / ${events} events / ${errorItems} errors, ` +
        `expected ${ABI_ENTRIES} / ${ABI_FUNCTIONS} / ${ABI_EVENTS} / ${ABI_ERRORS}`,
    );
  }
  const ctor = abi.find((item) => item.type === 'constructor');
  const ctorNames = (ctor?.inputs ?? []).map((input) => input.name).join(',');
  if (ctorNames !== 'owner_,operator_,vault_,pool_,router_,oracle_,minProfitBps_') {
    throw new Error(`constructor inputs are ${ctorNames}, expected owner_,operator_,vault_,pool_,router_,oracle_,minProfitBps_`);
  }

  if (!existsSync(`${ROOT}${ARTIFACT}`)) {
    throw new Error(`${ARTIFACT} is missing; run npm run compile:contract first`);
  }
  const artifact = readFileSync(`${ROOT}${ARTIFACT}`, 'utf8').trim().replace(/^0x/, '').toLowerCase();
  if (artifact !== creation.slice(2).toLowerCase()) {
    throw new Error(`compiled creation bytecode does not equal ${ARTIFACT} (${keccak256(creation)})`);
  }

  const argsHex = encodeAbiParameters(ARG_TYPES, EXPECTED_ARGS).slice(2);
  if (argsHex !== EXPECTED_ARGS_HEX) throw new Error('encoded constructor arguments do not equal the documented hex');
  const decodedArgs = decodeAbiParameters(ARG_TYPES, `0x${argsHex}`).map((value) => value.toString().toLowerCase());
  const wantArgs = EXPECTED_ARGS.map((value) => value.toString().toLowerCase());
  if (decodedArgs.join(',') !== wantArgs.join(',')) {
    throw new Error('encoded constructor arguments do not round-trip to the expected values');
  }
  if (getAddress(EXPECTED_ARGS[0]) !== EXPECTED_ARGS[0] || getAddress(EXPECTED_ARGS[1]) !== EXPECTED_ARGS[1]) {
    throw new Error('owner and operator must be EIP-55 checksummed');
  }

  const docText = readFileSync(`${ROOT}${DOC}`, 'utf8');
  if (!docText.includes('flash-liquidator-universal.standard-input.json')) {
    throw new Error(`${DOC} does not name the universal Standard JSON input`);
  }
  if (!docText.includes('check-universal-source.mjs')) {
    throw new Error(`${DOC} does not name this checker`);
  }
  if (!docText.includes(EXPECTED_ARGS_HEX)) {
    throw new Error(`${DOC} does not carry the current mainnet constructor arguments hex`);
  }
  if (!docText.includes(EXPECTED_COMPILER)) {
    throw new Error(`${DOC} does not name compiler v${EXPECTED_COMPILER}`);
  }

  const initcodeBytes = creationBytes + argsHex.length / 2;
  if (initcodeBytes !== 49110) throw new Error(`initcode with arguments is ${initcodeBytes} bytes, expected 49,110`);
  if (initcodeBytes > 49152) throw new Error(`initcode ${initcodeBytes} exceeds the EIP-3860 limit 49,152`);

  console.log('SOURCE INPUT READY (NOT DEPLOYED)');
  console.log(`source          : ${SOURCE} equals ${STANDARD_INPUT} (${Buffer.byteLength(sourceText)} bytes, ${sourceText.length} characters)`);
  console.log(
    `compiler        : v${EXPECTED_COMPILER} (local ${compilerVersion}), optimizer enabled 200 runs, evmVersion cancun, ` +
      `0 errors, ${warnings.length} allowed transient-storage warning(s)`,
  );
  console.log(`creation bytes  : ${creationBytes} (equals ${ARTIFACT}), keccak256 ${keccak256(creation)}`);
  console.log(`runtime bytes   : ${runtimeBytes} (unfilled immutables), keccak256 ${keccak256(runtime)}`);
  console.log(`abi             : ${abi.length} entries, ${functions} functions, ${events} events, ${errorItems} errors`);
  console.log(`constructor args: ${ARG_NAMES.join(', ')} = ${EXPECTED_ARGS.map(String).join(', ')}`);
  console.log(`args hex        : ${argsHex}`);
  console.log(`args hex length : ${argsHex.length} chars (${argsHex.length / 2} bytes), initcode ${initcodeBytes} bytes`);
  console.log(`documented in   : ${DOC}`);
  console.log('No key was read, nothing was signed, sent or submitted.');
}

try {
  main();
} catch (err) {
  console.error('SOURCE INPUT CHECK FAILED:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
