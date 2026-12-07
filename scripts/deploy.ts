/**
 * Deploys contracts/FlashLiquidator.sol to Base mainnet.
 *
 *   npm run deploy:contract              preflight only, sends nothing
 *   npm run deploy:contract -- --confirm deploy for real
 *
 * Requires PRIVATE_KEY in .env, funded with Base ETH, and that key must be
 * OWNER_ADDRESS: the deployer becomes the immutable owner. Deploying from the
 * keeper key is refused outright, because it would permanently make the hot key
 * the owner and undo the operator split.
 */
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeDeployData, formatEther, http, type Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { flashLiquidatorAbi } from '../src/abi.js';
import { loadConfig } from '../src/config.js';
import { loadPolicy } from '../src/policy.js';
import { resolveSigner } from '../src/signer.js';
import { assessFunding, deployRequirement } from '../src/funding.js';

/** Balancer V2 Vault, same address on Base (docs-v2.balancer.fi). */
const BALANCER_VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as const;

const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
const CONFIRM = process.argv.includes('--confirm');

async function main(): Promise<void> {
  const cfg = loadConfig();
  const policy = loadPolicy();
  // The on-chain slippage band is the policy's own cap, so the two cannot drift:
  // the contract enforces at most what policy.json already allows the keeper.
  const maxSlippageBps = BigInt(policy.maxSlippageBps);

  const signerKey = resolveSigner('deploy');
  if (signerKey === undefined) {
    throw new Error(
      'no deploy key: set DEPLOY_KEY to the cold owner key, or DEPLOY_KEYSTORE_FILE + DEPLOY_KEYSTORE_PASSWORD ' +
        'to the owner keystore (PRIVATE_KEY is only used when the owner and keeper are the same key). ' +
        'The deploy key is read by this script alone, so the keeper key is never overwritten. No key is ever printed.',
    );
  }

  const account = privateKeyToAccount(signerKey.privateKey);

  // The deployer becomes the immutable owner. Deploying from the keeper key
  // would permanently make the hot key the owner, which is the exact failure
  // the operator role exists to prevent — so it is refused before any RPC call.
  if (cfg.ownerAddress !== undefined && account.address.toLowerCase() !== cfg.ownerAddress.toLowerCase()) {
    throw new Error(
      `refusing to deploy: the signer ${account.address} is not the configured owner ${cfg.ownerAddress}. ` +
        'The deployer becomes the immutable owner, so this must be signed with the cold owner key. ' +
        'Run the keeper with the operator key instead.',
    );
  }

  const transport = http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: base, transport });
  const wallet = createWalletClient({ account, chain: base, transport });

  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to deploy: RPC is chain ${chainId}, expected 8453`);

  const abi = JSON.parse(readFileSync(`${ARTIFACT}.abi`, 'utf8')) as Abi;
  const bytecode = `0x${readFileSync(`${ARTIFACT}.bin`, 'utf8').trim()}` as Hex;

  const args = [BALANCER_VAULT, cfg.poolAddress, cfg.swapRouter, cfg.oracle, maxSlippageBps] as const;
  const data = encodeDeployData({ abi, bytecode, args });

  const [gas, gasPrice, balance] = await Promise.all([
    client.estimateGas({ account, data }),
    client.getGasPrice(),
    client.getBalance({ address: account.address }),
  ]);
  const cost = gas * gasPrice;

  console.log('--- FlashLiquidator deploy preflight ---');
  console.log('deployer        :', account.address);
  console.log(
    'key source      :',
    signerKey.source === 'DEPLOY_KEYSTORE'
      ? 'DEPLOY_KEYSTORE_FILE (cold owner keystore)'
      : signerKey.source === 'DEPLOY_KEY'
        ? 'DEPLOY_KEY (cold owner)'
        : signerKey.source === 'KEYSTORE'
          ? 'KEYSTORE_FILE (keeper keystore — only valid if it is the owner)'
          : 'PRIVATE_KEY (keeper key — only valid if it is the owner)',
  );
  console.log('balance         :', `${formatEther(balance)} ETH`);
  console.log('constructor     :', {
    vault: BALANCER_VAULT,
    pool: cfg.poolAddress,
    router: cfg.swapRouter,
    oracle: cfg.oracle,
    maxSlippageBps: maxSlippageBps.toString(),
  });
  console.log('gas estimate    :', gas.toString());
  console.log('gas price       :', `${Number(gasPrice) / 1e9} gwei`);
  console.log('estimated cost  :', `${formatEther(cost)} ETH`);
  console.log('bytecode bytes  :', (bytecode.length - 2) / 2);

  // When the deployer is also the keeper, the deploy must leave the keeper floor
  // behind. A separated cold owner never sends liquidations, so it only needs the
  // buffered deploy cost — the keeper holds its own budget.
  const separated = cfg.operatorAddress !== undefined && cfg.operatorAddress.toLowerCase() !== account.address.toLowerCase();
  const required = deployRequirement(cost, cfg.minSignerEthWei, separated);
  const funding = assessFunding({ balanceWei: balance, requiredWei: required });
  console.log(
    'required        :',
    `${formatEther(required)} ETH (${separated ? '2x cost: separated owner, keeper floor does not apply' : '2x cost or MIN_SIGNER_ETH, whichever is larger'})`,
  );

  if (!funding.ok) {
    throw new Error(
      `insufficient balance: ${formatEther(balance)} ETH available, ${formatEther(funding.requiredWei)} ETH needed ` +
        `(short by ${formatEther(funding.shortfallWei)} ETH). Fund ${account.address} on Base before deploying.`,
    );
  }

  if (!CONFIRM) {
    console.log('\npreflight only — nothing was sent. Re-run with `-- --confirm` to deploy.');
    return;
  }

  const hash = await wallet.deployContract({ abi, bytecode, args, gas });
  console.log('\ndeploy tx sent:', hash);

  const receipt = await client.waitForTransactionReceipt({ hash });
  // `contractAddress` is absent on a failed receipt, so narrow it once here:
  // every read below is against this address.
  const address = receipt.contractAddress;
  if (receipt.status !== 'success' || address === null || address === undefined) {
    throw new Error(`deployment failed (status ${receipt.status}, hash ${hash})`);
  }
  const code = await client.getCode({ address });
  if (code === undefined || code === '0x') throw new Error(`no code at ${address} after deployment`);

  const owner = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'owner' });
  if (owner.toLowerCase() !== account.address.toLowerCase()) {
    throw new Error(`owner is ${owner}, expected ${account.address} — do not use this deployment`);
  }

  // The constructor wiring decides which protocol the contract can touch at all,
  // so it is read back rather than trusted from the arguments we just sent.
  const [vaultOnChain, poolOnChain, routerOnChain, oracleOnChain, slippageOnChain] = await Promise.all([
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'vault' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'pool' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'router' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'oracle' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'maxSlippageBps' }),
  ]);
  const expected = [BALANCER_VAULT, cfg.poolAddress, cfg.swapRouter, cfg.oracle];
  const actual = [vaultOnChain, poolOnChain, routerOnChain, oracleOnChain];
  actual.forEach((got, index) => {
    const want = expected[index];
    if (want === undefined || got.toLowerCase() !== want.toLowerCase()) {
      throw new Error(`wiring mismatch at index ${index}: ${got}, expected ${want} — do not use this deployment`);
    }
  });
  // The price floor is the only thing standing between a stolen operator key and
  // the liquidation bonus, so the band is read back, not assumed.
  if (slippageOnChain !== maxSlippageBps) {
    throw new Error(
      `maxSlippageBps is ${slippageOnChain.toString()} on chain, expected ${maxSlippageBps.toString()} — do not use this deployment`,
    );
  }

  // --- Roles and circuit breaker ----------------------------------------------
  // The deployer becomes the immutable owner. Separation of duties means the hot
  // keeper signs as the operator: it can liquidate, it can never move a cent,
  // and the owner can revoke it or pause everything in one transaction.
  const paused = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'paused' });
  if (paused) throw new Error('deployed contract is paused — do not use this deployment');

  let operator = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'operator' });
  if (cfg.operatorAddress !== undefined && cfg.operatorAddress.toLowerCase() !== operator.toLowerCase()) {
    const tx = await wallet.writeContract({
      address,
      abi: flashLiquidatorAbi,
      functionName: 'setOperator',
      args: [cfg.operatorAddress],
    });
    const roleReceipt = await client.waitForTransactionReceipt({ hash: tx });
    if (roleReceipt.status !== 'success') throw new Error(`setOperator failed (${tx})`);
    operator = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'operator' });
    if (operator.toLowerCase() !== cfg.operatorAddress.toLowerCase()) {
      throw new Error(`operator is ${operator}, expected ${cfg.operatorAddress} — do not use this deployment`);
    }
    console.log('operator set    :', operator, `tx ${tx}`);
  }

  const rolesSeparated = owner.toLowerCase() !== operator.toLowerCase();
  console.log('deployed        :', address);
  console.log('owner verified  :', owner);
  console.log(
    'operator        :',
    operator,
    rolesSeparated ? '(separated from owner)' : '(no key separation — see OPERATOR_ADDRESS)',
  );
  console.log('paused          :', paused);
  console.log('wiring verified :', {
    vault: vaultOnChain,
    pool: poolOnChain,
    router: routerOnChain,
    oracle: oracleOnChain,
    maxSlippageBps: slippageOnChain.toString(),
  });
  console.log('block           :', receipt.blockNumber.toString());
  console.log(`\nadd this to .env:\nFLASH_LIQUIDATOR=${address}`);
  if (signerKey.source === 'DEPLOY_KEY' || signerKey.source === 'DEPLOY_KEYSTORE') {
    console.log(
      '\nnow remove the cold owner key: delete DEPLOY_KEY / DEPLOY_KEYSTORE_* from Settings -> Secrets and ' +
        'take the keystore file off this host. The owner key must not stay in the environment the keeper runs in. ' +
        'PRIVATE_KEY or KEYSTORE_FILE (the operator) is untouched and keeps signing liquidations.'
    );
  }
  if (rolesSeparated) {
    console.log(`the keeper must sign with the operator key: ${operator}`);
  } else {
    console.log(
      'for bank-grade key separation: deploy from a cold owner key and set OPERATOR_ADDRESS=<hot keeper address>, ' +
        'so a stolen keeper key can liquidate but never redirect a cent.',
    );
  }
}

main().catch((err: unknown) => {
  console.error('deploy failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
