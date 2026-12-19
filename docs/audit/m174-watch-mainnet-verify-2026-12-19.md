# m174 watch-mainnet second-method check (2026-12-19)

Verifier: Freebuff (verify agent, m174). Read-only check. No secret, token or
key was read or printed. No transaction was sent and no database row was
written.

All California times are America/Los_Angeles (PST, UTC-8 on this date).
Sources and read times are given for every number.

## 1. Watch file read: FAILED at block 26665623

I looked for `jobs/watch-mainnet/last.json` as written at block `26665623`.
The read is **FAILED**: no such file exists in the repo or in this chat
workspace at that block.

Paths checked at 2026-12-19 08:39:21 PST:

- Repo root `jobs/watch-mainnet/last.json` in this clone: missing (`FAILED`).
  Source: `ls` and file lookup in the clone, read 08:39:21 PST.
- Chat root `jobs/watch-mainnet/last.json`: missing (`FAILED`). Source: file
  lookup in `/workspace/chats/998b87db2f5c8c9cca6b0ce4`, read 08:39:21 PST.
- Only local copies found: `buffy-workspace/jobs/watch-mainnet/last.json`,
  `tmp-buffy-workspace/jobs/watch-mainnet/last.json` and
  `verify-m142-buffy/jobs/watch-mainnet/last.json`. All three have block
  `26647758`, host `https://ethereum-rpc.publicnode.com`, time
  `2026-12-17T04:46:13.847Z` (2026-12-16 20:46:13 PST), sha256
  `c409be1816785828f2784adfb1dbdec1c08562f480b1633155ad2dcfd5edf0e5`, 4112
  bytes. Source: `sha256sum` and node read of
  `buffy-workspace/jobs/watch-mainnet/last.json`, read 08:39:21 PST.
- No file in the workspace contained block `26665623`. Source: search of the
  workspace JSON, markdown and log files, read 08:39:21 PST.

The stale file at block `26647758` has for the two accounts:

- `0x19647b0e6f6e3776378dac18047148d324472e02`: health
  `1.0007252536386637`, debt USD `2345965.03484708`, threshold `9500`.
- `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`: no row. It is listed in
  `zeroDebtAddresses`, so the file records zero debt and no health for it.

I cannot confirm a match against the block `26665623` watch file because that
file read is FAILED. The comparison against the only available stale file is
below and is labeled as a different block.

## 2. Independent recompute at block 26665623

Own code path: `/tmp/m174-recompute.mjs` (raw JSON-RPC, selector `0xbf92857c`
on Aave V3 Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, BigInt parse of
the six return words). This does not use the watch script or its numbers.

- Primary host: `https://eth.drpc.org` (different from
  `https://ethereum-rpc.publicnode.com`).
- Read time: 2026-12-19 08:37:20 PST (`/tmp/m174-chain.json`,
  `readAtUTC` plus command clock).
- Block: `26665623`. Block hash:
  `0x637c7f3008c345aa9b8a9b04f70660c719b276499eb1eac08d85e906e35e8751`.
  Block timestamp: 2026-12-19 08:31:35 PST.
- Cross-check host: `https://eth-mainnet.public.blastapi.io`, read
  2026-12-19 08:38:01 to 08:38:38 PST (`/tmp/m174-crosscheck.json`). It
  returned the same block hash and the same raw words for both accounts.
  Exact match with drpc: true.

Values from `getUserAccountData` at block `26665623`:

| Account | Health factor | Debt USD | Raw debt base units | Threshold bps | Contract healthFactor word |
| --- | ---: | ---: | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | `1.0006849024293316` | `1714194.84904466` | `171419484904466` | `9500` | `1000684902429331656` |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | `1.0006930747022744` | `2773976.08969336` | `277397608969336` | `9500` | `1000693074702274389` |

My own BigInt formula `collateral * threshold * 1e18 / (10000 * debt)` gave
`1000684902429331656` and `1000693074702274389`; these equal the contract's
own `healthFactor` word for each account. Debt USD is raw debt divided by
`1e8` (`100000000`).

## 3. Side-by-side comparison

Stated tolerance: health factor absolute `1e-12`; debt USD absolute
`0.000001` USD. Raw integer debt must be equal for an exact match.

| Account | Value | Stale file, block 26647758 | Recompute, block 26665623 | Difference (recompute minus file) |
| --- | --- | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Health | `1.0007252536386637` | `1.0006849024293316` | `-0.000040351209332101234` |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Debt USD | `2345965.03484708` | `1714194.84904466` | `-631770.1858024197` |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Health | no row (zero debt list) | `1.0006930747022744` | not comparable |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Debt USD | `0` (in `zeroDebtAddresses`) | `2773976.08969336` | `+2773976.08969336` |

Verdict: **both recomputed values do not match the only available watch file**,
which is stale at block `26647758`. The differences above are far larger than
the stated tolerance. The watch file written at block `26665623` was not
present, so its match status is FAILED and unconfirmed. The block gap is
`17865` blocks (`26665623 - 26647758`).

## 4. Method check at the old block

As a second-method control, the same code read block `26647758` through
`https://eth.drpc.org` and `https://eth-mainnet.public.blastapi.io` at
08:37:20 to 08:38:38 PST. Both hosts matched the stale file exactly:

- `0x19647b0e6f6e3776378dac18047148d324472e02`: health
  `1.0007252536386637`, debt USD `2345965.03484708`, raw debt
  `234596503484708`. Difference from file: health `0`, debt `0`.
- `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`: raw debt `0`, health `null`;
  this matches its presence in `zeroDebtAddresses`.

This shows my computation matches the watch formula when both read the same
block. It does not replace the missing block `26665623` watch file.

## 5. Host failures seen

Host probe source: `/tmp/m174-host-probe.log`, read 2026-12-19 08:41:18 to
08:41:20 PST. Cross-check source: `/tmp/m174-crosscheck.json`, read 08:38:01 to
08:38:38 PST.

- `https://rpc.ankr.com/eth`: FAILED, RPC error `-32000` `Unauthorized: You
  must authenticate your request with an API key`.
- `https://rpc.mevblocker.io`: earlier probe timed out; the 08:41:18 to
  08:41:20 PST probe returned the block header, but it was not used for the
  account calls.
- `https://eth.llamarpc.com`: FAILED, HTTP 403.
- `https://eth.merkle.io`: FAILED, HTTP 429 rate limit.
- `https://ethereum.blockpi.network/v1/rpc/public`: FAILED, HTTP 503
  `Apikey not found`.
- `https://1rpc.io/eth`: FAILED, HTTP 403.
- `https://rpc.flashbots.net`: header read succeeded, `eth_call` FAILED, HTTP
  403 `rpc method is not whitelisted`.
- `https://eth-mainnet.public.blastapi.io`: first call FAILED HTTP 429, then
  retries succeeded and matched drpc exactly.
- `https://eth.drpc.org`: succeeded at both blocks and was the primary host.

No failed read was treated as zero or empty.

## Verdict

| Item | Result |
| --- | --- |
| Watch file at block 26665623 | FAILED: file not present; only stale file at block 26647758 exists |
| Own recompute at block 26665623 via drpc | health `1.0006849024293316`, debt USD `1714194.84904466` for `0x1964...`; health `1.0006930747022744`, debt USD `2773976.08969336` for `0x08fc...` |
| Cross-check via blastapi | exact raw match with drpc |
| Match to available stale file | NO: differences shown above; block gap 17865 blocks |
| Match to block 26665623 file | FAILED and unconfirmed |
