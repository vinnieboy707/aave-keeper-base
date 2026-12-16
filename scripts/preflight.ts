/**
 * Deployment readiness. Reads, checks and prints; never signs or sends.
 *
 *   npm run preflight
 *
 * Every line is PASS or FAIL. Any FAIL makes the process exit non-zero, so this
 * is safe to wire into CI or a shell `&&` before the deploy command.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, encodeFunctionData, encodePacked, formatEther, http, type Abi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { flashLiquidatorAbi } from '../src/abi.js';
import { alertChannelCount, alertConfigFromEnv } from '../src/alerts.js';
import { chainEntry, operatorRefusal } from '../src/chains.js';
import { assessDeployKeyResidue, assessRoles, insecureSecretFiles, loadConfig } from '../src/config.js';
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
  capCeilings,
  classifyLiquidateRevert,
  readinessSummary,
  wiringMismatches,
} from '../src/readiness.js';
import { loadSanctions, sanctionsDigest } from '../src/sanctions.js';
import { crossChainNote, readNativeBalances } from '../src/multichain.js';
import { attachKeeperSigner, resolveSigner } from '../src/signer.js';
import { missingWebhookWarning, webhookConfigFromEnv } from '../src/webhook.js';

const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
/**
 * The floor is compared with `cfg.profitFloorBps`, the one number in
 * `src/config.ts` (`DEFAULT_PROFIT_FLOOR_BPS`, overridable with
 * `PROFIT_FLOOR_BPS`). It used to be a second hardcoded 500 here, which is how
 * the v2 contract's floor turned into a permanent FAIL of this gate.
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
  const BALANCER_VAULT = entry.balancerVault;
  /** The debt asset of this chain: a real Aave reserve, used to shape a dry call. */
  const USDC = entry.usdc;

  // Resolve the keystore (or raw key) once. A failure is a reported check, not a
  // crash, so every other line still runs and the operator sees the whole state.
  let keeperSignerError: string | undefined;
  let keeperSource = 'none';
  try {
    keeperSource = attachKeeperSigner(cfg)?.source ?? 'none';
  } catch (err) {
    keeperSignerError = err instanceof Error ? err.message : String(err);
  }

  // --- Configuration and policy -------------------------------------------------
  let digest = '';
  try {
    const policy = loadPolicy();
    digest = policyDigest(policy);
    check('policy loads', true, `digest ${digest}, ${Object.keys(policy).length} rules`);
    check('payout verification required', policy.requirePayoutVerification, 'policy.requirePayoutVerification');
    check(
      'tip share is inside its cap',
      policy.tipShareBps <= policy.maxTipShareBps,
      `${policy.tipShareBps} <= ${policy.maxTipShareBps} bps`,
    );
    check('flash funding required', policy.requireFlashFunding, 'live sends must use a flash loan');
    check('bonus floor set', policy.minBonusBps > 0, `${policy.minBonusBps} bps`);
    check('gas ceiling set', policy.maxGasUsd > 0, `${policy.maxGasUsd} USD`);
  } catch (err) {
    check('policy loads', false, err instanceof Error ? err.message : String(err));
  }

  try {
    const alerts = alertConfigFromEnv();
    const channels = alertChannelCount(alerts);
    check('alert configuration', channels > 0, channels === 0 ? 'no alert channel configured' : `${channels} channel(s)`);
  } catch (err) {
    check('alert configuration', false, err instanceof Error ? err.message : String(err));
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
      check('sanctions list', list.size > 0, `${list.size} addresses, digest ${sanctionsDigest(list)}`);
    } else {
      check('sanctions list', true, 'screening off');
    }
  } catch (err) {
    check('sanctions list', false, err instanceof Error ? err.message : String(err));
  }

  const state = loadState();
  check('policy state not halted', !state.halted, state.halted ? `halted: ${state.haltReason ?? 'unknown'}` : 'clear');
  check('kill switch clear', !killSwitchEngaged(), killSwitchEngaged() ? 'STOP file present' : 'no STOP file');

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
  check(
    'secret file permissions',
    insecure.length === 0,
    insecure.length === 0
      ? '.env is owner-only or absent'
      : insecure.map((entry) => `${entry.file} is mode ${entry.mode.toString(8)} — run chmod 600`).join(', '),
  );

  const audit = verifyAuditChain();
  const legacyAudit = !audit.ok && /seq undefined/.test(audit.reason ?? '');
  // A state file means this host has run the keeper before, so an absent or
  // empty trail is lost evidence rather than a first start. Without one, a
  // fresh host is allowed to have no log yet.
  const ranBefore = existsSync(STATE_PATH);
  const noLine = audit.missing === true || (audit.ok && audit.lines === 0);
  const auditDetail = !audit.ok
    ? legacyAudit
      ? 'audit log predates the chain — run `npm run audit:seal` (preserves the old file by digest)'
      : `broken at ${audit.reason} — the trail is not trustworthy`
    : noLine && ranBefore
      ? `no audit line at ${AUDIT_PATH} but ${STATE_PATH} exists — this host has run before; find the trail before starting`
      : noLine
        ? 'no audit log yet — the keeper writes the first line on its first decision'
        : `${audit.lines} line(s), hash-linked`;
  check('audit chain intact', audit.ok && !(noLine && ranBefore), auditDetail);

  // --- Contract artifact --------------------------------------------------------
  const abiPath = `${ARTIFACT}.abi`;
  const binPath = `${ARTIFACT}.bin`;
  let bytecode = '';
  try {
    const abi = JSON.parse(readFileSync(abiPath, 'utf8')) as Abi;
    bytecode = readFileSync(binPath, 'utf8').trim();
    const hasEvent = abi.some((item) => item.type === 'event' && item.name === 'Liquidated');
    check('contract artifact', bytecode.length > 2, `${(bytecode.length - 2) / 2} bytecode bytes`);
    check('payout event in ABI', hasEvent, 'Liquidated event present');
    const drift = abiDrift(abi, flashLiquidatorAbi);
    check(
      'keeper ABI matches the compiled artifact',
      drift.length === 0,
      drift.length === 0
        ? `${abi.filter((item) => item.type === 'function').length} artifact functions, every one in the keeper ABI`
        : drift.slice(0, 4).join('; '),
    );
  } catch (err) {
    check('contract artifact', false, `run npm run compile:contract first: ${err instanceof Error ? err.message : String(err)}`);
  }

  // --- Chain --------------------------------------------------------------------
  const client = createPublicClient({ chain: entry.viemChain, transport: http(cfg.rpcUrls[0], { timeout: 20_000 }) });
  let chainId = 0;
  try {
    chainId = await client.getChainId();
    check(`chain is ${entry.name} mainnet`, chainId === cfg.chainId, `chain ${chainId}, configured ${cfg.chainId}`);
  } catch (err) {
    check(`chain is ${entry.name} mainnet`, false, err instanceof Error ? err.message : String(err));
  }

  // --- Signer and capital -------------------------------------------------------
  if (keeperSignerError !== undefined) {
    check('signer key', false, keeperSignerError);
    check('keeper funded', false, 'cannot check without a signer');
  } else if (cfg.privateKey === undefined) {
    check('signer key', false, 'no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY');
    check('keeper funded', false, 'cannot check without a signer');
  } else {
    const account = privateKeyToAccount(cfg.privateKey);
    check('signer key', true, `loaded from ${keeperSource}, address ${account.address}`);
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
        check('keeper funded', true, `${formatEther(balance)} ETH on ${entry.name} (floor ${formatEther(cfg.minSignerEthWei)} ETH)`);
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
        } catch {
          elsewhere = '';
        }
        const diagnosis = describeFundingFailure({
          balanceWei: balance,
          nonce,
          requiredWei: funding.requiredWei,
          tokens,
        });
        check(
          'keeper funded',
          false,
          `${formatEther(balance)} ETH at ${account.address}, short ${formatEther(
            funding.shortfallWei,
          )} ETH of the ${formatEther(funding.requiredWei)} ETH floor — ${diagnosis}${elsewhere === '' ? '' : `; ${elsewhere}`}${scanNote}`,
        );
      }
    } catch (err) {
      check('keeper funded', false, err instanceof Error ? err.message : String(err));
    }
  }

  check(
    'flash liquidator configured',
    cfg.flashLiquidator !== undefined,
    cfg.flashLiquidator === undefined
      ? 'FLASH_LIQUIDATOR is not set (deploy first)'
      : `${cfg.flashLiquidator} (from ${cfg.flashLiquidatorSource ?? 'an unreported layer'})`,
  );

  // --- Roles on the deployed contract --------------------------------------------
  // These three checks are what make key separation real: the hot signer must be
  // the operator (not the owner), the owner must be a different address, and the
  // owner's pause must be clear. They pass with "deploy first" until a contract
  // exists, so the funding flow is not blocked by them.
  const signer = cfg.privateKey === undefined ? undefined : privateKeyToAccount(cfg.privateKey).address;

  const roles = assessRoles({ owner: cfg.ownerAddress, operator: cfg.operatorAddress, signer });
  check(
    'roles configured',
    roles.ok,
    roles.ok
      ? `owner ${cfg.ownerAddress}, operator ${cfg.operatorAddress}${signer !== undefined && signer.toLowerCase() === (cfg.ownerAddress ?? '').toLowerCase() ? ' (signer is the owner)' : ''}`
      : (roles.reason ?? 'roles are invalid'),
  );

  if (cfg.flashLiquidator === undefined) {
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
        client.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'owner' }),
        client.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'operator' }),
        client.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'paused' }),
      ]);
      const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

      check('contract not paused', !paused, paused ? 'paused by the owner — liquidations are blocked' : 'unpaused');
      check(
        'contract owner matches OWNER_ADDRESS',
        cfg.ownerAddress === undefined || same(owner, cfg.ownerAddress),
        cfg.ownerAddress === undefined
          ? `no OWNER_ADDRESS configured; on-chain owner is ${owner}`
          : same(owner, cfg.ownerAddress)
            ? owner
            : `on-chain owner is ${owner}, configured owner is ${cfg.ownerAddress} — do not send to this contract`,
      );
      check(
        'contract operator matches OPERATOR_ADDRESS',
        cfg.operatorAddress === undefined || same(operator, cfg.operatorAddress),
        cfg.operatorAddress === undefined
          ? `no OPERATOR_ADDRESS configured; on-chain operator is ${operator}`
          : same(operator, cfg.operatorAddress)
            ? operator
            : `on-chain operator is ${operator}, configured operator is ${cfg.operatorAddress}`,
      );
      check(
        'signer is the contract operator',
        signer !== undefined &&
          operatorRefusal({ signer, contractOperator: operator, contract: cfg.flashLiquidator, chainName: entry.name }) === undefined,
        signer === undefined
          ? 'no signer'
          : same(operator, signer)
            ? `operator() = ${operator}, the signing key`
            : `the signing key is ${signer}, but operator() is ${operator} — every send would revert NotOperator`,
      );
      check(
        'keeper authorised',
        signer !== undefined && (same(owner, signer) || same(operator, signer)),
        signer === undefined
          ? 'no signer'
          : same(operator, signer)
            ? `signer is the operator ${operator}`
            : same(owner, signer)
              ? `signer is the owner ${owner} (no separation)`
              : `signer ${signer} is neither owner ${owner} nor operator ${operator}`,
      );
      check(
        'owner separated from keeper',
        signer !== undefined && !same(owner, signer),
        same(owner, signer ?? '')
          ? 'owner == keeper: a stolen keeper key also owns the contract. Deploy from a cold key and set OPERATOR_ADDRESS'
          : `owner ${owner}, keeper ${signer ?? 'none'}`,
      );
    } catch (err) {
      const message = err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err);
      check('contract not paused', false, message);
      check('keeper authorised', false, message);
      check('owner separated from keeper', false, message);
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
    check('policy caps inside the approved limits', false, err instanceof Error ? err.message : String(err));
  }

  if (cfg.flashLiquidator === undefined) {
    skip('contract code present', 'deploy first');
    skip('constructor values match the deploy record', 'deploy first');
    skip('owner can pay for a pause', 'deploy first');
    skip('operator can pay for gas', 'deploy first');
    skip('liquidate estimateGas from the operator', 'deploy first');
    skip('a stranger is refused by liquidate', 'deploy first');
  } else {
    const contract = cfg.flashLiquidator;
    // loadConfig refuses an empty endpoint list, so the first one always exists.
    const rpcUrl = cfg.rpcUrls[0] ?? '';

    try {
      const code = await client.getCode({ address: contract });
      const bytes = code === undefined ? 0 : Math.max(0, (code.length - 2) / 2);
      check('contract code present', bytes > 0, `${bytes} bytecode bytes at ${contract}`);
    } catch (err) {
      check('contract code present', false, err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err));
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
      const mismatches = wiringMismatches([
        { label: 'owner', actual: ownerRead, expected: cfg.ownerAddress },
        { label: 'operator', actual: operatorRead, expected: cfg.operatorAddress },
        { label: 'vault', actual: vaultRead, expected: BALANCER_VAULT },
        { label: 'pool', actual: poolRead, expected: cfg.poolAddress },
        { label: 'router', actual: routerRead, expected: cfg.swapRouter },
        { label: 'oracle', actual: oracleRead, expected: cfg.oracle },
        { label: 'minProfitBps', actual: floorRead.toString(), expected: String(cfg.profitFloorBps) },
      ]);
      check(
        'constructor values match the deploy record',
        mismatches.length === 0,
        mismatches.length === 0
          ? `owner ${ownerRead}, operator ${operatorRead}, vault ${vaultRead}, pool ${poolRead}, router ${routerRead}, oracle ${oracleRead}, floor ${floorRead.toString()} bps (keeper ${cfg.profitFloorBps})`
          : mismatches.join('; '),
      );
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
        check(
          'owner can pay for a pause',
          balance > 0n,
          balance > 0n
            ? `${formatEther(balance)} ETH at ${owner}`
            : `${owner} holds 0 ETH on ${entry.name}, so the cold owner cannot send the pause or revoke the key split depends on — send about 0.0005 ETH`,
        );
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
        check('operator can pay for gas', balance > 0n, `${formatEther(balance)} ETH at ${operator}`);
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
            {
              collateralAsset: cfg.weth,
              debtAsset: USDC,
              user: operator,
              debtToCover: 1_000_000n,
              swapPath,
              deadline: BigInt(Math.floor(Date.now() / 1000) + 900),
            },
          ],
        });
      } catch (err) {
        check('liquidate estimateGas from the operator', false, `cannot encode the call: ${err instanceof Error ? err.message : String(err)}`);
      }

      if (data !== undefined) {
        const estimate = await rpcCall(rpcUrl, 'eth_estimateGas', [{ from: operator, to: contract, data }]);
        if (estimate.ok) {
          const gas = typeof estimate.result === 'string' ? BigInt(estimate.result).toString() : 'unknown';
          check('liquidate estimateGas from the operator', true, `${gas} gas from ${operator} — no key, no send`);
        } else {
          const kind = classifyLiquidateRevert(estimate.data);
          const why = estimate.message ?? 'no message';
          if (kind === 'not-operator') {
            check('liquidate estimateGas from the operator', false, `${operator} is not the operator on chain — liquidate reverts NotOperator`);
          } else if (kind === 'paused') {
            check('liquidate estimateGas from the operator', false, 'the contract is paused, so no liquidation can run — see the paused line above');
          } else if (kind === 'expired') {
            check('liquidate estimateGas from the operator', false, 'the call was refused as expired, which means the encoding is wrong');
          } else if (kind === 'unknown') {
            check('liquidate estimateGas from the operator', false, `the RPC returned no revert data (${why}), so the operator cannot be proven — use another endpoint`);
          } else {
            check('liquidate estimateGas from the operator', true, `revert from the protocol step (${why}), not an authorisation refusal — the operator reaches liquidate`);
          }
        }

        const stranger = await rpcCall(rpcUrl, 'eth_call', [{ from: STRANGER, to: contract, data }, 'latest']);
        if (stranger.ok) {
          check('a stranger is refused by liquidate', false, `${STRANGER} can call liquidate — stop and do not fund this contract`);
        } else {
          const kind = classifyLiquidateRevert(stranger.data);
          check(
            'a stranger is refused by liquidate',
            kind === 'not-operator',
            kind === 'not-operator'
              ? `NotOperator for ${STRANGER}`
              : kind === 'unknown'
                ? 'the RPC returned no revert data, so the guard cannot be proven'
                : `refused as ${kind}, not NotOperator (${stranger.message ?? 'no message'})`,
          );
        }
      }
    }
  }

  // The deploy is the only moment DEPLOY_KEY should exist. Once a contract is on
  // chain, leaving it set keeps a cold key in the host that runs the keeper.
  const residue = assessDeployKeyResidue({
    deployed: cfg.flashLiquidator !== undefined,
    deployKeySet: (process.env.DEPLOY_KEY ?? '').trim() !== '',
  });
  check('cold deploy key removed', residue.ok, residue.detail);

  // --- Wiring -------------------------------------------------------------------
  check(
    'contract wiring',
    cfg.poolAddress.toLowerCase() === entry.pool.toLowerCase() && bytecode.length > 2,
    `vault ${BALANCER_VAULT}, pool ${cfg.poolAddress}, router ${cfg.swapRouter}` +
      (cfg.poolAddress.toLowerCase() === entry.pool.toLowerCase() ? '' : ` — expected the ${entry.name} pool ${entry.pool}`),
  );
  check('dry run by default', cfg.dryRun, cfg.dryRun ? 'DRY_RUN=true' : 'DRY_RUN=false (live sends)');
  check(
    'gas limit covers measured liquidations',
    cfg.gasLimit >= 2_093_919n,
    `${cfg.gasLimit.toString()} gas vs 2,093,919 measured median`,
  );
  const width = Math.max(...checks.map((entry) => entry.name.length));
  for (const entry of checks) {
    const label = entry.ok ? (entry.skipped === true ? 'SKIP' : 'PASS') : 'FAIL';
    console.log(`${label}  ${entry.name.padEnd(width)}  ${entry.detail}`);
  }

  const verdict = readinessSummary(checks);
  const failed = checks.filter((entry) => !entry.ok);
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
