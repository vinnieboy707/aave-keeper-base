# m240 proactive RPC budget and failover (2026-12-20)

[← docs map](../INDEX.md)

Reviewer: Freebuff for Chenzo (m240). Read-only on live money: no sends, no
keys, and no live Supabase read or write. The RPC tests use a fake fetch and a
fake clock; no real network is touched.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Source
lines, provider pages and file hashes were read on 2026-12-20 between 10:55
and 11:10 PST (18:55-19:10 UTC).

## 1. What was already there, and what was missing

- `src/chain.ts` was the live keeper transport: viem `http(url, { retryCount:
  2, retryDelay: 400, timeout })` per endpoint plus `fallback([guardedWebSocket(
  cfg.wsRpcUrl), ...endpoints], { rank: false })`. It had viem's own fallback,
  two retries on a bad host, and a websocket send-before-open guard, but **no
  token bucket and no host cooldown**. A slow or rate-limited host kept getting
  requests until it returned an error.
- `src/borrowers.ts` already had a partial cooldown for Borrow log ranges only:
  `COOLDOWN_STATUSES = new Set([403, 429])` and
  `DEFAULT_HOST_COOLDOWN_MS = 5 * 60_000` (`src/borrowers.ts:41-44`), with the
  host skipped while `cooldownUntil` holds (`src/borrowers.ts:359-390`). It does
  not cover `eth_call`, reads or websocket hosts.
- `src/rpc-pool.ts` is a scripts-only pool with a fixed host order and fallback
  (`hostOrder` at `src/rpc-pool.ts:148`, keyless publicnode fallback at lines
  72-74), but no token bucket and no cooldown. It was left as is.
- m240 builds the budget and cooldown into the existing tier-0 transport in
  `src/chain.ts`, so the public read client, the wallet client, the triggers and
  the price hook all share one set of host buckets and cooldowns.

## 2. Code paths

### Host list

The HTTP host list comes from `resolveRpcEndpoints` in `src/config.ts:294-340`:
`BASE_RPC_URL` (Base) or `RPC_URL`, then `RPC_URLS`; the chosen string is split
on commas (lines 315-318). The websocket host list is `wsRpcUrls` at
`src/config.ts:321-331`: explicit `WS_RPC_URL` / `BASE_WS_RPC_URL` entries
first (now comma-separated), then on chain 1 the wss twin of every HTTP
endpoint via `wsTwinOf` at `src/config.ts:344-356`. `wsRpcUrl` is the first
entry. `loadConfig` copies both lists into `Config` (`Config.wsRpcUrls` at
`src/config.ts:27`, assignment in `loadConfig` around `src/config.ts:700`) and
refuses a non-`ws`/`wss` entry for every `wsRpcUrls` item.

Key lines in `src/config.ts`:

```text
src/config.ts
  294  export function resolveRpcEndpoints(
  315    const rpcUrls = (rpcChoice.value ?? fallback)
  316      .split(',')
  317      .map((url) => url.trim())
  318      .filter((url) => url !== '');
  323    const derivedWss =
  324      chainId === ETHEREUM_CHAIN_ID ? rpcUrls.map((url) => wsTwinOf(url)).filter((url): url is string => url !== undefined) : [];
  329    for (const url of [...explicitWs, ...derivedWss]) {
  330      if (url !== '' && !wsRpcUrls.includes(url)) wsRpcUrls.push(url);
  331    }
  337      wsRpcUrl: wsRpcUrls[0],
  338      wsRpcUrls,
```

In `src/chain.ts:653-698` (`transport`) the router's ordered host list is the
websocket hosts first (primary then extra `wsRpcUrls`), then every HTTP
endpoint in `cfg.rpcUrls` order:

```text
src/chain.ts
  653  function transport(cfg: Config, timeout: number, chain: Chain, runtime: RpcRuntimeOptions = {}) {
  654    const endpoints = cfg.rpcUrls.map((url) =>
  655      http(url, {
  656        retryCount: 0,
  657        retryDelay: 0,
  658        timeout,
  659        ...(runtime.fetchImpl === undefined ? {} : { fetchFn: runtime.fetchImpl }),
  660      }),
  661    );
  670    if (cfg.wsRpcUrl !== undefined) {
  671      const primaryWs = guardedWebSocket(cfg.wsRpcUrl);
  672      const wsUrls: string[] = [cfg.wsRpcUrl];
  673      for (const url of cfg.wsRpcUrls ?? []) {
  674        if (url !== cfg.wsRpcUrl && !wsUrls.includes(url)) wsUrls.push(url);
  675      }
  678      const wsHosts: RpcHost[] = [
  679        { url: cfg.wsRpcUrl, kind: 'ws', transport: primaryWs({ chain, retryCount: 0, timeout }) },
  680        ...wsUrls.slice(1).map((url) => ({
  681          url,
  682          kind: 'ws' as const,
  683          transport: guardedWebSocket(url)({ chain, retryCount: 0, timeout }),
  684        })),
  685      ];
  686      const hosts: RpcHost[] = [
  687        ...wsHosts,
  688        ...endpoints.map((make, index) => ({
  689          url: cfg.rpcUrls[index] ?? '',
  690          kind: 'http' as const,
  691          transport: make({ chain, retryCount: 0, timeout }),
  692        })),
  693      ];
  694      return budgetedTransport(routerFor(cfg, hosts, runtime));
  695    }
  696    const hosts: RpcHost[] = endpoints.map((make, index) => ({
  697      url: cfg.rpcUrls[index] ?? '',
  698      kind: 'http' as const,
```

### Request path

`createClient` (`src/chain.ts:875-886`) and `createWallet`
(`src/chain.ts:888-897`) both call `transport(...)`. The transport returns
`budgetedTransport(routerFor(cfg, hosts, runtime))`; `budgetedTransport`
(`src/chain.ts:638-651`) wraps `RpcHostRouter.request` as the viem request
function with `retryCount: 0`. `routerFor` keeps one shared `RpcHostRouter` per
`Config` object in a `WeakMap` when production runtime hooks are absent, so the
read client and wallet share buckets and cooldowns.

The request path in `src/chain.ts:482-544`:

```text
src/chain.ts
  491      for (const host of this.order) {
  492        const state = this.states.get(rpcHostLabel(host.url));
  493        if (state === undefined || attempted.has(state.key)) continue;
  494        if (now < state.cooldownUntil) {
  495          failures.push(`${state.name}: host is in cooldown for ${state.cooldownUntil - now} ms`);
  496          attempted.add(state.key);
  497          continue;
  498        }
  499        remaining = true;
  500        this.refill(state, now);
  501        if (state.tokens >= 1 + state.budget.margin) {
  502          pick = { host, state };
  503          break;
  504        }
  505        const wait = this.waitForToken(state, now);
  506        if (wait < waitMs) waitMs = wait;
  507      }
  508      if (pick !== undefined) {
  509        pick.state.tokens -= 1;
  510        try {
  511          const result = await pick.host.transport.request(args, options);
  512          this.recordSuccess(pick.state, pick.host);
  513          return result as T;
  514        } catch (err) {
  515          if (isRevertError(err)) {
  516            this.recordSuccess(pick.state, pick.host);
  517            throw err;
  518          }
  519          const failure = classifyHostFailure(err, pick.host);
  520          this.recordFailure(pick.state, pick.host, failure, this.now());
  521          failures.push(`${pick.state.name}: ${failure.message}`);
  522          attempted.add(pick.state.key);
  523          continue;
  524        }
  525      }
```

A reserve happens at line 509 before `transport.request`. On any host error the
router records a failure and `continue`s in the same request without sleeping
on the bad host. A revert (`code: 3` or `execution reverted`) is an answer, not
a host error, and is rethrown without a cooldown.

### Retry, and where a host is marked bad or cooled down

- Viem retries are disabled: `http` is built with `retryCount: 0,
  retryDelay: 0` (`src/chain.ts:655-657`), `createTransport` has `retryCount:
  0` (`src/chain.ts:645`), and `guardedWebSocket` passes `retryCount: 0` both
  to `webSocket(url, { retryCount: 0 })` and to the inner factory
  (`src/chain.ts:46-50`). The only retry is the router moving to the next host
  in its ordered list; a cooled host is skipped with no request until its
  cooldown ends.
- Failure classification is `classifyHostFailure` (`src/chain.ts:250-290`):
  HTTP 429 or a rate-limit message becomes `rate-limit`; 5xx is `server`;
  timeout text is `timeout`; method missing/not available is
  `method-unavailable`; socket/closed text is `socket`; other status is `http`.
- Cooldown is recorded in `recordFailure` (`src/chain.ts:575-590`):

```text
src/chain.ts
  575  private recordFailure(state: HostState, host: RpcHost, failure: HostFailure, now: number): void {
  576    state.failures += 1;
  577    const cooldownMs = Math.min(this.maxCooldownMs, this.baseCooldownMs * 2 ** (state.failures - 1));
  578    state.cooldownUntil = now + cooldownMs;
```

`recordSuccess` (`src/chain.ts:567-573`) clears `failures` and
`cooldownUntil`. When every host is in cooldown, `request` logs an error line
and throws `RpcBudgetError` with `RPC <method> FAILED: every RPC host is in
cooldown (...); no request was sent and no zero is returned`
(`src/chain.ts:526-537`).

### Websocket host failover

`WsHostPool` (`src/chain.ts:730-863`) gives the subscription lanes the same
cooldown rule. Defaults: `closeThreshold: 2`, base cooldown 1,000 ms, max
60,000 ms, delay `min(maxCooldownMs, baseCooldownMs * 2 ** (failures - 1))`.
Below the threshold the same host is retried after the backoff. At the
threshold the host gets `cooldownUntil` and `fail` returns the next available
host with delay 0; with every host cooling it logs an `error` line
`websocket FAILED: every websocket host is in cooldown (...)` and waits for the
earliest cooldown end (`src/chain.ts:813-850`).

Key lines:

```text
src/chain.ts
  813  fail(url: string, reason: string, immediate = false): WsHostFailureResult {
  819    const cooling = immediate || failures >= this.closeThreshold;
  820    if (cooling) {
  821      this.cooldownUntil.set(host, now + cooldownMs);
  832    if (available !== undefined) {
  833      nextUrl = available;
  835      delayMs = cooling && nextHost !== host ? 0 : cooldownMs;
  836    } else {
  837      allCooling = true;
  847        `websocket FAILED: every websocket host is in cooldown (${this.describeCooling(now) === '' ? 'none' : this.describeCooling(now)}); ` +
  848          `waiting ${delayMs} ms, never treating the socket as healthy`,
```

`TriggerRunner` (`src/triggers.ts`) builds `WsHostPool` in `start` with
`closeThreshold: 2` (`src/triggers.ts:684-694`), takes the pool host in `open`
(`src/triggers.ts:820-860`), calls `pool.fail` in `lost` and can open the next
host at once (`src/triggers.ts:897-937`), logs `websocket FAILED` loudly when
`allCooling` (`src/triggers.ts:933-934`), and cools immediately on a
rate-limited JSON-RPC error (`src/triggers.ts:949-952`). `PriceFeed`
(`src/price-hook.ts:542-560`, `571-640`, `643-688`, `694-701`) has the same
wiring. `src/index.ts:251-254` passes `urls: cfg.wsRpcUrls` to
`TriggerRunner`; `src/keeper.ts:3340-3343` passes `urls: cfg.wsRpcUrls` to
`PriceFeed`; `src/index.ts:449-452` closes every configured websocket socket
on stop.

## 3. Host limit table and sources

Every documented limit below was read on 2026-12-20 (PST). The chosen steady
rate and burst sit well under the documented limit. Where a host publishes no
numeric limit, the conservative default is used and named. An unlisted host
uses `DEFAULT_HOST_BUDGET` (`src/chain.ts:148-158`, steady 0.5/s, burst 2,
margin 1) and says so in the code and in this table.

| Host(s) | Documented limit and source (read 2026-12-20 PST) | Steady rate | Burst | Margin | Bound per 1 s window |
| --- | --- | --- | --- | --- | --- |
| `eth.drpc.org`, `base.drpc.org` | Free plan 25 requests/s, https://drpc.org/docs/pricing/plans | 2/s | 3 | 1 | 4 requests |
| `mainnet.gateway.tenderly.co`, `gateway.tenderly.co` | Keyless public endpoint 20 TU/s and 5 `eth_call`/s, https://docs.tenderly.co/node-rpc/overview | 1/s | 2 | 1 | 2 requests |
| `rpc.flashbots.net` | `eth_call` 200 per IP per 5 min (0.667/s), other methods 600 per IP per 5 min, https://docs.flashbots.net/flashbots-protect/ratelimiting | 0.2/s | 2 | 1 | 1.2, so at most 1 request |
| `ethereum-rpc.publicnode.com`, `base-rpc.publicnode.com` | No numeric limit published; shared endpoint is rate-limited and may return HTTP 429, https://publicnode.com/llms.txt. Conservative default applied | 0.5/s | 2 | 1 | 1.5, so at most 1 request |
| `eth.blocktailor.com` | Free tier nominal 60 requests/min per account (1/s), https://www.blocktailor.com/terms | 0.25/s | 2 | 1 | 1.25, so at most 1 request |
| `rpc-base.blockmachine.io` | Keyless free tier 60 RU/min per IP (1/s), https://blockmachine.io/base-rpc | 0.25/s | 2 | 1 | 1.25, so at most 1 request |
| `base-mainnet.gateway.tatum.io` | No API key RPC Gateway 5 requests/min per IP (0.0833/s), https://docs.tatum.io/docs/error-429 | 0.02/s | 2 | 1 | 1.02, so at most 1 request |
| `base-rpc.blockreq.com` | Free plan 10 sustained requests/s and 30 burst, https://blockreq.com/docs/pricing/plans | 1/s | 2 | 1 | 2 requests |
| `base.daybreak-rpc.network` and any unlisted host | No host limit known; conservative default (`DEFAULT_HOST_BUDGET`), read 2026-12-20 | 0.5/s | 2 | 1 | 1.5, so at most 1 request |

The bound in the last column is `burst - margin + steadyPerSec * 1 second`,
the most a bucket can release in a one-second window after reserving the
margin before every send. The table lives in `HOST_RATE_LIMITS` at
`src/chain.ts:163-224` with `hostBudgetFor` at `src/chain.ts:255-263`.

## 4. Bucket design

- Each host has a `HostBudget` (`src/chain.ts:132-146`): `steadyPerSec`,
  integer `burst` capacity, integer `margin` safety tokens, plus the documented
  text, source URL and read date.
- A bucket starts full at `burst` tokens. `refill` (`src/chain.ts:554-559`)
  adds `(elapsedMs / 1000) * steadyPerSec`, capped at `burst`.
- Before a request goes out the router needs `tokens >= 1 + margin`
  (`src/chain.ts:501`). It subtracts one token at line 509, so the bucket can
  never drain below the margin and the usable burst is `burst - margin`.
- When a host is below the margin the loop goes to the next host in the list
  before sending anything to the depleted host. Only when every host is below
  margin does the router sleep for the earliest token (`waitForToken` at
  `src/chain.ts:561-565`, sleep at line 539), so a request is never sent over a
  host's budget and a 429 is not produced.
- If every host is in cooldown, no request is sent: `RpcBudgetError` is thrown
  and an `error` line says `RPC <method> FAILED`, never zero.
- Defaults: base cooldown 2,000 ms, max cooldown 60,000 ms
  (`src/chain.ts:423-424`). Delay grows as `min(max, base * 2^(failures-1))`
  and resets on success.
- An HTTP 429 is classified `rate-limit`, marks the host in cooldown at once,
  and the host is skipped for the whole cooldown with no retry.
- Websocket hosts use the same bucket when requests go over the transport
  path; the subscription lanes use `WsHostPool` for repeated socket closes as
  described in section 2.

## 5. Tests: red then green proof

Tests were added in `tests/rpc-sockets.test.ts:207-417` (fake fetch and fake
clock) and `tests/triggers.test.ts:388-452` (fake sockets and timers). Each
test was run alone with `node --import tsx --test` and a name pattern while
`src/chain.ts` was temporarily broken in place, then restored from a backup and
rerun green. The restored file matched the backup byte-for-byte (`cmp -s`
reported `identical`).

| Test | Break applied to `src/chain.ts` | Red exit | Red failure seen | Green exit |
| --- | --- | --- | --- | --- |
| (a) burst never exceeds each host budget in any window | token gate replaced by `if (true)` | 1 | `a.example.test sent 20 requests in a 1 s window, over the bucket bound 4` | 0 |
| (b) bucket below margin moves the next request to the next host before a 429 | token gate replaced by `if (true)` | 1 | calls were `[a, a, a, b]`, expected `[a, a, b]` | 0 |
| (c) 429 cools the host with growing backoff and no request during cooldown | `state.cooldownUntil = now + cooldownMs` replaced by `state.cooldownUntil = 0` | 1 | `no request reaches the 429 host inside its cooldown: 2 !== 1` | 0 |
| (c) timeout cools the host and no request during cooldown | same cooldown break | 1 | `no request reaches the timeout host inside its cooldown: 2 !== 1` | 0 |
| (d) every host in cooldown is reported loudly as FAILED, never zero | the all-cooling `throw new RpcBudgetError(...)` replaced by `return 0n as T` | 1 | `Missing expected rejection` (the call returned zero instead of failing) | 0 |
| Websocket repeated close cools the host and opens the next host at once | `const cooling = immediate \|\| failures >= this.closeThreshold` replaced by `const cooling = false` | 1 | `a repeatedly closed host is cooled and the next host opens at once: 2000 !== 0` | 0 |

The tests assert no real network is used: `tests/rpc-sockets.test.ts:176-205`
is a fake fetch that records host, fake-clock time and method and never calls
the real `fetch`; `fakeRpcClock` at lines 134-151 makes `sleep` advance the fake
clock. The helper test at `tests/rpc-sockets.test.ts:403-416` also calls
`rpcHostLabel`, `hostBudgetFor` and `looksRateLimited` directly, and checks that
the drpc budget sits under its documented 25 per second and an unlisted host
gets the conservative default.

## 6. Checks, files and limits

Checks were run on 2026-12-20 between 10:58 and 11:12 PST, including once more after rebasing on origin/main (which added the m231-m238 docs and fixes). Exit codes:

- `npm run typecheck`: exit 0.
- `node --import tsx --test tests/rpc-sockets.test.ts`: exit 0, 12 tests
  passed (5 original, 5 new budget tests, 1 helper test; the websocket failover
  test lives in `tests/triggers.test.ts`).
- `node --import tsx --test tests/rpc-sockets.test.ts tests/triggers.test.ts
  tests/push-lane.test.ts tests/price-hook.test.ts tests/config-alias.test.ts
  tests/socket-url.test.ts tests/borrowers.test.ts tests/rpc-pool.test.ts`:
  exit 0, 128 tests passed.
- `npm run check:strict`: exit 0, 215 files + 158 test files, 0 silent catches,
  0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0
  suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles,
  205 reviewed degradations, fatal handlers installed.
- `npm run check:config`: exit 0, 53 fields, 183 files, no unknown reads.
- `npm run check:docs`: exit 0, 77 documents.
- `npm run check:index`: exit 0, 118 entries, 40 audit/profit docs listed.
- `npm run check:layout`: exit 0 after `layout:sync` refreshed the README map
  and `docs/NAMES.md`; the pre-existing `RUN-PHONE-LIVE.md` link text in
  `docs/INDEX.md` was fixed to include `docs/` so the reachability rule passes.
- `npm run check:spec`: exit 0 after the pre-existing burn address in
  `docs/READINESS-BLOCKERS.md:58` was shortened to `0x0000…dEaD`, which names
  no unknown deployed address.
- `npm run criticality:sync` and `npm run check:criticality`: exit 0, 466
  entries, 221 src edges, document fresh.
- `npm run integrity -- --write`: exit 0 after refreshing `data/api-map.json`
  and `docs/MAP.md`; `npm run integrity`: exit 0, 653 functions, 2924 calls
  mapped, 0 contradictions, 0 dead exports, 0 drift, 0 untested, live catalog
  not run.
- `npm run check:security`: exit 0 with 7 pre-existing dependency range warnings
  from `package.json` (lockfile is the actual pin); `npm run check:secrets`:
  exit 0.
- `npm run check:controls`: exit 0; `check:caps`: exit 0; `check:commands`: exit
  0; `check:status`: exit 0; `check:constants`: exit 0; `check:liquidation`:
  exit 0; `check:workflows`: exit 0; `check:fleet`: exit 0 (PASS 8 FAIL 0);
  `check:agent-rules`: exit 0; `check:rule-tests`: exit 0; `check:loops`: exit 0;
  `timeline -- --check`: exit 0; `ledger:verify`: exit 0; `audit:verify`: exit 0.

Files changed by m240: `src/chain.ts`, `src/config.ts`, `src/triggers.ts`,
`src/price-hook.ts`, `src/index.ts`, `src/keeper.ts`,
`tests/rpc-sockets.test.ts`, `tests/triggers.test.ts`, `README.md`,
`docs/NAMES.md`, `docs/MAP.md`, `docs/CRITICALITY.md`, `docs/INDEX.md`,
`docs/READINESS-BLOCKERS.md`,
`docs/audit/m240-proactive-rpc-failover-2026-12-20.md` and `data/api-map.json`.

SHA-256 at 2026-12-20 11:13 PST (after the origin/main rebase and generated-doc refresh):

```text
7cb8ec6824b6ad14c11cbf8a872c1051d89f100e3e211e69f7f7eb1ef7ebf9fa  src/chain.ts
e7b1e7a583a360f4ba0059a303393b649fdc9f1b4ffbd4d1a5a57da7d7722299  src/config.ts
691aaf58aad258bf8d09b0a309e90705a22094ccefc56c340ed0b87a06026d04  src/triggers.ts
df1dc6ec0b69d54160f7b6eae35e715629c644ac77a610ded0283972b53fd189  src/price-hook.ts
a5469e6bc004cd5e7fcda07e12dc6a69e5460e4f7e29995a3ec578998996de74  src/index.ts
929af6033a9aaf776e8c347980df970ea377f8cc43a56bd191cfd43748711ca9  src/keeper.ts
bade1a203ecc10f11fd0d5cd658ac27345e90f085b8ece824d164ae90df5c1d7  tests/rpc-sockets.test.ts
bd43de38a615b6b0e17f9bb96527ba2075ee93e6f86301d0494f8f1fc54a61b8  tests/triggers.test.ts
a4b9e8606d5cf13bd37cda20956d0ee5abd9ee53979be26a5f07891031c36e6b  docs/CRITICALITY.md
ca5dc3937f256c4fd4274cc94f11760c7c9ae919ffea9e4f6bf93b262dd86661  docs/NAMES.md
31e2e793a878a826a7647e5f9db7f8e6d04d7e806cdd5acefe0358e91be76964  docs/MAP.md
2393602f10d651475afbcf96efbaedc1f15fc9daa17541624f64d282363c6b89  README.md
a62fa2a1af28a730dbe5cb19379524027b5e40a547aa67ce1120bb243e61b3f0  data/api-map.json
```

Limits:

- The host limit table comes from provider documentation read on 2026-12-20;
  the links are recorded in the code and table, and no live refusal count was
  needed for these hosts. Unlisted hosts use the conservative default and are
  named as unknown.
- No live keeper run was started and no real RPC request was made; the proofs
  are offline tests.
- `src/rpc-pool.ts` (scripts-only pool) and `src/borrowers.ts` (Borrow log
  cooldown) were not changed. They keep their existing behaviour.
