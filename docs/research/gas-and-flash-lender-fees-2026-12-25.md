# Gas and flash-lender fees, complete, 2026-12-25 (m355)

[← docs map](../INDEX.md)

Read-only research for task m355. No transaction was signed, sent or deployed. No key value was printed. Every number below carries its source and read time in California time (America/Los_Angeles, PST = UTC-8 in December). A failed read is written **FAILED**, never zero. Where an official page does not state a fee, the cell says **NOT STATED**; no fee is invented.

## 1. Read record

### 1.1 Live chain reads today

All live reads ran 2026-12-25 **11:40:17 to 11:40:36 PST** (19:40:17 to 19:40:36 UTC), latest block tag. The project env `RPC_URL` (an Alchemy endpoint) answered HTTP 429 "Monthly capacity limit exceeded" on the first call at **11:38:43 PST**; it was backed off at once and not called again. Public hosts were used instead.

| Chain | Host | Block | WETH/USD read (Aave oracle) |
| --- | --- | ---: | ---: |
| Ethereum mainnet (1) | `ethereum-rpc.publicnode.com` | 26,709,515 | $1,572.13 |
| Base (8453) | `base-rpc.publicnode.com` | 75,186,249 | $1,576.75563939 |
| Arbitrum One (42161) | `arb1.arbitrum.io` | 536,672,278 | $1,575.64 |

A second read of Aave `FLASHLOAN_PREMIUM_TOTAL()` and `FLASHLOAN_PREMIUM_TO_PROTOCOL()` on mainnet used `eth.drpc.org` at **11:41 PST** and matched the first host exactly.

### 1.2 Documentation pages read today

| Page | URL | Read at (PST) | Result |
| --- | --- | --- | --- |
| Ethereum gas and fees | <https://ethereum.org/en/developers/docs/gas/> | 2026-12-25 11:42 | OK |
| EIP-1559 | <https://eips.ethereum.org/EIPS/eip-1559> | 2026-12-25 11:43 | OK |
| EIP-2929 cold/warm | <https://eips.ethereum.org/EIPS/eip-2929> | 2026-12-25 11:43 | OK |
| EIP-3529 refunds | <https://eips.ethereum.org/EIPS/eip-3529> | 2026-12-25 11:43 | OK |
| EIP-4844 blob gas | <https://eips.ethereum.org/EIPS/eip-4844> | 2026-12-25 11:43 | OK |
| EIP-2028 calldata | <https://eips.ethereum.org/EIPS/eip-2028> | 2026-12-25 11:44 | OK |
| Arbitrum gas and fees | <https://docs.arbitrum.io/how-arbitrum-works/gas-fees> | 2026-12-25 11:43 | OK |
| Base network fees | <https://docs.base.org/base-chain/network-information/network-fees.md> | 2026-12-25 11:44 | OK |
| Flashbots Protect settings | <https://docs.flashbots.net/flashbots-protect/settings-guide> | 2026-12-25 11:43 | OK |
| Arbitrum gas and fees (first URL tried) | <https://docs.arbitrum.io/how-arbitrum-works/gas-and-fees> | 2026-12-25 11:43 | FAILED — HTTP 404; the correct URL is the `gas-fees` row above |

Lender fee documentation was read in the canon on 2026-12-23 and 2026-12-24; each row below cites the canon claim and its recorded PT read time, beside today's live read.

---

## 2. What gas is

### 2.1 Plain words

Gas is the unit that measures the work a transaction asks the EVM to do. Every opcode costs gas. The sender names a gas limit (the most it may use) and a price per gas. The transaction pays **gas used × price**. A transfer of ETH costs 21,000 gas. A contract call costs more because each storage read, storage write, external call and calldata byte has a price.

If the transaction reverts, the state changes are undone but **the gas already spent is still paid**. Only unused gas inside the limit is returned. So a failed attempt is not free; it costs the gas used up to the revert.

Gas is paid in the chain's native token: ETH on Ethereum, Base and Arbitrum, and SOL (in lamports) on Solana. A flash-loan fee is **not gas**. It is a token amount owed in the borrowed asset (see section 7).

### 2.2 Exact EVM terms

| Term | Exact meaning | Source (read 2026-12-25 PST) |
| --- | --- | --- |
| Gas unit | One unit of EVM work; opcodes charge fixed or state-dependent units | <https://ethereum.org/en/developers/docs/gas/> |
| Intrinsic gas | Paid before code runs; 21,000 for a plain value transfer | <https://ethereum.org/en/developers/docs/gas/> |
| Calldata byte | 16 gas per non-zero byte, 4 gas per zero byte (the page says zero-byte cost unchanged) | EIP-2028, <https://eips.ethereum.org/EIPS/eip-2028> |
| Cold storage read | `SLOAD` of an unaccessed slot costs 2,100 gas; cold account access (`CALL`, `BALANCE`, `EXT*`) costs 2,600 gas | EIP-2929, <https://eips.ethereum.org/EIPS/eip-2929> |
| Warm storage read | 100 gas for a slot or address already accessed in the same transaction | EIP-2929 |
| Storage write | Setting a zero slot to non-zero costs 20,000 gas; the EIP-2929 text shows a reset at 5,000 minus 2,100, with refunds handled separately | EIP-2929, EIP-3529 |
| Refunds | Refund for clearing a slot is 4,800 gas; the transaction refund is capped at one fifth (`gas_used // 5`) of gas used; `SELFDESTRUCT` refund removed | EIP-3529 |
| Base fee | Per block reserve price set by the protocol from the parent block; burned; may change by at most 12.5% per block on Ethereum | <https://ethereum.org/en/developers/docs/gas/>, EIP-1559 |
| Priority fee (tip) | Paid on top of base fee to the block producer; caps at `maxFeePerGas - baseFeePerGas` | EIP-1559, <https://eips.ethereum.org/EIPS/eip-1559> |
| Max fee | `maxFeePerGas` is the most per gas the sender will pay; unused difference is refunded | EIP-1559, ethereum.org gas page |
| Effective gas price | `min(maxPriorityFeePerGas, maxFeePerGas - baseFeePerGas) + baseFeePerGas` | EIP-1559 reference code |
| Gas limit | Maximum gas the transaction may consume; unused gas is returned; out-of-gas consumes the whole supply and reverts state | <https://ethereum.org/en/developers/docs/gas/> |
| Failed transaction | State reverts; gas used is still charged | <https://ethereum.org/en/developers/docs/gas/> ("The fee is paid regardless of whether a transaction succeeds or fails") |
| Blob gas | A separate gas type for EIP-4844 blob transactions; its own fee market; `MIN_BASE_FEE_PER_BLOB_GAS` is 1 wei and `GAS_PER_BLOB` is 2^17; blob fee is burned and not refunded on failure | EIP-4844, <https://eips.ethereum.org/EIPS/eip-4844> |
| L2 cost (Base) | L2 execution fee + L1 data fee + operator fee when nonzero; `getL1Fee(bytes)` on the GasPriceOracle predeploy `0x420000000000000000000000000000000000000F` | <https://docs.base.org/base-chain/network-information/network-fees.md> |
| L2 cost (Arbitrum) | Child-chain base fee × (child-chain gas used + parent-chain calldata charge converted into child-chain gas); `eth_estimateGas` returns a value that covers the full fee | <https://docs.arbitrum.io/how-arbitrum-works/gas-fees> |
| Solana fee | 5,000 lamports per signature base fee; optional priority fee per compute unit; maximum 1,400,000 compute units per transaction | N01, <https://solana.com/developers/docs/core>, claim N01-1 read 2026-12-25 07:43:23 PST |

### 2.3 Why blob cost matters to this repo

Base posts L2 transaction data to Ethereum using blobs. A Base user does not build a blob transaction; the user pays the **L1 data fee** through the Base sequencer's GasPriceOracle. Base lists `blobBaseFee()`, `baseFeeScalar()` and `blobBaseFeeScalar()` on that oracle (Base network fees page, read 2026-12-25 11:44 PST). `src/l1-fee.ts` prices that L1 data fee by calling `getL1Fee(bytes)` with a representative signed-size payload and charges it to the daily gas budget; if the read fails it charges `L1_FEE_FALLBACK_USD = 0.05` and says so once. Ethereum mainnet (chain 1) returns a measured zero and never calls the Base predeploy (source: comments and code at `src/l1-fee.ts:115-134`).

Arbitrum's parent-chain charge is the Brotli-compressed transaction size multiplied by the parent data price, converted into child-chain gas units (Arbitrum gas and fees page, read 2026-12-25 11:43 PST). `src/l1-fee.ts` does not model Arbitrum's L1 component. Before this task its guard only excluded chain 1, so on Arbitrum it called the Base predeploy address `0x4200…000F`, which is not the Arbitrum oracle. Fixed in this task: only chain 8453 calls the Base oracle; chain 1 returns measured zero; Arbitrum and any other chain return the positive `L1_FEE_FALLBACK_USD` with a named reason and make no oracle call. `tests/l1-fee.test.ts` pins it.

---

## 3. Gas on each chain here

### 3.1 Live gas readings, 2026-12-25 11:40:17–11:40:36 PST

| Chain | Block | `eth_gasPrice` | `eth_maxPriorityFeePerGas` | Last 5 base fees (wei) | Note |
| --- | ---: | ---: | ---: | --- | --- |
| Ethereum mainnet | 26,709,515 | 61,446,686 wei = 0.061446686 gwei | 11 wei (0.000000011 gwei) | 67,047,502 / 74,600,788 / 75,790,782 / 70,217,749 / 61,446,675; next 69,123,678 | EIP-1559; median tip from `eth_feeHistory` rewards ranged 1,000,000 to 1,022,000,000 wei; base fee burned |
| Base | 75,186,249 | 6,000,000 wei = 0.006 gwei | 1,000,000 wei = 0.001 gwei | 5,000,000 in every block | Base minimum base fee 0.005 gwei is binding; tip median 1,000,000 wei (0.001 gwei) |
| Arbitrum One | 536,672,278 | 20,032,000 wei = 0.020032 gwei | 0 wei | 20,016,000 / 20,024,000 / 20,026,000 / 20,000,000 / 20,032,000; next 20,034,000 | Fees dominated by the L2 base fee floor; `eth_feeHistory` reward at 50th percentile is 0 for all 5 blocks |

Sources: `eth_gasPrice`, `eth_maxPriorityFeePerGas`, `eth_feeHistory(5, latest, [50])` and `eth_blockNumber` on the hosts in section 1.1, read 2026-12-25 11:40 PST. Base minimum base fee of 5,000,000 wei is stated on <https://docs.base.org/base-chain/network-information/network-fees.md> (read 2026-12-25 11:44 PST).

### 3.2 How the chains differ

- **Ethereum mainnet**: true EIP-1559. Base fee is burned, tip goes to the builder/validator. A mainnet write from this repo goes only to Flashbots Protect Fast Mode (`https://rpc.flashbots.net/fast?blockRange=2`) with no public fallback (`src/write-path.ts` `MAINNET_WRITE_URL`, `createWriteTransport` in `src/chain.ts:929-936`). Flashbots Protect default drops reverted transactions unless `canRevert` is set; the repo URL must not set `canRevert` or `hint` (Flashbots settings page, read 2026-12-25 11:43 PST; `src/write-path.ts` enforces the exact URL).
- **Base**: OP-stack L2. It pays L2 execution gas plus an L1 data fee plus an operator fee when nonzero (Base network fees page). Its EIP-1559 parameters differ from Ethereum: elasticity 6, base-fee change denominator 125, max change 4% per block, and a minimum base fee of 5,000,000 wei (Base network fees page). A tip does not buy the block; it orders inside the block. The repo's measured Base tips were 0.002 to 1.085510207 gwei, median 0.217605928 gwei over 9 liquidations (data/base-gas-tips-2026-12-21.json, read 2026-12-21 11:24:46 PST).
- **Arbitrum One**: Nitro. The total fee is child-chain base fee × (child gas used + parent calldata charge in child gas units); the parent component uses Brotli-compressed size and a dynamic price per data unit (Arbitrum gas and fees page, read 2026-12-25 11:43 PST). Ordering runs by Priority Gas Auction in two 125 ms rounds per 250 ms block; the tip is `maxPriorityFeePerGas` (docs/FRONT-RUNNING.md, source read 2026-12-23 22:02 PT: <https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/pga>). Today's read shows the 50th-percentile reward is 0 wei and `eth_maxPriorityFeePerGas` is 0, so the base fee is the fee that binds.
- **Solana**: fee = 5,000 lamports per signature plus an optional priority fee per compute unit; maximum 1.4M compute units per transaction (claim N01-1). No Solana flash lender exists in this repo; the Solana path is read-only scan and prepare-only liquidation interfaces (AGENTS.md integration register; `src/solana-liquidation.ts`).

### 3.3 Gas per attempt measured from receipts in the repo

| Measurement | Value | Source and read time |
| --- | --- | --- |
| Mainnet winning liquidation transactions | 14 unique txs in 20 events: min 284,202, median per unique tx 622,971, median per event 1,198,285, max 7,691,214 gas; bound `BUNDLE_GAS_BOUND` = 9,229,457 = ceil(max × 1.20) | `data/bundle-gas-mainnet-2026-12-21.json`, blocks 26,408,300–26,624,300 (events 26,596,580–26,623,823), host mainnet.gateway.tenderly.co, read 2026-12-21 11:24:47 PST |
| Base liquidations | 9 events: min 539,528, median 823,671, max 1,365,342 gas | `data/base-gas-tips-2026-12-21.json`, blocks 66,176,414–66,176,501, host base-rpc.publicnode.com, read 2026-12-21 11:24:46 PST |
| Base receipts over a longer window | median 1,140,000 gas over 4,081 receipts, blocks 54,050,000–67,079,583 | `docs/PROFIT-AUDIT-REAL.md:117`, read 2026-12-07 (no clock time recorded in that source) |
| Base worked quote | gas 168,616 at 6,429,473 wei = 0.001084112019368 ETH = $0.00164705 at WETH $1,509.80 | `docs/research/chain-integrations-2026-12-23.md:371`, block 74,208,168, read 2026-12-23 05:20:09 PST |
| Mainnet deploy (not a liquidation) | gas 9,750,182 estimated; `estCostEth` 0.00155359180608905 at gas price 0.159339775 gwei | `data/deploy-reads-2026-12-24.json`, read 2026-12-24 05:12:59 PST |
| Keeper `GAS_LIMIT` default | 2,500,000 gas policy ceiling (not a median) | `src/config.ts:821`, `.env.example:287`, `policy.json` `maxGasUsd` 300 |

### 3.4 Estimate before sending, and set the fee so the transaction lands

1. **Estimate**: `eth_estimateGas` on the exact calldata from the signing account. The keeper does this in `src/keeper.ts:3149` for the bundle/armed path; a failed estimate refuses the arming rather than falling back to a padded number. `src/readiness.ts:251` also estimates `liquidate` from the operator. For Arbitrum, `eth_estimateGas` already includes the parent-chain charge in child-chain gas (Arbitrum gas and fees page). On Base, add the L1 data fee from `getL1Fee(bytes)` and any operator fee (Base network fees page).
2. **Price**: read the next base fee. On Ethereum/Base use `eth_feeHistory` or the latest block `baseFeePerGas` and set `maxFeePerGas` with headroom (the repo's `computeFeeBid` in `src/gas-bid.ts` uses `min(profit cap, policy cap, balance cap)` and refuses if `maxFeePerGas <= baseFeePerGas`). Set `maxPriorityFeePerGas` at or below `maxFeePerGas - baseFeePerGas` (EIP-1559 rule).
3. **Tip**: Base default `PRIORITY_FEE_GWEI` 0.3 gwei sits above the measured median 0.217605928 gwei; the policy ceiling is `maxPriorityFeeGwei` 15 gwei (`policy.json`). On mainnet today the 50th-percentile reward is 0.001 gwei, and the repo's `eth_maxPriorityFeePerGas` read was 11 wei; on Arbitrum it was 0 wei. `src/keeper.ts:2690-2746` builds the bid and `src/gas-bid.ts` enforces the worst-case rule: at the full gas limit priced at `maxFeePerGas`, net after gas must still clear the zero floor.
4. **Land**:
   - Mainnet: send through `https://rpc.flashbots.net/fast?blockRange=2` only (`src/write-path.ts`, `src/chain.ts:929-936`). No public mempool fallback. A reverted transaction is dropped by default (`canRevert` is forbidden in the URL).
   - Base: normal configured RPC transport; 2 s block, private sequencer queue, no public pending pool (`docs/FRONT-RUNNING.md`).
   - Arbitrum: normal transport, start at the beginning of a 125 ms round with at least `SIGN_BUDGET_MS` (40 ms) left, and drop a signature that crosses a round boundary (`src/rounds.ts`, `docs/FRONT-RUNNING.md`). The tip must pass `arbitrumPriorityFee` in `src/arb-priority.ts`: at or below `PRIORITY_FEE_GWEI` and `policy.maxPriorityFeeGwei`, and strictly below the expected net profit after gas for the attempt.

### 3.5 How to initiate gas spend

- **Who pays**: the sender of the transaction. For a keeper liquidation that is the hot operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; the contract has no funds between transactions and never pays gas (contract holds profit only inside the transaction). For an owner-only call (pause, roles, `setMinProfitBps`, allowlists, rescue, deploy) the cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` pays for owner calls, and the deployer `0x7e0E…350f` paid for the deploy (`docs/MAINNET-DEPLOY.md`).
- **Operator funding (live read 2026-12-25 11:40 PST)**:

| Chain | Operator ETH | Nonce | Owner ETH |
| --- | ---: | ---: | ---: |
| Ethereum mainnet | 0.00688166998509984 (6,881,669,985,099,840 wei) | 2 | 0.000176715260154035 |
| Base | 0.005009860812694344 | 1 | 0.001361236485031348 |
| Arbitrum One | 0.0048 | 0 | 0.000105706366398474 |

The mainnet operator balance matches the last recorded read `0.00688167` ETH in `data/deploy-reads-2026-12-24.json` (0.00688166998509984 ETH, read 2026-12-24 05:12:59 PST). The floor is `MIN_SIGNER_ETH` default `0.005` ETH (`src/finish-plan.mjs`, `.env.example:228`); the mainnet operator is above it, Base is just above it, Arbitrum is below it. A failed balance read must refuse, never read as zero (`src/send-fees.ts:readBalanceLoudly`).

- **Rules that gate a send**:
  - `DRY_RUN=true` is the default (`src/config.ts:708`); `DRY_RUN=false` requires a key or keystore (`src/config.ts:715-720`). Owner scripts need `--confirm`; `DRY_RUN=true` or `--dry-run` wins over `--confirm` (`ownerCallDryRun` in `src/allow-paths.ts:79-88`). `DRY_RUN=false` alone never sends.
  - `OWNER_GAS_CEILING_USD` default `1.00` USD: an owner call whose estimated gas cost in USD is above it is refused, and a missing ETH price refuses too (`src/allow-paths.ts:22-70`; `scripts/set-min-profit-bps.ts:180-195`). This is the one named spend ceiling for each owner call.
  - `MIN_SIGNER_ETH`: operator gas reserve (default 0.005 ETH). `computeFeeBid` keeps this reserve back when capping the bid by the wallet balance (`src/gas-bid.ts`), and `preSendGuard` checks the signer balance against `gasLimit × maxFeePerGas + reserveWei` (`src/execute.ts:326-337`, `506-517`).
  - `PRIORITY_FEE_GWEI` default 0.3 gwei (`src/config.ts:839`), capped at 1000 gwei in config; `policy.maxPriorityFeeGwei` = 15 gwei and `policy.maxGasPriceGwei` = 50 gwei (`policy.json`), with `maxPriorityFeeGwei <= maxGasPriceGwei` enforced (`src/policy.ts:244-246`).
  - `GAS_LIMIT` default 2,500,000 gas, minimum 200,000 (`src/config.ts:821`).
  - `maxDailyGasUsd` 1000 and `maxGasUsd` 300 (`policy.json`) are charged only after a transaction hash comes back (`sendAndCharge` in `src/execute.ts`); a simulation refusal spends nothing.
- **Exact code path that signs and sends a gas-spending transaction**:
  1. `src/index.ts:139` builds the wallet only when a key is configured: `createWallet(cfg)`.
  2. `src/chain.ts:939-951` `createWallet` builds `createWalletClient({ account: privateKeyToAccount(cfg.privateKey), chain, transport: createWriteTransport(...) })`; on chain 1 the transport is `mainnetWriteTransport` (`src/write-path.ts`), otherwise the configured RPC transport.
  3. `src/keeper.ts:2526` calls `act(cfg, client, wallet, { policy, state }, best, true, bid, allowlist)`.
  4. `src/execute.ts:96-130` `act()` checks Arbitrum priority fee when `send` and chain 42161, then runs `requireCaps`, then `actFlash` (flash mode) or `actDirect` (direct mode).
  5. `actFlash`: `client.simulateContract` with the bid's fee fields (`src/execute.ts:293-303`), then `requireCaps` with execution gas + L1 fee, then `preSendGuard` (`src/bundle-preflight.ts:302-305`; checks chain id, contract code, operator role, nonce, gas balance, and `eth_call` simulation), then `wallet.writeContract({ ...request, nonce })` at `src/execute.ts:339`. `wallet.writeContract` signs locally with the viem account and sends `eth_sendRawTransaction` through the write transport.
  6. Direct mode sends an approve first (`src/execute.ts:461`) then the `liquidationCall` (`src/execute.ts:519`), each through `preSendGuard` and `wallet.writeContract`.
  7. Pre-signed path: `src/prepared.ts:233-293` `signLiquidation` calls `signer.signTransaction` with explicit `gas`, `maxFeePerGas`, `maxPriorityFeePerGas`, `nonce`, `chainId`, `type: 'eip1559'`; the keeper later broadcasts with `wallet.sendRawTransaction` at `src/keeper.ts:2456` after `preSendGuard` on the raw payload.
  8. Owner script example: `scripts/set-min-profit-bps.ts:160-205` estimates gas, pins fees with `readPinnedFees`, checks balance and the USD ceiling, then calls `wallet.sendTransaction({ to, data, gas, maxFeePerGas, maxPriorityFeePerGas })` and waits for the receipt.

---

## 4. Flash lender set in the repo

The repo has **18 provider ids, 17 families** (`PROVIDER_AAVE` 1 through `PROVIDER_FLUID` 18 in `contracts/FlashLiquidator.sol:466-484`). Ids 1 and 12 are both Aave V3. The task named about 11 lenders including Radiant; **Radiant is not present** in the provider list, config or contract. There is no Radiant row below because no address or fee exists to read.

Enabled ids per chain (`config/chains/{ethereum,base,arbitrum}.json`): Ethereum 17 ids (all but 9), Base 10 ids `[1,2,3,4,5,6,8,12,13,14]`, Arbitrum 5 ids `[1,2,4,12,13]`.

The contract repays in two styles (`_pulls` in `contracts/FlashLiquidator.sol:779-783`): pullers (Aave 1 and 12, Spark 7, Compound 5, Equalizer 9, DssFlash 11, Morpho 3, Solo 10) get an allowance of exactly `owed = borrowed + fee`; all others are sent `owed` by transfer. Repayment is always inside the provider's callback in the same transaction.

## 5. Per-lender fee table

Column key: **Fee formula** is the formula stated by the source or used by the contract; **Live/cited value** carries its source and PT time. "Token cost" means the fee is paid in the borrowed token and increases `owed`; it is never gas. "Callback gas by borrower" is always yes: the lender calls the callback synchronously inside the borrower's transaction, so every opcode and storage op in the callback is paid by the transaction sender (the operator on a keeper liquidation).

| Id | Lender | Entry / callback | Exact fee formula | Current fee value and source | How charged | Fee is gas or token cost | Callback gas paid by borrower | Restrictions |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool `flashLoanSimple` | `flashLoanSimple` / `executeOperation(address,uint256,uint256,address,bytes)` | `premium = amount * FLASHLOAN_PREMIUM_TOTAL / 10000` (Aave V3 uses percent-mul bps) | **5 bps** (raw 5) live mainnet pool `0x8787…4E2`, Base pool `0xA238…1c5` and Arbitrum pool `0x794a…1aD` at 2026-12-25 11:40 PST; `FLASHLOAN_PREMIUM_TOTAL()` read 5 on all three. Doc: 0.05% at deployment, governance can change (`A08-1`, <https://aave.com/docs/aave-v3/guides/flash-loans>, read 2026-12-23 15:35:56 PST) | Approval pull: approve Pool for `amount + fee`; Pool pulls it after the callback returns true | Token cost in the borrowed asset | Yes | Premium waived for approved flash borrowers on multi-asset `flashLoan()` (id 12), **never** on `flashLoanSimple` (L06 canon; L06 doc read 2026-12-24 05:06:47 PST). Reserve must have liquidity. |
| 2 | Balancer V2 Vault | `flashLoan` / `receiveFlashLoan` | `fee = amount * getFlashLoanFeePercentage() / 1e18`, with the collector read through `getProtocolFeesCollector()` | **0 bps** live: collector `0xce88686553686DA562CE7Cea497CE749DA109f9F` answered `getFlashLoanFeePercentage()` = 0 on mainnet, Base and Arbitrum at 2026-12-25 11:40 PST. Doc: "Currently there are 0 fees for flash loans" (`L01-1`, <https://docs-v2.balancer.fi/reference/contracts/flash-loans.html>, read 2026-12-23 15:35:57 PST) | Transfer: contract sends `amounts + feeAmounts` to the Vault | Token cost | Yes | `msg.sender == vault`; one token per request in this contract; fee is reported by the Vault in `feeAmounts[0]` and must be priced from that value, never assumed 0 (`src/flash-fee.ts`). |
| 3 | Morpho Blue | `flashLoan` / `onMorphoFlashLoan(uint256,bytes)` | Contract passes fee 0 and repays exactly `assets`. No fee function is called | **NOT STATED** in the vendor page (`L03-2`, <https://docs.morpho.org/learn/concepts/flashloans/>, read 2026-12-23 15:35:57 PST; re-read 2026-12-24 05:06:44 PST). Repo audit 2026-12-21 recorded 0 bps in the callback (`docs/PROVIDER-AUDIT.md`, `docs/canon/flash-lenders-2026-12-23.md` section 5). Live fee read was not made today; mark **UNKNOWN / NOT STATED**, not "0" as a vendor fact | Approval pull of `assets` after callback | Token cost | Yes | `msg.sender == morpho`; if Morpho ever charges a fee the contract's `_close(q, assets, 0)` would underpay and the callback would revert. |
| 4 | Uniswap V3 pool | `flash` / `uniswapV3FlashCallback(uint256,uint256,bytes)` | `fee = ceil(amount * poolFee / 1e6)` on the borrowed side, where `poolFee` is the pool's fee tier; the pool passes `fee0`, `fee1` to the callback | **5 bps on the WETH/USDC 0.05% pool** (`pool.fee()` = 500) on mainnet (`0x88e6…5640`) and Base (`0xd0b5…F224`) at 2026-12-25 11:40 PST. Fee tiers 0.05%, 0.30%, 1% (`U02B-1`, <https://developers.uniswap.org/docs/get-started/concepts/fees>, read 2026-12-23 15:36:25 PST); the flash page itself states no bps (`U01-2`, read 2026-12-23 15:35:57 PST) | Transfer back to the pool before the callback returns | Token cost | Yes | Pool must be owner-allowlisted (`allowedPool`); `msg.sender` must be the active pool; with a 1% pool the fee is 100 bps, which needs `maxFlashFeeBps` sizing to allow it or the trade is refused. |
| 5 | Compound V3 Comet | ERC-3156 `flashLoan` / `onFlashLoan(address,address,uint256,uint256,bytes)` | No formula: deployed Comet has no `flashLoan` function | **NOT A FLASH LENDER** (`L04-1`, <https://docs.compound.xyz/>, read 2026-12-23 15:35:57 PST; fork proof `testForkCompoundCometHasNoFlashLoan`). No fee exists to price | n/a | n/a | n/a | Id 5 stays wired only for an ERC-3156-compatible lender. Enabled on Ethereum/Base config; refusing at call time is expected until such a lender is wired. |
| 6 | Euler V2 EVault | `flashLoan(uint256,bytes)` / `onFlashLoan(bytes)` | Contract passes fee 0; vault checks its own asset balance before the callback completes. A configured EVK hook can charge a percentage fee | **NOT STATED** numeric (`L05-2`, <https://docs.euler.finance/build/evk/interacting-with-vaults/>, read 2026-12-23 15:35:58 PST; `L06-1` hooks page read 2026-12-23 15:35:58 PST). Live hook fee read not made today: **UNKNOWN** | Transfer restores vault asset balance | Token cost | Yes | `msg.sender == active vault`; a nonzero hook fee would make the vault balance check fail because the contract repays exactly `amount`. |
| 7 | Spark Pool | multi-asset `flashLoan` / `executeOperation(address[],uint256[],uint256[],address,bytes)` | `premium = amount * FLASHLOAN_PREMIUM_TOTAL / 10000` | **0 bps** live mainnet Spark Pool `0xC13e…E987` (`FLASHLOAN_PREMIUM_TOTAL()` = 0) at 2026-12-25 11:40 PST. Doc: governance-set bps, waived for `FLASH_BORROWER_ROLE` on multi-asset `flashLoan`, never waived on `flashLoanSimple` (`L08-1`, <https://docs.spark.finance/dev/sparklend/features/flash-loans>, read 2026-12-23 15:35:57 PST) | Approval pull of `amounts + premiums` after callback | Token cost | Yes | `executeOperation` must return true or revert `INVALID_FLASHLOAN_EXECUTOR_RETURN` (error 13); non-zero `interestRateModes` revert `FLASHLOAN_INTO_BORROW_DEPRECATED` (`L08-2`, `L08-3`); reserve active and not paused. Enabled on Ethereum only. |
| 8 | Uniswap V2 pair | `swap` / `uniswapV2Call(address,uint256,uint256,bytes)` | Invariant after 0.3% LP fee; the contract computes `fee = borrowed * bps / (10000 - bps) + 1` with default `bps = 30` (`_v2Fee`, `contracts/FlashLiquidator.sol:785-790`) | **30 bps** LP fee; direct repayment about 30.09 bps (`U05-1`, `U05-2`, <https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps>, read 2026-12-23 15:35:57 PST). Contract default 30 bps; per-pair override by owner `setV2Fee` (1 to 1000 bps) | Transfer back to the pair, then the pair checks its constant-product invariant | Token cost | Yes | `sender == address(this)`; `msg.sender == active pair`; owner `v2FeeBps[pair]` overrides the default. |
| 9 | Equalizer | ERC-3156 `flashLoan` / `onFlashLoan` | No documented rule | **NOT STATED**; docs home gives no flash-loan fee (`L09-1`, <https://docs.equalizer.exchange/>, read 2026-12-23 15:35:57 PST); repo audit records no mainnet deployment, proof test only. Disabled on all chain configs | n/a today | n/a | n/a | No verified deployment on any chain. |
| 10 | dYdX Solo Margin | `operate` / `callFunction(address,Info,bytes)` | Contract repays `amount + 2` wei of the borrowed asset (`_close(q, q.amount, 2)`) | **NOT STATED** in docs (`L11-1`, <https://docs.dydx.xyz/>, read 2026-12-23 15:35:57 PST); repo audit records markets closing and not lendable (`testForkSoloMarginIsMarkedNotLendable`) | Approval pull (`_pulls` true) after callback | Token cost | Yes | Not lendable today; enabled on Ethereum config but every market is closing. No fee invented. |
| 11 | Maker / Sky DssFlash | ERC-3156 `flashLoan` / `onFlashLoan` | ERC-3156 `flashFee(token, amount)`; docs state the minting fee is `toll` in wad paid to the vow | **0 wei** for `flashFee(DAI, 1e18)` live mainnet DssFlash `0x6074…04FA` at 2026-12-25 11:40 PST. `toll()` call **FAILED** (execution reverted on `eth_call`) — the general toll value is UNKNOWN, not zero. `maxFlashLoan(DAI)` = 500,000,000,000,000,000,000,000,000 wei = 500,000,000 DAI (`L12-1`, <https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/>, read 2026-12-23 15:35:57 PST) | Approval pull of `amount + fee`; callback returns the ERC-3156 hash | Token cost in DAI | Yes | DAI only (cap is DAI); ERC-3156 callback must return `keccak256("ERC3156FlashBorrower.onFlashLoan")`; enabled on Ethereum only. |
| 12 | Aave V3 batch | multi-asset `flashLoan` / `executeOperation(address[],...)` | Same Pool and same formula as id 1 | **5 bps** (raw 5) on all three pools at 2026-12-25 11:40 PST; `FLASHLOAN_PREMIUM_TO_PROTOCOL()` read **10000** (100% in bps) on mainnet and Base today (confirmed on two hosts at 11:41 PST). The doc says set to 0 at initialization and the total splits into LP share (total minus protocol) and protocol share (`A08-2`); today's live protocol share is 100%, so the LP share is 0 while the borrower pays the full 5 bps. The doc statement is the initialization value, not today's value | Approval pull of `amounts + premiums` | Token cost | Yes | Multi-asset; premium waived for approved flash borrowers on this entry point only; Pool address same as id 1. |
| 13 | Balancer V3 Vault | `unlock` / `onBalancerV3FlashLoan(bytes)` + `sendTo`/`settle` | Contract passes fee 0 and settles `amount` | **NOT STATED** numeric on the vendor page (`L02-2`, <https://docs.balancer.fi/concepts/vault/flash-loans.html>, read 2026-12-23 15:35:57 PST); repo audit records 0 bps. Live fee read not made today: **UNKNOWN** | Transfer `amount` to the Vault then `settle` inside the unlocked state | Token cost | Yes | `msg.sender == active Vault`; must return the loan before unlock ends; enabled on Ethereum, Base and Arbitrum. |
| 14 | Uniswap V4 PoolManager | `unlock` / `unlockCallback(bytes)` + `take`/`sync`/`settle` | No separate flash fee; exact currency deltas must resolve to zero. Swap legs pay the pool's LP fee | **NOT STATED** flash fee (`U03-1` flash accounting, <https://developers.uniswap.org/contracts/v4/concepts/flash-accounting>, read 2026-12-23 15:35:57 PST); pool fee is dynamic per pool, 0% to 100% in 0.0001% steps (`U04B-1`, read 2026-12-23 15:36:25 PST); contract passes fee 0 | Transfer then `settle` all deltas to zero | Token cost (swap leg pool fee); loan itself 0 in contract | Yes | `msg.sender == poolManager`; pool keys must be owner-allowlisted (`allowedV4Pool`); enabled on Ethereum and Base (Arbitrum PoolManager is a candidate field only). |
| 15 | PancakeSwap V2 pair | `swap` / `pancakeCall(address,uint256,uint256,bytes)` | Same V2 invariant; contract `_v2Fee` default `bps = 25`, giving `borrowed * 25 / 9975 + 1` | **25 bps** fixed trading fee (0.17% LP, 0.0225% treasury, 0.0575% CAKE buyback) (`L13-1`, <https://docs.pancake.xyz/trade/pancake-exchange/trade>, read 2026-12-23 15:35:58 PST; re-read 2026-12-24 05:06:52 PST). Callback name/signature not stated by the page (`L14` partial) | Transfer back to the pair; invariant checked | Token cost | Yes | `sender == address(this)`; owner `v2FeeBps[pair]` can override. |
| 16 | PancakeSwap V3 pool | `flash` / `pancakeV3FlashCallback(uint256,uint256,bytes)` | Same V3 formula `ceil(amount * poolFee / 1e6)` on borrowed side | **5 bps** live WETH/USDC 0.05% pool `0x1ac1…9D36` mainnet: `pool.fee()` = 500 at 2026-12-25 11:40 PST. Tiers 100/500/2500/10000 ticks 1/10/50/200 (`L14-1`, <https://docs.pancake.xyz/trading-tools/building-trading-agents-on-pancake-v3>, read 2026-12-23 15:35:58 PST) | Transfer back to pool | Token cost | Yes | Pool must be owner-allowlisted; callback signature comes from the fork code, not the vendor page (canon marks it partial). |
| 17 | DODO pool | `flashLoan` / `DVMFlashLoanCall` / `DPPFlashLoanCall` / `DSPFlashLoanCall` | Contract passes fee 0; docs say the preview transaction fee is the flash-loan fee and no other fees are charged | **NOT STATED** numeric (`L15-1`, <https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan>, read 2026-12-23 15:35:58 PST); repo audit records 0 in callback; contract passes 0. Live preview-fee read not made today: **UNKNOWN** | Transfer back; pool reverts if its value falls | Token cost | Yes | `sender == address(this)`; enabled on Ethereum only. |
| 18 | Fluid (Instadapp) | `flashLoan(address[],uint256[],uint256,bytes,bytes)` / `executeOperation(address[],...)` | Contract takes `premiums[0]` from the callback | **NOT STATED** numeric (`L17-1`, <https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html>, read 2026-12-23 15:35:58 PST); docs give callback only. Live fee read not made today: **UNKNOWN** | Transfer `owed` to the provider (`_pulls` false) | Token cost | Yes | `route` parameter is fixed to 9 in the contract (`borrow`, line 1015); enabled on Ethereum config. |

### 5.1 Fees that are "0" vs "unknown"

- **Measured zero today**: Balancer V2 (all three chains), Spark (mainnet), DssFlash `flashFee(DAI, 1e18)` (mainnet), Uniswap V4 and Balancer V3 in the contract (no fee passed), PancakeSwap V2/V3 default tiers are fixed by their code.
- **NOT STATED / UNKNOWN**, never written as zero: Morpho, Euler, Balancer V3 vendor number, Uniswap V4 flash number, DODO, Fluid, dYdX, Equalizer, and DssFlash's general `toll` (the call **FAILED**).
- **Aave V3 batch and simple**: total 5 bps read live; the split-to-protocol read is 10000 bps (100%) today, which differs from the doc's initialization value of 0 and must be re-read before any quote relies on the LP/protocol split.

## 6. Per-chain enabled lenders and fee state

| Chain | Enabled ids | Fees read live 2026-12-25 11:40 PST |
| --- | --- | --- |
| Ethereum mainnet | 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18 (17 ids; 9 absent) | Aave simple/batch 5 bps, protocol share 10000 bps; Spark 0 bps; Balancer V2 0 bps; Uniswap V3 pool 5 bps; Pancake V3 pool 5 bps; DssFlash `flashFee(DAI,1e18)` 0, `toll()` FAILED; WETH/USDC pools at 0.05% |
| Base | 1, 2, 3, 4, 5, 6, 8, 12, 13, 14 (10 ids) | Aave simple/batch 5 bps, protocol share 10000 bps; Balancer V2 0 bps; Uniswap V3 pool 5 bps |
| Arbitrum One | 1, 2, 4, 12, 13 (5 ids) | Aave simple/batch 5 bps, protocol share 10000 bps; Balancer V2 0 bps. The live old RouteExecutor `0x3183…D076` is 13,436 bytes; `owner()` returned `0xbdf5…407a`, `operator()` and `minProfitBps()` calls **FAILED** (execution reverted), so it has no such getters (matches `config/chains/arbitrum.json` note). |

## 7. Where the gas is spent on one liquidation, and what the fee costs

- Gas is spent at: entry to `liquidate`/`liquidateRoute`, the `vault.flashLoan` call, the Vault calling `receiveFlashLoan`, the Aave `liquidationCall`, the collateral swap legs (Uniswap V3/V4), the repayment transfer/approval, the profit transfer to the owner, and the event logs. Measured bounds on mainnet and Base are in section 3.3.
- The flash fee is spent from the **borrowed token**: `owed = borrowed + fee` (`_settleLiquidationPlan`, `contracts/FlashLiquidator.sol:1343`; `_settleRoutePlan`, line 1318), and the swap's minimum output must cover `owed + floor` (`required`), else the transaction reverts. It is a token cost, not a gas line, and it is paid by the owner's profit share (it reduces profit before the transfer to the cold owner).
- The keeper's USD math charges both: `gasUsd` (execution gas at the bid ceiling) plus `l1FeeUsd` on Base, and `flashFeeBps` in the market sizing (`src/execute.ts`, `src/market.ts`). `maxFlashFeeBps` is 10 bps (`policy.json`), so a 30 bps Uniswap V2 flash or 1% V3 pool fee cannot be used for a keeper-selected route today unless policy changes; the contract itself does not cap the fee, only the profit floor applies.

## 8. Gaps and limits

- The Alchemy env endpoint `RPC_URL` hit its monthly capacity limit on the first call (11:38:43 PST). It was backed off and all reads used public hosts. Any future read via that env var will keep failing until the plan resets or the key changes; this is a Chenzo account/plan fact, not a chain fact.
- `toll()` on DssFlash and `operator()`/`minProfitBps()` on the old Arbitrum RouteExecutor **FAILED**; those values are UNKNOWN, not zero.
- Morpho, Euler, Balancer V3, Uniswap V4, DODO, Fluid and dYdX vendor pages do not state a fee; their live fee functions were not read today. No number is claimed for them.
- No Radiant lender exists in this repo; no fee is claimed.
- Solana gas behavior is stated from the N01 page only; no Solana RPC or fee sample was measured in this task.
- The Arbitrum L1 data component is still not measured by `src/l1-fee.ts`; it charges the positive fallback `L1_FEE_FALLBACK_USD` and calls no oracle on Arbitrum (fixed and tested in this task, see section 2.3). A true Arbitrum reader remains a gap.
- No transaction was simulated against a fork in this task; the measured gas numbers are quoted from the committed receipt files.
