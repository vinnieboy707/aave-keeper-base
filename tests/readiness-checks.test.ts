// PURPOSE: Test file that checks readiness checks.test for aave-keeper-base.
/**
 * Direct tests for every one of the 40 named readiness checks.
 *
 * Each check's decision lives in a pure row rule in `src/readiness.ts` and
 * `scripts/preflight.ts` prints that rule. These tests pass pure inputs only:
 * no network, no keys, no chain reads. A broken comparison or verdict flips one
 * of these assertions.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { alertChannelCount, alertConfigFromEnv } from '../src/alerts.js';
import { ARBITRUM_CHAIN_ID, chainEntry } from '../src/chains.js';
import { assessRoles } from '../src/config.js';
import { mainnetPreflightEnv } from '../src/finish-plan.mjs';
import {
  APPROVED_LIMITS,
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
  contractWiringRow,
  dryRunRow,
  errorSelector,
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
  readinessSummary,
  rolesConfiguredRow,
  sanctionsListRow,
  secretFilePermissionsRow,
  signerIsOperatorRow,
  signerKeyRow,
  strangerRefusalRow,
} from '../src/readiness.js';

const OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
const OTHER = '0x000000000000000000000000000000000000dEaD';
const POOL = '0xa238dd80c259a72e81d7e4664a9801593f98d1c5';
const BYTECODE = '0x6080';

const GOOD_POLICY = {
  requirePayoutVerification: true,
  tipShareBps: 100,
  maxTipShareBps: 500,
  requireFlashFunding: true,
  minBonusBps: 10,
  maxGasUsd: 50,
};

test('check 1 policy loads: a loaded policy passes and a load error fails', () => {
  const ok = policyLoadsRow({ policy: { version: 1, maxGasUsd: 50 }, digest: 'abc123' });
  assert.deepEqual(ok, { name: 'policy loads', ok: true, detail: 'digest abc123, 2 rules' });
  const failed = policyLoadsRow({ error: 'policy file not found: policy.json' });
  assert.equal(failed.name, 'policy loads');
  assert.equal(failed.ok, false);
  assert.match(failed.detail, /policy file not found/);
});

test('check 2 payout verification required: false fails the row', () => {
  const rows = policyLimitRows({ ...GOOD_POLICY, requirePayoutVerification: false });
  const row = rows.find((entry) => entry.name === 'payout verification required');
  assert.ok(row !== undefined);
  assert.equal(row.ok, false);
  assert.equal(row.detail, 'policy.requirePayoutVerification');
  const good = policyLimitRows(GOOD_POLICY).find((entry) => entry.name === 'payout verification required');
  assert.equal(good?.ok, true);
});

test('check 3 tip share is inside its cap: one bps over fails and the boundary passes', () => {
  const over = policyLimitRows({ ...GOOD_POLICY, tipShareBps: 501, maxTipShareBps: 500 }).find(
    (entry) => entry.name === 'tip share is inside its cap',
  );
  assert.ok(over !== undefined);
  assert.equal(over.ok, false);
  assert.equal(over.detail, '501 <= 500 bps');
  const atCap = policyLimitRows({ ...GOOD_POLICY, tipShareBps: 500, maxTipShareBps: 500 }).find(
    (entry) => entry.name === 'tip share is inside its cap',
  );
  assert.equal(atCap?.ok, true);
});

test('check 4 flash funding required: false fails the row', () => {
  const row = policyLimitRows({ ...GOOD_POLICY, requireFlashFunding: false }).find(
    (entry) => entry.name === 'flash funding required',
  );
  assert.ok(row !== undefined);
  assert.equal(row.ok, false);
  assert.equal(row.detail, 'live sends must use a flash loan');
  assert.equal(policyLimitRows(GOOD_POLICY).find((entry) => entry.name === 'flash funding required')?.ok, true);
});

test('check 5 bonus floor set: the loose-profit rule passes only with no bonus floor', () => {
  const row = policyLimitRows({ ...GOOD_POLICY, minBonusBps: 0 }).find((entry) => entry.name === 'bonus floor set');
  assert.ok(row !== undefined);
  assert.equal(row.ok, true);
  assert.match(row.detail, /0 bps \(no bonus floor/);
  const bad = policyLimitRows({ ...GOOD_POLICY, minBonusBps: 1 }).find((entry) => entry.name === 'bonus floor set');
  assert.equal(bad?.ok, false);
});

test('check 6 gas ceiling set: zero fails and a positive ceiling passes', () => {
  const row = policyLimitRows({ ...GOOD_POLICY, maxGasUsd: 0 }).find((entry) => entry.name === 'gas ceiling set');
  assert.ok(row !== undefined);
  assert.equal(row.ok, false);
  assert.equal(row.detail, '0 USD');
  const good = policyLimitRows({ ...GOOD_POLICY, maxGasUsd: 0.01 }).find((entry) => entry.name === 'gas ceiling set');
  assert.equal(good?.ok, true);
});

test('check 7 alert configuration: zero channels and a config error both fail', () => {
  const none = alertConfigurationRow({ channels: 0 });
  assert.equal(none.name, 'alert configuration');
  assert.equal(none.ok, false);
  assert.equal(none.detail, 'no alert channel configured');
  const one = alertConfigurationRow({ channels: 1 });
  assert.equal(one.ok, true);
  assert.equal(one.detail, '1 channel(s)');
  const broken = alertConfigurationRow({ error: 'TELEGRAM_BOT_TOKEN is set without TELEGRAM_CHAT_ID' });
  assert.equal(broken.ok, false);
  assert.match(broken.detail, /TELEGRAM_CHAT_ID/);
});

test('check 7 alert configuration passes on the host mainnet preflight env used by gate:100 and status:mainnet', () => {
  const url = 'https://ethereum-rpc.publicnode.com';
  const host = {
    CHAIN_ID: '8453',
    OWNER_ADDRESS: OTHER,
    ALERT_NTFY_URL: 'https://example.invalid',
    ALERT_NTFY_TOPIC: 'a-private-host-topic',
  };
  const env = mainnetPreflightEnv(host, url);
  assert.equal(env.CHAIN_ID, '1');
  assert.equal(env.RPC_URL, url);
  assert.equal(env.DRY_RUN, 'true');
  assert.equal(env.OWNER_ADDRESS, OWNER);
  assert.equal(env.OPERATOR_ADDRESS, OPERATOR);
  const row = alertConfigurationRow({ channels: alertChannelCount(alertConfigFromEnv(env)) });
  assert.equal(row.name, 'alert configuration');
  assert.equal(row.ok, true, 'a host with its own alert channel must pass the alert configuration row');
  assert.equal(row.detail, '1 channel(s)');
  const alert = alertConfigFromEnv(env);
  assert.equal(alert.ntfyUrl, 'https://example.invalid');
  assert.equal(alert.ntfyTopic, 'a-private-host-topic', 'the host alert channel is passed through unchanged');
  assert.throws(() => mainnetPreflightEnv({ ALERT_NTFY_URL: 'https://example.invalid' }, url), /ALERT_NTFY_TOPIC/);
  const gate = readFileSync('scripts/gate-100.mjs', 'utf8');
  const status = readFileSync('scripts/mainnet-status.mjs', 'utf8');
  assert.match(gate, /mainnetPreflightEnv\(process\.env, rpcUrl\)/, 'gate:100 must run preflight with the mainnet env');
  assert.match(status, /mainnetPreflightEnv\(process\.env, rpcUrl\)/, 'status:mainnet must run preflight with the mainnet env');
});

test('check 8 sanctions list: an empty list fails when screening is on and screening off passes', () => {
  const empty = sanctionsListRow({ screening: true, size: 0, digest: 'abc' });
  assert.equal(empty.name, 'sanctions list');
  assert.equal(empty.ok, false);
  const loaded = sanctionsListRow({ screening: true, size: 2, digest: 'abc' });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.detail, '2 addresses, digest abc');
  const off = sanctionsListRow({ screening: false });
  assert.equal(off.ok, true);
  assert.equal(off.detail, 'screening off');
  const broken = sanctionsListRow({ screening: true, error: 'sanctions file missing' });
  assert.equal(broken.ok, false);
  assert.match(broken.detail, /sanctions file missing/);
});

test('check 9 policy state not halted: a halted state fails and names the reason', () => {
  const clear = policyStateRow(false);
  assert.equal(clear.name, 'policy state not halted');
  assert.equal(clear.ok, true);
  assert.equal(clear.detail, 'clear');
  const halted = policyStateRow(true, 'repeated failures');
  assert.equal(halted.ok, false);
  assert.equal(halted.detail, 'halted: repeated failures');
  assert.equal(policyStateRow(true).detail, 'halted: unknown');
});

test('check 10 kill switch clear: a STOP file fails', () => {
  const clear = killSwitchRow(false);
  assert.equal(clear.name, 'kill switch clear');
  assert.equal(clear.ok, true);
  assert.equal(clear.detail, 'no STOP file');
  const stopped = killSwitchRow(true);
  assert.equal(stopped.ok, false);
  assert.equal(stopped.detail, 'STOP file present');
});

test('check 11 secret file permissions: a group-readable file fails and names the mode', () => {
  const ok = secretFilePermissionsRow([]);
  assert.equal(ok.name, 'secret file permissions');
  assert.equal(ok.ok, true);
  assert.equal(ok.detail, '.env is owner-only or absent');
  const bad = secretFilePermissionsRow([{ file: '.env', mode: 0o644 }]);
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /\.env is mode 644 — run chmod 600/);
});

test('check 12 audit chain intact: broken, legacy, absent and present trails are judged separately', () => {
  const fine = auditChainRow({
    audit: { ok: true, lines: 3 },
    stateExists: true,
    auditPath: 'audit.jsonl',
    statePath: 'policy-state.json',
  });
  assert.equal(fine.name, 'audit chain intact');
  assert.equal(fine.ok, true);
  assert.equal(fine.detail, '3 line(s), hash-linked');

  const broken = auditChainRow({
    audit: { ok: false, lines: 2, reason: 'line 2 was modified after it was written' },
    stateExists: false,
    auditPath: 'audit.jsonl',
    statePath: 'policy-state.json',
  });
  assert.equal(broken.ok, false);
  assert.match(broken.detail, /broken at line 2 was modified/);

  const legacy = auditChainRow({
    audit: { ok: false, lines: 1, reason: 'line 1 has seq undefined, expected 1' },
    stateExists: true,
    auditPath: 'audit.jsonl',
    statePath: 'policy-state.json',
  });
  assert.equal(legacy.ok, false);
  assert.match(legacy.detail, /audit log predates the chain/);

  const freshAbsent = auditChainRow({
    audit: { ok: true, lines: 0, missing: true },
    stateExists: false,
    auditPath: 'audit.jsonl',
    statePath: 'policy-state.json',
  });
  assert.equal(freshAbsent.ok, true);
  assert.match(freshAbsent.detail, /no audit log yet/);

  const lost = auditChainRow({
    audit: { ok: true, lines: 0, missing: true },
    stateExists: true,
    auditPath: 'audit.jsonl',
    statePath: 'policy-state.json',
  });
  assert.equal(lost.ok, false);
  assert.match(lost.detail, /no audit line at audit\.jsonl but policy-state\.json exists/);
});

test('check 13 contract artifact: empty bytecode fails and real bytecode passes', () => {
  const empty = contractArtifactRow('0x');
  assert.equal(empty.name, 'contract artifact');
  assert.equal(empty.ok, false);
  assert.equal(empty.detail, '0 bytecode bytes');
  const full = contractArtifactRow(BYTECODE);
  assert.equal(full.ok, true);
  assert.equal(full.detail, '2 bytecode bytes');
});

test('check 14 payout event in ABI: the event present passes and absent fails', () => {
  const present = payoutEventRow(true);
  assert.equal(present.name, 'payout event in ABI');
  assert.equal(present.ok, true);
  assert.equal(present.detail, 'Liquidated event present');
  const absent = payoutEventRow(false);
  assert.equal(absent.ok, false);
  assert.match(absent.detail, /no Liquidated event/);
});

test('check 15 keeper ABI matches the compiled artifact: drift fails and empty drift passes', () => {
  const ok = keeperAbiRow([], 5);
  assert.equal(ok.name, 'keeper ABI matches the compiled artifact');
  assert.equal(ok.ok, true);
  assert.equal(ok.detail, '5 artifact functions, every one in the keeper ABI');
  const drift = keeperAbiRow(['swap is in the keeper ABI, not in the artifact'], 5);
  assert.equal(drift.ok, false);
  assert.match(drift.detail, /swap is in the keeper ABI/);
});

test('check 16 chain is ethereum mainnet: a wrong chain id fails', () => {
  const good = chainMainnetRow('ethereum', 1, 1);
  assert.equal(good.name, 'chain is ethereum mainnet');
  assert.equal(good.ok, true);
  assert.equal(good.detail, 'chain 1, configured 1');
  const wrong = chainMainnetRow('ethereum', 8453, 1);
  assert.equal(wrong.ok, false);
  assert.equal(wrong.name, 'chain is ethereum mainnet');
});

test('check 17 signer key: a load error or no key fails and a loaded key passes', () => {
  const error = signerKeyRow({ error: 'keystore password wrong', hasPrivateKey: true });
  assert.equal(error.name, 'signer key');
  assert.equal(error.ok, false);
  assert.equal(error.detail, 'keystore password wrong');
  const missing = signerKeyRow({ hasPrivateKey: false });
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /no signing source/);
  const loaded = signerKeyRow({ hasPrivateKey: true, address: OPERATOR, source: 'keystore' });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.detail, `loaded from keystore, address ${OPERATOR}`);
});

test('check 18 keeper funded: exactly at the floor passes and one wei short fails', () => {
  const floor = 5_000_000_000_000_000n;
  const ok = keeperFundedRow({ balanceWei: floor, requiredWei: floor, address: OPERATOR, chainName: 'ethereum' });
  assert.equal(ok.name, 'keeper funded');
  assert.equal(ok.ok, true);
  const short = keeperFundedRow({
    balanceWei: floor - 1n,
    requiredWei: floor,
    address: OPERATOR,
    chainName: 'ethereum',
  });
  assert.equal(short.ok, false);
  assert.match(short.detail, /short 0\.000000000000000001 ETH/);
});

test('check 19 flash liquidator configured: unset fails and a set address passes', () => {
  const unset = flashLiquidatorRow(undefined, undefined);
  assert.equal(unset.name, 'flash liquidator configured');
  assert.equal(unset.ok, false);
  assert.equal(unset.detail, 'FLASH_LIQUIDATOR is not set (deploy first)');
  const set = flashLiquidatorRow(OPERATOR, 'environment');
  assert.equal(set.ok, true);
  assert.equal(set.detail, `${OPERATOR} (from environment)`);
  assert.match(flashLiquidatorRow(OPERATOR, undefined).detail, /an unreported layer/);
});

test('check 19 flash liquidator configured: the zero placeholder fails, never green', () => {
  const zero = flashLiquidatorRow('0x0000000000000000000000000000000000000000', 'the chain entry in src/chains.ts');
  assert.equal(zero.name, 'flash liquidator configured');
  assert.equal(zero.ok, false);
  assert.match(zero.detail, /the zero placeholder .*no FlashLiquidator is deployed/);
});

test('check 20 roles configured: each bad role assessment fails and a valid split passes', () => {
  const good = rolesConfiguredRow({
    roles: assessRoles({ owner: OWNER, operator: OPERATOR, signer: OPERATOR }),
    owner: OWNER,
    operator: OPERATOR,
    signer: OPERATOR,
  });
  assert.equal(good.name, 'roles configured');
  assert.equal(good.ok, true);
  assert.equal(good.detail, `owner ${OWNER}, operator ${OPERATOR}`);

  const noOwner = assessRoles({ operator: OPERATOR, signer: OPERATOR });
  assert.equal(
    rolesConfiguredRow({ roles: noOwner, operator: OPERATOR, signer: OPERATOR }).ok,
    false,
  );
  assert.match(rolesConfiguredRow({ roles: noOwner }).detail, /OWNER_ADDRESS is not configured/);

  const noOperator = assessRoles({ owner: OWNER, signer: OWNER });
  assert.equal(rolesConfiguredRow({ roles: noOperator, owner: OWNER, signer: OWNER }).ok, false);

  const same = assessRoles({ owner: OPERATOR, operator: OPERATOR, signer: OPERATOR });
  assert.equal(rolesConfiguredRow({ roles: same, owner: OPERATOR, operator: OPERATOR }).ok, false);
  assert.match(rolesConfiguredRow({ roles: same, owner: OPERATOR, operator: OPERATOR }).detail, /same address/);

  const stranger = assessRoles({ owner: OWNER, operator: OPERATOR, signer: OTHER });
  assert.equal(rolesConfiguredRow({ roles: stranger, owner: OWNER, operator: OPERATOR, signer: OTHER }).ok, false);
  assert.match(
    rolesConfiguredRow({ roles: stranger, owner: OWNER, operator: OPERATOR, signer: OTHER }).detail,
    /neither the configured owner nor the configured operator/,
  );

  const signerOwner = rolesConfiguredRow({
    roles: assessRoles({ owner: OWNER, operator: OPERATOR, signer: OWNER }),
    owner: OWNER,
    operator: OPERATOR,
    signer: OWNER,
  });
  assert.equal(signerOwner.ok, true);
  assert.match(signerOwner.detail, /\(signer is the owner\)/);
});

test('check 21 contract not paused: paused fails and unpaused passes', () => {
  const ok = contractNotPausedRow(false);
  assert.equal(ok.name, 'contract not paused');
  assert.equal(ok.ok, true);
  assert.equal(ok.detail, 'unpaused');
  const paused = contractNotPausedRow(true);
  assert.equal(paused.ok, false);
  assert.match(paused.detail, /paused by the owner/);
});

test('check 22 contract owner matches OWNER_ADDRESS: mismatch fails, unset passes, case is ignored', () => {
  const mismatch = contractOwnerRow(OWNER, OTHER);
  assert.equal(mismatch.name, 'contract owner matches OWNER_ADDRESS');
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.detail, /on-chain owner is .*configured owner is/);
  const same = contractOwnerRow(OWNER, OWNER.toLowerCase());
  assert.equal(same.ok, true);
  assert.equal(same.detail, OWNER);
  const unset = contractOwnerRow(OWNER, undefined);
  assert.equal(unset.ok, true);
  assert.match(unset.detail, /no OWNER_ADDRESS configured/);
});

test('check 23 contract operator matches OPERATOR_ADDRESS: mismatch fails, unset passes, case is ignored', () => {
  const mismatch = contractOperatorRow(OPERATOR, OTHER);
  assert.equal(mismatch.name, 'contract operator matches OPERATOR_ADDRESS');
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.detail, /on-chain operator is .*configured operator is/);
  const same = contractOperatorRow(OPERATOR, OPERATOR.toLowerCase());
  assert.equal(same.ok, true);
  assert.equal(same.detail, OPERATOR);
  const unset = contractOperatorRow(OPERATOR, undefined);
  assert.equal(unset.ok, true);
  assert.match(unset.detail, /no OPERATOR_ADDRESS configured/);
});

test('check 24 signer is the contract operator: a different signer or none fails', () => {
  const missing = signerIsOperatorRow(undefined, OPERATOR);
  assert.equal(missing.name, 'signer is the contract operator');
  assert.equal(missing.ok, false);
  assert.equal(missing.detail, 'no signer');
  const same = signerIsOperatorRow(OPERATOR, OPERATOR.toLowerCase());
  assert.equal(same.ok, true);
  assert.equal(same.detail, `operator() = ${OPERATOR.toLowerCase()}, the signing key`);
  const wrong = signerIsOperatorRow(OTHER, OPERATOR);
  assert.equal(wrong.ok, false);
  assert.match(wrong.detail, /every send would revert NotOperator/);
});

test('check 25 keeper authorised: operator, owner, none and stranger are all judged', () => {
  assert.equal(keeperAuthorisedRow(undefined, OWNER, OPERATOR).ok, false);
  assert.equal(keeperAuthorisedRow(undefined, OWNER, OPERATOR).detail, 'no signer');
  const operator = keeperAuthorisedRow(OPERATOR, OWNER, OPERATOR.toLowerCase());
  assert.equal(operator.name, 'keeper authorised');
  assert.equal(operator.ok, true);
  assert.match(operator.detail, /signer is the operator/);
  const owner = keeperAuthorisedRow(OWNER, OWNER, OPERATOR);
  assert.equal(owner.ok, true);
  assert.match(owner.detail, /no separation/);
  const stranger = keeperAuthorisedRow(OTHER, OWNER, OPERATOR);
  assert.equal(stranger.ok, false);
  assert.match(stranger.detail, /is neither owner .* nor operator/);
});

test('check 26 owner separated from keeper: same address or no signer fails', () => {
  const same = ownerSeparatedRow(OWNER, OWNER.toLowerCase());
  assert.equal(same.name, 'owner separated from keeper');
  assert.equal(same.ok, false);
  assert.match(same.detail, /owner == keeper/);
  const none = ownerSeparatedRow(undefined, OWNER);
  assert.equal(none.ok, false);
  assert.equal(none.detail, `owner ${OWNER}, keeper none`);
  const split = ownerSeparatedRow(OPERATOR, OWNER);
  assert.equal(split.ok, true);
  assert.equal(split.detail, `owner ${OWNER}, keeper ${OPERATOR}`);
});

test('check 27 per-trade cap is $5,000,000: one dollar over fails and the limit passes', () => {
  const ok = capCeilings({ ...APPROVED_LIMITS }).find((row) => row.key === 'maxDebtToCoverUsd');
  assert.equal(ok?.label, 'per-trade cap is $5,000,000');
  assert.equal(ok?.ok, true);
  const over = capCeilings({ ...APPROVED_LIMITS, maxDebtToCoverUsd: APPROVED_LIMITS.maxDebtToCoverUsd + 1 }).find(
    (row) => row.key === 'maxDebtToCoverUsd',
  );
  assert.equal(over?.ok, false);
});

test('check 28 daily repayment cap is $25,000,000: one dollar over fails and the limit passes', () => {
  const ok = capCeilings({ ...APPROVED_LIMITS }).find((row) => row.key === 'maxDailyRepayUsd');
  assert.equal(ok?.label, 'daily repayment cap is $25,000,000');
  assert.equal(ok?.ok, true);
  const over = capCeilings({ ...APPROVED_LIMITS, maxDailyRepayUsd: APPROVED_LIMITS.maxDailyRepayUsd + 1 }).find(
    (row) => row.key === 'maxDailyRepayUsd',
  );
  assert.equal(over?.ok, false);
});

test('check 29 gas price ceiling is 50 gwei: above the limit fails and the limit passes', () => {
  const ok = capCeilings({ ...APPROVED_LIMITS }).find((row) => row.key === 'maxGasPriceGwei');
  assert.equal(ok?.label, 'gas price ceiling is 50 gwei');
  assert.equal(ok?.ok, true);
  const over = capCeilings({ ...APPROVED_LIMITS, maxGasPriceGwei: APPROVED_LIMITS.maxGasPriceGwei + 0.001 }).find(
    (row) => row.key === 'maxGasPriceGwei',
  );
  assert.equal(over?.ok, false);
});

test('check 30 tip ceiling is 15 gwei: above the limit fails and the limit passes', () => {
  const ok = capCeilings({ ...APPROVED_LIMITS }).find((row) => row.key === 'maxPriorityFeeGwei');
  assert.equal(ok?.label, 'tip ceiling is 15 gwei');
  assert.equal(ok?.ok, true);
  const over = capCeilings({ ...APPROVED_LIMITS, maxPriorityFeeGwei: APPROVED_LIMITS.maxPriorityFeeGwei + 0.001 }).find(
    (row) => row.key === 'maxPriorityFeeGwei',
  );
  assert.equal(over?.ok, false);
});

test('check 31 contract code present: missing code fails and bytecode passes', () => {
  const none = contractCodePresentRow(undefined, OPERATOR);
  assert.equal(none.name, 'contract code present');
  assert.equal(none.ok, false);
  assert.equal(none.detail, `0 bytecode bytes at ${OPERATOR}`);
  const empty = contractCodePresentRow('0x', OPERATOR);
  assert.equal(empty.ok, false);
  const code = contractCodePresentRow(BYTECODE, OPERATOR);
  assert.equal(code.ok, true);
  assert.equal(code.detail, `2 bytecode bytes at ${OPERATOR}`);
});

test('check 31 contract code present: Arbitrum zero placeholder fails loudly and is not skipped', () => {
  const arbitrum = chainEntry(ARBITRUM_CHAIN_ID);
  const row = contractCodePresentRow(undefined, '0x0000000000000000000000000000000000000000', arbitrum.name);
  assert.equal(row.name, 'contract code present');
  assert.equal(row.ok, false);
  assert.equal('skipped' in row, false, 'the row must not be marked skipped');
  assert.match(row.detail, /arbitrum: the FlashLiquidator address is the zero placeholder/);
  assert.match(row.detail, /no contract is deployed yet/);
  const verdict = readinessSummary([row]);
  assert.equal(verdict.state, 'FAIL');
  assert.equal(verdict.failed, 1);
  assert.equal(verdict.passed, 0);
  assert.equal(verdict.skipped, 0);
});

test('check 32 constructor values match the deploy record: a mismatch fails and clean values pass', () => {
  const values = [
    { label: 'owner', actual: OWNER, expected: OWNER.toLowerCase() },
    { label: 'minProfitBps', actual: '10', expected: '10' },
  ];
  const ok = constructorValuesRow(values, 'owner and floor match');
  assert.equal(ok.name, 'constructor values match the deploy record');
  assert.equal(ok.ok, true);
  assert.equal(ok.detail, 'owner and floor match');
  const bad = constructorValuesRow(
    [
      { label: 'owner', actual: OWNER, expected: OWNER.toLowerCase() },
      { label: 'pool', actual: OPERATOR, expected: OTHER },
    ],
    'owner and floor match',
  );
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /pool: on chain .*configured/);
});

test('check 33 owner can pay for a pause: zero ETH fails and any ETH passes', () => {
  const empty = ownerCanPayRow(OWNER, 0n, 'ethereum');
  assert.equal(empty.name, 'owner can pay for a pause');
  assert.equal(empty.ok, false);
  assert.match(empty.detail, /holds 0 ETH on ethereum/);
  const funded = ownerCanPayRow(OWNER, 1n, 'ethereum');
  assert.equal(funded.ok, true);
  assert.equal(funded.detail, `0.000000000000000001 ETH at ${OWNER}`);
});

test('check 34 operator can pay for gas: zero ETH fails and any ETH passes', () => {
  const empty = operatorCanPayRow(OPERATOR, 0n);
  assert.equal(empty.name, 'operator can pay for gas');
  assert.equal(empty.ok, false);
  assert.equal(empty.detail, `0 ETH at ${OPERATOR}`);
  const funded = operatorCanPayRow(OPERATOR, 1n);
  assert.equal(funded.ok, true);
  assert.equal(funded.detail, `0.000000000000000001 ETH at ${OPERATOR}`);
});

test('check 35 liquidate estimateGas from the operator: success and a protocol revert pass, auth faults fail', () => {
  const ok = operatorEstimateRow(OPERATOR, { ok: true, result: '0x2625a0' });
  assert.equal(ok.name, 'liquidate estimateGas from the operator');
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /2500000 gas from/);
  assert.equal(operatorEstimateRow(OPERATOR, { ok: false, data: errorSelector('NotOperator()') }).ok, false);
  assert.equal(operatorEstimateRow(OPERATOR, { ok: false, data: errorSelector('Paused()') }).ok, false);
  assert.equal(operatorEstimateRow(OPERATOR, { ok: false, data: errorSelector('DeadlineExpired()') }).ok, false);
  assert.equal(operatorEstimateRow(OPERATOR, { ok: false, data: '0x' }).ok, false);
  const protocol = operatorEstimateRow(OPERATOR, {
    ok: false,
    data: errorSelector('SomeProtocolError(uint256)'),
    message: 'execution reverted',
  });
  assert.equal(protocol.ok, true);
  assert.match(protocol.detail, /revert from the protocol step/);
  // FlashLiquidator's own caps and gates are not a protocol revert: a dry call
  // stopped by one of them fails the row and names the contract error.
  for (const signature of [
    'GasCapUnset()',
    'GasPriceAboveCap(uint256,uint256)',
    'CapUnset(address)',
    'AboveTradeCap(uint256,uint256)',
  ]) {
    const blocked = operatorEstimateRow(OPERATOR, {
      ok: false,
      data: errorSelector(signature),
      message: 'execution reverted',
    });
    assert.equal(blocked.ok, false, `${signature} must fail the estimate row`);
    assert.match(
      blocked.detail,
      new RegExp(`the contract refused the call with ${signature.slice(0, signature.indexOf('('))} `),
      `the FAIL detail must name ${signature}`,
    );
  }
});

test('check 35 liquidate estimateGas from the operator: the universal contract BorrowerHealthy health gate passes', () => {
  // The universal FlashLiquidator (Base 0x1120…9d91, Arbitrum 0xed36…0fa) reads
  // the probe borrower's health before calling the pool. The preflight probe
  // uses the operator address as the borrower, which has no debt, so the
  // contract answers BorrowerHealthy. That revert comes after onlyKeeper and
  // the encoding, so it proves the operator reaches liquidate, like a protocol
  // revert on the older v4 mainnet contract.
  const healthy = operatorEstimateRow(OPERATOR, {
    ok: false,
    data: errorSelector('BorrowerHealthy(address,uint256)'),
    message: 'execution reverted',
  });
  assert.equal(healthy.ok, true, 'BorrowerHealthy from the healthy probe borrower must pass the row');
  assert.match(healthy.detail, /BorrowerHealthy/);
  assert.match(healthy.detail, /operator reaches liquidate/);
});

test('check 36 a stranger is refused by liquidate: only a NotOperator revert passes', () => {
  const refused = strangerRefusalRow(OTHER, { ok: false, data: errorSelector('NotOperator()'), message: 'reverted' });
  assert.equal(refused.name, 'a stranger is refused by liquidate');
  assert.equal(refused.ok, true);
  assert.match(refused.detail, /NotOperator for/);
  assert.equal(strangerRefusalRow(OTHER, { ok: false, data: errorSelector('Paused()') }).ok, false);
  assert.equal(strangerRefusalRow(OTHER, { ok: false, data: '0x' }).ok, false);
  assert.equal(strangerRefusalRow(OTHER, { ok: true, result: '0x' }).ok, false);
});

test('check 37 cold deploy key removed: only a deployed contract with DEPLOY_KEY left fails', () => {
  const absent = coldDeployKeyRow(true, false);
  assert.equal(absent.name, 'cold deploy key removed');
  assert.equal(absent.ok, true);
  assert.match(absent.detail, /DEPLOY_KEY is absent/);
  const waiting = coldDeployKeyRow(false, true);
  assert.equal(waiting.ok, true);
  assert.match(waiting.detail, /still needed/);
  const residue = coldDeployKeyRow(true, true);
  assert.equal(residue.ok, false);
  assert.match(residue.detail, /still set after the deploy/);
});

test('check 38 contract wiring: a pool mismatch or missing bytecode fails', () => {
  const input = { poolAddress: POOL, expectedPool: POOL.toUpperCase().replace('0X', '0x'), chainName: 'ethereum', vault: OTHER, swapRouter: OWNER, bytecode: BYTECODE };
  const ok = contractWiringRow(input);
  assert.equal(ok.name, 'contract wiring');
  assert.equal(ok.ok, true);
  assert.equal(ok.detail, `vault ${OTHER}, pool ${POOL}, router ${OWNER}`);
  const wrongPool = contractWiringRow({ ...input, expectedPool: OTHER });
  assert.equal(wrongPool.ok, false);
  assert.match(wrongPool.detail, /expected the ethereum pool/);
  const noCode = contractWiringRow({ ...input, bytecode: '0x' });
  assert.equal(noCode.ok, false);
});

test('check 39 dry run by default: live mode fails and dry run passes', () => {
  const ok = dryRunRow(true);
  assert.equal(ok.name, 'dry run by default');
  assert.equal(ok.ok, true);
  assert.equal(ok.detail, 'DRY_RUN=true');
  const live = dryRunRow(false);
  assert.equal(live.ok, false);
  assert.equal(live.detail, 'DRY_RUN=false (live sends)');
});

test('check 40 gas limit covers measured liquidations: one gas below the policy ceiling fails and the ceiling passes', () => {
  const ok = gasLimitRow(2_500_000n);
  assert.equal(ok.name, 'gas limit covers measured liquidations');
  assert.equal(ok.ok, true);
  assert.equal(
    ok.detail,
    '2500000 gas vs 2,500,000 policy ceiling; measured medians 1,140,000 (4,081 receipts, 2026-12-07) and 823,671 (n=9, 2026-12-21)',
  );
  const short = gasLimitRow(2_499_999n);
  assert.equal(short.ok, false);
});

test('preflight prints every check through its pure row rule', () => {
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  const readiness = readFileSync('src/readiness.ts', 'utf8');
  const builders = [
    'policyLoadsRow',
    'policyLimitRows',
    'alertConfigurationRow',
    'sanctionsListRow',
    'policyStateRow',
    'killSwitchRow',
    'secretFilePermissionsRow',
    'auditChainRow',
    'contractArtifactRow',
    'payoutEventRow',
    'keeperAbiRow',
    'chainMainnetRow',
    'signerKeyRow',
    'keeperFundedRow',
    'flashLiquidatorRow',
    'rolesConfiguredRow',
    'contractNotPausedRow',
    'contractOwnerRow',
    'contractOperatorRow',
    'signerIsOperatorRow',
    'keeperAuthorisedRow',
    'ownerSeparatedRow',
    'capCeilings',
    'contractCodePresentRow',
    'constructorValuesRow',
    'ownerCanPayRow',
    'operatorCanPayRow',
    'operatorEstimateRow',
    'strangerRefusalRow',
    'coldDeployKeyRow',
    'contractWiringRow',
    'dryRunRow',
    'gasLimitRow',
  ];
  for (const builder of builders) {
    assert.match(readiness, new RegExp(`export function ${builder}\\(`), `${builder} is a pure row rule`);
    assert.match(preflight, new RegExp(`\\b${builder}\\(`), `preflight must print the row from ${builder}`);
  }
  const names = [
    'policy loads',
    'payout verification required',
    'tip share is inside its cap',
    'flash funding required',
    'bonus floor set',
    'gas ceiling set',
    'alert configuration',
    'sanctions list',
    'policy state not halted',
    'kill switch clear',
    'secret file permissions',
    'audit chain intact',
    'contract artifact',
    'payout event in ABI',
    'keeper ABI matches the compiled artifact',
    'signer key',
    'keeper funded',
    'flash liquidator configured',
    'roles configured',
    'contract not paused',
    'contract owner matches OWNER_ADDRESS',
    'contract operator matches OPERATOR_ADDRESS',
    'signer is the contract operator',
    'keeper authorised',
    'owner separated from keeper',
    'per-trade cap is $5,000,000',
    'daily repayment cap is $25,000,000',
    'gas price ceiling is 50 gwei',
    'tip ceiling is 15 gwei',
    'contract code present',
    'constructor values match the deploy record',
    'owner can pay for a pause',
    'operator can pay for gas',
    'liquidate estimateGas from the operator',
    'a stranger is refused by liquidate',
    'cold deploy key removed',
    'contract wiring',
    'dry run by default',
    'gas limit covers measured liquidations',
  ];
  for (const name of names) {
    assert.ok(readiness.includes(`'${name}'`), `src/readiness.ts must name the check "${name}"`);
  }
  assert.match(
    readiness,
    /name: `chain is \$\{entryName\} mainnet`/,
    'src/readiness.ts must build the chain check name from the chain entry',
  );
});
