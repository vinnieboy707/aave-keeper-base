/**
 * Deploys contracts/FlashLiquidator.sol to Base mainnet.
 *
 *   npm run deploy:contract              preflight only, sends nothing
 *   npm run deploy:contract -- --confirm deploy for real
 *
 * Both roles are constructor arguments, so the deployment can be signed on the
 * keeper host by the hot key while a cold wallet on a phone owns the contract.
 * What the script refuses is the arrangement that would defeat that:
 *
 *   - OWNER_ADDRESS or OPERATOR_ADDRESS unset, because the owner is a
 *     constructor argument and a deploy with nobody named is a deploy nobody
 *     checked;
 *   - the two roles naming the same address, which the contract also refuses;
 *   - keeper key material being made the owner, which would put the hot key in
 *     charge of every future profit with no transfer function to undo it.
 *
 * After the deploy, `owner()` and `operator()` are read back and compared with the
 * two addresses exactly; a mismatch throws instead of reporting a deployment.
 */
import { readFileSync } from 'node:fs';
import { redactSecrets } from '../src/logger.js';
import { createPublicClient, createWalletClient, encodeDeployData, formatEther, http, type Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { flashLiquidatorAbi } from '../src/abi.js';
import { DEFAULT_PROFIT_FLOOR_BPS, loadConfig } from '../src/config.js';
import { postDeployRoleFailures, preDeployRoleFailures } from '../src/deploy-roles.js';
import { resolveSigner } from '../src/signer.js';
import { assessFunding, deployRequirement } from '../src/funding.js';

/** Balancer V2 Vault, same address on Base (docs-v2.balancer.fi). */
const BALANCER_VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as const;

/**
 * The floor the owner is paid under — the one number from `src/config.ts`.
 *
 * This script deploys the shape in `contracts/FlashLiquidator.sol`: the floor is
 * a share of the *debt repaid*, so 10 bps is 0.1% of the repayment and the 5%
 * Aave bonus clears it with room for the route fee. v4
 * (`0xb157626af1AFC4438222895540Fad665D97C807d`, floor 10) is the live contract
 * and the only address this script names; `LIVE_FLASH_LIQUIDATOR` in
 * `src/config.ts` is the pin. v1 read the same number as a share of the seized
 * collateral's value, where a 5% bonus (476 bps of that value) could not clear
 * 300 — that unit is gone, and the number here is `DEFAULT_PROFIT_FLOOR_BPS`,
 * not a second constant.
 */
const MIN_PROFIT_BPS = BigInt(DEFAULT_PROFIT_FLOOR_BPS);

const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
const CONFIRM = process.argv.includes('--confirm');

async function main(): Promise<void> {
  const cfg = loadConfig();

  const signerKey = resolveSigner('deploy');
  if (signerKey === undefined) {
    throw new Error(
      'no deploy key: set DEPLOY_KEY (or DEPLOY_KEYSTORE_FILE + DEPLOY_KEYSTORE_PASSWORD) to a funded key. ' +
        'On the keeper host that key is the hot keeper key and it becomes the operator; in CI it can be the cold ' +
        'owner key. Either way OWNER_ADDRESS is a separate constructor argument and must be the cold wallet. ' +
        'No key is ever printed.',
    );
  }

  const account = privateKeyToAccount(signerKey.privateKey);

  // The two roles are constructor arguments, so the deploy key no longer has to be
  // the owner — which is what makes deploying on the keeper host with the hot key
  // possible. What must not happen is the reverse: a hot key that becomes the owner.
  const keeperKey = signerKey.source === 'PRIVATE_KEY' || signerKey.source === 'KEYSTORE';
  const refusals = preDeployRoleFailures({
    ownerAddress: cfg.ownerAddress,
    operatorAddress: cfg.operatorAddress,
    deployer: account.address,
    keeperKey,
  });
  if (refusals.length > 0) {
    throw new Error(`refusing to deploy: ${refusals.join(' ')} No transaction was built and nothing was signed.`);
  }
  if (cfg.ownerAddress === undefined || cfg.operatorAddress === undefined) {
    // Unreachable: `preDeployRoleFailures` refuses both. It narrows the types below
    // without a cast, so no address can reach the constructor unchecked.
    throw new Error('refusing to deploy: OWNER_ADDRESS and OPERATOR_ADDRESS are required');
  }
  const ownerAddress = cfg.ownerAddress;
  const operatorAddress = cfg.operatorAddress;

  const transport = http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: base, transport });
  const wallet = createWalletClient({ account, chain: base, transport });

  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to deploy: RPC is chain ${chainId}, expected 8453`);

  const abi = JSON.parse(readFileSync(`${ARTIFACT}.abi`, 'utf8')) as Abi;
  const bytecode = `0x${readFileSync(`${ARTIFACT}.bin`, 'utf8').trim()}` as Hex;

  const args = [
    ownerAddress,
    operatorAddress,
    BALANCER_VAULT,
    cfg.poolAddress,
    cfg.swapRouter,
    cfg.oracle,
    MIN_PROFIT_BPS,
  ] as const;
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
    owner: ownerAddress,
    operator: operatorAddress,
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
  const separated = operatorAddress.toLowerCase() !== account.address.toLowerCase();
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

  // Both roles are read back and compared exactly. This is the assertion that
  // replaces "the signer is the owner": the deploy key may hold neither role, and
  // the two addresses that come back must be the two that were asked for.
  const owner = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'owner' });
  const operator = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'operator' });
  const roleFailures = postDeployRoleFailures({
    onChainOwner: owner,
    onChainOperator: operator,
    ownerAddress,
    operatorAddress,
  });
  if (roleFailures.length > 0) {
    throw new Error(`deployment is not usable: ${roleFailures.join(' ')} Do not fund it and do not point the keeper at it.`);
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

  const deployerRole =
    owner.toLowerCase() === account.address.toLowerCase()
      ? 'owner (this key is on the keeper host: stop)'
      : operator.toLowerCase() === account.address.toLowerCase()
        ? 'operator (hot keeper key)'
        : 'neither (deploy-only key)';
  console.log('deployed        :', address);
  console.log('owner verified  :', owner);
  console.log('operator        :', operator);
  console.log('deploy key role :', deployerRole);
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
      '\nthis deployment was signed with a cold key configured for deploys only. If that key is on this host, ' +
        'remove it now (DEPLOY_KEY / DEPLOY_KEYSTORE_*) and keep only the operator key here.'
    );
  } else {
    console.log(
      '\nthe deploy key was the keeper key: it holds the operator role and never the owner, so there is nothing ' +
        'to delete. The owner key was never on this host.'
    );
  }
  console.log(`the keeper must sign with the operator key: ${operator}`);
  console.log(
    `\nconfirm all three on chain before you fund anything:\n` +
      `owner()    must be ${ownerAddress}\n` +
      `operator() must be ${operatorAddress}\n` +
      `the deploy key (${account.address}) must not be the owner`,
  );
}

main().catch((err: unknown) => {
  console.error('deploy failed:', redactSecrets(err instanceof Error ? err.message : String(err)));
  process.exitCode = 1;
});
