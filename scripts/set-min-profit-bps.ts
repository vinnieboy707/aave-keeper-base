// PURPOSE: Operator script that runs set min profit bps for aave-keeper-base.
/**
 * Lowers the live mainnet FlashLiquidator profit floor to 1 bps.
 *
 *   CHAIN_ID=1 npm run set:min-profit-bps -- --dry-run   read, verify, price
 *   CHAIN_ID=1 npm run set:min-profit-bps -- --confirm   send setMinProfitBps(1)
 *
 * Source: Chenzo, 2026-12-17 22:29 PT. `setMinProfitBps` is owner-only, so this
 * script signs only with the owner key (`OWNER_KEY`, the owner keystore, then a
 * hidden prompt) and never reads `PRIVATE_KEY`, `DEPLOY_KEY` or the keeper
 * keystore. It refuses any sender that is not the cold owner
 * `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, requires chain id 1, checks the
 * contract address and checksum, and prints the full plan before sending.
 *
 * 1 bps is the lowest non-zero value: `setMinProfitBps(0)` is accepted by the
 * setter but removes the on-chain positive-profit check. Nothing here deploys.
 */
import {
  createPublicClient,
  createWalletClient,
  decodeFunctionData,
  formatEther,
  getAddress,
  http,
  isAddress,
} from 'viem';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { oracleAbi } from '../src/abi.js';
import {
  gasRefusal,
  keyRefusals,
  ownerCallDryRun,
  ownerGasCeilingUsd,
  ownerSpendRefusal,
  recordScriptRefusal,
} from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { loadConfig, privateKeyFromEnv } from '../src/config.js';
import { readHiddenLine } from '../src/hidden-input.js';
import {
  COLD_OWNER,
  floorChangeRefusals,
  floorReadbackRefusal,
  MIN_PROFIT_BPS_ABI,
  MIN_PROFIT_BPS_CHAIN_ID,
  MIN_PROFIT_BPS_CONTRACT,
  setMinProfitBpsCall,
  TARGET_MIN_PROFIT_BPS,
} from '../src/min-profit-bps.js';
import { gasCostAtMaxFee, pinnedSendFields, readBalanceLoudly, readPinnedFees } from '../src/send-fees.js';
import { resolveOwnerSigner } from '../src/signer.js';

async function main(): Promise<void> {
  const cfg = loadConfig({ requireOperatorKey: false });
  if (cfg.chainId !== MIN_PROFIT_BPS_CHAIN_ID) {
    throw new Error(
      `refusing to sign: set:min-profit-bps requires CHAIN_ID=${MIN_PROFIT_BPS_CHAIN_ID}; got ${cfg.chainId}. Nothing was signed.`,
    );
  }
  const contract = cfg.flashLiquidator ?? MIN_PROFIT_BPS_CONTRACT;
  const entry = chainEntry(cfg.chainId);
  const dryRun = ownerCallDryRun({ argv: process.argv, env: process.env });

  // 1. Address and checksum first, before any RPC or key read. loadConfig
  // normalises FLASH_LIQUIDATOR, so check the raw env value's checksum too.
  const rawEnvContract = process.env.FLASH_LIQUIDATOR?.trim();
  if (rawEnvContract !== undefined && rawEnvContract !== '' && isAddress(rawEnvContract, { strict: false })) {
    const canonical = getAddress(rawEnvContract.toLowerCase());
    if (rawEnvContract !== canonical) {
      throw new Error(
        `refusing to sign: FLASH_LIQUIDATOR ${rawEnvContract} does not have a valid checksum (${canonical}). Nothing was signed.`,
      );
    }
  }
  const addressProblems = floorChangeRefusals({
    chainId: cfg.chainId,
    rpcChainId: MIN_PROFIT_BPS_CHAIN_ID,
    contract,
  });
  if (addressProblems.length > 0) throw new Error(addressProblems.join(' '));
  if (!isAddress(contract, { strict: false })) {
    throw new Error(`refusing to sign: contract ${contract} is not an address. Nothing was signed.`);
  }
  const checkedContract = getAddress(contract);
  if (checkedContract !== MIN_PROFIT_BPS_CONTRACT) {
    throw new Error(
      `refusing to sign: contract ${checkedContract} is not ${MIN_PROFIT_BPS_CONTRACT}. Nothing was signed.`,
    );
  }

  const rpcUrl = cfg.rpcUrls[0];
  if (rpcUrl === undefined) throw new Error('no RPC endpoint is configured');
  const transport = http(rpcUrl, { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });

  // 2. Chain, code, owner and current floor from the chain.
  const rpcChainId = await client.getChainId();
  const code = await client.getCode({ address: checkedContract });
  if (code === undefined || code === '0x') {
    throw new Error(`refusing to sign: no contract code at ${checkedContract} on ${entry.name}. Nothing was signed.`);
  }
  const onChainOwner = await client.readContract({
    address: checkedContract,
    abi: MIN_PROFIT_BPS_ABI,
    functionName: 'owner',
  });
  const currentBps = await client.readContract({
    address: checkedContract,
    abi: MIN_PROFIT_BPS_ABI,
    functionName: 'minProfitBps',
  });

  const problems = floorChangeRefusals({
    chainId: cfg.chainId,
    rpcChainId,
    contract: checkedContract,
    onChainOwner,
    currentBps,
  });
  if (problems.length > 0) throw new Error(problems.join(' '));

  // 3. The owner key, from the owner sources only.
  let ownerSigner = resolveOwnerSigner();
  let source = ownerSigner?.source === 'OWNER_KEYSTORE' ? 'the keystore' : 'OWNER_KEY';
  if (ownerSigner === undefined) {
    const typed = await readHiddenLine('Owner private key (input hidden, enter to submit): ');
    const privateKey = privateKeyFromEnv(typed, 'OWNER_KEY');
    if (privateKey === undefined) throw new Error('the typed key is empty. Nothing was signed.');
    ownerSigner = { source: 'OWNER_KEY', address: privateKeyToAccount(privateKey).address, privateKey };
    source = 'the hidden prompt';
  }

  const account = privateKeyToAccount(ownerSigner.privateKey);
  const keyProblems = keyRefusals({
    signer: account.address,
    onChainOwner,
    configuredOwner: cfg.ownerAddress,
    source,
    action: 'setMinProfitBps',
  });
  if (keyProblems.length > 0) throw new Error(`${keyProblems.join(' ')} Nothing was signed.`);
  if (account.address.toLowerCase() !== COLD_OWNER.toLowerCase()) {
    throw new Error(
      `refusing to sign: the signer ${account.address} is not the cold owner ${COLD_OWNER}. Nothing was signed.`,
    );
  }

  const call = setMinProfitBpsCall();
  const decoded = decodeFunctionData({ abi: MIN_PROFIT_BPS_ABI, data: call.data });
  console.log(`--- set the contract profit floor to ${TARGET_MIN_PROFIT_BPS} bps ---`);
  console.log('chain        :', `${cfg.chainId} (${entry.name})`);
  console.log('contract     :', checkedContract, `(checksum ok, ${(code.length - 2) / 2} bytes)`);
  console.log('owner        :', onChainOwner);
  console.log('signer       :', account.address, `(from ${source})`);
  console.log('key source   :', `${source} — no operator key is read by this step`);
  console.log('current floor:', `${currentBps} bps`);
  console.log('new floor    :', `${decoded.args[0]} bps`);
  console.log('call         :', `setMinProfitBps(${decoded.args[0]})`);
  console.log('calldata     :', call.data);
  console.log('why 1 bps    :', 'lowest non-zero value; 0 disables the on-chain positive-profit check');

  if (currentBps === BigInt(TARGET_MIN_PROFIT_BPS)) {
    console.log('\nno transaction needed: minProfitBps is already 1 bps.');
    return;
  }

  // 4. Price it before signing anything.
  const gas = await client.estimateGas({ account, to: checkedContract, data: call.data });
  const fees = await readPinnedFees({ context: 'profit floor change', estimate: () => client.estimateFeesPerGas() });
  const { maxFeePerGas, maxPriorityFeePerGas } = pinnedSendFields(fees);
  const cost = gasCostAtMaxFee({ gas, fees });
  const balance = await readBalanceLoudly({
    context: 'profit floor owner signer',
    read: () => client.getBalance({ address: account.address }),
  });
  console.log('gas estimate :', `${gas} gas at ${Number(maxFeePerGas) / 1e9} gwei max (tip ${Number(maxPriorityFeePerGas) / 1e9} gwei)`);
  console.log('cost         :', `${formatEther(cost)} ETH`);
  console.log('owner balance:', `${formatEther(balance)} ETH`);
  console.log(`\nplan         : send one transaction to ${checkedContract} calling setMinProfitBps(${TARGET_MIN_PROFIT_BPS}) from ${account.address}`);

  const ceilingUsd = ownerGasCeilingUsd();
  const ethUsdRaw = await client
    .readContract({ address: entry.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [entry.weth] })
    .catch(() => {
      // strict: an unread ETH price stays undefined and ownerSpendRefusal refuses the send
      return undefined;
    });
  const ethUsd = ethUsdRaw === undefined ? undefined : Number(ethUsdRaw) / 1e8;
  console.log('spend cap    :', `$${ceilingUsd.toFixed(2)} USD (OWNER_GAS_CEILING_USD)`);
  const ceilingRefusal = ownerSpendRefusal({ costEth: Number(cost) / 1e18, ethUsd, ceilingUsd });
  if (ceilingRefusal !== undefined) throw new Error(ceilingRefusal);

  const short = gasRefusal({ balanceWei: balance, costWei: cost, chainName: entry.name });
  if (short !== undefined) throw new Error(`${short} Nothing was signed.`);

  if (dryRun) {
    console.log('\ndry run: nothing signed (DRY_RUN=true or --dry-run forces dry even with --confirm). Re-run with --confirm and DRY_RUN unset to send setMinProfitBps(1).');
    return;
  }

  const wallet = createWalletClient({ account, chain: entry.viemChain, transport });
  const hash = await wallet.sendTransaction({
    to: checkedContract as Address,
    data: call.data,
    gas,
    ...pinnedSendFields(fees),
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`setMinProfitBps reverted (${hash}) in block ${receipt.blockNumber}`);
  }
  console.log(`\nsent ${hash} in block ${receipt.blockNumber}, gas used ${receipt.gasUsed}`);

  // 5. The chain decides: read the floor back and require 1.
  const readBack = await client.readContract({
    address: checkedContract,
    abi: MIN_PROFIT_BPS_ABI,
    functionName: 'minProfitBps',
  });
  console.log('\nreadback     : minProfitBps() =', readBack.toString());
  const verdict = floorReadbackRefusal({ readBps: readBack });
  if (verdict !== undefined) throw new Error(verdict);
}

main().catch((err: unknown) => {
  console.error('set-min-profit-bps failed:', recordScriptRefusal('set-min-profit-bps', err));
  process.exitCode = 1;
});
