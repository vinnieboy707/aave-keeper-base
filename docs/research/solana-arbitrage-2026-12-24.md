# Solana arbitrage research from four links, 2026-12-24 (m354)

[← docs map](../INDEX.md)

Read time: 2026-12-25 07:43:23 PST (2026-12-25 15:43:23 UTC), America/Los_Angeles. Branch: `freebuff/e28858df085837b27b42784e`. No deploy was run, no transaction was signed or sent, and no key value was printed. No live Solana RPC read was made for this page: everything below is what the four fetched pages state, with the page's own figures and dates.

The four source pages were sent by Chenzo on 2026-12-24 15:22 PT. They are registered in the [money-route canon index](../canon/00-index.md) as N01 to N04. Their hard numbers are registered as claim rows in [docs/canon/claims.md](../canon/claims.md). Labels used here: **DOC FACT** is a statement on an official documentation page; **PAGE CLAIM** is a statement by the page's author, including marketing, analysis or illustrative examples, not independently measured here; **NOT STATED** means the fetched page does not give the value.

## 1. Sources and PT read times

| ID | Source URL | Page date | Publisher or author | PT read time | Result |
| --- | --- | --- | --- | --- | --- |
| N01 | <https://solana.com/developers/docs/core> | Not stated on the fetched page | Official Solana developer documentation, "How Solana works" | 2026-12-25 07:43:23 PST | OK, read as text |
| N02 | <https://yavorovych.medium.com/how-ai-agents-capture-arbitrage-on-solana-and-why-humans-stopped-trying-58eb367801e4> | Published 2026-04-09 | Daniel Yavorovych, Medium; his byline says CTO and co-founder of Dysnix and RPC Fast | 2026-12-25 07:43:23 PST | OK, read as text |
| N03 | <https://www.bybit.com/en/wiki/article/solana-arbitrage-strategies-bots-2025/> | Publication date not stated on the fetched page; title says 2025 and the fee table says verified as of Q1 2025 | Bybit Wiki | 2026-12-25 07:43:23 PST | OK, read as text |
| N04 | <https://academy.extropy.io/pages/articles/mev-crosschain-analysis-2025.html> | Publication date not stated on the fetched page; title says 2024-2025 and the body cites late 2024 and 2025 data | Extropy Academy; author not named in the fetched text | 2026-12-25 07:43:23 PST | OK, read as text |

## 2. What each page states

### 2.1 N01: Solana core execution model (official documentation)

Source URL: <https://solana.com/developers/docs/core>. Read 2026-12-25 07:43:23 PST. Page date: not stated.

**Strategies named.** None. This is the base execution model, not an arbitrage page.

**What it gives the arbitrage and liquidation path.** Accounts hold data or executable program code. Programs are stateless and receive their data through accounts in instructions. A transaction is signed, carries a recent blockhash, and executes its instructions all or nothing. Program-derived addresses (PDAs) are signed only by their program through `invoke_signed`. Cross-program invocations (CPIs) call another program through `invoke` or `invoke_signed`. Token Program and Token-2022 are named as asset programs. The page gives one public RPC endpoint per cluster.

**Venues, programs, RPC needs and accounts.**

| Item | Page statement | Status |
| --- | --- | --- |
| Programs | Stateless programs compiled to sBPF; Token Program and Token-2022 are named | DOC FACT |
| Instructions | One program ID, its accounts and data bytes; one transaction holds several | DOC FACT |
| Transactions | Signatures plus message; accounts, recent blockhash and instructions; all or nothing | DOC FACT |
| Accounts | 32-byte address; fields `lamports`, `data`, `owner`, `executable`, `rent_epoch` | DOC FACT |
| PDAs | Derived from program ID and seeds; only the program signs through `invoke_signed` | DOC FACT |
| CPIs | `invoke` or `invoke_signed`; signer and writable privileges carry over | DOC FACT |
| Public RPC endpoints | Mainnet `https://api.mainnet.solana.com`, devnet `https://api.devnet.solana.com`, testnet `https://api.testnet.solana.com` | DOC FACT |
| DEX or lending program IDs | None named | NOT STATED |
| Account layouts and instruction data | Not given | NOT STATED |

**Fees and latency numbers.**

| Figure | Page's own statement | Kind | Date basis |
| --- | --- | --- | --- |
| Base fee | 5,000 lamports per signature | DOC FACT | No page date |
| Priority fee | Optional priority fee per compute unit requested | DOC FACT | No page date |
| Compute limit | Maximum 1.4M compute units per transaction | DOC FACT | No page date |
| Transaction size | Maximum 1,232 bytes, or 4,096 with the v1 format | DOC FACT | No page date |
| CPI stack depth | Maximum 5, including the top-level instruction; 9 with SIMD-0268 | DOC FACT | No page date |
| Settlement and cost | Transactions "usually settle in under a second and cost a fraction of a cent" | DOC FACT, general wording, not a measured sample | No page date |
| Slot or block time | No millisecond slot target is stated on this page | NOT STATED | No page date |

**Measured fact or author claim.** The fee, size and CPI limits are official documentation facts about the protocol. The "under a second" and "fraction of a cent" wording is general guidance, not a measurement. This task did not measure either on chain.

### 2.2 N02: AI agents and Solana arbitrage (Medium author article)

Source URL: <https://yavorovych.medium.com/how-ai-agents-capture-arbitrage-on-solana-and-why-humans-stopped-trying-58eb367801e4>. Read 2026-12-25 07:43:23 PST. Published 2026-04-09. Author: Daniel Yavorovych; his byline names Dysnix and RPC Fast.

**Strategies named.**

- Atomic arbitrage: buy on pool X and sell on pool Y in one transaction that reverts if unprofitable.
- Triangular routes.
- Cross-DEX spreads between pools such as Raydium and Orca.
- Latency plays that react to large incoming orders.
- Off-chain detection with on-chain atomic execution; the author says the edge is in the execution stack, not the strategy design.

**Venues, programs, RPC needs and accounts.**

| Item | Page statement | Status |
| --- | --- | --- |
| Venues named | Raydium and Orca are named as example pools; no other DEX is named | PAGE CLAIM |
| Programs named | Jito ShredStream, Jito bundles and the Jito block engine; ComputeBudget instruction; Yellowstone gRPC; Jito SDK; Yellowstone gRPC clients in Rust and TypeScript; Solana Agent Kit; ElizaOS | PAGE CLAIM |
| Program IDs | None given | NOT STATED |
| RPC or stream needs | Jito ShredStream for shred-level block data; standard account streams compared; dedicated colocated nodes and staked transaction paths; three Jito block-engine regions, US East, EU and Tokyo, submitted at the same time | PAGE CLAIM |
| Confirmation method | `getSignatureStatuses` at `processed` commitment; the author says `confirmed` and `finalized` add hundreds of milliseconds | PAGE CLAIM |
| Accounts | Pool state and pool pairs are named only in general; no account list, pool address, token mint or Jito tip account address is given | NOT STATED |
| Transaction needs | Swap instruction sequence, ComputeBudget instruction with priority fee per compute unit, wrapped in a Jito bundle | PAGE CLAIM |
| Infrastructure tools | Jito SDK, Yellowstone gRPC, Solana Agent Kit, ElizaOS, dedicated RPC nodes and colocation | PAGE CLAIM |

**Fees and latency numbers.**

| Figure | Page's own statement | Kind | Date basis |
| --- | --- | --- | --- |
| Block time and opportunity window | Block every 400 ms; the window lasts one or two slots, 400 to 800 ms | PAGE CLAIM | Published 2026-04-09; cites 2025 data |
| Bot share of volume | More than half of trading volume, "on some days closer to 70%", was bots | PAGE CLAIM | Article cites a linked article; not measured here |
| Cyclic arbitrage share | Cyclic arbitrage on Solana aggregators grew from 2.5% of volume in mid-2024 to over 40% by late 2025 | PAGE CLAIM | Mid-2024 to late 2025 |
| 2025 spot volume | Majority of Solana's $1.6 trillion in 2025 spot volume ran through automated systems | PAGE CLAIM | 2025 |
| ShredStream head start | 50 to 100 ms advantage over agents watching standard account streams | PAGE CLAIM | Published 2026-04-09 |
| Jito tip | "Typically around half of expected profit"; the author says the calibration is continuous and data-driven | PAGE CLAIM | Published 2026-04-09 |
| Confirmation cost | `confirmed` and `finalized` add hundreds of milliseconds; a wrong commitment level, confirmed instead of processed, adds 400 to 800 ms per update | PAGE CLAIM | Published 2026-04-09 |
| Landing-rate gap | Two agents with identical logic can differ by 30 to 50 percentage points in landing rate during congestion | PAGE CLAIM | Published 2026-04-09 |
| Public account updates | Arrive 50 to 150 ms after state changes | PAGE CLAIM | Published 2026-04-09 |
| Colocated account updates | Arrive in 10 to 30 ms | PAGE CLAIM | Published 2026-04-09 |
| Public transaction submission | Reaches the leader in 100 to 400 ms | PAGE CLAIM | Published 2026-04-09 |
| Colocated submission | Reaches the leader in 5 to 25 ms | PAGE CLAIM | Published 2026-04-09 |
| Failover reroute | Dedicated infrastructure reroutes in under 50 ms | PAGE CLAIM | Published 2026-04-09 |
| Geographic distance | A server 200 ms from the nearest validator loses 200 ms on every submission | PAGE CLAIM | Published 2026-04-09 |

**Measured fact or author claim.** All figures are the author's claims or summaries. The page cites one off-site article for the bot-volume figure and gives no dataset, sample window or method for the latency and tip numbers. The author is the CTO of an RPC infrastructure company, so the infrastructure figures are also a vendor-side claim. None of these figures was independently measured by this task.

### 2.3 N03: Solana arbitrage strategies and bots (Bybit Wiki)

Source URL: <https://www.bybit.com/en/wiki/article/solana-arbitrage-strategies-bots-2025/>. Read 2026-12-25 07:43:23 PST. Publication date: not stated on the fetched page. The page title says 2025 and the fee table says verified as of Q1 2025.

**Strategies named.**

- Cross-DEX arbitrage: buy a token on one DEX pool where it is cheaper and sell it on another DEX pool where it is dearer.
- Triangular arbitrage: three legs through three pairs, returning to the starting token.
- MEV and Jito bundle arbitrage: ordered transaction bundles submitted through the Jito block engine; the page says inclusion is not guaranteed.
- Flash loan arbitrage: borrow and repay in one transaction; the page says flash-loan infrastructure on Solana is less developed than on Ethereum and names marginfi and Solend as offering partial flash-loan capabilities.
- CEX-to-DEX cross-exchange arbitrage is named as a different, more complex strategy; the article focuses on DEX-to-DEX.
- The page also names sandwich attacks and liquidations as MEV categories, but does not give a Solana liquidation strategy or account layout.

**Venues, programs, RPC needs and accounts.**

| Item | Page statement | Status |
| --- | --- | --- |
| DEX venues named | Raydium (AMM and concentrated liquidity), Orca (Whirlpools concentrated liquidity), Meteora (Dynamic Liquidity Market Maker pools), Phoenix (central limit order book), Jupiter (aggregator routing across other DEXs) | PAGE CLAIM |
| Other venues named | marginfi and Solend for partial flash-loan capabilities; Jito for bundles | PAGE CLAIM |
| Program IDs | None given for Raydium, Orca, Meteora, Phoenix, Jupiter, marginfi, Solend or Jito | NOT STATED |
| On-chain execution | An on-chain program runs both legs atomically in one transaction and calls DEX programs through CPI; the page says this needs Rust and Anchor knowledge | PAGE CLAIM |
| Off-chain monitoring | RPC WebSocket `accountSubscribe` on pool state accounts for Raydium and Orca; parse account data for pool ratios and prices | PAGE CLAIM |
| Transaction checks and sends | `simulateTransaction` before submit to estimate compute units; `getRecentPrioritizationFees` with the relevant writable accounts, set at the 75th to 90th percentile; `sendTransaction` with priority fee parameters; Jito `sendBundle` and `getBundleStatuses` | PAGE CLAIM |
| Accounts and keys | Pool state accounts, user wallet and keypair, token mints and token accounts, Jito tip account | PAGE CLAIM in general; no address or account layout given, so each address is NOT STATED |
| RPC providers named | Helius, QuickNode and Triton as premium providers with dedicated nodes and WebSocket subscriptions | PAGE CLAIM |
| Python tools named | `solana-py`, largely succeeded by `solders`; Rust-backed `solders` for parsing account updates | PAGE CLAIM |
| Jito SDK | Open-source SDK in TypeScript and Rust; workflow constructs buy leg, sell leg and tip transaction; signs; submits through `sendBundle`; monitors `getBundleStatuses` | PAGE CLAIM |
| Jito tip accounts, endpoints, bundle limits | Not given; page says verify current official documentation | NOT STATED |

**Fees and latency numbers.**

| Figure | Page's own statement | Kind | Date basis |
| --- | --- | --- | --- |
| Solana slot target | Roughly 400 ms; page says this is not finality | PAGE CLAIM, general | 2025 page |
| Ethereum average block time | Around 12 seconds | PAGE CLAIM, general | 2025 page |
| Raydium swap fee | Historical rate shown as 0.25% for some pools | PAGE CLAIM, fee table | Verified as of Q1 2025 |
| Phoenix fees | Maker 0%, taker 0.04% | PAGE CLAIM, fee table | Verified as of Q1 2025 |
| Orca fee | Historical range varied by pool | PAGE CLAIM, fee table | Verified as of Q1 2025 |
| Meteora fee | Variable | PAGE CLAIM, fee table | Verified as of Q1 2025 |
| Jupiter fee | Aggregator and underlying route fees can apply | PAGE CLAIM, fee table | Verified as of Q1 2025 |
| Cross-DEX worked example | SOL at $148.00 on Raydium and $148.52 on Orca; buy 100 SOL for $14,800.00, sell for $14,852.00, gross $52.00; Raydium 0.25% fee $37.00; Orca 0.05% fee $7.43; 0.1% slippage $14.83; net thin | ILLUSTRATIVE EXAMPLE, not a measured trade | Q1 2025 fee table basis |
| Gross spread range | 0.1% to 0.5% | PAGE CLAIM | 2025 page |
| DEX swap fee range | 0.04% to 0.25% per leg | PAGE CLAIM | Q1 2025 fee table basis |
| Realised slippage range | 0.05% to 0.3% | PAGE CLAIM | 2025 page |
| Base transaction fee | About $0.0008 in the table; elsewhere about 0.000005 SOL per signature, roughly $0.00074 at $148 SOL | PAGE CLAIM | 2025 page; example SOL price $148 |
| Priority fee | $0.01 to $1.00 competitive | PAGE CLAIM | 2025 page |
| Jito tip | $0.001 to $0.10 if applicable | PAGE CLAIM | 2025 page |
| Net profit table | At $1,000 trade size, negative to $1.50; at $10,000 trade size, negative to $20.00 | PAGE CLAIM, estimate | 2025 page |
| Failed-transaction cost | 1,000 failed transactions at $0.50 priority fee each lose $500 | ILLUSTRATIVE EXAMPLE | 2025 page |
| Strategy comparison legs | Cross-DEX 2 legs; triangular 3 legs; MEV/Jito bundle 2 to 4; flash loan 3 or more | PAGE CLAIM | 2025 page |
| Taxable events example | 500 arbitrage trades per day is roughly 182,000 events per year | PAGE CLAIM, US tax example | 2025 page |
| Older capital guide range | $5,000 to $10,000 in older guides; page says no universal profitable minimum | PAGE CLAIM, historical reference | 2025 page |
| Ethereum transaction fees | $1.00 to $50.00 or more during congestion | PAGE CLAIM, comparison | 2025 page |

**Measured fact or author claim.** The page gives no measured trade, fill or dataset. The $52 example and the negative-to-positive net table are illustrations; the fee table is dated only as "verified as of Q1 2025" and tells the reader to verify current rates. The ranges and failure-risk statements are author claims. This task measured none of them.

### 2.4 N04: Cross-chain MEV and arbitrage analysis, 2024-2025 (Extropy Academy)

Source URL: <https://academy.extropy.io/pages/articles/mev-crosschain-analysis-2025.html>. Read 2026-12-25 07:43:23 PST. Publication date: not stated on the fetched page; the title says 2024-2025 and the body cites data from late 2024 and 2025. Author not named in the fetched text.

**Strategies named.**

- Solana: latency-sensitive streaming auction; atomic arbitrage and sandwich attacks; Jito bundle auction; spam-as-a-service is described as the old behaviour before the Jito auction; no public mempool; transactions go to the scheduled leader through Gulf Stream.
- Ethereum: atomic arbitrage and sandwich attacks; bundle auctions through MEV-Boost, builders and relays.
- Optimism and Base: probabilistic "spam-based arbitrage" with many duplicate transactions and high revert rates.
- Starknet: atomic arbitrage and CEX-DEX "maximal arbitrage value" under Cairo and validity-proof constraints.
- Solana liquidations are not described as a strategy on this page; the liquidation example is Ethereum block 20459000.

**Venues, programs, RPC needs and accounts.**

| Item | Page statement | Status |
| --- | --- | --- |
| Solana venues or DEXs | No Solana DEX, pool, token mint or lending venue is named | NOT STATED |
| Solana programs named | Jito-Solana client and Jito Block Engine; Geyser Plugins; validator leader schedule and Gulf Stream | PAGE CLAIM |
| Solana program IDs | None given | NOT STATED |
| RPC and data needs | Dedicated high-performance RPC nodes; co-location in validator data centres; Geyser Plugins to subscribe directly to validator account updates and bypass standard RPC overhead | PAGE CLAIM |
| RPC providers named | RPC Fast, Triton One and Helius | PAGE CLAIM |
| Accounts | Bot addresses are given only as prefixes E6Y, 89Ny and B91; no full address, pool account, token account or tip account is given | PARTIAL; full addresses NOT STATED |
| Ethereum infrastructure | MEV-Boost, builders, relays, Flashbots, private channels | PAGE CLAIM |
| Other chains | Optimism and Base centralised sequencer, first-come-first-served; Starknet centralised sequencer and validity proofs | PAGE CLAIM |

**Fees and latency numbers.**

| Figure | Page's own statement | Kind | Date basis |
| --- | --- | --- | --- |
| Solana block time | 400 ms block times | PAGE CLAIM | 2024-2025 |
| Jito validator stake | Validators running Jito software control over 92% of network stake by early 2025 | PAGE CLAIM | Early 2025 |
| Jito tips share of priority fees | Roughly 10% in April 2023; over 60% by early 2025 | PAGE CLAIM | April 2023 to early 2025 |
| Solana top bot E6Y | 42% of Solana sandwich attack volume; $1.6 billion 30-day volume; 57,400 SOL gross revenue; 2.8 SOL transaction fees; 7,980 SOL Jito tips; about 49,400 SOL net, about $300,000 per day at then prices | PAGE CLAIM, secondary analysis | 2024-2025 |
| Second and third bots | 89Ny: $433 million volume, 11.2% share; B91: $277 million, 7.2% share; B91 case study 7,800 SOL gross profit in 30 days and nearly 78,800 retail traders affected | PAGE CLAIM, secondary analysis | 2024-2025 |
| Solana bot concentration | Top 3 bots control over 60% of the market | PAGE CLAIM | 2024-2025 |
| Solana arbitrage totals | Over 90 million successful arbitrage transactions in one year ending in 2025; $142.8 million total profit; average $1.58 per transaction | PAGE CLAIM, attributed to Jito detection | One year ending 2025 |
| Solana estimated monthly MEV revenue | About $45 million | PAGE CLAIM | 2024-2025 |
| Solana dedicated RPC cost | $1,800 to $3,800 per month | PAGE CLAIM | 2024-2025 |
| Ethereum MEV-Boost share | Over 90% of arbitrage transactions routed through private MEV-Boost channels | PAGE CLAIM | 2025 |
| Ethereum builder concentration | Top two builders capture over 90% of block auctions; under 20 core searcher entities per week | PAGE CLAIM | Early 2025 |
| Ethereum bid share | Searchers often bid $90 of $100 profit, and pay more than 90% of revenue to proposers | PAGE CLAIM | 2025 |
| Ethereum RPC cost | $200 to $500 monthly | PAGE CLAIM | 2025 |
| Ethereum gas cost | $5 to $50 per transaction during congestion | PAGE CLAIM | 2025 |
| Ethereum Black Monday example | 5 August 2024: builder 0x3b earned 1,448 ETH, about $3.5 million; block 20459000 liquidation sent 358.7 ETH, $802,000, to the builder; a following arbitrage bot paid 36 ETH to the builder | PAGE CLAIM, secondary case study | 5 August 2024 |
| Optimism and Base spam | Example of sending the same transaction 50 times; reverted transaction rate rose from under 5% to over 10% after Dencun; 80% of reverts are swaps and 50% target USDC-WETH pools on Uniswap v3/v4 | PAGE CLAIM | 2025 |
| Base concentration and revenue | Two searcher entities were responsible for over 80% of all spam; reverts generate roughly 20% to 25% of total priority fee revenue; in October 2025 Base contributed 44.8% of Optimism Collective revenue, 244.9 ETH | PAGE CLAIM | October 2025 |
| Optimism activity | 1.88 million daily transactions and about 63,000 active addresses | PAGE CLAIM | 2025 |
| Starknet growth | 72 to 193 user-centric projects in 2024, a 168% increase; active bot population in the dozens, not hundreds; staking v2/v3 planned for late 2025 | PAGE CLAIM | 2024-2025 |

**Measured fact or author claim.** The page presents an analysis, not a reproducible measurement. It names no raw dataset, sample file or method for its tables. The Solana bot totals are attributed to Jito detection algorithms, and the Ethereum case study comes from block data, but this task did not verify either. Treat every figure on this page as an author claim or secondary analysis until a chain read confirms it. The page's Ethereum, Optimism, Base and Starknet figures are recorded because the page compares them with Solana; they are not Solana market facts.

## 3. Strategies and needs across the four pages

| Strategy | Pages | What the strategy needs | Venues, programs, RPC, accounts named | Not stated on these pages |
| --- | --- | --- | --- | --- |
| Atomic two-leg cross-DEX arbitrage | N02, N03, N04 (N04 calls it atomic arbitrage) | Two swap instructions in one transaction; unprofitable route reverts; pre-trade quote and simulation; balance check | N02: Raydium, Orca. N03: Raydium, Orca, Meteora, Phoenix, Jupiter. RPC: `accountSubscribe`, `simulateTransaction`, `getRecentPrioritizationFees`, `sendTransaction`; pool state accounts | Program IDs, pool addresses, account layouts, instruction discriminators |
| Triangular arbitrage | N02, N03, N04 (mentions multi-hop) | Three legs returning to start token; combined fees and slippage; atomic or failure-safe execution | N03 example leg order: Raydium, Orca, Jupiter; multi-route simulation | Program IDs, pool addresses, account layouts, which pools to use |
| MEV and Jito bundle arbitrage | N02, N03, N04 | Ordered bundle, tip transaction, tip account, block-engine endpoint, simulation, status polling | Jito ShredStream, Jito Block Engine and bundles, `sendBundle`, `getBundleStatuses`; N02: US East, EU and Tokyo endpoints; N04: Jito-Solana client | Tip account addresses, bundle limits, endpoint URLs, minimum tips, exact auction rules |
| Latency and stream play | N02, N04 | Shred-level or Geyser stream, colocated node, processed commitment, fast submission, failover | Jito ShredStream, Yellowstone gRPC, Geyser Plugins, dedicated RPC (RPC Fast, Triton One, Helius), `getSignatureStatuses` at processed | Exact stream endpoints, RPC rate limits, measured latency for our host |
| Flash-loan arbitrage | N03 | Same-transaction borrow, swap legs and repay; lender integration; receiver and atomic repayment | N03 names marginfi and Solend as partial Solana flash-loan capabilities; page says verify current capability | Solana lender program IDs, flash fees, caps, account layout; marginfi CPI callability is not addressed by N03 (the existing repo plan says marginfi is not CPI-callable) |
| Liquidation | N03 and N04 mention liquidations as an MEV category; N04 gives an Ethereum liquidation example only | Health check, debt and collateral accounts, venue liquidation instruction, same-transaction repayment, bonus capture | No Solana lending venue, program, instruction or account layout is named on these four pages | Every Solana liquidation program ID, account layout, bonus, close factor, oracle and flash-loan source |
| Sandwich (not a keeper strategy) | N04 | Ordered buy and sell around another trade | Solana sandwich bots E6Y, 89Ny and B91 are described; no program IDs or accounts | Full bot addresses, account layout, code; this repo does not plan sandwich attacks |

**Accounts and transaction facts shared by the pages.** N01 says accounts hold state and programs are stateless, PDAs are signed only by their program, CPIs carry privileges, and one transaction runs all or nothing. N02 needs a pool-state watch, ComputeBudget instruction, swap instructions and a Jito bundle. N03 needs pool-state accounts for Raydium and Orca, user wallet/keypair, token mints and token accounts, a Jito tip account, and `accountSubscribe` plus simulation. None of the four pages gives a Solana program ID, pool address, instruction discriminator, account ordering or Jito tip account address. Those values are **NOT STATED** by these pages and must not be guessed.

## 4. Map to the repository

### 4.1 What already exists

| Existing part | Files | What it does | Limit |
| --- | --- | --- | --- |
| Solana chain entry and config | `src/chains.ts` (`SOLANA_CHAIN`, `NON_EVM_CHAINS`, `solanaChainEntry`), `config/solana/chain.json`, `docs/SOLANA.md` | Genesis hash as chain id, SOL 9 decimals, `SOL_RPC` exact env name, Jupiter V2 quote host `api.jup.ag`, no key needed for quotes | Read-only; no EVM changes; no wallet |
| Read-only quote, RPC context and fees | `src/solana.ts`, `scripts/solana-scan.ts` (`npm run sol:scan`), `tests/solana.test.ts` (11 tests) | Keyless Jupiter Swap V2 SOL/USDC round-trip quote; `getHealth`, `getGenesisHash`, `getSlot`, `getRecentPrioritizationFees`; base fee 5,000 lamports plus priority upper bound; net after network fee and slippage; zero-line profit floor | No transaction builder, no signing, no send; `--send` and `--live` are refused; only Jupiter quote route, no direct DEX instruction |
| Liquidation interface and proof model | `src/solana-liquidation.ts`, `tests/solana-liquidation.test.ts` | Kamino, marginfi and Save venue records; readiness blockers for missing program IDs, unverified layouts, non-CPI marginfi flash loans and missing toolchain; same-transaction plan model (flashBorrow index 0, liquidate index 1, flashRepay index 2) with refusal codes | Interfaces and a model only; no real instruction data, no account metas, no runtime test |
| Venue config | `config/solana/liquidation.json` | Records Kamino, marginfi and Save research, source URLs and PT read times; Kamino program id `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD` is confirmed by official docs, GitHub source and Solana RPC; marginfi and Save program ids are `null`; account layouts unverified; liquidator program id `null` | marginfi and Save program addresses and Kamino account layout are `NEEDS_CHENZO_CONFIRMED_VENUE_PROGRAM_ADDRESS` |
| Program skeleton | `solana/program/src/lib.rs`, `solana/program/Cargo.toml`, `docs/solana/BUILD.md` | Fail-closed interface skeleton for Initialize, SetVenueProgram, Liquidate and Withdraw; build steps; no send | Not compiled; no Rust, Solana or Anchor toolchain in this sandbox; instruction body rejects every call |
| Venue research and plan | `docs/plan/solana-2026-12-23.md`, `docs/solana/README.md`, `docs/solana/BUILD.md` | Plans and citations for Kamino, marginfi and Save; states Kamino bonus and permissionless liquidation are proven but account layout is unverified; marginfi flash loans are not CPI-callable; no Solana deployment wallet | Plan is OPEN; no venue path proven end to end |
| Cross-chain venue matrix data | `docs/research/venue-lender-matrix-2026-12-23.md`, `data/discovery/venue-lender-matrix-2026-12-23.json` | Solana Raydium/Orca Whirlpool round-trip quotes through Jupiter at 1 SOL and $10,000; no Solana flash lender in the repo; all four measured gaps negative | Quotes only; not executable; no lender fee; no direct venue adapter |
| EVM contract | `contracts/FlashLiquidator.sol`, `contracts/UniversalExecutor.sol` | EVM Aave/Balancer liquidation path; same-transaction repayment model in Foundry | Does not run on Solana and cannot be reused as a Solana program |

### 4.2 What is missing against the four pages

| Missing part | Where it shows | Ordered build step |
| --- | --- | --- |
| Verified Solana venue program IDs and account layouts for Kamino, marginfi and Save | `config/solana/liquidation.json` has null program IDs and `UNVERIFIED` layouts; the four pages do not state them | Step 1 |
| A Solana program body that validates accounts, derives PDAs, calls a venue by CPI and pays the owner | `solana/program/src/lib.rs` is a fail-closed skeleton; no CPI, PDA or withdraw code | Steps 2 and 3 |
| Real same-transaction instruction plan with account metas and a runtime proof | `src/solana-liquidation.ts` models three instruction names but holds no account metas, no serialized transaction and no validator test | Step 4 |
| Direct DEX adapters and pool-state reads for Raydium, Orca, Meteora or Phoenix | Only Jupiter quotes exist; no Raydium/Orca/Meteora/Phoenix program ID, pool account parsing, swap instruction or CPI adapter | Step 5 |
| Transaction builder, ComputeBudget, simulation and live status read | `src/solana.ts` reads and quotes only; no `simulateTransaction`, no transaction serialization, no `accountSubscribe`, no `getSignatureStatuses` | Step 5 |
| Jito bundle, ShredStream, Yellowstone gRPC and Geyser path | Nothing in the repo uses Jito bundles, ShredStream, Yellowstone gRPC or Geyser plugins | Step 6 |
| Fee and latency model for failed transactions, Jito tips, AMM fees and provider costs | `src/solana.ts` models only the 5,000 lamport base fee, one priority upper bound and slippage; no tip, failed-attempt or venue fee model | Step 5 |
| Solana deployment wallet, program keypair, rent and owner/executor setup | No keypair or funded Solana wallet exists; no deploy record; rent and priority fee at deploy time are `NOT READ` | Step 7 |
| Venue choice and funding source | Kamino bonus and permissionless call are proven from other pages, but no venue is chosen and marginfi flash loans are not CPI-callable | Step 1 |
| Latency and colocation measurement for a real host | No Solana host latency sweep for a Jito or gRPC path; existing m345 host sweep measured only the public RPC path | Step 6 |
| Solana claims from these four pages in the repo docs | New in this task: this page and claim rows N01 to N04 | Done in this task |

### 4.3 Drift found and fixed during the mapping

`docs/SOLANA.md` still said the floor required "network fee + $0.01 USD", and `scripts/solana-scan.ts` printed "network fee + $0.01". The live rule in `src/profit-floor.ts` is the m321 zero line: net must be above zero after network fee and slippage, with no extra USD floor. Both texts are corrected in this commit. The existing `tests/solana.test.ts` guard now asserts that the scanner prints the zero line and does not print `$0.01`, and that `docs/SOLANA.md` does not contain `$0.01`. The test count stays 2,835 tests in 253 files.

## 5. Ordered build steps for a real Solana venue path (program, same-transaction repayment proof, config, tests)

These are the steps for a later build. Steps 1 to 7 must not deploy, sign or send a transaction. Step 8 is the only deploy step and needs Chenzo's yes. Every value the four pages do not state stays `NOT STATED` or `null` in config until a live read or Chenzo confirms it.

1. **Confirm the venue facts and record them as claims.** Read the Kamino IDL or program source and a live `getAccountInfo` for its instruction and accounts; confirm the Kamino program ID and exact account order, remaining accounts, arguments and discriminator. Do the same for marginfi and Save only if one of them is chosen. Choose a venue. Decide the funding source: working capital in the program, or a flash lender that is CPI-callable. The four pages do not state any Solana lending program ID, account layout, bonus or fee. Record each confirmed value with source URL and PT read time in `config/solana/liquidation.json`. Gate: Chenzo or live fact; no guessing.
2. **Write the config and blockers.** Replace each `null` program ID only after step 1. Add the confirmed venue instruction name, account order, mints, token decimals, fee source and read time. Keep a `NOT STATED` marker for every missing value. Add a test that fails when a program ID is invented, a layout is marked verified without a source, or a venue fee is replaced by a zero.
3. **Build the Solana program.** On a build image with Rust, Solana CLI and `cargo build-sbf` or Anchor, replace the skeleton in `solana/program/src/lib.rs`. Implement Initialize with owner, executor and venue program; SetVenueProgram with owner check; Liquidate with health check, account validation, venue CPI using the verified account layout, post-trade balance read, and owner-only Withdraw. Add PDA seeds and signer checks. Do not add a flash-loan dependency for marginfi because its flash loans are not CPI-callable. No deploy key is read in steps 1 to 3.
4. **Prove same-transaction repayment.** Extend `src/solana-liquidation.ts` from the three-name model to a real plan that carries instruction indices, account metas and expected repay amount. Keep the existing refusals: separate transaction, shortfall, non-CPI lender, unverified layout, missing program ID and zero amount. Add a runtime test on a local validator or a lightweight Solana VM: a failed repay reverts the borrow and liquidation; a healthy borrower, wrong owner or zero bonus refuses; a successful path shows borrow, venue liquidate and repay in one transaction and leaves the bonus in the owner account. Run the same proof for a working-capital path where no flash borrow exists.
5. **Add the read-only transaction builder, simulation and fee model.** Build instructions and a transaction with recent blockhash, ComputeBudget compute-unit limit and price, token accounts and pool or venue accounts. Add `simulateTransaction` before any send path. Extend the net formula to include venue swap fees, platform or route fees (Jupiter output already includes its route fees), priority fee, Jito tip when used and expected failed attempts. Keep the zero-line floor and refuse net zero or below. Add `--send` and `--live` refusal tests until a separate live gate exists. The four pages do not state a Solana DEX program ID or account layout: mark these `NOT STATED` until verified by a live read.
6. **Add the RPC, stream and bundle layer when the strategy needs it.** Use `SOL_RPC` with an explicit host allowlist and pacing. Add WebSocket `accountSubscribe` or a dedicated Geyser/Yellowstone gRPC stream only if a measured host and key are provided; add `getRecentPrioritizationFees` and processed-commitment status if the chosen strategy needs latency. Add Jito bundle construction with a tip instruction and `sendBundle`/`getBundleStatuses` only after the Jito tip account address, endpoint and limits are read and registered as claims. Never print the RPC URL or key. Add failover and refusal tests; a missing key must fail loudly, never show zero.
7. **Prepare the deploy record last.** Build the program with `cargo build-sbf`, run unit and local-validator tests, read the rent-exempt minimum for the program byte size, read fresh priority fees, read the SOL price and record the dollar cost. Program keypair, funded deploy wallet, rent, audit cost and deploy approval stay `NOT READ` until Chenzo supplies them. No deploy is run by steps 1 to 7.
8. **Deploy only with Chenzo's explicit yes.** Deploy the built program to the chosen Solana cluster with a funded wallet, record program ID, signature, slot and PT time, then run the owner/executor setup. This step is not part of m354 and was not run.

**Acceptance tests for the build path.** A config test fails on any null program ID marked ready or any unverified layout marked verified. A pure plan test fails on a different transaction, shortfall, non-CPI lender or missing program ID. A local-runtime test fails when a failed repay still changes balances. A quote or simulation test fails when a provider error is treated as zero. A send test fails when `--confirm` is absent or `DRY_RUN=true`, and no test or log prints a key value. A fee test fails when Jito tip or failed-attempt cost is left out of net. A proof row and known-error row are required for every real fault found during the build.

## 6. Hard numbers and the claims register

Every hard number in sections 1 to 5 is registered in [docs/canon/claims.md](../canon/claims.md) as N01-1 to N04-9, with source URL and PT read time, and the four pages are listed in [docs/canon/00-index.md](../canon/00-index.md). The claim rows say whether the statement is official Solana documentation (N01) or an author or illustrative statement (N02 to N04). The pages' missing facts are recorded as **NOT STATED** in this report and are not filled in from memory.

| Claim group | Page | What it covers |
| --- | --- | --- |
| N01-1 to N01-2 | N01 | Fees, compute units, transaction size, CPI depth, public RPC endpoints and general settlement wording |
| N02-1 to N02-7 | N02 | Slot window, bot share, ShredStream head start, Jito tip, confirmation cost, landing rates and public versus colocated latency |
| N03-1 to N03-6 | N03 | Slot and Ethereum block time, DEX fee table, worked cross-DEX example, profitability ranges, base and priority fee ranges, failed-transaction and tax examples |
| N04-1 to N04-9 | N04 | Jito stake and tip share, E6Y and other bot figures, aggregate Jito arbitrage totals, RPC costs, Ethereum concentration and Black Monday, Optimism and Base spam, Starknet growth |

## 7. Remaining items, each with its gate

No doable item remains in this task: the four pages are read, the report is written, the hard numbers are registered, the stale Solana floor text is corrected, the checks are run, and the commit is pushed. The Solana venue path is still blocked on these items; each needs only Chenzo or a live fact outside reach:

| # | Remaining item | What only Chenzo can do |
| --- | --- | --- |
| 1 | Confirm the Kamino program ID and instruction account layout or IDL | Give Chenzo's confirmed venue/program address, or allow a live read of the Kamino IDL/source and account state |
| 2 | Confirm marginfi and Save program IDs and account layouts, if either is chosen | Give Chenzo's confirmed addresses/layouts, or a live read |
| 3 | Choose the funding source for the Solana liquidator | Decide between working capital and a CPI-callable lender, and provide the money if working capital is chosen |
| 4 | Provide the Solana program keypair and funded deploy wallet, rent and fees | Hold the key, fund the wallet and sign the deploy when approved |
| 5 | Choose whether direct DEX arbitrage (Raydium, Orca, Meteora, Phoenix) is in scope beside liquidation | Decide the strategy scope and approve the venue work |
| 6 | Provide dedicated Solana RPC, WebSocket, Geyser/Yellowstone or Jito access if the chosen path needs latency or bundles | Provide the key or account and approve the provider cost |
| 7 | Approve a Solana build image and program compile once the venue layout exists | Approve the build and any paid build or audit cost |
| 8 | Approve the Solana program deploy and audit | Give the deploy yes, hold the signature, and pay the audit cost |

A Solana build image with Rust, Solana CLI and Anchor needs no key, but it is blocked until item 1 supplies the venue layout, because a program built against a guessed account layout would be a guess. No transaction was signed or sent and no key value was printed in this task.
