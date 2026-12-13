/**
 * Deploys contracts/FlashLiquidator.sol to the chain named by CHAIN_ID.
 *
 *   CHAIN_ID=8453 npm run deploy:contract              preflight only
 *   CHAIN_ID=1    npm run deploy:contract -- --confirm deploy for real
 *
 * Two addresses, two keys, one job each:
 *   - DEPLOYER_ADDRESS signs and pays gas. It is the funded wallet.
 *   - OWNER_ADDRESS receives every profit and alone may pause or rotate the
 *     operator. It is the cold owner, passed to the constructor, and it never
 *     signs the deploy and never needs a balance on this host.
 *
 * The contract's owner is a constructor argument, so the deploying key owns
 * nothing. Before that, `owner = msg.sender` forced the cold owner to hold gas
 * and sign from a networked machine — or the deploy was refused.
 *
 * Five guards stand between a request and a signature, and each has a test:
 *   1. the RPC must answer as CHAIN_ID (chainIdRefusal)
 *   2. the signer must be DEPLOYER_ADDRESS (deployerRefusal), checked before
 *      any estimate so the refusal names the key, not a gas revert
 *   3. no constructor address may be zero (zeroAddressRefusal)
 *   4. vault, pool and router must be the chain entry's own, and the fourth
 *      argument must be OWNER_ADDRESS (constructorRefusal)
 *   5. the signing wallet must hold the chain's gas floor; the owner's balance
 *      is printed and never judged (gasFloorRefusal)
 * Before this existed, a mainnet deploy would have named Base addresses on chain
 * 1: a legal transaction, an immutable useless contract, and gas spent.
 */
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeDeployData, formatEther, http, type Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { flashLiquidatorAbi } from '../src/abi.js';
import { chainEntry, chainIdRefusal, deployerRefusal, deployRefusals } from '../src/chains.js';
import { loadConfig } from '../src/config.js';
import { resolveSigner } from '../src/signer.js';
import { deployRequirement } from '../src/funding.js';

const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
const CONFIRM = process.argv.includes('--confirm');

async function main(): Promise<void> {
  // Deploy mode: the keeper-only addresses (data provider, oracle, Uniswap
  // factory) are not required and are never read here.
  const cfg = loadConfig({ purpose: 'deploy' });
  const entry = chainEntry(cfg.chainId);

  const signerKey = resolveSigner('deploy');
  if (signerKey === undefined) {
    throw new Error(
      'no deploy key: set DEPLOY_KEYSTORE_FILE + DEPLOY_KEYSTORE_PASSWORD_FILE (preferred) or DEPLOY_KEY to the ' +
        'funded deployer key. It signs this one transaction and owns nothing; the cold owner is OWNER_ADDRESS. ' +
        'The deploy key is read by this script alone, so the keeper key is never overwritten. No key is ever printed.',
    );
  }

  const account = privateKeyToAccount(signerKey.privateKey);

  if (cfg.deployerAddress === undefined) {
    throw new Error(
      'DEPLOYER_ADDRESS is not set: the deploy signs with the funded deployer key, and this gate refuses to guess ' +
        'which address that is. Set it to the address the deploy key controls.',
    );
  }
  if (cfg.ownerAddress === undefined) {
    throw new Error(
      'OWNER_ADDRESS is not set: the owner is a constructor argument, so a deploy without it would leave the ' +
        'contract unownable or owned by the deployer. Set it to the cold owner address.',
    );
  }

  const transport = http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });
  const wallet = createWalletClient({ account, chain: entry.viemChain, transport });

  const rpcChainId = await client.getChainId();
  // Guard 1, before any balance or gas read: an estimate measured against the
  // wrong chain describes a transaction that is not this one.
  const chainRefusal = chainIdRefusal(rpcChainId, cfg.chainId);
  if (chainRefusal !== undefined) throw new Error(chainRefusal);

  // Guard 2 runs here, before any estimate: a deploy signed by the wrong key
  // must be refused for that reason. Left to the aggregate below, an empty key
  // failed first as "gas required exceeds allowance", which names the symptom
  // and not the mistake.
  const signerRefusal = deployerRefusal(account.address, cfg.deployerAddress);
  if (signerRefusal !== undefined) throw new Error(signerRefusal);

  const abi = JSON.parse(readFileSync(`${ARTIFACT}.abi`, 'utf8')) as Abi;
  const bytecode = `0x${readFileSync(`${ARTIFACT}.bin`, 'utf8').trim()}` as Hex;

  // The arguments are read from config, not from the chain entry, so guards 3
  // and 4 can catch an override that does not belong to this chain. The fourth
  // is the cold owner, which is why the deployer owns nothing.
  const args = [cfg.balancerVault, cfg.poolAddress, cfg.swapRouter, cfg.ownerAddress] as const;
  const data = encodeDeployData({ abi, bytecode, args });

  // Guard 5 judges the signing wallet. The owner's balance is read only so the
  // preflight can show both, and so nobody mistakes a funded owner for a funded
  // deploy.
  const [gas, gasPrice, signerBalance, ownerBalance] = await Promise.all([
    client.estimateGas({ account, data }),
    client.getGasPrice(),
    client.getBalance({ address: account.address }),
    client.getBalance({ address: cfg.ownerAddress }),
  ]);
  const cost = gas * gasPrice;

  console.log('--- FlashLiquidator deploy preflight ---');
  console.log('chain           :', `${entry.name} (chain id ${cfg.chainId})`);
  console.log('rpc chain id    :', `${rpcChainId} (${cfg.rpcUrls[0]})`);
  console.log('signer          :', account.address, `(${signerKey.source})`);
  console.log('deployer        :', cfg.deployerAddress);
  console.log('owner           :', cfg.ownerAddress, '(constructor argument, never signs here)');
  console.log('operator        :', cfg.operatorAddress ?? '(OWNER_ADDRESS until the owner sets one)');
  console.log('signer balance  :', `${formatEther(signerBalance)} ETH`);
  console.log('owner balance   :', `${formatEther(ownerBalance)} ETH (pays no gas)`);
  console.log('constructor     :', {
    vault: cfg.balancerVault,
    pool: cfg.poolAddress,
    router: cfg.swapRouter,
    owner: cfg.ownerAddress,
  });
  console.log('gas estimate    :', gas.toString());
  console.log('gas price       :', `${Number(gasPrice) / 1e9} gwei`);
  console.log('estimated cost  :', `${formatEther(cost)} ETH`);
  console.log('bytecode bytes  :', (bytecode.length - 2) / 2);

  // A dedicated deployer never signs liquidations, so it needs only the buffered
  // deploy cost; the keeper floor is the keeper's problem, not this wallet's.
  const separated = cfg.operatorAddress === undefined || cfg.operatorAddress.toLowerCase() !== account.address.toLowerCase();
  const required = deployRequirement(cost, cfg.minSignerEthWei, separated);
  console.log(
    'required        :',
    `${formatEther(required)} ETH (${separated ? '2x cost: the deployer is not the keeper' : '2x cost or MIN_SIGNER_ETH, whichever is larger'})`,
  );
  console.log('chain gas floor :', `${formatEther(entry.minDeployerEthWei)} ETH on ${entry.name}`);

  // The whole gate in one place: every refusal is reported together, so one run
  // shows all five problems instead of revealing them one at a time.
  const refusals = deployRefusals({
    requestedChainId: cfg.chainId,
    rpcChainId,
    entry,
    constructorArgs: args,
    ownerAddress: cfg.ownerAddress,
    deployerAddress: cfg.deployerAddress,
    signer: account.address,
    signerBalanceWei: signerBalance,
    ownerBalanceWei: ownerBalance,
    requiredWei: required,
  });
  if (refusals.length > 0) throw new Error(refusals.join('\n'));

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

  // The owner is read back, not assumed: the constructor argument is the only
  // thing that decides who can pause, rotate and receive.
  const owner = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'owner' });
  if (owner.toLowerCase() !== cfg.ownerAddress.toLowerCase()) {
    throw new Error(`owner is ${owner}, expected ${cfg.ownerAddress} — do not use this deployment`);
  }

  // The constructor wiring decides which protocol the contract can touch at all,
  // so it is read back rather than trusted from the arguments we just sent.
  const [vaultOnChain, poolOnChain, routerOnChain] = await Promise.all([
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'vault' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'pool' }),
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'router' }),
  ]);
  const expected = [cfg.balancerVault, cfg.poolAddress, cfg.swapRouter];
  const actual = [vaultOnChain, poolOnChain, routerOnChain];
  actual.forEach((got, index) => {
    const want = expected[index];
    if (want === undefined || got.toLowerCase() !== want.toLowerCase()) {
      throw new Error(`wiring mismatch at index ${index}: ${got}, expected ${want} — do not use this deployment`);
    }
  });

  const paused = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'paused' });
  if (paused) throw new Error('deployed contract is paused — do not use this deployment');

  // This script cannot set the operator: setOperator is owner-only and the
  // deployer is deliberately not the owner. The owner signs that one call on
  // the owner's device. One deploy transaction, one owner transaction.
  const operator = await client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'operator' });

  console.log('\ndeployed        :', address);
  console.log('owner verified  :', owner);
  console.log('operator        :', operator, '(the owner, until the owner sets the keeper)');
  console.log('paused          :', paused);
  console.log('wiring verified :', { vault: vaultOnChain, pool: poolOnChain, router: routerOnChain });
  console.log('block           :', receipt.blockNumber.toString());
  console.log(`\nadd this to .env:\nFLASH_LIQUIDATOR=${address}`);
  if (cfg.operatorAddress !== undefined && cfg.operatorAddress.toLowerCase() !== operator.toLowerCase()) {
    console.log(
      `\nthe owner must authorise the keeper, on the owner's device:\n` +
        `cast send ${address} "setOperator(address)" ${cfg.operatorAddress} --rpc-url <rpc> --keystore <owner-keystore>`,
    );
  }
  console.log(
    '\nnow remove the deploy key from this host: delete DEPLOY_KEY / DEPLOY_KEYSTORE_* from Settings -> Secrets ' +
      'and take the keystore file off the machine. It signed one transaction and is not needed again. ' +
      'The owner key never came near this host, and PRIVATE_KEY / KEYSTORE_FILE (the operator) is untouched.',
  );
}

main().catch((err: unknown) => {
  console.error('deploy failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
