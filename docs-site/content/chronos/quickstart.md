## What you need

Node.js 18 or newer is the only prerequisite. (Source: `README.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

Run commands from the console package folder:

```sh
cd ingest/chronos-console
sh install.sh --no-auto --no-service
node bin/chronos.cjs verify
node bin/chronos.cjs doctor
```

`install.sh --no-auto --no-service` unpacks the sealed dependency bundle offline and installs the `chronos` command. `verify` checks the code against its seal. `doctor` checks settings, policies, nodes and services in read-only mode. Without the two flags, `install.sh` also starts the background engine and runs autopilot. Nothing in this path signs or sends a transaction. (Source: `README.md`, read 2026-12-25 22:06 PST.)

`npm ci` alone is not this install: the seal covers the runtime libraries too, so `verify` fails until `install.sh` has unpacked the sealed bundle. (Source: `README.md`, read 2026-12-25 22:06 PST.)

## Then walk the mainnet steps

`chronos mainnet` prints every remaining step to trade on Arbitrum One, in order: settings, real checks, contract version, executor. It is safe to run again. In a pipe, or with `--yes`, it prints the plan and asks nothing. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, `COMMANDS.md`, read 2026-12-25 22:06 PST.)

The first-time order is:

1. Install on the device.
2. Approve the device in the portal with its pairing code; check with `chronos device`.
3. Run `chronos setup` to import or enter keys and settings.
4. Set the websocket feed with `chronos set ARBITRUM_WSS_URL`.
5. Set `TAX_RESERVE_VAULT` and `PAYOUT_WALLET_ADDRESS`.
6. Create the executor key in cloud KMS and record its address and key name.
7. Deploy and set up the contract with `chronos deploy` (asks for `YES` before each send).
8. Deploy the portal.

The engine starts in SHADOW. It switches to LIVE on its own only when your promotion rules hold. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)

## Settings and keys

Settings live in `ingest/chronos-console/.env` at mode 600. The file is not in the repository. `chronos setup` fills one tested value at a time, and `chronos doctor` names what is still missing. (Source: `README.md`, read 2026-12-25 22:06 PST.)

Never print, commit or paste a secret. The executor key lives in Google Cloud KMS and is never exported. (Source: `README.md`, `docs/SECURITY.md`, read 2026-12-25 22:06 PST.)

## Check it before you trade

- `chronos verify-real` runs every test stand-in's real counterpart and sends nothing on chain.
- `chronos watch-allow` compares what the contract allows with what the venues need.
- `chronos beat` prints the newest heartbeat age and exits 1 when it is stale.

(Source: `README.md`, `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)
