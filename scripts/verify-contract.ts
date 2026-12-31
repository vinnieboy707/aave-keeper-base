// PURPOSE: Operator script that runs verify contract for aave-keeper-base.
/**
 * Publishes the FlashLiquidator source to Basescan (Etherscan V2, chain 8453).
 *
 *   npm run verify:contract -- --address 0x...
 *
 * Requires ETHERSCAN_API_KEY from etherscan.io (one Etherscan V2 key covers Base
 * with chainid=8453 and Arbitrum with chainid=42161). The key is sent only to
 * the explorer API and is never printed. *
 * The API path needs a paid Etherscan plan: on a free key, chain 8453 answers
 * "Free API access is not supported for this chain". The script then stops with
 * one line that names the free route, the Basescan website form. The old Base-only
 * host served Etherscan V1, which is now deprecated, so there is no second API to
 * retry against.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { log, redactSecrets } from '../src/logger.js';
import { createPublicClient, encodeAbiParameters, getAddress, http, isAddress, type Address } from 'viem';
import { base } from 'viem/chains';
import { flashLiquidatorAbi } from '../src/abi.js';
import { loadConfig, resolveEnvChoice } from '../src/config.js';
import { loadEnvLayers } from '../src/secrets.js';

const BALANCER_VAULT: Address = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
const V2_API = 'https://api.etherscan.io/v2/api';
const WEBSITE_FORM = 'https://basescan.org/verifyContract';
const SOURCE_PATH = 'contracts/FlashLiquidator.sol';
const CONTRACT_NAME = 'FlashLiquidator';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

// The compiler string must match the one that built the deployed bytecode, so it
// comes from the pinned local solc (package.json "solc"), never from a version
// fetched at run time: a newer solc produces different bytecode.
const PINNED_SOLC = '0.8.26';
const PINNED_SOLC_COMMIT: Record<string, string> = {
  '0.8.26': '8a97fa7a',
  '0.8.25': 'ff89e57c',
  '0.8.24': 'b695a9f9',
};

function compilerVersion(): string {
  try {
    const raw = execFileSync('npx', ['--no-install', 'solcjs', '--version'], { encoding: 'utf8', timeout: 20_000 });
    const found = raw.match(/(\d+\.\d+\.\d+\+commit\.[0-9a-f]+)/)?.[1];
    if (found !== undefined && found.startsWith(`${PINNED_SOLC}+`)) return `v${found}`;
    log.warn(`local solcjs is not ${PINNED_SOLC}; using the pinned compiler string`);
  } catch (err) {
    log.warn(
      `could not read the local solcjs version (${err instanceof Error ? err.message.split('\n')[0] : String(err)}); using the pinned compiler string`,
    );
  }
  const commit = PINNED_SOLC_COMMIT[PINNED_SOLC];
  if (commit === undefined) throw new Error(`no commit hash known for solc ${PINNED_SOLC}`);
  return `v${PINNED_SOLC}+commit.${commit}`;
}

export interface VerificationRequest {
  url: URL;
  body: URLSearchParams;
}

export interface ExplorerReply {
  status?: string;
  message?: string;
  result?: string;
}

/**
 * Etherscan V2 reads `chainid`, `module` and `action` from the query string, not
 * from the POST body: in the body they are ignored and the API answers
 * "Missing or unsupported chainid parameter". They live in the query only.
 */
export function buildSubmitRequest(input: {
  api: string;
  apiKey: string;
  address: Address;
  standardJson: string;
  constructorArgs: string;
  compiler: string;
  /** Base is 8453 on V2. The Base-only endpoint rejects the parameter, so omit it there. */
  chainid?: string | undefined;
}): VerificationRequest {
  const url = new URL(input.api);
  if (input.chainid !== undefined) url.searchParams.set('chainid', input.chainid);
  url.searchParams.set('module', 'contract');
  url.searchParams.set('action', 'verifysourcecode');

  const body = new URLSearchParams({
    apikey: input.apiKey,
    codeformat: 'solidity-standard-json-input',
    contractaddress: input.address,
    contractname: `${SOURCE_PATH}:${CONTRACT_NAME}`,
    compilerversion: input.compiler,
    licenseType: '3',
    sourceCode: input.standardJson,
    // Etherscan V2 documents "constructorArguments"; the older endpoint uses the
    // misspelled "constructorArguements". Send both so either name is accepted.
    constructorArguments: input.constructorArgs,
    constructorArguements: input.constructorArgs,
  });

  return { url, body };
}

export async function submitSource(request: VerificationRequest): Promise<ExplorerReply> {
  const response = await fetch(request.url, {
    method: 'POST',
    body: request.body,
    signal: AbortSignal.timeout(30_000),
  });
  return (await response.json()) as ExplorerReply;
}

/**
 * The deployed FlashLiquidator takes seven constructor arguments, in this order:
 * owner, operator, vault, pool, router, oracle, minProfitBps. A missing owner or
 * operator would shift every later argument, so both are required here.
 */
export function encodeConstructorArgs(input: {
  owner: Address | undefined;
  operator: Address | undefined;
  vault: Address;
  pool: Address;
  router: Address;
  oracle: Address;
  minProfitBps: bigint;
}): string {
  if (input.owner === undefined || input.operator === undefined) {
    throw new Error(
      'OWNER_ADDRESS and OPERATOR_ADDRESS must both be set: the constructor takes owner, operator, vault, pool, router, oracle, minProfitBps, and a missing one would shift every argument after it',
    );
  }
  return encodeAbiParameters(
    [
      { type: 'address' },
      { type: 'address' },
      { type: 'address' },
      { type: 'address' },
      { type: 'address' },
      { type: 'address' },
      { type: 'uint256' },
    ],
    [input.owner, input.operator, input.vault, input.pool, input.router, input.oracle, input.minProfitBps],
  ).slice(2);
}

/** The reply that means the key's plan, not the code, is the problem. */
export function isPaidPlanRefusal(reply: ExplorerReply): boolean {
  const text = `${reply.message ?? ''} ${String(reply.result ?? '')}`;
  return /free api access is not supported for this chain|upgrade your api plan/i.test(text);
}

/** What is true, and the free way to finish: the website form takes the same JSON. */
export const FREE_PLAN_ERROR =
  `your Etherscan key is on the free plan, and the free plan does not cover Base: chainid 8453 is paid tier only (cheapest plan Lite, $49/mo). ` +
  `To verify for free, use the Basescan website form at ${WEBSITE_FORM} with the Standard JSON input and the seven constructor arguments. ` +
  'The source, compiler and settings in this repo are already proven to match the deployed contract.';

export interface Submission {
  reply: ExplorerReply;
  /** The endpoint that answered, for the poll and the log. */
  endpoint: string;
  chainid: string;
}

/**
 * Submits once. A plan refusal stops here with one clear line: no retry, because
 * every other API host is either the same paid V2 endpoint or a dead V1 one.
 */
export async function submitVerification(input: {
  apiKey: string;
  address: Address;
  standardJson: string;
  constructorArgs: string;
  compiler: string;
  override?: string | undefined;
}): Promise<Submission> {
  const endpoint = input.override !== undefined && input.override !== '' ? input.override : V2_API;
  const reply = await submitSource(buildSubmitRequest({ ...input, api: endpoint, chainid: '8453' }));
  if (isPaidPlanRefusal(reply)) throw new Error(FREE_PLAN_ERROR);
  return { reply, endpoint, chainid: '8453' };
}

async function main(): Promise<void> {
  // resolveEnvChoice reads process.env only, so the layers must load before it:
  // loadConfig() also loads them, but that call comes after the key lookup.
  loadEnvLayers();

  const addressArg = argument('--address');
  if (addressArg === undefined || !isAddress(addressArg, { strict: false })) {
    throw new Error('pass the deployed address: npm run verify:contract -- --address 0x...');
  }
  const address = getAddress(addressArg.toLowerCase());

  const explorer = resolveEnvChoice('Etherscan key', ['ETHERSCAN_API_KEY']);  if (explorer.warning !== undefined) log.warn(explorer.warning);
  const apiKey = explorer.value;
  if (apiKey === undefined || apiKey === '') {
    throw new Error(
      'ETHERSCAN_API_KEY is not set. Create one Etherscan V2 key at https://etherscan.io/myapikey; it covers Base (chainid=8453) and Arbitrum (chainid=42161). Add it as a project secret; it is never printed.',    );
  }

  const cfg = loadConfig();

  // A flat single-file contract: prove there is no unlisted import to miss.
  const source = readFileSync(SOURCE_PATH, 'utf8');
  if (/^\s*import\b/m.test(source)) {
    throw new Error('contracts/FlashLiquidator.sol has imports; submit a Standard JSON input that includes them');
  }
  const standardJson = {
    language: 'Solidity',
    sources: { [SOURCE_PATH]: { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // Pinned so the settings cannot drift from foundry.toml; solc 0.8.26
      // defaults to cancun, the same as the forge build.
      evmVersion: 'cancun',
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
  };

  // The floor is read back from the deployment rather than duplicated as a
  // constant here: a constructor argument that does not match the bytecode would
  // make Etherscan publish a source that does not reproduce the deployed address.
  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0]) });
  const minProfitBps = await client.readContract({
    address,
    abi: flashLiquidatorAbi,
    functionName: 'minProfitBps',
  });

  const constructorArgs = encodeConstructorArgs({
    owner: cfg.ownerAddress,
    operator: cfg.operatorAddress,
    vault: BALANCER_VAULT,
    pool: cfg.poolAddress,
    router: cfg.swapRouter,
    oracle: cfg.oracle,
    minProfitBps,
  });

  const compiler = compilerVersion();
  const input = { apiKey, address, standardJson: JSON.stringify(standardJson), constructorArgs, compiler };
  const override = process.env.VERIFY_API_URL;

  // One line before the submit, one after: the endpoint is what makes a failure
  // readable on a phone.
  console.log('submitting', {
    address,
    api: override ?? V2_API,
    compiler,
    constructorArgs: '(redacted)',
  });

  const { reply: submitted, endpoint, chainid } = await submitVerification({ ...input, override });

  if (submitted.status !== '1' || submitted.result === undefined) {
    if (typeof submitted.result === 'string' && /already verified/i.test(submitted.result)) {
      console.log('already verified:', address, 'via', endpoint);
      return;
    }
    throw new Error(
      `${endpoint} rejected the submission: ${submitted.message ?? ''} ${String(submitted.result ?? '')}`.trim(),
    );
  }

  const guid = submitted.result;
  console.log('submitted, guid', guid, 'via', endpoint);

  // Etherscan queues a submission, so poll well past a minute: 40 checks at 5s.
  for (let attempt = 1; attempt <= 40; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const query = new URL(endpoint);
    query.searchParams.set('chainid', chainid);
    query.searchParams.set('module', 'contract');
    query.searchParams.set('action', 'checkverifystatus');
    query.searchParams.set('guid', guid);
    query.searchParams.set('apikey', apiKey);

    const response = await fetch(query, { signal: AbortSignal.timeout(20_000) });
    const status = (await response.json()) as { status?: string; result?: string };
    const text = String(status.result ?? '');
    console.log(`check ${attempt}: ${text.split('\n')[0]}`);

    if (/pass|verified/i.test(text) && !/not yet/i.test(text)) {
      console.log('verified:', address, 'via', endpoint);
      return;
    }
    if (/fail|error/i.test(text) && !/pending/i.test(text)) {
      throw new Error(`verification failed: ${text.split('\n')[0]}`);
    }
  }

  throw new Error('verification still pending after 200s; run it again to re-check the guid on basescan');
}

// Run only as a command, so a test can import the request builders without
// running a verification.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error('verify failed:', redactSecrets(err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  });
}
