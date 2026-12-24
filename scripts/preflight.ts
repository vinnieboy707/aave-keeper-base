/**
 * Deployment readiness. Reads, checks and prints; never signs or sends.
 *
 *   npm run preflight
 *
 * Every line is PASS or FAIL. Any FAIL makes the process exit non-zero, so this
 * is safe to wire into CI or a shell `&&` before the deploy command.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, encodeFunctionData, encodePacked, http, zeroAddress, type Abi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { flashLiquidatorAbi } from '../src/abi.js';
import { alertChannelCount, alertConfigFromEnv } from '../src/alerts.js';
import { chainEntry } from '../src/chains.js';
import { assessRoles, insecureSecretFiles, loadConfig } from '../src/config.js';
import {
  AUDIT_PATH,
  STATE_PATH,
  killSwitchEngaged,
  loadPolicy,
  loadState,
  policyDigest,
  verifyAuditChain,
} from '../src/policy.js';
import { assessFunding } from '../src/funding.js';
import { describeFundingFailure, type HoldingToken } from '../src/balance-report.js';
import { readReserveHoldings } from '../src/holdings.js';
import {
  abiDrift,
  alertConfigurationRow,
  auditChainRow,
  capCeilings,
  chainMainnetRow,
  coldDeployKeyRow,
  constructorValuesRow,
  contractArtifactRow,
  contractCodePresentRow,
  contractNotPausedRow,
  contractOperatorRow,
  contractOwnerRow,
  artifactReadFailureRows,
  contractReadFailureRows,
  policyCapsFailureRows,
  policyLoadFailureRows,
  contractWiringRow,
  dryRunRow,
  enforceCriticalReadiness,
  flashLiquidatorRow,
  gasLimitRow,
  keeperAbiRow,
  keeperAuthorisedRow,
  keeperFundedRow,
  killSwitchRow,
  operatorCanPayRow,
  operatorEstimateRow,
  ownerCanPayRow,
  ownerSeparatedRow,
  payoutEventRow,
  policyLimitRows,
  policyLoadsRow,
  policyStateRow,
  profitFloorWiring,
  readinessSummary,
  rolesConfiguredRow,
  sanctionsListRow,
  secretFilePermissionsRow,
  signerIsOperatorRow,
  signerKeyRow,
  strangerRefusalRow,
} from '../src/readiness.js';
import { loadSanctions, sanctionsDigest } from '../src/sanctions.js';
import { crossChainNote, readNativeBalances } from '../src/multichain.js';
import { attachKeeperSigner, resolveSigner } from '../src/signer.js';
import { missingWebhookWarning, webhookConfigFromEnv } from '../src/webhook.js';

const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
/**
 * The floor follows the keeper's rule through `profitFloorWiring`: the number in
 * `src/config.ts` (`DEFAULT_PROFIT_FLOOR_BPS`, overridable with
 * `PROFIT_FLOOR_BPS`) is the default. When `PROFIT_FLOOR_BPS` is unset, the chain
 * value is adopted so an owner change needs no env edit; when it is set, the
 * chain must match it. It used to compare the chain with the default even when the
 * variable was unset, which turned a lowered owner floor into a readiness FAIL.
 */

/** An address with no role, to prove `liquidate` refuses everybody else. */
const STRANGER = '0x000000000000000000000000000000000000dEaD' as const;

interface RpcOutcome {
  ok: boolean;
  result?: unknown;
  message?: string;
  /** Revert data as the node returned it, if it returned any. */
  data?: string;
}

/**
 * One JSON-RPC call, with the raw error kept.
 *
 * viem wraps a revert in layers of error objects whose shape differs by
 * version; reading the node's own `error.data` is the one way to decode which
 * error the contract raised. Every call here is read-only: no key, no signature.
 */
async function rpcCall(url: string, method: string, params: unknown[]): Promise<RpcOutcome> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(20_000),
    });
    const payload = (await response.json()) as { result?: unknown; error?: { message?: string; data?: unknown } };
    if (payload.error !== undefined) {
      return {
        ok: false,
        message: payload.error.message ?? 'rpc error',
        data: typeof payload.error.data === 'string' ? payload.error.data : undefined,
      };
    }
    return { ok: true, result: payload.result };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

interface Check {
  name: string;
  ok: boolean;
  detail: string;
  skipped?: boolean;
}

const checks: Check[] = [];
const check = (name: string, ok: boolean, detail: string): void => {
  checks.push({ name, ok, detail });
};
/**
 * A check that could not run. Not a pass: with no contract there is nothing to
 * read, so the line says SKIPPED and the verdict counts it as neither.
 */
const skip = (name: string, detail: string): void => {
  checks.push({ name, ok: true, detail, skipped: true });
};

async function main(): Promise<void> {
  const cfg = loadConfig();
  // Every address default follows the chain, so this page describes the chain
  // the keeper is configured for and never a Base-only assumption.
  const entry = chainEntry(cfg.chainId);
  // A chain entry whose FlashLiquidator is still the zero placeholder has no
  // contract to read. It must appear as a loud FAIL on the configured and
  // contract rows, not as PASS or SKIPPED like a chain that has never set one.
  const entryPlaceholder = entry.flashLiquidator.toLowerCase() === zeroAddress;
  const readinessContract = cfg.flashLiquidator ?? (entryPlaceholder ? entry.flashLiquidator : undefined);
  const readinessSource =
    cfg.flashLiquidatorSource ??
    (cfg.flashLiquidator === undefined && entryPlaceholder ? 'the chain entry in src/chains.ts' : undefined);
  const BALANCER_VAULT = entry.balancerVault;
  /** The debt asset of this chain: a real Aave reserve, used to shape a dry call. */
  const USDC = entry.usdc;

  // Resolve the keystore (or raw key) once. A failure is a reported check, not a
  // crash, so every other line still runs and the operator sees the whole state.
  let keeperSignerError: string | undefined;
  let keeperSource = 'none';
  let keeperFunded = false;
  let signerIsContractOperator = false;
  try {
    keeperSource = attachKeeperSigner(cfg)?.source ?? 'none';
  } catch (err) {
    const failure = { error: err instanceof Error ? err.message : String(err) };
    keeperSignerError = failure.error;
  }

  // --- Configuration and policy -------------------------------------------------
  let digest = '';
  try {
    const policy = loadPolicy();
    digest = policyDigest(policy);
    const loadsRow = policyLoadsRow({ policy, digest });
    check(loadsRow.name, loadsRow.ok, loadsRow.detail);
    for (const row of policyLimitRows(policy)) check(row.name, row.ok, row.detail);
  } catch (err) {
    for (const row of policyLoadFailureRows(err instanceof Error ? err.message : String(err))) check(row.name, row.ok, row.detail);
  }

  try {
    const alerts = alertConfigFromEnv();
    const row = alertConfigurationRow({ channels: alertChannelCount(alerts) });
    check(row.name, row.ok, row.detail);
  } catch (err) {
    const row = alertConfigurationRow({ error: err instanceof Error ? err.message : String(err) });
    check(row.name, row.ok, row.detail);
  }

  // Missing keeper webhook settings are loud but do not fail readiness or block a send.
  try {
    const webhookWarning = missingWebhookWarning(webhookConfigFromEnv());
    if (webhookWarning !== undefined) console.warn(`WARN  keeper webhook  ${webhookWarning}`);
  } catch (err) {
    console.warn(
      `WARN  keeper webhook  ${err instanceof Error ? err.message : String(err)} — alerts will not reach the phone`,
    );
  }

  try {
    if (loadPolicy().blockSanctionedBorrowers) {
      // Screening is fail-closed in evaluate(); preflight repeats it so a missing
      // list is a FAIL line before the keeper is started, not a refusal per tick.
      const list = loadSanctions(cfg.sanctionsFile);
      const row = sanctionsListRow({ screening: true, size: list.size, digest: sanctionsDigest(list) });
      check(row.name, row.ok, row.detail);
    } else {
      const row = sanctionsListRow({ screening: false });
      check(row.name, row.ok, row.detail);
    }
  } catch (err) {
    const row = sanctionsListRow({ screening: true, error: err instanceof Error ? err.message : String(err) });
    check(row.name, row.ok, row.detail);
  }

  const state = loadState();
  const stateRow = policyStateRow(state.halted, state.haltReason);
  check(stateRow.name, stateRow.ok, stateRow.detail);
  const killRow = killSwitchRow(killSwitchEngaged());
  check(killRow.name, killRow.ok, killRow.detail);

  // --- Secrets and evidence -----------------------------------------------------
  const secretFiles = [
    '.env',
    '.env.local',
    cfg.keystoreFile,
    process.env.KEYSTORE_PASSWORD_FILE,
    process.env.DEPLOY_KEYSTORE_FILE,
    process.env.DEPLOY_KEYSTORE_PASSWORD_FILE,
  ].filter((file): file is string => typeof file === 'string' && file.trim() !== '');
  const insecure = insecureSecretFiles(secretFiles);
  const secretRow = secretFilePermissionsRow(insecure);
  check(secretRow.name, secretRow.ok, secretRow.detail);

  const audit = verifyAuditChain();
  // A state file means this host has run the keeper before, so an absent or
  // empty trail is lost evidence rather than a first start. Without one, a
  // fresh host is allowed to have no log yet.
  const auditRow = auditChainRow({
    audit,
    stateExists: existsSync(STATE_PATH),
    auditPath: AUDIT_PATH,
    statePath: STATE_PATH,
  });
  check(auditRow.name, auditRow.ok, auditRow.detail);

  // --- Contract artifact --------------------------------------------------------
  const abiPath = `${ARTIFACT}.abi`;
  const binPath = `${ARTIFACT}.bin`;
  let bytecode = '';
  try {
    const abi = JSON.parse(readFileSync(abiPath, 'utf8')) as Abi;
    bytecode = readFileSync(binPath, 'utf8').trim();
    const hasEvent = abi.some((item) => item.type === 'event' && item.name === 'Liquidated');
    const artifactRow = contractArtifactRow(bytecode);
    check(artifactRow.name, artifactRow.ok, artifactRow.detail);
    const payoutRow = payoutEventRow(hasEvent);
    check('payout event in ABI', payoutRow.ok, payoutRow.detail);
    const drift = abiDrift(abi, flashLiquidatorAbi);
    const abiRow = keeperAbiRow(drift, abi.filter((item) => item.type === 'function').length);
    check(abiRow.name, abiRow.ok, abiRow.detail);
  } catch (err) {
    for (const row of artifactReadFailureRows(err instanceof Error ? err.message : String(err))) check(row.name, row.ok, row.detail);
  }

  // --- Chain --------------------------------------------------------------------
  const client = createPublicClient({ chain: entry.viemChain, transport: http(cfg.rpcUrls[0], { timeout: 20_000 }) });
  let chainId = 0;
  try {
    chainId = await client.getChainId();
    const chainRow = chainMainnetRow(entry.name, chainId, cfg.chainId);
    check(chainRow.name, chainRow.ok, chainRow.detail);
  } catch (err) {
    check(`chain is ${entry.name} mainnet`, false, err instanceof Error ? err.message : String(err));
  }

  // --- Signer and capital -------------------------------------------------------
  if (keeperSignerError !== undefined) {
    const signerRow = signerKeyRow({ error: keeperSignerError, hasPrivateKey: cfg.privateKey !== undefined });
    check(signerRow.name, signerRow.ok, signerRow.detail);
    check('keeper funded', false, 'cannot check without a signer');
  } else if (cfg.privateKey === undefined) {
    const signerRow = signerKeyRow({ hasPrivateKey: false });
    check(signerRow.name, signerRow.ok, signerRow.detail);
    check('keeper funded', false, 'cannot check without a signer');
  } else {
    const account = privateKeyToAccount(cfg.privateKey);
    const signerRow = signerKeyRow({ hasPrivateKey: true, address: account.address, source: keeperSource });
    check(signerRow.name, signerRow.ok, signerRow.detail);
    try {
      const [balance, nonce] = await Promise.all([
        client.getBalance({ address: account.address }),
        client.getTransactionCount({ address: account.address }),
      ]);
      // The floor is MIN_SIGNER_ETH: deploy plus a working buffer for the first
      // liquidations. "Greater than zero" is not funded — it is a keeper one
      // failed send away from being stranded.
      const funding = assessFunding({ balanceWei: balance, requiredWei: cfg.minSignerEthWei });
      if (funding.ok) {
        keeperFunded = true;
        const row = keeperFundedRow({
          balanceWei: balance,
          requiredWei: cfg.minSignerEthWei,
          address: account.address,
          chainName: entry.name,
        });
        check(row.name, row.ok, row.detail);
      } else {
        // The same rule `npm run balance` enforces, applied to the shortfall: a
        // signer holding no ETH at all and a signer holding only reserve tokens
        // are different problems with different fixes, so say which one it is.
        // The reserve scan runs only after the check has already failed, so the
        // funded path still costs a single read.
        let tokens: HoldingToken[] = [];
        let scanNote = '';
        try {
          tokens = (await readReserveHoldings(client, cfg.poolAddress, account.address)).tokens;
        } catch (err) {
          scanNote = ` (reserve scan failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)})`;
        }
        // A Base-only zero is not the whole answer. If the operator funded a
        // different chain, say so here rather than reporting "no ETH at all".
        let elsewhere = '';
        try {
          elsewhere = crossChainNote(await readNativeBalances(account.address)) ?? '';
        } catch (err) {
          elsewhere = '';
          scanNote = `${scanNote} (cross-chain balance scan failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)})`;
        }
        const diagnosis = describeFundingFailure({
          balanceWei: balance,
          nonce,
          requiredWei: funding.requiredWei,
          tokens,
        });
        const row = keeperFundedRow({
          balanceWei: balance,
          requiredWei: cfg.minSignerEthWei,
          address: account.address,
          chainName: entry.name,
          diagnosis,
          elsewhere,
          scanNote,
        });
        check(row.name, row.ok, row.detail);
      }
    } catch (err) {
      check('keeper funded', false, err instanceof Error ? err.message : String(err));
    }
  }

  const liquidatorRow = flashLiquidatorRow(readinessContract, readinessSource);
  check(liquidatorRow.name, liquidatorRow.ok, liquidatorRow.detail);

  // --- Roles on the deployed contract --------------------------------------------
  // These three checks are what make key separation real: the hot signer must be
  // the operator (not the owner), the owner must be a different address, and the
  // owner's pause must be clear. They pass with "deploy first" until a contract
  // exists, so the funding flow is not blocked by them.
  const signer = cfg.privateKey === undefined ? undefined : privateKeyToAccount(cfg.privateKey).address;

  const roles = assessRoles({ owner: cfg.ownerAddress, operator: cfg.operatorAddress, signer });
  const rolesRow = rolesConfiguredRow({
    roles,
    owner: cfg.ownerAddress,
    operator: cfg.operatorAddress,
    signer,
  });
  check(rolesRow.name, rolesRow.ok, rolesRow.detail);

  if (readinessContract === undefined) {
    // The deploy must sign as the funded deployer, not as the cold owner: the
    // owner pays no gas and may hold none. This checks the deploy key against
    // DEPLOYER_ADDRESS, never against OWNER_ADDRESS.
    //
    // The deploy signer is resolved the same way deploy.ts resolves it: a
    // dedicated DEPLOY_KEY when one is set, otherwise PRIVATE_KEY. Checking
    // PRIVATE_KEY alone reported a false FAIL for the separated setup where the
    // cold owner key lives under its own name.
    let deploySigner: string | undefined;
    let deploySource = 'none';
    let deployError: string | undefined;
    try {
      const deployKey = resolveSigner('deploy');
      deploySigner = deployKey?.address;
      deploySource = deployKey?.source ?? 'none';
    } catch (err) {
      // strict: the deploy-key error is kept in deployError and printed in the preflight row
      deployError = err instanceof Error ? err.message : String(err);
    }
    const canDeploy =
      cfg.deployerAddress !== undefined &&
      deploySigner !== undefined &&
      deploySigner.toLowerCase() === cfg.deployerAddress.toLowerCase();
    check(
      'deploy key is the deployer',
      canDeploy,
      canDeploy
        ? `signer is the deployer ${deploySigner} (${deploySource}); the cold owner ${cfg.ownerAddress ?? '(OWNER_ADDRESS unset)'} does not sign`
        : deployError !== undefined
          ? `the deploy key cannot be used: ${deployError}`
          : `deploy must be signed by the funded deployer ${cfg.deployerAddress ?? '(DEPLOYER_ADDRESS unset)'}; ${
              deploySigner === undefined
                ? 'no DEPLOY_KEY, DEPLOY_KEYSTORE_FILE or PRIVATE_KEY is set'
                : `the deploy signer is ${deploySigner} (${deploySource})`
            } — the cold owner never signs the deploy`,
    );
    skip('contract not paused', 'deploy first');
    skip('keeper authorised', 'deploy first');
    skip('owner separated from keeper', 'deploy first');
  } else {
    try {
      const [owner, operator, paused] = await Promise.all([
        client.readContract({ address: readinessContract, abi: flashLiquidatorAbi, functionName: 'owner' }),
        client.readContract({ address: readinessContract, abi: flashLiquidatorAbi, functionName: 'operator' }),
        client.readContract({ address: readinessContract, abi: flashLiquidatorAbi, functionName: 'paused' }),
      ]);
      if (signer !== undefined && signer.toLowerCase() === operator.toLowerCase()) {
        signerIsContractOperator = true;
      }
      const roleRows = [
        contractNotPausedRow(paused),
        contractOwnerRow(owner, cfg.ownerAddress),
        contractOperatorRow(operator, cfg.operatorAddress),
        signerIsOperatorRow(signer, operator),
        keeperAuthorisedRow(signer, owner, operator),
        ownerSeparatedRow(signer, owner),
      ];
      for (const row of roleRows) check(row.name, row.ok, row.detail);
    } catch (err) {
      const message = err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err);
      for (const row of contractReadFailureRows(message)) check(row.name, row.ok, row.detail);
    }
  }

  // --- Deployed contract: code, constructor values, caps, entry point -----------
  // The approved limits are checked with or without a contract: a policy that has
  // moved above them is the signal to stop, and it needs no chain read.
  try {
    const policy = loadPolicy();
    for (const ceiling of capCeilings(policy)) {
      check(ceiling.label, ceiling.ok, `${ceiling.key} ${ceiling.detail}`);
    }
  } catch (err) {
    for (const row of policyCapsFailureRows(err instanceof Error ? err.message : String(err))) check(row.name, row.ok, row.detail);
  }

  if (readinessContract === undefined) {
    skip('contract code present', 'deploy first');
    skip('constructor values match the deploy record', 'deploy first');
    skip('owner can pay for a pause', 'deploy first');
    skip('operator can pay for gas', 'deploy first');
    skip('liquidate estimateGas from the operator', 'deploy first');
    skip('a stranger is refused by liquidate', 'deploy first');
  } else {
    const contract = readinessContract;
    // loadConfig refuses an empty endpoint list, so the first one always exists.
    const rpcUrl = cfg.rpcUrls[0] ?? '';

    if (contract.toLowerCase() === zeroAddress) {
      const codeRow = contractCodePresentRow(undefined, contract, entry.name);
      check(codeRow.name, codeRow.ok, codeRow.detail);
    } else {
      try {
        const code = await client.getCode({ address: contract });
        const codeRow = contractCodePresentRow(code, contract, entry.name);
        check(codeRow.name, codeRow.ok, codeRow.detail);
      } catch (err) {
        check('contract code present', false, err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err));
      }
    }

    // The seven constructor arguments decide which protocol this contract can
    // touch and who may drive it. They are read back, never trusted from the
    // deploy that sent them.
    let ownerOnChain: Address | undefined;
    let operatorOnChain: Address | undefined;
    try {
      const [ownerRead, operatorRead, vaultRead, poolRead, routerRead, oracleRead, floorRead] = await Promise.all([
        client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'owner' }),
        client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'operator' }),
        client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'vault' }),
        client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'pool' }),
        client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'router' }),
        client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'oracle' }),
        client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'minProfitBps' }),
      ]);
      ownerOnChain = ownerRead;
      operatorOnChain = operatorRead;
      const floor = profitFloorWiring({
        chainBps: Number(floorRead),
        configuredBps: cfg.profitFloorBps,
        fromEnv: cfg.profitFloorFromEnv,
      });
      const values = [
        { label: 'owner', actual: ownerRead, expected: cfg.ownerAddress },
        { label: 'operator', actual: operatorRead, expected: cfg.operatorAddress },
        { label: 'vault', actual: vaultRead, expected: BALANCER_VAULT },
        { label: 'pool', actual: poolRead, expected: cfg.poolAddress },
        { label: 'router', actual: routerRead, expected: cfg.swapRouter },
        { label: 'oracle', actual: oracleRead, expected: cfg.oracle },
        { label: 'minProfitBps', actual: floorRead.toString(), expected: floor.expected },
      ];
      const summary = `owner ${ownerRead}, operator ${operatorRead}, vault ${vaultRead}, pool ${poolRead}, router ${routerRead}, oracle ${oracleRead}, ${floor.summary}`;
      const constructorRow = constructorValuesRow(values, summary);
      check(constructorRow.name, constructorRow.ok, constructorRow.detail);
    } catch (err) {
      check(
        'constructor values match the deploy record',
        false,
        err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err),
      );
    }

    // The owner is cold and only signs in an emergency, but that emergency is a
    // pause or a revoke: an owner with no ETH cannot send either.
    if (ownerOnChain === undefined) {
      check('owner can pay for a pause', false, 'owner() could not be read');
    } else {
      const owner = ownerOnChain;
      try {
        const balance = await client.getBalance({ address: owner });
        const row = ownerCanPayRow(owner, balance, entry.name);
        check(row.name, row.ok, row.detail);
      } catch (err) {
        check('owner can pay for a pause', false, err instanceof Error ? err.message : String(err));
      }
    }

    if (operatorOnChain === undefined) {
      check('operator can pay for gas', false, 'operator() could not be read');
    } else {
      const operator = operatorOnChain;
      try {
        const balance = await client.getBalance({ address: operator });
        const row = operatorCanPayRow(operator, balance);
        check(row.name, row.ok, row.detail);
      } catch (err) {
        check('operator can pay for gas', false, err instanceof Error ? err.message : String(err));
      }
    }

    // A dry call of the entry point from the operator. It is shaped from real
    // reserves (WETH collateral, USDC debt) and a borrower that is not one, so
    // the expected answer is a revert from the pool: that proves the sender, the
    // pause and the encoding all pass. Any authorisation error is a real fault,
    // and a node that returns no revert data proves nothing and fails.
    if (operatorOnChain === undefined) {
      check('liquidate estimateGas from the operator', false, 'operator() could not be read');
      check('a stranger is refused by liquidate', false, 'operator() could not be read');
    } else {
      const operator = operatorOnChain;
      let data: Hex | undefined;
      try {
        const swapPath = encodePacked(['address', 'uint24', 'address'], [cfg.weth, 500, USDC]);
        data = encodeFunctionData({
          abi: flashLiquidatorAbi,
          functionName: 'liquidate',
          args: [
            [
              cfg.weth,
              USDC,
              operator,
              1_000_000n,
              swapPath,
              BigInt(Math.floor(Date.now() / 1000) + 900),
            ],
          ],
        });
      } catch (err) {
        check('liquidate estimateGas from the operator', false, `cannot encode the call: ${err instanceof Error ? err.message : String(err)}`);
      }

      if (data !== undefined) {
        const estimate = await rpcCall(rpcUrl, 'eth_estimateGas', [{ from: operator, to: contract, data }]);
        const estimateRow = operatorEstimateRow(operator, estimate);
        check(estimateRow.name, estimateRow.ok, estimateRow.detail);

        const stranger = await rpcCall(rpcUrl, 'eth_call', [{ from: STRANGER, to: contract, data }, 'latest']);
        const strangerRow = strangerRefusalRow(STRANGER, stranger);
        check(strangerRow.name, strangerRow.ok, strangerRow.detail);
      }
    }
  }

  // The deploy is the only moment DEPLOY_KEY should exist. Once a contract is on
  // chain, leaving it set keeps a cold key in the host that runs the keeper.
  const residueRow = coldDeployKeyRow(
    cfg.flashLiquidator !== undefined,
    (process.env.DEPLOY_KEY ?? '').trim() !== '',
  );
  check(residueRow.name, residueRow.ok, residueRow.detail);

  // --- Wiring -------------------------------------------------------------------
  const wiringRow = contractWiringRow({
    poolAddress: cfg.poolAddress,
    expectedPool: entry.pool,
    chainName: entry.name,
    vault: BALANCER_VAULT,
    swapRouter: cfg.swapRouter,
    bytecode,
  });
  check(wiringRow.name, wiringRow.ok, wiringRow.detail);
  const dryRow = dryRunRow(cfg.dryRun);
  check(dryRow.name, dryRow.ok, dryRow.detail);
  const gasRow = gasLimitRow(cfg.gasLimit);
  check(gasRow.name, gasRow.ok, gasRow.detail);
  const guardedChecks = enforceCriticalReadiness(checks, {
    signerLoaded: keeperSignerError === undefined && cfg.privateKey !== undefined,
    keeperFunded,
    signerIsContractOperator,
  });
  const width = Math.max(...guardedChecks.map((entry) => entry.name.length));
  for (const entry of guardedChecks) {
    const label = entry.ok ? (entry.skipped === true ? 'SKIP' : 'PASS') : 'FAIL';
    console.log(`${label}  ${entry.name.padEnd(width)}  ${entry.detail}`);
  }

  const verdict = readinessSummary(guardedChecks);
  const failed = guardedChecks.filter((entry) => !entry.ok);
  // The guidance comes first and the result line last, so a one-line paste on a
  // phone can end in `| tail -1` and still show the answer.
  if (failed.length > 0) {
    console.log('\nnot ready: fix the FAIL lines above. This script never signs or sends.');
    console.log('the whole gate again, one command: `npm run ready`.');
    process.exitCode = 1;
  } else {
    console.log('\nready: nothing is signed or sent by this script.');
  }
  console.log(
    `READINESS: ${verdict.state} ${verdict.passed}/${verdict.passed + verdict.failed}` +
      `${verdict.skipped === 0 ? '' : ` (${verdict.skipped} skipped)`}${digest === '' ? '' : ` (policy ${digest})`}`,
  );
}

main().catch((err: unknown) => {
  console.error('preflight crashed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
