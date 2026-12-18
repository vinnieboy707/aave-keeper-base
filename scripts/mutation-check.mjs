/**
 * Proves the tests can fail.
 *
 * For each mutation it breaks one invariant in the source, runs the test file
 * that is supposed to cover it, and requires a non-zero exit. A mutation that
 * still passes means the test describes the code instead of constraining it.
 *
 * The source is restored after every case, including on failure.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const MUTATIONS = [
  {
    name: 'a healthy account above 1.00 is called optimal range',
    file: 'src/price-hook.ts',
    find: 'if (!(input.healthFactor > 0) || input.healthFactor > OPTIMAL_HEALTH_MAX) {',
    replace: 'if (false) {',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'net below the keeper floor is called optimal range',
    file: 'src/price-hook.ts',
    find: '  if (input.netUsd < input.floorUsd) {',
    replace: '  if (false) {',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'a position with no allowed route is called optimal range',
    file: 'src/price-hook.ts',
    find: "  if (!input.route) return { inRange: false, reason: 'no allowed route exists', line };",
    replace: "  if (false) return { inRange: false, reason: 'no allowed route exists', line };",
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'the 12 h repeat guard accepts a re-cross inside the window',
    file: 'src/price-hook.ts',
    find: '    if (age < PRICE_ALERT_REPEAT_MS) {',
    replace: '    if (false) {',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'a held-back repeat still alerts and sends',
    file: 'src/price-hook.ts',
    find: '    if (hold.held) {',
    replace: '    if (false) {',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'the HTTP poll is never started, so a dead socket has no fallback',
    file: 'src/price-hook.ts',
    find: '    this.pollTimer = this.timers.setInterval(() => void this.poll(), this.options.pollMs);',
    replace: '    this.pollTimer = undefined;',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'a dead socket does not say it fell back to polling',
    file: 'src/price-hook.ts',
    find: "      this.lastCloseLog = now;\n      this.options.log.warn(\n        `price hook: ${reason}; falling back to HTTP polling every ${this.options.pollMs} ms — the keeper timer path and hot scan keep running`,\n      );",
    replace: "      this.lastCloseLog = now;\n      this.options.log.warn(`price hook: ${reason}; socket gone`);",
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'the hook send accepts a wrong chain',
    file: 'src/price-hook.ts',
    find: '  if (input.rpcChainId !== input.expectedChainId) {',
    replace: '  if (false) {',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'the hook send accepts a signer that is not operator()',
    file: 'src/price-hook.ts',
    find: '  if (input.signer.toLowerCase() !== input.contractOperator.toLowerCase()) {',
    replace: '  if (false) {',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'the optimal range crossing does not trigger the keeper send path',
    file: 'src/keeper.ts',
    find: 'onOptimal: (opp, detail) => sendFromHook(opp, detail),',
    replace: 'onOptimal: () => undefined,',
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'a failed simulation still sends',
    file: 'src/execute.ts',
    find: "  const fees = feeFields(bid);\n  const { request } = await client.simulateContract({\n    address: target,\n    abi: flashLiquidatorAbi,\n    functionName: 'liquidate',\n    args: [params],\n    account: wallet.account,\n    gas: cfg.gasLimit,\n    ...fees,\n  });",
    replace: "  const fees = feeFields(bid);\n  void fees;\n  const request = {\n    address: target,\n    abi: flashLiquidatorAbi,\n    functionName: 'liquidate',\n    args: [params],\n    account: wallet.account,\n    gas: cfg.gasLimit,\n  } as never;",
    test: 'tests/price-hook.test.ts',
  },
  {
    name: 'a stale path cache is used anyway',
    file: 'src/path-cache-file.ts',
    find: '  if (age > PATH_CACHE_TTL_MS) {',
    replace: '  if (false) {',
    test: 'tests/path-cache-file.test.ts',
  },
  {
    name: 'a cache file for another contract is used',
    file: 'src/path-cache-file.ts',
    find: "  if (String(entry.contract).toLowerCase() !== expect.contract.toLowerCase()) {",
    replace: '  if (false) {',
    test: 'tests/path-cache-file.test.ts',
  },
  {
    name: 'a cache file for another block is used',
    file: 'src/path-cache-file.ts',
    find: "  if (typeof entry.block !== 'number' || BigInt(entry.block) !== expect.block) {",
    replace: '  if (false) {',
    test: 'tests/path-cache-file.test.ts',
  },
  {
    name: 'the keeper never writes the path cache',
    file: 'src/keeper.ts',
    find: '    savePathCache(cacheFile, builtPaths.plan, builtPaths.failures, key, Date.now());',
    replace: '    void cacheFile;',
    test: 'tests/path-cache-file.test.ts',
  },
  {
    name: 'the path build is never cached',
    file: 'src/chain-paths.ts',
    find: '    const kept = this.built.get(key);',
    replace: '    const kept = undefined;',
    test: 'tests/chain-paths.test.ts',
  },
  {
    name: 'the build time is not logged',
    file: 'src/keeper.ts',
    find: "    log.info('swap path build', {",
    replace: "    log.info('swap paths built', {",
    test: 'tests/chain-paths.test.ts',
  },
  {
    name: 'a path that is not allowed does not stop the keeper',
    file: 'src/chain-paths.ts',
    find: 'if (missing.length === 0) return undefined;',
    replace: 'return undefined;',
    test: 'tests/chain-paths.test.ts',
  },
  {
    name: 'a bytes32 token symbol is refused instead of decoded',
    file: 'src/chain-paths.ts',
    find: '    const decoded = decodeBytes32Symbol(raw);',
    replace: '    const decoded = undefined;',
    test: 'tests/chain-paths.test.ts',
  },
  {
    name: 'a path with no pool is kept instead of dropped',
    file: 'src/chain-paths.ts',
    find: "    if (row.status !== 'ok') {",
    replace: "    if (false) {",
    test: 'tests/chain-paths.test.ts',
  },
  {
    name: 'the keeper falls back to the Base path list',
    file: 'src/keeper.ts',
    find: ': PathAllowlist.fromList(client, cfg.flashLiquidator, builtPaths?.plan.paths ?? []);',
    replace: ': PathAllowlist.fromList(client, cfg.flashLiquidator);',
    test: 'tests/chain-paths.test.ts',
  },
  {
    name: 'an https websocket endpoint is accepted',
    file: 'src/triggers.ts',
    find: "if (lower.startsWith('wss://') || lower.startsWith('ws://')) return undefined;",
    replace: 'return undefined;',
    test: 'tests/socket-url.test.ts',
  },
  {
    name: 'the socket backoff restarts at 1 s on every open',
    file: 'src/triggers.ts',
    find: 'triggers: socket open (attempt ${this.attempts + 1}); waiting for the first head',
    replace: 'triggers: socket open; attempts ${(this.attempts = 0) + 1}; waiting for the first head',
    test: 'tests/startup.test.ts',
  },
  {
    name: 'the mainnet Borrow scan asks for a Base-sized window',
    file: 'src/config.ts',
    find: 'return chainId === ETHEREUM_CHAIN_ID ? 5_000 : 432_000;',
    replace: 'return 432_000;',
    test: 'tests/startup.test.ts',
  },
  {
    name: 'the mainnet Borrow scan asks for a Base-sized 40,000-block chunk',
    file: 'src/borrowers.ts',
    find: 'return chainId === ETHEREUM_CHAIN_ID ? MAINNET_CHUNK_BLOCKS : BASE_CHUNK_BLOCKS;',
    replace: 'return BASE_CHUNK_BLOCKS;',
    test: 'tests/borrowers.test.ts',
  },
  {
    name: 'a bundle for another chain reaches the relay',
    file: 'src/bundle-preflight.ts',
    find: 'if (input.rpcChainId !== input.expectedChainId) {',
    replace: 'if (false) {',
    test: 'tests/bundle-preflight.test.ts',
  },
  {
    name: 'a bundle for another contract reaches the relay',
    file: 'src/bundle-preflight.ts',
    find: "input.payloadContract.toLowerCase() === input.expectedContract.toLowerCase()",
    replace: 'true',
    test: 'tests/bundle-preflight.test.ts',
  },
  {
    name: 'a key that is not the operator reaches the relay',
    file: 'src/bundle-preflight.ts',
    find: 'if (input.signer.toLowerCase() === input.contractOperator.toLowerCase()) return undefined;',
    replace: 'return undefined;',
    test: 'tests/bundle-preflight.test.ts',
  },
  {
    name: 'a stale nonce reaches the relay',
    file: 'src/bundle-preflight.ts',
    find: 'input.payloadNonce === input.expectedNonce',
    replace: 'true',
    test: 'tests/bundle-preflight.test.ts',
  },
  {
    name: 'a reverting call reaches the relay',
    file: 'src/bundle-preflight.ts',
    find: "  if (failed !== undefined) return record('simulate', failed);",
    replace: '  if (false) return record(\'simulate\', failed);',
    test: 'tests/bundle-preflight.test.ts',
  },
  {
    name: 'the post runs even when a check refused',
    file: 'src/bundle-preflight.ts',
    find: 'if (!record.ok) return { record, posted: false };',
    replace: 'if (false) return { record, posted: false };',
    test: 'tests/bundle-preflight.test.ts',
  },
  {
    name: 'the owner is accepted as the new operator',
    file: 'src/operator-rotation.ts',
    find: 'if (input.newOperator.toLowerCase() === input.owner.toLowerCase()) {',
    replace: 'if (false) {',
    test: 'tests/operator-rotation.test.ts',
  },
  {
    name: 'the zero address is accepted as an operator',
    file: 'src/operator-rotation.ts',
    find: 'if (input.newOperator.toLowerCase() === ZERO_ADDRESS) {',
    replace: 'if (false) {',
    test: 'tests/operator-rotation.test.ts',
  },
  {
    name: 'a contract operator with no code is accepted',
    file: 'src/operator-rotation.ts',
    find: "if (input.asContract === true && (input.newOperatorCode === undefined || input.newOperatorCode === '0x')) {",
    replace: 'if (false) {',
    test: 'tests/operator-rotation.test.ts',
  },
  {
    name: 'a read back that does not match is accepted',
    file: 'src/operator-rotation.ts',
    find: 'if (input.readOperator.toLowerCase() === input.expected.toLowerCase()) return undefined;',
    replace: 'return undefined;',
    test: 'tests/operator-rotation.test.ts',
  },
  {
    name: 'the rotation script reads an operator key',
    file: 'scripts/set-operator.ts',
    find: 'let ownerSigner = resolveOwnerSigner();',
    replace: 'let ownerSigner = resolveOwnerSigner() ?? (process.env.PRIVATE_KEY === undefined ? undefined : { source: \'OWNER_KEY\' as const, address: account0(process.env.PRIVATE_KEY), privateKey: process.env.PRIVATE_KEY as `0x${string}` });',
    test: 'tests/operator-rotation.test.ts',
  },
  {
    name: 'the owner key falls back to an operator key',
    file: 'src/signer.ts',
    find: 'if (rawKey !== undefined) return { source: \'OWNER_KEY\', rawKey };',
    replace: 'if (rawKey !== undefined) return { source: \'OWNER_KEY\', rawKey };\n  if (nonEmpty(env, \'PRIVATE_KEY\') !== undefined) return { source: \'OWNER_KEY\', rawKey: privateKeyFromEnv(nonEmpty(env, \'PRIVATE_KEY\'), \'PRIVATE_KEY\') };',
    test: 'tests/owner-key.test.ts',
  },
  {
    name: 'two owner sources are silently resolved',
    file: 'src/signer.ts',
    find: "const keystoreFile = nonEmpty(env, 'OWNER_KEYSTORE_FILE');\n  if (rawKey !== undefined && keystoreFile !== undefined) {",
    replace: "const keystoreFile = nonEmpty(env, 'OWNER_KEYSTORE_FILE');\n  if (false) {",
    test: 'tests/owner-key.test.ts',
  },
  {
    name: 'the key is not checked against owner()',
    file: 'src/allow-paths.ts',
    find: 'if (input.signer.toLowerCase() !== input.onChainOwner.toLowerCase()) {',
    replace: 'if (false) {',
    test: 'tests/owner-key.test.ts',
  },
  {
    name: 'OWNER_ADDRESS is not checked',
    file: 'src/allow-paths.ts',
    find: 'if (input.configuredOwner !== undefined && input.signer.toLowerCase() !== input.configuredOwner.toLowerCase()) {',
    replace: 'if (false) {',
    test: 'tests/owner-key.test.ts',
  },
  {
    name: 'the gas bid uses the raw estimate, not the padded floor',
    file: 'src/bundle.ts',
    find: 'const gas = padded > floor ? padded : floor;',
    replace: 'const gas = input.estimate;',
    test: 'tests/bundle.test.ts',
  },
  {
    name: 'the bid ceiling is not enforced',
    file: 'src/bundle.ts',
    find: 'if (shareWei > capWei) {',
    replace: 'if (false) {',
    test: 'tests/bundle.test.ts',
  },
  {
    name: 'the floor after the bid is not enforced',
    file: 'src/bundle.ts',
    find: 'if (netAfterBidUsd < input.floorUsd) {',
    replace: 'if (false) {',
    test: 'tests/bundle.test.ts',
  },
  {
    name: 'a claimed nonce can be claimed again',
    file: 'src/bundle.ts',
    find: 'if (this.claimed.has(nonce)) return false;',
    replace: 'if (false) return false;',
    test: 'tests/bundle.test.ts',
  },
  {
    name: 'a payload is sent for a block it was not signed for',
    file: 'src/bundle.ts',
    find: 'if (input.targetBlock !== input.signedBlock + 1) {',
    replace: 'if (false) {',
    test: 'tests/bundle.test.ts',
  },
  {
    name: 'one relay failure stops the other relay',
    file: 'src/bundle.ts',
    find: "input.onError?.(relay, message ?? 'unknown');",
    replace: "input.onError?.(relay, message ?? 'unknown'); throw err;",
    test: 'tests/bundle.test.ts',
  },
  {
    name: 'a crossing exactly at the arm threshold is ignored',
    file: 'src/hot-list.ts',
    find: 'if (healthFactor <= input.armHealthFactor) out.push({ user, healthFactor });',
    replace: 'if (healthFactor < input.armHealthFactor) out.push({ user, healthFactor });',
    test: 'tests/hot-list.test.ts',
  },
  {
    name: "a rival's take does not stop a retry in that block",
    file: 'src/hot-list.ts',
    find: 'if (taken !== undefined && taken >= entry.block) return false;',
    replace: 'if (false) return false;',
    test: 'tests/hot-list.test.ts',
  },
  {
    name: 'a stale trigger entry is still used',
    file: 'src/hot-list.ts',
    find: 'if (now - entry.at > ttl) continue;',
    replace: 'if (false) continue;',
    test: 'tests/hot-list.test.ts',
  },
  {
    name: 'a failed account row counts as a crossing',
    file: 'src/hot-list.ts',
    find: 'if (!row.success) continue;',
    replace: 'if (false) continue;',
    test: 'tests/hot-list.test.ts',
  },
  {
    name: 'fee ceiling ignores the profit budget',
    file: 'src/gas-bid.ts',
    find: 'const maxFeePerGas = profitCapWei < policyCapWei\n    ? (profitCapWei < balanceCapWei ? profitCapWei : balanceCapWei)\n    : (policyCapWei < balanceCapWei ? policyCapWei : balanceCapWei);',
    replace: 'const maxFeePerGas = policyCapWei < balanceCapWei ? policyCapWei : balanceCapWei;',
    test: 'tests/gas-bid.test.ts',
  },
  {
    name: 'tip is chosen above the room left by the base fee',
    file: 'src/gas-bid.ts',
    find: 'const maxPriorityFeePerGas = roomWei < allowedTipWei ? roomWei : allowedTipWei;',
    replace: 'const maxPriorityFeePerGas = allowedTipWei > roomWei ? allowedTipWei : roomWei;',
    test: 'tests/gas-bid.test.ts',
  },
  {
    name: 'payout is accepted without checking the owner balance',
    file: 'src/payout.ts',
    find: 'ok: paidOut,',
    replace: 'ok: true,',
    test: 'tests/payout.test.ts',
  },
  {
    name: 'armed signature never expires',
    file: 'src/prepared.ts',
    find: 'if (age > ttlMs) {',
    replace: 'if (age > ttlMs * 1000) {',
    test: 'tests/prepared.test.ts',
  },
  {
    name: 'small positions lose the whole-debt close factor',
    file: 'src/liquidation-math.ts',
    find: 'if (!largeOnBothSides || input.healthFactor <= CLOSE_FACTOR_HF_THRESHOLD) return input.reserveDebt;',
    replace: 'if (input.healthFactor <= CLOSE_FACTOR_HF_THRESHOLD) return input.reserveDebt;',
    test: 'tests/liquidation-math.test.ts',
  },
  {
    name: 'sanctions screening is skipped',
    file: 'src/policy.ts',
    find: 'if (policy.blockSanctionedBorrowers) {',
    replace: 'if (false) {',
    test: 'tests/policy.test.ts',
  },
  {
    name: 'bonus floor is not enforced',
    file: 'src/policy.ts',
    find: 'if (opp.bonusBps < policy.minBonusBps) {',
    replace: 'if (opp.bonusBps < 0) {',
    test: 'tests/policy.test.ts',
  },
  {
    name: 'deploy accepts an RPC on another chain',
    file: 'src/chains.ts',
    find: 'if (rpcChainId === requestedChainId) return undefined;',
    replace: 'if (rpcChainId > 0) return undefined;',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy accepts a signer that is not the configured deployer',
    file: 'src/chains.ts',
    find: 'if (signer.toLowerCase() !== deployerAddress.toLowerCase()) {',
    replace: "if (signer.toLowerCase() === '0x0000000000000000000000000000000000000000') {",
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy accepts a signing address that is a contract',
    file: 'src/chains.ts',
    find: "if (code === undefined || code === '0x') return undefined;",
    replace: 'if (code !== undefined) return undefined;',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy accepts constructor addresses from another chain',
    file: 'src/chains.ts',
    find: 'if (!same) {',
    replace: 'if (got === undefined) {',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'deploy ignores the gas floor',
    file: 'src/chains.ts',
    find: 'if (input.signerBalanceWei >= need) return undefined;',
    replace: 'if (input.signerBalanceWei >= 0n) return undefined;',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'keeper starts with a data provider the PoolAddressesProvider does not name',
    file: 'src/chains.ts',
    find: 'if (dataProviderOfProvider.toLowerCase() !== entry.dataProvider.toLowerCase()) {',
    replace: 'if (false) {',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'keeper starts when the signing key is not the contract operator',
    file: 'src/chains.ts',
    find: "if (input.signer.toLowerCase() === input.contractOperator.toLowerCase()) return undefined;",
    replace: "if (input.signer.toLowerCase() !== '0x00000000000000000000000000000000000000ff') return undefined;",
    test: 'tests/chains.test.ts',
  },
  {
    name: "keeper accepts the other chain's contract address",
    file: 'src/chains.ts',
    find: 'if (owner === undefined || owner.chainId === chainId) return undefined;',
    replace: 'if (owner === undefined) return undefined;',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'gas floor is judged on the cold owner instead of the signer',
    file: 'src/chains.ts',
    find: 'signerBalanceWei: input.signerBalanceWei,',
    replace: 'signerBalanceWei: input.ownerBalanceWei,',
    test: 'tests/chains.test.ts',
  },
  {
    name: 'preflight forgets ntfy when it counts alert channels',
    file: 'scripts/preflight.ts',
    find: '    const row = alertConfigurationRow({ channels: alertChannelCount(alerts) });',
    replace: '    const row = alertConfigurationRow({ channels: [alerts.webhookUrl, alerts.telegramToken].filter((value) => value !== undefined).length });',
    test: 'tests/alerts.test.ts',
  },
  {
    name: 'keeper ABI drops the contract callback',
    file: 'src/abi.ts',
    find: "  'function receiveFlashLoan(address[] tokens, uint256[] amounts, uint256[] feeAmounts, bytes userData)',\n",
    replace: '',
    test: 'tests/readiness-gates.test.ts',
  },
  {
    name: 'a failed attempt with no audit or no change is written anyway',
    file: 'src/attempts.ts',
    find: "    if (cause === '' || change === '') {",
    replace: '    if (false) {',
    test: 'tests/attempt.test.ts',
  },
  {
    name: 'a net-zero or losing attempt is marked SUCCESS',
    file: 'src/attempts.ts',
    find: "  return Number.isFinite(netUsd) && netUsd > 0 ? 'SUCCESS' : 'FAILED';",
    replace: "  return 'SUCCESS';",
    test: 'tests/attempt.test.ts',
  },
  {
    name: 'a watch check reuses an earlier read time',
    file: 'src/watch-check.ts',
    find: '      if (previous !== undefined && at <= Date.parse(previous)) {',
    replace: '      if (false) {',
    test: 'tests/watch-check.test.ts',
  },
  {
    name: 'a watch number read before the check start is accepted',
    file: 'src/watch-check.ts',
    find: '      if (at < start) {',
    replace: '      if (false) {',
    test: 'tests/watch-check.test.ts',
  },
  {
    name: 'replay accepts a quote below the 30 bps floor',
    file: 'src/replay.ts',
    find: '  if (netBps < REPLAY_FLOOR_BPS) {',
    replace: '  if (false) {',
    test: 'tests/replay-loop.test.ts',
  },
  {
    name: 'replay reuses an earlier quote',
    file: 'src/replay-loop.ts',
    find: '    if (\n      (previousQuoteId !== undefined && quote.id === previousQuoteId) ||\n      (previousQuoteAt !== undefined && quoteAt < previousQuoteAt)\n    ) {',
    replace: '    if (false) {',
    test: 'tests/replay-loop.test.ts',
  },
  {
    name: 'replay sends after two reverts',
    file: 'src/replay-loop.ts',
    find: '      if (route.reverts >= REPLAY_MAX_REVERTS) {',
    replace: '      if (false) {',
    test: 'tests/replay-loop.test.ts',
  },
  {
    name: 'replay accepts a reserve short',
    file: 'src/replay.ts',
    find: '    quote.operatorBalanceWei < quote.gasCostWei + quote.reserveWei',
    replace: '    false',
    test: 'tests/replay-loop.test.ts',
  },
  {
    name: 'replay picks Arbitrum before mainnet',
    file: 'src/replay.ts',
    find: '  for (const chain of REPLAY_CHAIN_PRIORITY) {',
    replace: '  for (const chain of [...REPLAY_CHAIN_PRIORITY].reverse()) {',
    test: 'tests/replay.test.ts',
  },
  {
    name: 'labels use UTC instead of California time',
    file: 'src/clock.ts',
    find: '  timeZone: LOS_ANGELES_TIME_ZONE,',
    replace: "  timeZone: 'UTC',",
    test: 'tests/clock.test.ts',
  },
  {
    name: 'attempt record omits the California quote time',
    file: 'src/attempts.ts',
    find: '    quoteTimeLosAngeles: losAngelesTime(input.quoteTime),',
    replace: '    quoteTimeLosAngeles: input.quoteTime,',
    test: 'tests/attempt.test.ts',
  },
  {
    name: 'dry-run failed attempt writes without an audit',
    file: 'src/execute.ts',
    find: '  const failed = !(netUsd > 0);',
    replace: '  const failed = false;',
    test: 'tests/execute.test.ts',
  },
  {
    name: 'dry-run attempt drops the L1 fee and keeps hardcoded zero',
    file: 'src/execute.ts',
    find: '    l1FeeUsd: l1.usd,',
    replace: '    l1FeeUsd: 0,',
    test: 'tests/execute.test.ts',
  },
  {
    name: 'market net profit ignores the L1 fee',
    file: 'src/market.ts',
    find: '        const gasCostUsd = gasUsd + l1FeeUsd;',
    replace: '        const gasCostUsd = gasUsd;',
    test: 'tests/market.test.ts',
  },
  {
    name: 'full sweep does not write the watch report',
    file: 'src/keeper.ts',
    find: '      await writeWatchReport({\n        startedAt: startedAtIso,\n        users: users.length,\n        found,\n        failed,\n        observed,',
    replace: '      if (false) await writeWatchReport({\n        startedAt: startedAtIso,\n        users: users.length,\n        found,\n        failed,\n        observed,',
    test: 'tests/keeper-send-ledger.test.ts',
  },
  {
    name: 'empty hot list does not write the watch report',
    file: 'src/keeper.ts',
    find: '        await writeWatchReport({\n          startedAt,\n          users: 0,\n          found: [],',
    replace: '        if (false) await writeWatchReport({\n          startedAt,\n          users: 0,\n          found: [],',
    test: 'tests/keeper-send-ledger.test.ts',
  },
  {
    name: 'all-reads-failed hot pass does not write the watch report',
    file: 'src/keeper.ts',
    find: '        await writeWatchReport({\n          startedAt,\n          users: users.length,\n          found: [],\n          failed,',
    replace: '        if (false) await writeWatchReport({\n          startedAt,\n          users: users.length,\n          found: [],\n          failed,',
    test: 'tests/keeper-send-ledger.test.ts',
  },
  {
    name: 'push-lane-served pass does not write the watch report',
    file: 'src/keeper.ts',
    find: '        await writeWatchReport({\n          startedAt: startedAtIso,\n          users: users.length,\n          found: read.found,',
    replace: '        if (false) await writeWatchReport({\n          startedAt: startedAtIso,\n          users: users.length,\n          found: read.found,',
    test: 'tests/keeper-send-ledger.test.ts',
  },
  {
    name: 'rescue script accepts a redirect to another recipient',
    file: 'src/owner-rescue.ts',
    find: '  if (destination !== owner) {',
    replace: '  if (false) {',
    test: 'tests/owner-rescue.test.ts',
  },
  {
    name: 'rescueToken calldata encodes the wrong recipient',
    file: 'src/owner-rescue.ts',
    find: 'args: [token, owner, input.amount]',
    replace: 'args: [token, token, input.amount]',
    test: 'tests/owner-rescue.test.ts',
  },
  {
    name: 'rescue plan includes a zero-balance token',
    file: 'src/owner-rescue.ts',
    find: '    if (balance.amount <= 0n) {',
    replace: '    if (false) {',
    test: 'tests/owner-rescue.test.ts',
  },
  {
    name: 'rescue readback ignores tokens left in the contract',
    file: 'src/owner-rescue.ts',
    find: '  if (input.contractBalanceAfter !== 0n) {',
    replace: '  if (false) {',
    test: 'tests/owner-rescue.test.ts',
  },
  {
    name: 'rescue readback ignores a short cold-owner gain',
    file: 'src/owner-rescue.ts',
    find: '  if (input.ownerBalanceAfter < input.ownerBalanceBefore + input.amount) {',
    replace: '  if (false) {',
    test: 'tests/owner-rescue.test.ts',
  },
  {
    name: 'profit floor drops the one-cent margin over gas',
    file: 'src/profit-floor.ts',
    find: '  return gasCostUsd + minProfitOverGasUsd;',
    replace: '  return gasCostUsd;',
    test: 'tests/policy.test.ts',
  },
  {
    name: 'profit floor accepts a net below gas plus the margin',
    file: 'src/profit-floor.ts',
    find: '  if (!Number.isFinite(input.netUsd) || input.netUsd + EPSILON_USD < floorUsd) {',
    replace: '  if (false) {',
    test: 'tests/policy.test.ts',
  },
  {
    name: 'sizing ignores the dollar profit floor',
    file: 'src/sizing.ts',
    find: '  if (!floor.ok) {',
    replace: '  if (false) {',
    test: 'tests/sizing.test.ts',
  },
  {
    name: 'minProfitUnits ignores gas and keeps only the margin',
    file: 'src/prepared.ts',
    find: '    opp.gasUsd + (opp.l1FeeUsd ?? 0),',
    replace: '    0,',
    test: 'tests/execute.test.ts',
  },
  {
    name: 'owner floor call defaults to zero bps',
    file: 'src/min-profit-bps.ts',
    find: '  const bps = input.bps ?? TARGET_MIN_PROFIT_BPS;',
    replace: '  const bps = input.bps ?? 0;',
    test: 'tests/min-profit-bps.test.ts',
  },
  {
    name: 'owner floor change accepts another chain id',
    file: 'src/min-profit-bps.ts',
    find: '  if (input.chainId !== MIN_PROFIT_BPS_CHAIN_ID) {',
    replace: '  if (false) {',
    test: 'tests/min-profit-bps.test.ts',
  },
  {
    name: 'owner floor change accepts another contract',
    file: 'src/min-profit-bps.ts',
    find: '    } else if (contract !== MIN_PROFIT_BPS_CONTRACT) {',
    replace: '    } else if (false) {',
    test: 'tests/min-profit-bps.test.ts',
  },
  {
    name: 'owner floor readback accepts any value',
    file: 'src/min-profit-bps.ts',
    find: '  if (input.readBps === expected) return undefined;',
    replace: '  if (true) return undefined;',
    test: 'tests/min-profit-bps.test.ts',
  },
  {
    name: 'deploy gate accepts a missing verify exit 0',
    file: 'src/deploy-gate.ts',
    find: 'if (input.verifyExitCode === undefined) {',
    replace: 'if (false) {',
    test: 'tests/deploy-gate.test.ts',
  },
  {
    name: 'deploy gate accepts a missing rollback line',
    file: 'src/deploy-gate.ts',
    find:
      '      if (row === undefined) {\n' +
      '        problems.push(`rollback line: MISSING_VALUE deploy path ${path} has no row in docs/ROLLBACK.md`);\n' +
      '      } else if (!nonEmpty(row.command)) {',
    replace: '      if (row !== undefined && !nonEmpty(row.command)) {',
    test: 'tests/deploy-gate.test.ts',
  },
];

let survived = 0;

for (const mutation of MUTATIONS) {
  const original = readFileSync(mutation.file, 'utf8');
  if (!original.includes(mutation.find)) {
    console.error(`mutation "${mutation.name}" cannot be applied: pattern not found in ${mutation.file}`);
    survived += 1;
    continue;
  }

  try {
    writeFileSync(mutation.file, original.replace(mutation.find, mutation.replace));
    const result = spawnSync('node', ['--import', 'tsx', '--test', mutation.test], {
      encoding: 'utf8',
      timeout: 120_000,
    });

    if (result.status === 0) {
      console.error(`SURVIVED  ${mutation.name} — ${mutation.test} still passed`);
      survived += 1;
    } else {
      console.log(`killed    ${mutation.name} — ${mutation.test} failed as it should`);
    }
  } finally {
    writeFileSync(mutation.file, original);
  }
}

if (survived > 0) {
  console.error(`\n${survived} mutation(s) survived; the tests do not constrain that behaviour.`);
  process.exit(1);
}

console.log(`\nmutation check OK: ${MUTATIONS.length} mutations, every one caught by its test`);
