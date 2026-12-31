# Keys, Validation and Compliance

No key is ever pasted into chat, written to a source file, printed to stdout, or
committed. Keys live in one of two places:

- **This project's secrets** (Settings → Project settings → Secrets) when the
  keeper runs here. These reach commands on the next turn.
- **`$XDG_CONFIG_HOME/aave-keeper/secrets.env`** (default
  `~/.config/aave-keeper/secrets.env`) on your own machine: mode 600, filled once
  and read by every clone. `npm run env:init` creates it.
- **A local `.env`** in the checkout, when a setting should apply to one clone
  only. `.env` is git-ignored.

Precedence is one resolver (`src/secrets.ts`), highest first: real environment
variables, the user file, the project `.env`, the defaults in `.env.example`.
`npm run status` names the variable every setting came from and the path of the
user file it read; `npm run secrets:import -- <file>` merges a file exported
from another machine, listing key names only.

Before importing, run `chmod 600 <file>` on the source file. The importer
refuses a symlink, a non-regular file, or a source readable by group or others
(`mode & 0o077`); it writes targets at mode 600, tightens the config directory
to 700, and lists key names only. Unknown keys stay ignored and values are never
printed.

`npm run keys:check` validates everything that is present. It prints provider
hosts and addresses only; webhook URLs are shown with key segments replaced by
`***`, and private keys are never rendered.

## Accepted names and precedence

Names are read from the environment first and then `.env`; the environment wins.
When a setting has more than one accepted spelling, the first name below wins, and
if more than one is set exactly one warning names the winner and every name it
ignored — so a correct value under an unexpected name is never silently unused.

| Setting | Accepted names, first wins | Why the alias exists |
| --- | --- | --- |
| HTTP RPC | `BASE_RPC_URL`, `RPC_URL`, `RPC_URLS` | A project secret for the Base endpoint is commonly named `BASE_RPC_URL` while a leftover `RPC_URL` still points at another chain. `RPC_URLS` is the common plural mistake. |
| Websocket RPC | `BASE_WS_RPC_URL`, `WS_RPC_URL` | The same split as the HTTP endpoint. |
| Etherscan key | `ETHERSCAN_API_KEY` | One Etherscan V2 key covers Base (chainid=8453) and Arbitrum (chainid=42161). Never ask for a Basescan key. |

A value that is blank, or a placeholder such as `<key>` or `your-key-here`, counts
as not set: a copied `.env.example` cannot shadow a real value under another name.

`npm run status` prints which name every setting came from, and the precedence
warning is logged by every command that loads configuration.

## What each key is for

| Key | Where to get it | Required | How it is validated |
|---|---|---|---|
| `RPC_URL` (alias: `BASE_RPC_URL`, `RPC_URLS`) | Any RPC provider for the chain `CHAIN_ID` names. Comma-separate several; the Base default list is dRPC, Tenderly, publicnode, Tatum, Daybreak and Blockmachine; the chain entries carry the mainnet list (dRPC, Flashbots, Tenderly, publicnode, Blocktailor) and the Arbitrum list (arb1.arbitrum.io, arbitrum-one-rpc.publicnode.com, arbitrum-rpc.publicnode.com), fastest healthy first from the 23 Dec 2026 sweep. | Yes (has a public default) | `eth_chainId` must return the chain id, and every endpoint in a list must also serve a 100-block `eth_getLogs` over the Pool — `npm run rpc:check` proves both for every default, and a reads-only host is named in `READS_ONLY_RPC` in `src/chains.ts` with its reason |
| `WS_RPC_URL` (alias: `BASE_WS_RPC_URL`) | The websocket endpoint from the same provider, if it offers one | No | Must start with `wss://`. Reads prefer the socket and fall back to `RPC_URL` when it drops, so a wrong value degrades to polling instead of stopping the keeper |
| `KEYSTORE_FILE` | The keystore created on the owner's device | Preferred over `PRIVATE_KEY` | v3 JSON, `chmod 600`, not a symlink. Password from `KEYSTORE_PASSWORD` or an owner-only `KEYSTORE_PASSWORD_FILE`. MAC, declared address and `OPERATOR_ADDRESS` are all verified before signing |
| `PRIVATE_KEY` | Your own wallet / KMS export | Raw fallback for live trading | 64 hex chars, `0x` prefix optional (MetaMask exports it bare); normalized to `0x…` on load. Setting both this and `KEYSTORE_FILE` is refused as ambiguous |
| `FLASH_LIQUIDATOR` | Output of `npm run deploy:contract` | Only for flash funding | Unset on chain 1 means the contract the chain entry names (`0xeD36…C0Fa`); on Base unset keeps direct funding, so set `0xb157…807d` to trade without capital. A value that names the other chain's contract is refused, and both chains are named. Contract code must exist, be unpaused, and the signer must be its `owner()` **or** its `operator()`; on chain 1 the start requires exactly `operator()` |
| `OPERATOR_ADDRESS` | The hot keeper address you want authorised | Only at deploy time | Passed to the constructor as `operator_`, so it is set in the same transaction as the owner and read back after mining |
| `DEPLOY_KEYSTORE_FILE` | A deploy keystore, used only by `deploy:contract` | No | Same v3 checks as the keeper keystore, with `DEPLOY_KEYSTORE_PASSWORD` / `DEPLOY_KEYSTORE_PASSWORD_FILE`. The owner is a constructor argument, so this key may be the keeper key, a deploy-only key, or the owner's own key in CI; it may never be keeper key material that is also named as the owner |
| `DEPLOY_KEY` | Funded deployer raw key, used only by `deploy:contract` | No | Never read by the keeper. Must resolve to `DEPLOYER_ADDRESS`, and that address must hold the chain gas floor; it owns nothing. Refused when it is keeper key material named as `OWNER_ADDRESS` |
| `DEPLOYER_ADDRESS` | The funded wallet the deploy key must resolve to | Required to deploy | `deploy:contract` refuses any other signer, and the gas floor is judged on this address's balance, never the owner's |
| `CHAIN_ID` | The chain for the keeper **and** the deploy: `8453` (Base, default) or `1` (Ethereum mainnet) | No | Every address default, the client and the contract routing come from the chain entry in `src/chains.ts`; the RPC must answer as this chain id or the start refuses. On chain 1 the signing key must equal the contract's `operator()`, read from the contract |
| `OWNER_ADDRESS` | The cold owner address (the phone wallet) | Required at deploy time | The constructor's `owner_` argument; `deploy:contract` refuses to run without it and reads `owner()` back to confirm it. Its private key never needs to exist on any host. `preflight` and `keys:check` compare it with the on-chain owner |
| `ETHERSCAN_API_KEY` | https://etherscan.io/myapikey | Contract reads and verify on chain 1, 8453 and 42161 | A live `contract/getabi` call on chain 8453 must return `status: 1` |
| `ALERT_WEBHOOK_URL` | Discord server → Integrations → Webhooks, or your own endpoint | No | Discord: read-only GET must succeed. Generic endpoints cannot be validated without sending |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | @BotFather, then the chat id | No | `getMe` must return `ok: true`; both or neither must be set |

## Cloudflare and provider API names

These names are exact from Chenzo's secret document. `ONEINCH_API` is first.
Values live in project secrets or Worker secrets, never in a file or a chat.

| Name | Scope | Used by |
| --- | --- | --- |
| `ONEINCH_API` | Worker secret | Cloud Brain `/api/price/oneinch` (1inch Business, 1 RPS free plan) |
| `UNISWAP_API_KEY` | Worker secret | Cloud Brain `/api/quote/uniswap` (6 RPS per key) |
| `NODECLOUD_STAT_API` | Worker secret (reserved) | Env list only; endpoint contract not in the document |
| `NODECLOUD_KEYS_API` | Worker secret (reserved) | Env list only; endpoint contract not in the document |
| `NODECORE_API` | Worker secret (reserved) | Env list only; endpoint contract not in the document |
| `ARB_ONE_RPC` | Worker secret (keyed dRPC URL) | Cloud Brain `/api/chain/arbitrum` |
| `ARB_ONE_WSS` | Worker secret (keyed dRPC URL) | Env list only; Worker routes are HTTP reads |
| `SOL_RPC` | Worker secret (keyed dRPC URL) | Cloud Brain `/api/chain/solana` |
| `SOL_WSS` | Worker secret (keyed dRPC URL) | Env list only; Worker routes are HTTP reads |
| `ETHERSCAN_API_KEY` | Worker secret (reserved) | Keeper verification; no Cloud Brain route |
| `CLOUDFLARE_API_TOKEN` | Project secret | Checked Cloud Brain deploy; guard `cloudflare-api-token-shape` |
| `CLOUDFLARE_ACC_ID` | Project secret | Checked Cloud Brain deploy account id |
| `CLOUDFLARE_ACCESS_KEY_ID` | Project secret (reserved) | R2 S3; no R2 binding in the Worker |
| `CLOUDFLARE_SECRET_ACCESS_KEY` | Project secret (reserved) | R2 S3; no R2 binding in the Worker |
| `CLOUDFLARE_S3_API_ENDPOINT` | Project secret (reserved) | R2 S3; no R2 binding in the Worker |
| `RELAY_KEEPER_TOKEN` | Relay Worker secret | Relay `/keeper` bearer token |
| `RELAY_TOKEN` | Relay Worker secret | Relay core routes and `GET /errors` bearer token |
| `RENDER_API_KEY` | Project secret (reserved) | No Render service in this Worker |
| `SUPABASE_URL` | Var/secret | Shared memory and read-only money status |
| `NEXT_PUBLIC_SUPABASE_URL` | Project secret | Root keeper alias |
| `SUPABASE_SECRET_KEY` | Worker secret alias | Shared memory |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker secret | Shared `brain_memory` writes |
| `SUPABASE_SERVICE_PRIVATE` | Project secret | Live dashboard refresh read (`scripts/dashboard-refresh.mjs`) |
| `SUPABASE_SERVICE_KEY` | Worker secret alias | Shared memory |
| `SUPABASE_KEY` | Worker secret alias | Shared memory |
| `SUPABASE_KEEPER_SCHEMA` | Project secret | Root keeper schema |
| `OPENROUTER_API_KEY` | Worker secret (optional upload) | Cloud Brain model fallback writer (tried first in `src/model-fallback.ts`) and `/api/model/fallback`; live-tested working 2026-12-23 2:23 PM PT |
| `GROQ_API_KEY` | Worker secret (set on the host) | Free model fallback router `src/model-fallback.ts`, second after OpenRouter, over `https://api.groq.com/openai/v1`; a missing key marks Groq OFF |
| `GEMINI_API_KEY` | Worker secret | Free model fallback router `src/model-fallback.ts`, third after Groq, over the OpenAI-compatible `https://generativelanguage.googleapis.com/v1beta/openai/` endpoint; also required by the unchanged Cloud Brain deploy gate |
| `CLOUDFLARE_ACCOUNT_ID` | Project secret (exact name for the model router) | Cloudflare Workers AI account id in `src/model-fallback.ts`, fourth provider; the Cloud Brain deploy checklist keeps its canonical spelling `CLOUDFLARE_ACC_ID` |
| `COINMARKETCAP_API_KEY` | Worker secret (optional upload) | ETH/USD route `/api/price/coinmarketcap`; keeper ETH price, swap cost gas USD and arbitrage net; all-token list read `createTokenPrices` (`quotes/latest?symbol=ETH,BTC,...`, one request); live-tested working 2026-12-23 2:23 PM PT |
| `CRYPTOCOMPARE_API_KEY` | Worker secret (optional upload) | ETH/USD route `/api/price/cryptocompare` through the CoinDesk Data API (canon X01-4, X02-2; key in `x-api-key`, canon X02-4); all-token list fallback `createTokenPrices` (`latest/tick?market=ccix&instruments=ETH-USD,BTC-USD,...`, one request); the old Min API is deprecated since November 2023 and never called; live-tested working 2026-12-23 2:23 PM PT |

The ten dead or refused APIs are FAILED in the one route layer (`src/api-routes.ts`)
and their keys are never read: the Etherscan key in the old key file (invalid),
BscScan and SnowScan (plan does not cover those chains), Google, Circle, Alchemy,
CoinGecko, 1inch, The Graph and Messari. `npm run api:routes` prints the route
table with READY, OFF or FAILED and the last PT read time; it never prints a key
value. `npm run check:api-routes` fails when a dead API is READY or a key value
is printed. The separate `ETHERSCAN_API_KEY` in project Secrets is not changed.

The free model fallback router (`src/model-fallback.ts`) reads `OPENROUTER_API_KEY`,
`GROQ_API_KEY`, `GEMINI_API_KEY`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
only from env by exact name and never prints a value. The fixed fallback order is
OpenRouter, Groq, Google Gemini, Cloudflare Workers AI, then the keyless
Pollinations Classic API (`https://text.pollinations.ai/openai`, no key, only the
anonymous model `openai-fast` / Nemotron 3.5 Lightning). A missing key marks that
provider OFF with its env name. A 429 or 5xx backs off once and moves to the next
provider; no provider is retried. Every failure is logged loudly with provider,
model, status and PT time. Pollinations is marked KEYLESS and is a weak last
resort for small text tasks only, never for code edits or money decisions; its
HTTP 404 for any other model name is logged like any other failure. Live reads at
2026-12-23 02:17 PM PST: `GET https://text.pollinations.ai/models` returned the
one anonymous model, `POST` model `openai` returned HTTP 200 and the answer ok,
and `POST` model `openai-large` returned HTTP 404. `npm run model:status` prints
the table and `npm run check:model-fallback` runs offline.

The full Cloudflare map, routes and deploy commands are in
[CLOUDFLARE.md](CLOUDFLARE.md).

## The keystore (preferred)

The keeper and the deploy accept the standard **Web3 Secret Storage v3** JSON —
the format written by geth, Foundry's `cast wallet import` and MetaMask. The
password is never printed, and the file is decrypted in-process only when a
signature is needed.

```bash
# the file must be owner-only, and so must the password file
chmod 600 /secure/keeper-keystore.json /secure/keeper-password.txt

# exactly one source per role: keystore OR raw key, never both
KEYSTORE_FILE=/secure/keeper-keystore.json
KEYSTORE_PASSWORD_FILE=/secure/keeper-password.txt
```

Before a key is used, `src/signer.ts` verifies all of the following and refuses
the run on any failure:

- only one signing source is configured for the role;
- the keystore and password file are regular, non-symlink files at mode `600`;
- the KDF is `scrypt` (bounded `N`, `r`, `p`) or `pbkdf2-hmac-sha256` (`c`
  bounded), the cipher is `aes-128-ctr`, and `dklen` is 32;
- the MAC matches — a wrong password is reported as a wrong password, never as a
  decrypted value;
- the declared address, when present, equals the address derived from the key;
- for the keeper, the address equals `OPERATOR_ADDRESS`;
- for a live keeper, `requireOperatorSeparation` also refuses the owner key.

A keystore whose format is not v3 (for example a hardware-wallet export or an
encrypted blob from another app) is not guessed at: export a v3 JSON or provide
the key through a supported signer. Nothing is ever written back to the keystore.

### The owner keystore on the phone

`keeper save-owner-keystore` reads the **owner** key once with echo off (Termux
bracketed-paste markers and control characters are removed), checks the key
resolves to the baked `OWNER_ADDRESS` `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`,
asks for a password of at least 8 characters twice, and writes a standard v3
encrypted JSON file at `~/.config/aave-keeper/owner-keystore.json`. The folder is
mode 700, the file is mode 600, and the command refuses an existing file without
`--replace` and any symlinked file or folder. The key and password are never
printed, logged, put on a command line, or written in plain text.

Later `keeper rotate-operator` and `keeper allow-paths` prefer this keystore and
ask only for its password. `OWNER_KEYSTORE_FILE` points at a keystore elsewhere;
`OWNER_KEYSTORE_PASSWORD` or `OWNER_KEYSTORE_PASSWORD_FILE` skips the prompt.
With no keystore they fall back to the hidden owner-key prompt. These owner
steps never read `PRIVATE_KEY`, `KEYSTORE_FILE`, `DEPLOY_KEY` or
`DEPLOY_KEYSTORE_FILE`.

## Key separation (why there are two keys)

The contract has an immutable `owner` and a revocable `operator`:

- **`owner`** — a cold key (ideally a multisig). Receives every cent of profit,
  can set or revoke the operator, can pause all liquidations, can rescue dust.
- **`operator`** — the hot keeper key in `PRIVATE_KEY`. Can start liquidations
  and nothing else. It can never receive profit, move funds or change roles.

Deploy with the funded **deployer** key as `DEPLOY_KEY` (or
`DEPLOY_KEYSTORE_FILE`), the funded address in `DEPLOYER_ADDRESS`, and the two
roles in `OWNER_ADDRESS` and `OPERATOR_ADDRESS`:

```bash
# once, from the funded deployer key
DEPLOY_KEY=<deployer key> DEPLOYER_ADDRESS=<funded deployer> OWNER_ADDRESS=<cold owner> OPERATOR_ADDRESS=<hot keeper> npm run deploy:contract -- --confirm
```

`DEPLOYER_ADDRESS` is what makes the wrong-key deploy impossible: the deploy key
must resolve to it, or the script refuses before it estimates anything. The owner
and the operator are constructor arguments, so the deploy key owns nothing and
the owner key stays cold. `preflight` reports the same condition as
`deploy key is the deployer`.

`preflight` fails `owner separated from keeper` when the two roles are the same
address, so a single-key setup is visible rather than silent.

A stolen keeper key can therefore waste gas and trigger liquidations that pay
**you**. Revoke it with `setOperator(<new address>)` from the owner; the owner
address itself never changes, so rotation no longer means redeploying.

## What a free Etherscan key can do on Base

Etherscan's changelog is explicit that source code and ABI endpoints stay free on
all plans, while other modules are plan-gated per chain. Probed with this
project's key on chain 8453:

| Endpoint | Free key on Base |
|---|---|
| `contract/getabi` | works — used by `keys:check` as the probe |
| `contract/getsourcecode` | works |
| `contract/verifysourcecode` (POST) | **plan-gated** on chain 8453; `verify:contract` stops with the free route (the website form) |
| `contract/getcontractcreation` | **plan-gated** |
| `stats/*`, `proxy/*` | **plan-gated** (`NOTOK`: “Free API access is not supported for this chain”) |
| Metadata / nametags | Pro Plus or Enterprise only |

So the key reads source and ABI, but it cannot publish source to Base through the
API: a live submit on chain 8453 answered "Free API access is not supported for
this chain". The free way is the Basescan website form at
<https://basescan.org/verifyContract> with the Standard JSON input, compiler
`v0.8.26+commit.8a97fa7a`, optimizer on with 200 runs, cancun, MIT and the seven
constructor arguments. `verify:contract` prints that path and sends one request,
never a retry. Nothing in the keeper depends on the gated modules. Etherscan's
December 2026 error responses also carry an `agent_help` object; `keys:check`
prints its message when present.

## Enforcement

- **Missing required key** → the keeper will not start.
- **Configured but invalid key** → `keys:check` exits 1, and the keeper fails on
  first use rather than degrading silently.
- **Half-configured alerts** (token without chat id) → startup throws. An alert
  channel that silently drops messages is worse than none.
- **Wrong chain** → `src/index.ts` refuses to run before any signing.

## Getting a key into this project

1. Create it on the provider's site (links above).
2. Open Settings → Project settings → Secrets and add it under the exact name in
   the table. Do not paste it into the chat.
3. Send a new message — secrets reach commands on the following turn — then ask
   for `npm run keys:check`.

When running locally, copy `.env.example` to `.env` and fill it in there. Both
paths are git-ignored.

## Re-measuring the endpoint lists

The defaults are measured, not guessed. The 23 Dec 2026 m345 sweep timed 10
`eth_blockNumber` calls per host from the Freebuff cloud runner (TTFB and RTT,
median and p95; full table in `docs/research/latency-2026-12-23.md`) and ranked
the log-capable hosts fastest healthy first. The earlier 14 Dec 2026 log sweep
and 18 Dec 2026 rpc-health rerun made the first lists. The defaults now carry
fourteen endpoints:

| Chain | Endpoint | Median RTT | Logs |
|---|---|---|---|
| 8453 | `https://base.drpc.org` | 52.4 ms | yes |
| 8453 | `https://gateway.tenderly.co/public/base` | 74.0 ms | yes |
| 8453 | `https://base-rpc.publicnode.com` | 83.4 ms | yes |
| 8453 | `https://base-mainnet.gateway.tatum.io` | 118.1 ms | yes |
| 8453 | `https://base.daybreak-rpc.network` | 187.5 ms | yes |
| 8453 | `https://rpc-base.blockmachine.io` | 242.7 ms | yes |
| 1 | `https://eth.drpc.org` | 47.6 ms | yes |
| 1 | `https://rpc.flashbots.net` | 71.3 ms | yes |
| 1 | `https://mainnet.gateway.tenderly.co` | 80.1 ms | yes |
| 1 | `https://ethereum-rpc.publicnode.com` | 82.7 ms | yes |
| 1 | `https://eth.blocktailor.com` | 146.6 ms | yes |
| 42161 | `https://arb1.arbitrum.io/rpc` | 74.9 ms | yes |
| 42161 | `https://arbitrum-one-rpc.publicnode.com` | 86.0 ms | yes |
| 42161 | `https://arbitrum-rpc.publicnode.com` | 86.1 ms | yes |

Blockreq (`https://base-rpc.blockreq.com/v1/rpc/public`) answered HTTP 429 on
the first call on 23 Dec 2026 and left the Base default. Tatum was re-measured
at one call per 15 s under its 5/min keyless limit. Reads only, so never a log
fallback: `mainnet.base.org`, `1rpc.io/base` and `1rpc.io/eth` (50-block log
cap), `base.meowrpc.com` (no logs at all).

Borrow log scan on mainnet: `src/borrowers.ts` skips `rpc.flashbots.net` for
log ranges (HTTP 429 on 100-block Borrow chunks, measured 2026-12-18) while the
host stays in the HTTP read list. A host that answers HTTP 403 or 429 for a
Borrow chunk is put in a 300-second cooldown after one concise error line
(host, status, cooldown, range, error detail; no request body), and later
chunks skip it. The configured and measured fallbacks (`mainnet.gateway.tenderly.co`,
`cloudflare-eth.com`) still serve the range. If every host is in cooldown the
scan fails closed without splitting and retries from the first unread block.

```bash
npm run rpc:check
```

It probes every endpoint in the Base default (`src/config.ts`) and in every
chain entry (`src/chains.ts`), prints name, latency, chain id and PASS or FAIL,
and exits 1 when a log-path endpoint fails. It is a network check, so it is not
in `npm test` or `npm run verify`. Run it when a list changes and before a phone
deploy. A keyed `BASE_RPC_URL` still wins over every default.

## Notes

- A public RPC works for dry runs but throttles `eth_getLogs`; a paid endpoint is
  needed for continuous live operation.
- One Etherscan key covers Base for reads, but not for publishing: V2 with
  `chainid=8453` refuses `verifysourcecode` on the free plan (“Free API access is
  not supported for this chain”). The contract `0x1d8030e6…` was verified through
  the website form instead, so verification needs no paid plan. The free tier also
  refuses `stats` and `proxy` on Base, so those are not valid ways to test a key.
- Rotating a key means updating the secret and re-running `npm run keys:check`.
- If a key is ever exposed outside these stores, revoke it at the provider first,
  then replace it. Rotating the keeper key does **not** require a redeploy: the
  owner calls `setOperator(<new keeper address>)`. Rotating the owner key does,
  because `owner` is immutable by design.
- `.env` and the user secrets file must be mode 600. `npm run env:init` sets and
  repairs both, `preflight` fails otherwise, and `npm run check:secrets` fails if
  either file is ever tracked by git.

## Base (8453) with a free key — measured, not assumed

Probed 2026-12-04 against `https://api.etherscan.io/v2/api?chainid=8453`:

| Module | Endpoint | Result |
| --- | --- | --- |
| contract | `getabi` | `status 1`, ABI returned |
| contract | `getsourcecode` | `status 1` |
| contract | `verifysourcecode` | `NOTOK`, "Free API access is not supported for this chain" (live submit, 9 Dec 2026) |
| account | `txlist`, `tokenbalance` | `NOTOK`, "Free API access is not supported for this chain" |
| logs | `getLogs` | `NOTOK`, same message |
| proxy | `eth_blockNumber` | `NOTOK`, same message |
| stats | `ethprice`, `ethsupply` | `NOTOK`, same message |
| nametag | any | `NOTOK-Access not allowed` (Enterprise / Pro Plus) |

Consequence: Etherscan is used only to verify the deployed contract. Borrower
discovery, balances and logs all come from `RPC_URL`, which is why the RPC
list is the thing worth paying for if latency ever needs improving. A
`logs/getLogs` fallback for deep borrower history is not available on a free
Base key, so the keeper's chunked RPC scan is the only discovery path.

## RPC calls per hour

Two groups dominated a watch pass, and both were reading one item per request.
Everything below is measured, not derived from the constants: a counting proxy
sat in front of a Base fork, the keeper ran behind it in dry run, and every
JSON-RPC request it made was tallied by method and by `eth_call` target.

### Where a pass spends its calls

| Group | File and function | Before | After |
| --- | --- | --- | --- |
| Reserve prices | `src/market.ts`, `MarketReader.assess` → `MarketReader.pricesFor` → `src/oracle-batch.ts` | 13 `eth_call` (`getAssetPrice`, one per reserve with a non-zero threshold) | 1 `eth_call` (`Multicall3.aggregate3`) |
| Reserve positions | `src/market.ts`, `MarketReader.assess` | 13 `eth_call` (`getUserReserveData`) | 13, unchanged |
| Account health | `src/market.ts`, `MarketReader.accountData` | 1 `eth_call` (`getUserAccountData`) | 1, unchanged |
| Reserve metadata | `src/market.ts`, `MarketReader.reserveMeta` | 15 `getReserveConfigurationData` + 15 `symbol`, cached 5 min | unchanged |
| Reserve list | `src/market.ts`, `MarketReader.reserves` | 1 `getReservesList`, cached 10 min | unchanged |
| Price fast path | `src/oracle-feed.ts`, `PriceWatch.read` | 1 `eth_call` (already a Multicall3) per poll | unchanged |
| Tip shelf | `src/tip-shelf.ts`, `collectShelfFromHistory`, called from `src/keeper.ts` `refreshShelf` | 20 `eth_getBlockByNumber` with every transaction + 1 `eth_blockNumber` | 1 `eth_feeHistory` + 1 `eth_blockNumber` |

Base lists fifteen reserves. Two are dead (a zero liquidation threshold), so a
position read runs for thirteen. The old price group asked for those thirteen;
the batch asks for every reserve it is given in the same one request.

### The measured window

One keeper, dry run, no socket, so the timer path: `POLL_MS` 100,
`ORACLE_POLL_MS` 100, `SWEEP_MS` 15000, the defaults. Five borrowers in the
index, none of them near the line, so no position scan ran inside the window.

- Chain read: anvil fork of Base at block 70,278,093, forked through
  `https://base.publicnode.com`.
- Window: 60.006 s, 11:13:33Z to 11:14:33Z on 14 Dec 2026, 600 passes.
- Source: every request the keeper's own client made, counted by a small
  JSON-RPC proxy on `127.0.0.1:8550` that tallies each request by method and by
  `eth_call` target plus selector, then forwards it to the fork. The proxy is a
  local measuring tool and is not part of this tree.

| Method | n in 60 s | per hour at this rate |
| --- | --- | --- |
| `eth_call` to the canonical Multicall3 deployment, `aggregate3` (`0x82ad56cb`) | 564 | 33,840 |
| `eth_feeHistory` | 10 | 600 |
| `eth_blockNumber` | 10 | 600 |
| total | 584 | 35,040 |

The 564 is the price fast path, one Multicall3 per `ORACLE_POLL_MS`, plus about
four sweeps. That read was already one call per poll before this change and is
still one; it is the largest single load the keeper has, and no price read in a
scan adds to it.

### What the two changes did, measured

| Read | Before, per hour | After, per hour |
| --- | --- | --- |
| Tip shelf | 12,600 requests (600 refreshes x 21) | 1,200 requests (600 refreshes x 2) |
| Reserve prices in a scan | one `getAssetPrice` per priced reserve | 1 `aggregate3` |

The shelf row is the one this window proves: 10 refreshes in 60 s, each exactly
one `eth_feeHistory` and one `eth_blockNumber`, which is 1,200 requests an hour
against the 12,600 the block bodies cost. The price row is proved by one scan of
the same fork through the same reader: 47 requests, of which 1 is the price
batch, 13 are position reads, 15 configuration reads, 15 `symbol` reads, 1 the
reserve list, 1 the account health and 1 the block number. The scan is cold, so
the 30 metadata reads are the once-per-five-minutes cost, not a per-scan one.

### Mainnet pass, measured 2026-12-16

One mainnet pass is 64 hot accounts (`HOT_MAX` default) and one unhealthy
account, against 69 reserves (55 liquidatable, 14 dead), matching the mainnet
dry-run log `logs/keeper-dry.log`. The counter is a scripted fake client in the
workspace that tallies every `eth_call`, `getGasPrice` and `balanceOf` request;
the before run called `MarketReader.accountData` 64 times plus
`MarketReader.assess` once, and the after run calls `accountDataBatch` once plus
`assess` once.

| Pass | Before, 16:31 UTC | After, 16:38 UTC |
| --- | --- | --- |
| Cold (first pass, metadata uncached) | 263 reads | 7 reads |
| Warm (next pass, metadata cached) | 120 reads | 2 reads |

The before cold pass was 64 `getUserAccountData`, 1 `getReservesList`, 1 oracle
`aggregate3`, 69 `getReserveConfigurationData`, 69 `symbol`, 55
`getUserReserveData`, 1 `getGasPrice`, 1 `getAssetPrice` and 1 `balanceOf`. The
after cold pass is 4 `aggregate3` (account health, prices, reserve metadata,
reserve positions), 1 `getReservesList`, 1 `getGasPrice` and 1 `balanceOf`; the
warm pass is 2 `aggregate3` (account health and reserve positions).
`tests/market.test.ts` pins the 24-read ceiling and fails if either pass goes
above it.

### The one number that moved

`eth_feeHistory` reports each block's tip at the 75th percentile, weighted by
gas. The block bodies reported every landed transaction, and the shelf took the
75th percentile of the pooled set. Those are two weightings of the same market,
and they are not identical. Measured on Base at block 70,223,126 over the same
20 blocks: 0.005000 gwei from the bodies, 0.005629 gwei from
`eth_feeHistory` (+12.6%, about 0.63 M wei). The shelf is still cut by the
operator floor and the policy cap before any bid.

### The fallback

`src/oracle-batch.ts` logs one warning naming the block and the asset count when
the Multicall3 call fails, then reads each price on its own. An asset that
answers nothing is absent from the price map with its reason, never a zero: the
reserve is excluded from the position and, if every reserve is that, the scan
throws instead of reporting a healthy position.

## One Etherscan key rule (read 2026-12-21 PT)

Never ask Chenzo for a Basescan API key. One `ETHERSCAN_API_KEY` covers Base
(`chainid=8453`) and Arbitrum (`chainid=42161`) through Etherscan V2 at
`https://api.etherscan.io/v2/api`. Source: https://docs.etherscan.io/llms.txt
(read 2026-12-21 PT) and https://docs.etherscan.io/rate-limits (read
2026-12-21 PT). The free tier is 3 calls/second and up to 100,000 calls/day;
requests are blocked at the daily limit until it resets. The old
`BASESCAN_API_KEY` and `ARBISCAN_API_KEY` names are no longer read by this repo.

## Universal terminal dashboard settings

The dashboard (`scripts/dashboard.sh`) reads these optional settings from the
process environment; none is a secret and none is required. They are listed here
for the env canon, not read from `.env` by the dashboard itself. The shared
folder must never hold keys or secrets.

- `DASH_REPO_ROOT`, `DASH_HOME`, `DASH_SHARED_DIR`, `DASH_WORKSPACES_ROOT`
- `DASH_KEEPER_SITE_URL`, `DASH_CHRONOS_URL`, `DASH_PM2_NAME`
- `DASH_REMOTE_USER`, `DASH_REMOTE_HOST`, `DASH_REMOTE_PORT`, `DASH_REMOTE_SHARED_DIR`
- `DASH_BASHRC`, `DASH_STARTUP_SCREEN`

Setup and defaults are in [DASHBOARD.md](DASHBOARD.md).
