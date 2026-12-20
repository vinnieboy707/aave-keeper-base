/**
 * Deploys contracts/FlashLiquidator.sol to Base mainnet or Ethereum mainnet.
 *
 *   CHAIN_ID=8453 npm run deploy:contract              preflight only
 *   CHAIN_ID=1    npm run deploy:contract -- --confirm deploy for real
 *
 * Two addresses, two keys, one job each:
 *   - DEPLOYER_ADDRESS signs and pays gas. It is the funded wallet.
 *   - OWNER_ADDRESS receives every profit and alone may pause or rotate the
 *     operator. It is the cold owner, passed to the constructor, and it never
 *     signs the deploy and never needs a balance on this host.
 *   - OPERATOR_ADDRESS is the hot keeper, also a constructor argument.
 *
 * The contract's owner and operator are constructor arguments, so the deploying
 * key owns nothing. Six guards stand between a request and a signature, and
 * each has a test in `tests/chains.test.ts`:
 *
 *   1. the RPC must answer as CHAIN_ID;
 *   2. the signer must be DEPLOYER_ADDRESS, checked before any estimate so the
 *      refusal names the key rather than a gas revert;
 *   3. the signing address must have no code on this chain: a contract address
 *      has no private key and can never sign;
 *   4. no constructor address may be zero;
 *   5. owner, operator, vault, pool, router, oracle and minProfitBps must be the
 *      values this chain and this config name;
 *   6. the SIGNING wallet must hold twice the deploy cost or the chain's floor,
 *      whichever is larger. The owner's balance is printed and never judged.
 *
 * Before this existed, a mainnet deploy would have named Base addresses on chain
 * 1: a legal transaction, an immutable useless contract, and gas spent.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { redactSecrets } from '../src/logger.js';
import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  formatEther,
  http,
  parseAbi,
  type Abi,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  BASE_CHAIN_ID,
  chainEntry,
  chainIdRefusal,
  contractSignerRefusal,
  deployEntryRefusal,
  deployerRefusal,
  deployRefusals,
} from '../src/chains.js';
import { DEFAULT_PROFIT_FLOOR_BPS, loadConfig } from '../src/config.js';
import { postDeployRoleFailures, preDeployRoleFailures } from '../src/deploy-roles.js';
import { gasCostAtMaxFee, pinnedSendFields, readBalanceLoudly, readPinnedFees } from '../src/send-fees.js';
import { resolveSigner } from '../src/signer.js';
import { deployRequirement } from '../src/funding.js';

/** Balancer V2 Vault, the same address on Base and on Ethereum mainnet. */
const BALANCER_VAULT: Address = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';

/**
 * The floor the contract pays the owner under, as a share of the debt repaid.
 * It is 1 bps, the owner's target and the lowest non-zero value. It is
 * `DEFAULT_PROFIT_FLOOR_BPS`, not a second number.
 */
const MIN_PROFIT_BPS = BigInt(DEFAULT_PROFIT_FLOOR_BPS);

const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
const ROUTE_ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_RouteExecutor';
const ROUTE_EXECUTOR = process.argv.includes('--route-executor');
const CONFIRM = process.argv.includes('--confirm');
const ROUTE_MIN_PROFIT_BPS = 1n;

/** RouteExecutor wiring for the chains this repo knows. */
const ROUTE_WIRING: Record<
  number,
  {
    aavePool: Address;
    balancerVault: Address;
    morpho: Address;
    poolManager: Address;
    v3Factory: Address;
    router: Address;
    oracle: Address;
  }
> = {
  8453: {
    aavePool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    balancerVault: BALANCER_VAULT,
    morpho: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
    poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b',
    v3Factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
    router: '0x2626664c2603336E57B271c5C0b26F421741e481',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
  },
  1: {
    aavePool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    balancerVault: BALANCER_VAULT,
    morpho: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
    poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90',
    v3Factory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
  },
};

const routeExecutorAbi = parseAbi([
  'function owner() view returns (address)',
  'function operator() view returns (address)',
  'function paused() view returns (bool)',
  'function minProfitBps() view returns (uint256)',
  'function aavePool() view returns (address)',
  'function balancerVault() view returns (address)',
  'function morpho() view returns (address)',
  'function poolManager() view returns (address)',
  'function v3Factory() view returns (address)',
  'function router() view returns (address)',
  'function oracle() view returns (address)',
  'function allowedTarget(address target) view returns (bool)',
  'function setMaxLoan(address asset, uint256 cap)',
  'function setAllowedPool(address pool, bool allowed)',
  'function setAllowedV4Pool(bytes32 keyHash, bool allowed)',
  'function setV2Fee(address pair, uint16 bps)',
]);

/** CHAIN_ID, defaulting to Base. A non-integer is refused rather than guessed. */
function requestedChainId(): number {
  const raw = process.env.CHAIN_ID?.trim();
  if (raw === undefined || raw === '') return BASE_CHAIN_ID;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`CHAIN_ID is "${raw}", which is not a chain id`);
  }
  return parsed;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const chainId = requestedChainId();
  const entry = chainEntry(chainId);
  const entryRefusal = deployEntryRefusal(entry);
  if (entryRefusal !== undefined) throw new Error(entryRefusal);

  // One deployment process: --confirm runs the five-agent deploy gate first.
  // The gate runs verify, reads real state, checks the completed_stages row and
  // rollback lines, and exits non-zero if any part is missing. No key is read
  // and nothing is signed until it exits 0.
  if (CONFIRM) {
    console.log('deploy gate: running npm run deploy:gate before the deploy key is read');
    const gate = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'deploy:gate'], {
      env: process.env,
      stdio: 'inherit',
    });
    if (gate.error !== undefined) {
      throw new Error(`deploy gate could not start: ${gate.error.message}. Nothing was built and nothing was signed.`);
    }
    if (gate.status !== 0) {
      throw new Error(
        `deploy gate exited ${String(gate.status ?? 'none')}; fix the failed gate before deploying. Nothing was built and nothing was signed.`,
      );
    }
  }

  const signerKey = resolveSigner('deploy');
  if (signerKey === undefined) {
    throw new Error(
      'no deploy key: set DEPLOY_KEY (or DEPLOY_KEYSTORE_FILE + DEPLOY_KEYSTORE_PASSWORD) to the funded ' +
        'deployer key. It signs this one transaction and owns nothing; the cold owner is OWNER_ADDRESS. ' +
        'No key is ever printed.',
    );
  }

  const account = privateKeyToAccount(signerKey.privateKey);

  // The owner and the operator are constructor arguments, so the deploy key need
  // not hold either role — but it must be the address somebody funded and named.
  // A deploy key that is keeper key material and names itself as the owner is
  // still refused: that put the hot key in charge of every future profit.
  const keeperKey = signerKey.source === 'PRIVATE_KEY' || signerKey.source === 'KEYSTORE';
  const roleRefusals = preDeployRoleFailures({
    ownerAddress: cfg.ownerAddress,
    operatorAddress: cfg.operatorAddress,
    deployer: account.address,
    keeperKey,
  });
  if (roleRefusals.length > 0) {
    throw new Error(`refusing to deploy: ${roleRefusals.join(' ')} No transaction was built and nothing was signed.`);
  }
  if (cfg.ownerAddress === undefined || cfg.operatorAddress === undefined) {
    // Unreachable: `preDeployRoleFailures` refuses both. It narrows the types
    // below without a cast, so no address can reach the constructor unchecked.
    throw new Error('refusing to deploy: OWNER_ADDRESS and OPERATOR_ADDRESS are required');
  }
  const ownerAddress = cfg.ownerAddress;
  const operatorAddress = cfg.operatorAddress;

  // RPC endpoints belong to the chain being deployed to. For Base, keep the
  // keeper's own list (and its failover); for any other chain, RPC_URL wins and
  // the chain entry is the fallback, so a Base endpoint cannot be reused by
  // accident and answers as chain 8453 — which guard 1 then refuses.
  const rpcUrls =
    chainId === BASE_CHAIN_ID
      ? cfg.rpcUrls
      : [
          process.env.RPC_URL?.split(',')[0]?.trim() ??
            process.env.BASE_RPC_URL?.split(',')[0]?.trim() ??
            entry.rpcUrl.split(',')[0] ??
            '',
        ].filter((url) => url !== '');
  const firstUrl = rpcUrls[0];
  if (firstUrl === undefined) throw new Error('no RPC endpoint: set RPC_URL for this chain');

  const transport = http(firstUrl, { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });
  const wallet = createWalletClient({ account, chain: entry.viemChain, transport });

  const rpcChainId = await client.getChainId();
  // Guard 1, before any balance or gas read: an estimate measured against the
  // wrong chain describes a transaction that is not this one.
  const chainRefusal = chainIdRefusal(rpcChainId, chainId);
  if (chainRefusal !== undefined) throw new Error(chainRefusal);

  // Guard 2, before any estimate. Left to the aggregate below, a wrong or empty
  // key failed first as "gas required exceeds allowance", which names the
  // symptom and not the mistake.
  const signerRefusal = deployerRefusal(account.address, cfg.deployerAddress);
  if (signerRefusal !== undefined) throw new Error(signerRefusal);

  // Guard 3, also before any estimate: a contract address has code and no
  // private key, so a deploy key that resolves to one can never sign. This is
  // the check that names that mistake instead of letting it reach a revert.
  const signerCode = await client.getCode({ address: account.address });
  const contractRefusal = contractSignerRefusal(account.address, signerCode);
  if (contractRefusal !== undefined) throw new Error(contractRefusal);

  const routeWiring = ROUTE_EXECUTOR ? ROUTE_WIRING[chainId] : undefined;
  if (ROUTE_EXECUTOR && routeWiring === undefined) {
    throw new Error(`no RouteExecutor wiring is recorded for ${entry.name} (chain ${chainId})`);
  }
  for (const [label, address] of routeWiring === undefined
    ? []
    : ([
        ['aavePool', routeWiring.aavePool],
        ['balancerVault', routeWiring.balancerVault],
        ['morpho', routeWiring.morpho],
        ['poolManager', routeWiring.poolManager],
        ['v3Factory', routeWiring.v3Factory],
        ['router', routeWiring.router],
        ['oracle', routeWiring.oracle],
      ] as const)) {
    const code = await client.getCode({ address });
    if (code === undefined || code === '0x') {
      throw new Error(`RouteExecutor wiring ${label} at ${address} has no code on ${entry.name}`);
    }
  }

  const flashAbiPath = `${ARTIFACT}.abi`;
  const flashBinPath = `${ARTIFACT}.bin`;
  const routeAbiPath = `${ROUTE_ARTIFACT}.abi`;
  const routeBinPath = `${ROUTE_ARTIFACT}.bin`;
  const abi = JSON.parse(readFileSync(ROUTE_EXECUTOR ? routeAbiPath : flashAbiPath, 'utf8')) as Abi;
  const bytecode = `0x${readFileSync(ROUTE_EXECUTOR ? routeBinPath : flashBinPath, 'utf8').trim()}` as Hex;

  // The arguments are read from the chain entry, not from config defaults, so
  // guards 3 and 4 can catch an override that does not belong to this chain.
  const guardArgs: readonly (Address | bigint)[] = [
    ownerAddress,
    operatorAddress,
    BALANCER_VAULT,
    entry.pool,
    entry.swapRouter,
    entry.oracle,
    MIN_PROFIT_BPS,
  ];
  const args: readonly (Address | bigint)[] =
    ROUTE_EXECUTOR && routeWiring !== undefined
      ? [
          ownerAddress,
          operatorAddress,
          routeWiring.aavePool,
          routeWiring.balancerVault,
          routeWiring.morpho,
          routeWiring.poolManager,
          routeWiring.v3Factory,
          routeWiring.router,
          routeWiring.oracle,
          ROUTE_MIN_PROFIT_BPS,
        ]
      : guardArgs;
  const data = encodeDeployData({ abi, bytecode, args });

  // Guard 5 judges the signing wallet. The owner's balance is read only so the
  // preflight can show both, and so nobody mistakes a funded owner for a funded
  // deploy.
  const [gas, fees, signerBalance, ownerBalance] = await Promise.all([
    client.estimateGas({ account, data }),
    readPinnedFees({ context: 'deploy', estimate: () => client.estimateFeesPerGas() }),
    readBalanceLoudly({ context: 'deploy signer', read: () => client.getBalance({ address: account.address }) }),
    readBalanceLoudly({ context: 'deploy owner', read: () => client.getBalance({ address: ownerAddress }) }),
  ]);
  const { maxFeePerGas, maxPriorityFeePerGas } = pinnedSendFields(fees);
  const cost = gasCostAtMaxFee({ gas, fees });

  console.log(`--- ${ROUTE_EXECUTOR ? 'RouteExecutor' : 'FlashLiquidator'} deploy preflight ---`);
  console.log('chain           :', `${entry.name} (chain id ${chainId})`);
  console.log('rpc             :', `${firstUrl} (answers ${rpcChainId})`);
  console.log('signer          :', account.address, `(${signerKey.source})`);
  console.log(
    'signer code     :',
    signerCode === undefined || signerCode === '0x' ? 'none — an address that can sign' : `${(signerCode.length - 2) / 2} bytes`,
  );
  console.log('deployer        :', cfg.deployerAddress);
  console.log('owner           :', ownerAddress, '(constructor argument, never signs here)');
  console.log('operator        :', operatorAddress);
  console.log('signer balance  :', `${formatEther(signerBalance)} ETH`);
  console.log('owner balance   :', `${formatEther(ownerBalance)} ETH (pays no gas)`);
  console.log(
    'constructor     :',
    ROUTE_EXECUTOR && routeWiring !== undefined
      ? {
          owner: ownerAddress,
          operator: operatorAddress,
          aavePool: routeWiring.aavePool,
          balancerVault: routeWiring.balancerVault,
          morpho: routeWiring.morpho,
          poolManager: routeWiring.poolManager,
          v3Factory: routeWiring.v3Factory,
          router: routeWiring.router,
          oracle: routeWiring.oracle,
          minProfitBps: ROUTE_MIN_PROFIT_BPS.toString(),
        }
      : {
          owner: ownerAddress,
          operator: operatorAddress,
          vault: BALANCER_VAULT,
          pool: entry.pool,
          router: entry.swapRouter,
          oracle: entry.oracle,
          minProfitBps: MIN_PROFIT_BPS.toString(),
        },
  );
  console.log('gas estimate    :', gas.toString());
  console.log('max fee         :', `${Number(maxFeePerGas) / 1e9} gwei (tip ${Number(maxPriorityFeePerGas) / 1e9} gwei)`);
  console.log('estimated cost  :', `${formatEther(cost)} ETH`);
  console.log('bytecode bytes  :', (bytecode.length - 2) / 2);

  // When the deployer is also the keeper, the deploy must leave the keeper floor
  // behind. A separate deployer never sends liquidations, so it needs only the
  // buffered deploy cost — but never less than the chain's own floor.
  const separated = operatorAddress.toLowerCase() !== account.address.toLowerCase();
  const buffered = deployRequirement(cost, cfg.minSignerEthWei, separated);
  const required = buffered > entry.minDeployerEthWei ? buffered : entry.minDeployerEthWei;
  console.log(
    'required        :',
    `${formatEther(required)} ETH (2x cost${
      separated ? '' : ' or MIN_SIGNER_ETH, whichever is larger'
    }, and never below the ${entry.name} floor of ${formatEther(entry.minDeployerEthWei)} ETH)`,
  );

  // The whole gate in one place: every refusal is reported together, so one run
  // shows all five problems instead of revealing them one at a time.
  const refusals = deployRefusals({
    requestedChainId: chainId,
    rpcChainId,
    entry,
    constructorArgs: guardArgs,
    ownerAddress,
    operatorAddress,
    deployerAddress: cfg.deployerAddress,
    signerCode,
    expectedBps: ROUTE_EXECUTOR ? ROUTE_MIN_PROFIT_BPS : MIN_PROFIT_BPS,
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

  const hash = await wallet.deployContract({ abi, bytecode, args, gas, ...pinnedSendFields(fees) });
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
  // replaces "the signer is the owner": the deploy key may hold neither role,
  // and the two addresses that come back must be the two that were asked for.
  const owner = (await client.readContract({ address, abi, functionName: 'owner' })) as Address;
  const operator = (await client.readContract({ address, abi, functionName: 'operator' })) as Address;
  const postRoles = postDeployRoleFailures({
    onChainOwner: owner,
    onChainOperator: operator,
    ownerAddress,
    operatorAddress,
  });
  if (postRoles.length > 0) {
    throw new Error(`deployment is not usable: ${postRoles.join(' ')} Do not fund it and do not point the keeper at it.`);
  }

  const paused = (await client.readContract({ address, abi, functionName: 'paused' })) as boolean;
  if (paused) throw new Error('deployed contract is paused — do not use this deployment');

  const deployerRole =
    owner.toLowerCase() === account.address.toLowerCase()
      ? 'owner (this key must not be the owner: stop)'
      : operator.toLowerCase() === account.address.toLowerCase()
        ? 'operator (hot keeper key)'
        : 'neither (deploy-only key)';

  console.log('\ndeployed        :', address);
  console.log('owner verified  :', owner);
  console.log('operator        :', operator);
  console.log('deploy key role :', deployerRole);
  console.log('paused          :', paused);
  console.log('block           :', receipt.blockNumber.toString());

  if (ROUTE_EXECUTOR && routeWiring !== undefined) {
    const [aavePoolOnChain, balancerOnChain, morphoOnChain, managerOnChain, factoryOnChain, routerOnChain, oracleOnChain, floorOnChain] =
      await Promise.all([
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'aavePool' }) as Promise<Address>,
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'balancerVault' }) as Promise<Address>,
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'morpho' }) as Promise<Address>,
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'poolManager' }) as Promise<Address>,
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'v3Factory' }) as Promise<Address>,
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'router' }) as Promise<Address>,
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'oracle' }) as Promise<Address>,
        client.readContract({ address, abi: routeExecutorAbi, functionName: 'minProfitBps' }) as Promise<bigint>,
      ]);
    const expected = [
      routeWiring.aavePool,
      routeWiring.balancerVault,
      routeWiring.morpho,
      routeWiring.poolManager,
      routeWiring.v3Factory,
      routeWiring.router,
      routeWiring.oracle,
    ];
    const actual = [aavePoolOnChain, balancerOnChain, morphoOnChain, managerOnChain, factoryOnChain, routerOnChain, oracleOnChain];
    actual.forEach((got, index) => {
      const want = expected[index];
      if (want === undefined || got.toLowerCase() !== want.toLowerCase()) {
        throw new Error(`RouteExecutor wiring mismatch at index ${index}: ${got}, expected ${want} — do not use this deployment`);
      }
    });
    if (floorOnChain !== ROUTE_MIN_PROFIT_BPS) {
      throw new Error(`profit floor is ${floorOnChain}, expected ${ROUTE_MIN_PROFIT_BPS} — do not use this deployment`);
    }
    const [routerAllowed, managerAllowed] = (await Promise.all([
      client.readContract({ address, abi: routeExecutorAbi, functionName: 'allowedTarget', args: [routeWiring.router] }),
      client.readContract({ address, abi: routeExecutorAbi, functionName: 'allowedTarget', args: [routeWiring.poolManager] }),
    ])) as [boolean, boolean];
    if (!routerAllowed || !managerAllowed) {
      throw new Error('RouteExecutor swap targets are not seeded allowed — do not use this deployment');
    }
    console.log('wiring verified :', {
      aavePool: aavePoolOnChain,
      balancerVault: balancerOnChain,
      morpho: morphoOnChain,
      poolManager: managerOnChain,
      v3Factory: factoryOnChain,
      router: routerOnChain,
      oracle: oracleOnChain,
      minProfitBps: floorOnChain.toString(),
      routerAllowed,
      managerAllowed,
    });
    console.log(`\nadd this to .env:\nROUTE_EXECUTOR=${address}`);
    console.log(
      'owner setup still needed before a route runs: setMaxLoan(asset, cap), setAllowedPool(pool, true) or setAllowedV4Pool(keyHash, true), and setV2Fee(pair, 30) for any V2 pair.',
    );
  } else {
    const [vaultOnChain, poolOnChain, routerOnChain, oracleOnChain, floorOnChain] = (await Promise.all([
      client.readContract({ address, abi, functionName: 'vault' }),
      client.readContract({ address, abi, functionName: 'pool' }),
      client.readContract({ address, abi, functionName: 'router' }),
      client.readContract({ address, abi, functionName: 'oracle' }),
      client.readContract({ address, abi, functionName: 'minProfitBps' }),
    ])) as [Address, Address, Address, Address, bigint];
    const expected = [BALANCER_VAULT, entry.pool, entry.swapRouter, entry.oracle];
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
    console.log('wiring verified :', {
      vault: vaultOnChain,
      pool: poolOnChain,
      router: routerOnChain,
      oracle: oracleOnChain,
      minProfitBps: floorOnChain.toString(),
    });
    console.log(`\nadd this to .env:\nFLASH_LIQUIDATOR=${address}`);
    console.log(`the keeper must sign with the operator key: ${operator}`);
  }
  console.log(
    `\nremove the deploy key from this host now (DEPLOY_KEY / DEPLOY_KEYSTORE_*): it signed one transaction ` +
      'and is not needed again. The owner key was never here.',
  );
}

main().catch((err: unknown) => {
  console.error('deploy failed:', redactSecrets(err instanceof Error ? err.message : String(err)));
  process.exitCode = 1;
});
