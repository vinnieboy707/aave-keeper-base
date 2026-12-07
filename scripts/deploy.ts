/**
 * Deploys contracts/FlashLiquidator.sol to Base mainnet.
 *
 *   npm run deploy:contract              preflight only, sends nothing
 *   npm run deploy:contract -- --confirm deploy for real
 *
 * Requires a funded cold owner key and both role addresses. Three refusals make
 * the permanent parts of a deployment impossible to skip:
 *
 *   - the signer must be OWNER_ADDRESS, because the deployer becomes the
 *     immutable owner;
 *   - the deploy key must not be the keeper's key material, because that makes
 *     the owner and the keeper one key and there is no transfer function to undo
 *     it;
 *   - OPERATOR_ADDRESS must be set and must not be the deployer, because the
 *     constructor seeds the operator with `msg.sender`.
 *
 * Everything is checked before a transaction is built, and re-read from the chain
 * after the deploy.
 */
import { readFileSync } from 'node:fs';
import { redactSecrets } from '../src/logger.js';
import { createPublicClient, createWalletClient, encodeDeployData, formatEther, http, type Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { flashLiquidatorAbi } from '../src/abi.js';
import { loadConfig } from '../src/config.js';
import { resolveSigner } from '../src/signer.js';
import { assessFunding, deployRequirement } from '../src/funding.js';

/** Balancer V2 Vault, same address on Base (docs-v2.balancer.fi). */
const BALANCER_VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as const;

/**
 * Profit floor the owner is paid under, in basis points of the seized
 * collateral's oracle value. 500 bps sits below the measured 7.5% median Aave
 * bonus and above the 30 bps swap-cost assumption, so a fair route clears it and
 * a route that skims the bonus into the operator's own liquidity does not. The
 * owner can change it later with `setMinProfitBps`.
 */
const MIN_PROFIT_BPS = 500n;

const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
const CONFIRM = process.argv.includes('--confirm');

async function main(): Promise<void> {
  const cfg = loadConfig();

  const signerKey = resolveSigner('deploy');
  if (signerKey === undefined) {
    throw new Error(
      'no deploy key: set DEPLOY_KEY to the cold owner key, or DEPLOY_KEYSTORE_FILE + DEPLOY_KEYSTORE_PASSWORD ' +
        'to the owner keystore (PRIVATE_KEY is only used when the owner and keeper are the same key). ' +
        'The deploy key is read by this script alone, so the keeper key is never overwritten. No key is ever printed.',
    );
  }

  // The owner key must not be the keeper's key material. `PRIVATE_KEY` and
  // `KEYSTORE_FILE` are the keeper's sources, so a deploy that resolved to one of
  // them is signing with the key that runs liquidations — the same key that is
  // about to become the immutable owner. There is no transfer function, so this is
  // the last moment it can be refused.
  if (signerKey.source === 'PRIVATE_KEY' || signerKey.source === 'KEYSTORE') {
    throw new Error(
      `refusing to deploy: the deploy key came from the keeper key material (${signerKey.source}). ` +
        'That key would become the immutable owner and the operator, so a stolen keeper key would own ' +
        'every future profit and could never be revoked. Deploy with DEPLOY_KEY or ' +
        'DEPLOY_KEYSTORE_FILE (the cold owner key) and leave the keeper key where it is. No transaction ' +
        'was built and nothing was signed.',
    );
  }

  // Without an explicit owner the guard below would be skipped entirely, and the
  // deployer would silently become the owner.
  if (cfg.ownerAddress === undefined) {
    throw new Error(
      'refusing to deploy: OWNER_ADDRESS is unset, so the signer cannot be checked against the address ' +
        'that will permanently own this contract. Set OWNER_ADDRESS to the cold owner address. No ' +
        'transaction was built and nothing was signed.',
    );
  }

  // Without an operator the constructor leaves `msg.sender` as the operator, which
  // is the same key — the split the operator role exists to create would not exist.
  if (cfg.operatorAddress === undefined) {
    throw new Error(
      'refusing to deploy: OPERATOR_ADDRESS is unset, and the constructor seeds the operator with the ' +
        'deployer. Set OPERATOR_ADDRESS to the hot keeper address (a different key) so the keeper key ' +
        'can liquidate but never own. No transaction was built and nothing was signed.',
    );
  }

  const account = privateKeyToAccount(signerKey.privateKey);

  // The deployer becomes the immutable owner. Deploying from the keeper key
  // would permanently make the hot key the owner, which is the exact failure
  // the operator role exists to prevent — so it is refused before any RPC call.
  if (account.address.toLowerCase() !== cfg.ownerAddress.toLowerCase()) {
    throw new Error(
      `refusing to deploy: the signer ${account.address} is not the configured owner ${cfg.ownerAddress}. ` +
        'The deployer becomes the immutable owner, so this must be signed with the cold owner key. ' +
        'Run the keeper with the operator key instead.',
    );
  }

  // One key cannot be both roles: the constructor would set it as owner *and*
  // operator, and nothing in the contract can separate them afterwards.
  if (cfg.operatorAddress.toLowerCase() === account.address.toLowerCase()) {
    throw new Error(
      `refusing to deploy: OPERATOR_ADDRESS ${cfg.operatorAddress} is the deployer. The constructor ` +
        'seeds the operator with the deployer, so this would deploy with one key holding both roles — ' +
        'exactly the arrangement the operator split exists to prevent, and one no later transaction can ' +
        'undo. Set OPERATOR_ADDRESS to a different key. No transaction was built and nothing was signed.',
    );
  }

  const transport = http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: base, transport });
  const wallet = createWalletClient({ account, chain: base, transport });

  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to deploy: RPC is chain ${chainId}, expected 8453`);

  const abi = JSON.parse(readFileSync(`${ARTIFACT}.abi`, 'utf8')) as Abi;
  const bytecode = `0x${readFileSync(`${ARTIFACT}.bin`, 'utf8').trim()}` as Hex;

  const args = [BALANCER_VAULT, cfg.poolAddress, cfg.swapRouter, cfg.oracle, MIN_PROFIT_BPS] as const;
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
    minProfitBps: MIN_PROFIT_BPS.toString(),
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
  const [vaultOnChain, poolOnChain, routerOnChain, oracleOnChain, floorOnChain] = await Promise.all([
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'vault' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'pool' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'router' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'oracle' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'minProfitBps' }),
  ]);
  const expected = [BALANCER_VAULT, cfg.poolAddress, cfg.swapRouter, cfg.oracle];
  const actual = [vaultOnChain, poolOnChain, routerOnChain, oracleOnChain];
  actual.forEach((got, index) => {
    const want = expected[index];
    if (want === undefined || got.toLowerCase() !== want.toLowerCase()) {
      throw new Error(`wiring mismatch at index ${index}: ${got}, expected ${want} — do not use this deployment`);
    }
  });
  if (floorOnChain !== MIN_PROFIT_BPS) {
    throw new Error(`profit floor is ${floorOnChain}, expected ${MIN_PROFIT_BPS} — do not use this deployment`);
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

  // Read back, not assumed: this is the one property the contract cannot change
  // later. A deployment where the two roles are one key is refused outright.
  const rolesSeparated = owner.toLowerCase() !== operator.toLowerCase();
  if (!rolesSeparated) {
    throw new Error(
      `owner and operator are the same address (${owner}) after deployment — do not use this deployment. ` +
        'The contract has no owner transfer and the operator can only be changed by the owner, so this ' +
        'must be fixed by deploying again from a cold key with a different OPERATOR_ADDRESS.',
    );
  }
  if (operator.toLowerCase() !== cfg.operatorAddress.toLowerCase()) {
    throw new Error(
      `operator is ${operator}, expected ${cfg.operatorAddress} — do not use this deployment.`,
    );
  }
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
    minProfitBps: floorOnChain.toString(),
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
  console.log(`the keeper must sign with the operator key: ${operator}`);
  console.log(
    `\nverify the split on chain, from any shell, before you fund anything:\n` +
      `cast call ${address} 'owner()(address)' --rpc-url $RPC_URL\n` +
      `cast call ${address} 'operator()(address)' --rpc-url $RPC_URL`,
  );
}

main().catch((err: unknown) => {
  console.error('deploy failed:', redactSecrets(err instanceof Error ? err.message : String(err)));
  process.exitCode = 1;
});
