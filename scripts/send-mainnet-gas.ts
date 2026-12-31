// PURPOSE: Operator script that runs send mainnet gas for aave-keeper-base.
/**
 * Sends exactly 0.0008 ETH on Ethereum mainnet from the keeper operator wallet
 * to the cold owner wallet, to pay for the mainnet owner setup calls.
 *
 *   CHAIN_ID=1 npm run send:mainnet-gas                        dry run (default)
 *   CHAIN_ID=1 npm run send:mainnet-gas -- --confirm           send 0.0008 ETH
 *
 * The operator key comes from `OPERATER_OF_KEEPER_PRIVATE_KEY` in the process
 * environment or from `$HOME/.config/aave-keeper/secrets.env` (mode 600). The
 * key is never printed and no RPC URL is printed, because an RPC URL may carry
 * a key.
 *
 * Fail-closed: the chain (config and RPC) must be 1, the recipient must be the
 * cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, the value must be the
 * fixed 0.0008 ETH, the total value plus fee at the pinned max fee must stay at
 * or below 0.001 ETH, and the operator balance must cover it. Without
 * `--confirm`, or with `DRY_RUN=true`, the script only reads and prints the
 * nonce, chain, gas price, value, estimated fee and the operator and owner
 * balances before and after, then stops without sending.
 */
import { createPublicClient, createWalletClient, formatEther, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ownerCallDryRun, recordScriptRefusal } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { envFirst, loadConfig, privateKeyFromEnv } from '../src/config.js';
import {
  MAINNET_GAS_AMOUNT_WEI,
  MAINNET_GAS_CHAIN_ID,
  MAINNET_GAS_MAX_TOTAL_WEI,
  MAINNET_GAS_OWNER,
  mainnetGasTransferRefusals,
} from '../src/mainnet-gas.js';
import { gasCostAtMaxFee, pinnedSendFields, readBalanceLoudly, readPinnedFees } from '../src/send-fees.js';

const KEY_NAME = 'OPERATER_OF_KEEPER_PRIVATE_KEY';

async function main(): Promise<void> {
  const cfg = loadConfig();
  if (cfg.chainId !== MAINNET_GAS_CHAIN_ID) {
    throw new Error(
      `refusing to send: send-mainnet-gas requires CHAIN_ID=${MAINNET_GAS_CHAIN_ID}; got ${cfg.chainId}. Nothing was signed.`,
    );
  }
  const dryRun = ownerCallDryRun({ argv: process.argv, env: process.env });

  // The key comes from the environment or the user secrets file that loadConfig
  // already layered in. Only Chenzo's exact spelling is read here.
  const rawKey = envFirst(process.env, [KEY_NAME]);
  const privateKey = privateKeyFromEnv(rawKey, KEY_NAME);
  if (privateKey === undefined) {
    throw new Error(
      `refusing to send: ${KEY_NAME} is set neither in the environment nor in $HOME/.config/aave-keeper/secrets.env. Nothing was signed.`,
    );
  }
  const account = privateKeyToAccount(privateKey);

  const entry = chainEntry(MAINNET_GAS_CHAIN_ID);
  const rpcUrl = cfg.rpcUrls[0];
  if (rpcUrl === undefined) throw new Error('refusing to send: no RPC endpoint is configured. Nothing was signed.');
  const transport = http(rpcUrl, { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });

  // Read the chain and pin the fee before any guard is judged.
  const rpcChainId = await client.getChainId();
  const nonce = await client.getTransactionCount({ address: account.address, blockTag: 'pending' });
  const fees = await readPinnedFees({
    context: 'mainnet gas transfer',
    estimate: () => client.estimateFeesPerGas(),
  });
  const { maxFeePerGas, maxPriorityFeePerGas } = pinnedSendFields(fees);
  const gas = await client.estimateGas({ account, to: MAINNET_GAS_OWNER, value: MAINNET_GAS_AMOUNT_WEI });
  const operatorBefore = await readBalanceLoudly({
    context: 'operator wallet before the mainnet gas transfer',
    read: () => client.getBalance({ address: account.address }),
  });
  const ownerBefore = await readBalanceLoudly({
    context: 'owner wallet before the mainnet gas transfer',
    read: () => client.getBalance({ address: MAINNET_GAS_OWNER }),
  });

  const refusals = mainnetGasTransferRefusals({
    chainId: cfg.chainId,
    rpcChainId,
    recipient: MAINNET_GAS_OWNER,
    valueWei: MAINNET_GAS_AMOUNT_WEI,
    gas,
    maxFeePerGas,
    balanceWei: operatorBefore,
  });
  if (refusals.length > 0) throw new Error(refusals.join(' '));

  const feeWei = gasCostAtMaxFee({ gas, fees });
  const totalWei = MAINNET_GAS_AMOUNT_WEI + feeWei;
  console.log('--- send mainnet gas: operator -> owner ---');
  console.log('chain        :', `${cfg.chainId} (${entry.name})`);
  console.log('rpc chain    :', rpcChainId);
  console.log('nonce        :', nonce);
  console.log('from         :', account.address);
  console.log('to           :', MAINNET_GAS_OWNER);
  console.log('value        :', `${formatEther(MAINNET_GAS_AMOUNT_WEI)} ETH`);
  console.log('gas price    :', `max ${Number(maxFeePerGas) / 1e9} gwei, tip ${Number(maxPriorityFeePerGas) / 1e9} gwei`);
  console.log('gas estimate :', `${gas} gas`);
  console.log('estimated fee:', `${formatEther(feeWei)} ETH`);
  console.log('total cost   :', `${formatEther(totalWei)} ETH (cap ${formatEther(MAINNET_GAS_MAX_TOTAL_WEI)} ETH)`);
  console.log('operator before:', `${formatEther(operatorBefore)} ETH`);
  console.log('owner before   :', `${formatEther(ownerBefore)} ETH`);
  console.log('plan         :', `send ${formatEther(MAINNET_GAS_AMOUNT_WEI)} ETH from ${account.address} to ${MAINNET_GAS_OWNER} on chain 1`);

  if (dryRun) {
    const operatorAfter = await readBalanceLoudly({
      context: 'operator wallet after the dry run',
      read: () => client.getBalance({ address: account.address }),
    });
    const ownerAfter = await readBalanceLoudly({
      context: 'owner wallet after the dry run',
      read: () => client.getBalance({ address: MAINNET_GAS_OWNER }),
    });
    console.log('operator after :', `${formatEther(operatorAfter)} ETH`);
    console.log('owner after    :', `${formatEther(ownerAfter)} ETH`);
    console.log(
      '\ndry run: nothing signed. Re-run with --confirm and DRY_RUN unset to send 0.0008 ETH.',
    );
    return;
  }

  const wallet = createWalletClient({ account, chain: entry.viemChain, transport });
  const hash = await wallet.sendTransaction({
    to: MAINNET_GAS_OWNER,
    value: MAINNET_GAS_AMOUNT_WEI,
    gas,
    nonce,
    ...pinnedSendFields(fees),
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`the mainnet gas transfer reverted (${hash}) in block ${receipt.blockNumber}`);
  }
  console.log(`\nsent ${hash} in block ${receipt.blockNumber}, gas used ${receipt.gasUsed}`);

  const operatorAfter = await readBalanceLoudly({
    context: 'operator wallet after the mainnet gas transfer',
    read: () => client.getBalance({ address: account.address }),
  });
  const ownerAfter = await readBalanceLoudly({
    context: 'owner wallet after the mainnet gas transfer',
    read: () => client.getBalance({ address: MAINNET_GAS_OWNER }),
  });
  console.log('operator after :', `${formatEther(operatorAfter)} ETH`);
  console.log('owner after    :', `${formatEther(ownerAfter)} ETH`);
}

main().catch((err: unknown) => {
  console.error('send-mainnet-gas failed:', recordScriptRefusal('send-mainnet-gas', err));
  process.exitCode = 1;
});
