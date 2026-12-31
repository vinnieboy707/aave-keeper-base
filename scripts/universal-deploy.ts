// PURPOSE: Operator script that runs universal deploy for aave-keeper-base.
/**
 * Deploys contracts/UniversalExecutor.sol to Ethereum mainnet (1), Base (8453)
 * or Arbitrum One (42161). Preflight by default; --confirm sends one deploy.
 *
 *   CHAIN_ID=1 npm run universal:deploy
 *   CHAIN_ID=1 npm run universal:deploy -- --confirm
 *
 * The script never prints a key. It reads the artifact built by
 * `npm run compile:contract`, checks the chain id, the signer, the gas floor and
 * the constructor wiring before any signature. This task does not run --confirm.
 */
import { readFileSync } from 'node:fs';
import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  formatEther,
  http,
  parseAbi,
  type Abi,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ownerCallDryRun } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { redactSecrets } from '../src/logger.js';
import { loadConfig } from '../src/config.js';
import { resolveSigner } from '../src/signer.js';

const ARTIFACT = 'contracts/build/contracts_UniversalExecutor_sol_UniversalExecutor';
const MIN_PROFIT_BPS = 1n;
const CHAINS = new Set([1, 8453, 42161]);

const universalAbi = parseAbi([
  'function owner() view returns (address)',
  'function operator() view returns (address)',
  'function paused() view returns (bool)',
  'function aavePool() view returns (address)',
  'function router() view returns (address)',
  'function oracle() view returns (address)',
]);

function chainIdOf(): number {
  const raw = process.env.CHAIN_ID?.trim() ?? '8453';
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || !CHAINS.has(id)) {
    throw new Error(`CHAIN_ID must be 1, 8453 or 42161; got ${raw}`);
  }
  return id;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const chainId = chainIdOf();
  const entry = chainEntry(chainId);
  const abi = JSON.parse(readFileSync(`${ARTIFACT}.abi`, 'utf8')) as Abi;
  const bytecode = `0x${readFileSync(`${ARTIFACT}.bin`, 'utf8').trim()}` as Hex;
  if ((bytecode.length - 2) / 2 > 24_576) throw new Error('UniversalExecutor bytecode exceeds the 24,576-byte limit');

  const owner = cfg.ownerAddress;
  const operator = cfg.operatorAddress;
  if (owner === undefined || operator === undefined) {
    throw new Error('OWNER_ADDRESS and OPERATOR_ADDRESS are required; no transaction was built');
  }
  const args = [owner, operator, entry.pool, entry.swapRouter, entry.oracle, MIN_PROFIT_BPS] as const;
  const data = encodeDeployData({ abi, bytecode, args });

  const rpc = process.env.RPC_URL?.split(',')[0]?.trim() || entry.rpcUrl.split(',')[0] || '';
  if (rpc === '') throw new Error('no RPC endpoint: set RPC_URL');
  const transport = http(rpc, { retryCount: 1, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });
  const rpcChainId = await client.getChainId();
  if (rpcChainId !== chainId) throw new Error(`RPC answers as chain ${rpcChainId}, expected ${chainId}`);

  const signerKey = resolveSigner('deploy');
  if (signerKey === undefined) throw new Error('no deploy key: set DEPLOY_KEY; no key was printed and nothing was signed');
  if (signerKey.source === 'PRIVATE_KEY' || signerKey.source === 'KEYSTORE') {
    throw new Error('the deploy key must not be the hot keeper key');
  }
  const account = privateKeyToAccount(signerKey.privateKey);
  if (cfg.deployerAddress !== undefined && account.address.toLowerCase() !== cfg.deployerAddress.toLowerCase()) {
    throw new Error(`signer ${account.address} is not DEPLOYER_ADDRESS ${cfg.deployerAddress}`);
  }
  if (operator === owner) throw new Error('owner and operator must be different addresses');
  const signerCode = await client.getCode({ address: account.address });
  if (signerCode !== undefined && signerCode !== '0x') throw new Error('signer address holds code; it cannot sign');

  const wallet = createWalletClient({ account, chain: entry.viemChain, transport });
  const [gas, fees, balance] = await Promise.all([
    client.estimateGas({ account, data }),
    client.estimateFeesPerGas(),
    client.getBalance({ address: account.address }),
  ]);
  const cost = gas * (fees.maxFeePerGas ?? 0n);
  const required = cost * 2n > entry.minDeployerEthWei ? cost * 2n : entry.minDeployerEthWei;
  console.log(`--- UniversalExecutor deploy preflight (${entry.name}, chain ${chainId}) ---`);
  console.log('signer   :', account.address);
  console.log('owner    :', owner, '(cold owner, never signs here)');
  console.log('operator :', operator);
  console.log('pool     :', entry.pool);
  console.log('router   :', entry.swapRouter);
  console.log('oracle   :', entry.oracle);
  console.log('gas      :', gas.toString(), 'cost', `${formatEther(cost)} ETH`, 'required', `${formatEther(required)} ETH`);
  console.log('balance  :', `${formatEther(balance)} ETH`);
  if (balance < required) throw new Error(`signer balance is below the required ${formatEther(required)} ETH; nothing was sent`);
  const dryRun = ownerCallDryRun({ argv: process.argv, env: process.env });
  if (dryRun) {
    console.log('preflight only (DRY_RUN=true or --dry-run forces dry even with --confirm). Re-run with `-- --confirm` and DRY_RUN unset to deploy. Nothing was sent.');
    return;
  }

  const hash = await wallet.deployContract({ abi, bytecode, args, gas });
  console.log('deploy tx:', hash);
  const receipt = await client.waitForTransactionReceipt({ hash });
  const address = receipt.contractAddress;
  if (receipt.status !== 'success' || address === null || address === undefined) {
    throw new Error(`deployment failed (status ${receipt.status}, hash ${hash})`);
  }
  const read = async (functionName: 'owner' | 'operator' | 'paused' | 'aavePool' | 'router' | 'oracle') =>
    client.readContract({ address, abi: universalAbi, functionName });
  const [gotOwner, gotOperator, gotPaused, gotPool, gotRouter, gotOracle] = await Promise.all([
    read('owner'), read('operator'), read('paused'), read('aavePool'), read('router'), read('oracle'),
  ]);
  if ((gotOwner as string).toLowerCase() !== owner.toLowerCase()) throw new Error('owner read-back mismatch');
  if ((gotOperator as string).toLowerCase() !== operator.toLowerCase()) throw new Error('operator read-back mismatch');
  if (gotPaused as boolean) throw new Error('deployed contract is paused');
  if ((gotPool as string).toLowerCase() !== entry.pool.toLowerCase()) throw new Error('aavePool read-back mismatch');
  if ((gotRouter as string).toLowerCase() !== entry.swapRouter.toLowerCase()) throw new Error('router read-back mismatch');
  if ((gotOracle as string).toLowerCase() !== entry.oracle.toLowerCase()) throw new Error('oracle read-back mismatch');
  console.log('deployed :', address);
  console.log(`next: verify with CHAIN_ID=${chainId} npm run verify:universal -- --address ${address}`);
  console.log('owner setup: setLender, setAllowedCall(aavePool, liquidationCall.selector, true), setMaxLoan');
}

main().catch((error: unknown) => {
  console.error(`FAILED: ${redactSecrets(error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error))}`);
  process.exitCode = 1;
});
