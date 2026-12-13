# Keys, Validation and Compliance

No key is ever pasted into chat, written to a source file, printed to stdout, or
committed. Keys live in one of two places:

- **This project's secrets** (Settings → Project settings → Secrets) when the
  keeper runs here. These reach commands on the next turn.
- **A local `.env`** when you run it yourself. `.env` is git-ignored.

`npm run keys:check` validates everything that is present. It prints provider
hosts and addresses only; webhook URLs are shown with key segments replaced by
`***`, and private keys are never rendered.

## What each key is for

| Key | Where to get it | Required | How it is validated |
|---|---|---|---|
| `RPC_URL` | Any Base RPC provider (Alchemy, QuickNode, Ankr, dRPC, publicnode). Comma-separate several. | Yes (has a public default) | `eth_chainId` must return **8453**; latency is measured per endpoint |
| `KEYSTORE_FILE` | The keystore created on the owner's device | Preferred over `PRIVATE_KEY` | v3 JSON, `chmod 600`, not a symlink. Password from `KEYSTORE_PASSWORD` or an owner-only `KEYSTORE_PASSWORD_FILE`. MAC, declared address and `OPERATOR_ADDRESS` are all verified before signing |
| `PRIVATE_KEY` | Your own wallet / KMS export | Raw fallback for live trading | 64 hex chars, `0x` prefix optional (MetaMask exports it bare); normalized to `0x…` on load. Setting both this and `KEYSTORE_FILE` is refused as ambiguous |
| `FLASH_LIQUIDATOR` | Output of `npm run deploy:contract` | Only for flash funding | Contract code must exist, be unpaused, and the signer must be its `owner()` **or** its `operator()` |
| `OPERATOR_ADDRESS` | The hot keeper address you want authorised | Only at deploy time | The deploy prints the owner-only `setOperator(address)` call; the owner signs it on the owner's device. The deployer cannot set it, because the deployer is not the owner |
| `DEPLOY_KEYSTORE_FILE` | The funded **deployer** keystore, used only by `deploy:contract` | No | Same v3 checks as the keeper keystore, with `DEPLOY_KEYSTORE_PASSWORD` / `DEPLOY_KEYSTORE_PASSWORD_FILE`. Must resolve to `DEPLOYER_ADDRESS`; remove it after the deploy |
| `DEPLOY_KEY` | Funded deployer raw key, used only by `deploy:contract` | No | Must resolve to `DEPLOYER_ADDRESS`; never read by the keeper. Delete it after the deploy — it signed one transaction and owns nothing |
| `OWNER_ADDRESS` | The cold owner address, passed to the constructor | Strongly recommended | `deploy:contract` refuses unless the fourth constructor argument is this address; `preflight` and `keys:check` compare it with the on-chain `owner()`. It signs nothing here and needs no balance |
| `DEPLOYER_ADDRESS` | The funded wallet that signs the deploy | Required to deploy | The deploy key must resolve to this address, and this address must hold the chain gas floor. It owns nothing and receives nothing |
| `BASESCAN_API_KEY` / `ETHERSCAN_API_KEY` | https://etherscan.io/myapikey | Only to publish source | A live `contract/getabi` call on chain 8453 must return `status: 1` |
| `ALERT_WEBHOOK_URL` | Discord server → Integrations → Webhooks, or your own endpoint | No | Discord: read-only GET must succeed. Generic endpoints cannot be validated without sending |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | @BotFather, then the chat id | No | `getMe` must return `ok: true`; both or neither must be set |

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

## Key separation (why there are two keys)

The contract has an immutable `owner` and a revocable `operator`:

- **`owner`** — a cold key (ideally a multisig). Receives every cent of profit,
  can set or revoke the operator, can pause all liquidations, can rescue dust.
- **`operator`** — the hot keeper key in `PRIVATE_KEY`. Can start liquidations
  and nothing else. It can never receive profit, move funds or change roles.

Deploy with the funded **deployer** key as `DEPLOY_KEY` (or
`DEPLOY_KEYSTORE_FILE`), the funded deployer address in `DEPLOYER_ADDRESS`, and
the cold owner in `OWNER_ADDRESS`:

```bash
# once, from the funded deployer key
DEPLOY_KEY=<deployer key> \
DEPLOYER_ADDRESS=<funded deployer> \
OWNER_ADDRESS=<cold owner address> \
OPERATOR_ADDRESS=<hot keeper address> \
npm run deploy:contract -- --confirm
```

`DEPLOYER_ADDRESS` is what makes the wrong-key deploy impossible: the deploy key
must resolve to this address, or the script refuses. The owner is a constructor
argument, so the deployer pays gas and owns nothing — the owner key stays cold
and never signs the deploy. `preflight` reports the same condition as
`deploy key is the deployer`.

The owner then authorises the keeper with one owner-signed `setOperator` call.
`preflight` fails `owner separated from keeper` when the two are the same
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
| `contract/verifysourcecode` (POST) | reachable — used by `verify:contract` |
| `contract/getcontractcreation` | **plan-gated** |
| `stats/*`, `proxy/*` | **plan-gated** (`NOTOK`: “Free API access is not supported for this chain”) |
| Metadata / nametags | Pro Plus or Enterprise only |

So the key is sufficient for publishing source, and nothing in the keeper depends
on the gated modules. Etherscan's December 2026 error responses also carry an
`agent_help` object; `keys:check` prints its message when present.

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

## Notes

- A public RPC works for dry runs but throttles `eth_getLogs`; a paid endpoint is
  needed for continuous live operation.
- One Etherscan key covers Base: verification uses Etherscan V2 with
  `chainid=8453`, and the free tier allows the `contract` module there. It does
  **not** allow `stats` or `proxy` on Base (“Free API access is not supported for
  this chain”), so those are not valid ways to test a key.
- Rotating a key means updating the secret and re-running `npm run keys:check`.
- If a key is ever exposed outside these stores, revoke it at the provider first,
  then replace it. Rotating the keeper key does **not** require a redeploy: the
  owner calls `setOperator(<new keeper address>)`. Rotating the owner key does,
  because `owner` is immutable by design.
- `.env` must be mode 600. `npm run env:init` sets and repairs it, `preflight`
  fails otherwise, and `npm run check:security` runs the same check in `verify`.

## Base (8453) with a free key — measured, not assumed

Probed 2026-12-04 against `https://api.etherscan.io/v2/api?chainid=8453`:

| Module | Endpoint | Result |
| --- | --- | --- |
| contract | `getabi` | `status 1`, ABI returned |
| contract | `getsourcecode` | `status 1` |
| contract | `verifysourcecode` | reachable, POST required |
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
