# Flash lenders and their fees (half 1 of 2)

> **Follow-up 2026-12-21.** Half 2 of the lender documentation list was absent from
> the repository and origin; official vendor documentation links recorded in
> `docs/LIQUIDATION.md` were used for the expansion. The implementation now wires
> all eighteen provider ids with lenient acceptance and callback-specific fee
> handling; `docs/audit/lender-expansion-audit-2026-12-21.md` has the current
> mainnet fork results, proof-only exclusions and contract audit fixes. The line
> numbers and refusal statements in this half-1 research page are historical and
> are superseded by that audit where they differ.

Read-only research. No transaction was sent, no contract was changed, no key was
read or printed, and nothing was written to Supabase. Half 2 adds one page per
source with its full claims list.

- Date: 2026-12-20, machine `vdizzle`, repo `~/aave-keeper-base` on `main` at `7a38c60`.
- Read times are America/Los_Angeles (PST). Every page was read by a web fetch
  between 13:33 and 13:37 PST.
- Rule for this page: a number appears only if the official page states it.
  "Not stated" means the page loaded and said nothing on that point. FAILED means
  the page did not load; its URL is listed in the last section.
- No chain list (Ethereum 1, Base 8453, Arbitrum 42161) was stated on any page
  that loaded, except Morpho's address page, and that row was read from a
  summary, not word for word. Chain presence below is marked "repo" when it
  comes from this repo's code and "not stated" otherwise.

## 1. What the code references

### Flash-lender paths

| Lender | File and line | What it is |
| --- | --- | --- |
| Aave V3 Pool | `contracts/FlashLiquidator.sol:741`, `:925`, `:974` | `PROVIDER_AAVE = 1`, `flashLoanSimple`, callback `executeOperation(asset, amount, premium, initiator, params)` |
| Balancer V2 Vault | `contracts/FlashLiquidator.sol:742`, `:311`, `:986` | `PROVIDER_BALANCER = 2`, callback `receiveFlashLoan`, one token and one fee enforced at `:325` and `:994` |
| Morpho Blue | `contracts/FlashLiquidator.sol:743`, `:999` | `PROVIDER_MORPHO = 3`, callback `onMorphoFlashLoan(assets, data)` |
| Uniswap V3 pool | `contracts/FlashLiquidator.sol:744`, `:936`, `:1006` | `PROVIDER_UNISWAP_V3 = 4`, `flash`, callback `uniswapV3FlashCallback(fee0, fee1, data)` |
| Compound V3 Comet | `contracts/FlashLiquidator.sol:745`, `:1017` | `PROVIDER_COMPOUND = 5`, ERC-3156 `onFlashLoan` |
| Euler V2 vault | `contracts/FlashLiquidator.sol:746`, `:939`, `:1039` | `PROVIDER_EULER = 6`, `flashLoan(amount, data)`, callback `onFlashLoan(bytes)`; hooked vaults refused at `:1299` |
| Spark pool | `contracts/FlashLiquidator.sol:747`, `:1047` | `PROVIDER_SPARK = 7`, multi-asset `executeOperation` with `premiums[]` |
| Uniswap V2 pair | `contracts/FlashLiquidator.sol:748`, `:651` | `PROVIDER_UNISWAP_V2 = 8`, flash swap, pair fee set by the owner |
| Equalizer | `contracts/FlashLiquidator.sol:749`, `:1017` | `PROVIDER_EQUALIZER = 9`, ERC-3156 `onFlashLoan` |
| dYdX Solo Margin | `contracts/FlashLiquidator.sol:750`, `:1197` | `PROVIDER_SOLO = 10`, always refused with `UnsupportedProvider` |
| Maker DssFlash | `contracts/FlashLiquidator.sol:751`, `:1017` | `PROVIDER_DSS_FLASH = 11`, ERC-3156 `onFlashLoan` |
| Uniswap V4 | `src/flash-universe.ts:30`, `contracts/FlashLiquidator.sol:1076` | a `uniswap-v4` provider kind in the universe; the contract's `unlockCallback` settles swap legs, and there is no V4 flash provider id |
| Keeper ranking | `src/loan-source.ts:60-91` | live sources: `balancer-v2` (`contractSupport: true`) and `aave-v3` (`contractSupport: false`) |

### Hard-coded fee constants

| Constant | File and line | Value |
| --- | --- | --- |
| `AAVE_V3_PREMIUM_TOTAL` | `src/loan-source.ts:51` | 5 bps, used when the premium is not read (`:84-87`) |
| Balancer fallback | `src/loan-source.ts:75` | 0 bps when no reading is passed in |
| `DEFAULT_MAX_FLASH_FEE_BPS` | `src/flash-fee.ts:33` | 10 bps, the policy stop and the assumed fee when the Balancer read fails (`src/market.ts:461`, `:540`) |
| `FLASH_FEE_MAX_AGE_MS` | `src/flash-fee.ts:30` | 300,000 ms cache for the measured Balancer fee |
| WAD to bps | `src/flash-fee.ts:64-70` | floors to whole bps |
| Comment fees | `src/flash-universe.ts:5-6` | "Aave charges 5 bps, Balancer 0, a Uniswap V3 pool the pool fee, Morpho 0" |
| `DYNAMIC_FEE` | `contracts/FlashLiquidator.sol:763` | `0x800000`, the V4 dynamic-fee flag, not a flash fee |

## 2. Lender table

| Lender | Fee (as the doc states it) | Chains | Zero fee | Callback | Repayment | Source URL | Read (PST) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Balancer V2 | "Currently there are 0 fees for flash loans." Multi-token | not stated; Base Vault `0xBA12…F2C8` in repo (`src/flash-fee.ts:27`) | yes, "currently" | `receiveFlashLoan(tokens, amounts, feeAmounts, userData)` | not stated on the page; repo transfers `amounts + feeAmounts` back | <https://docs-v2.balancer.fi/reference/contracts/flash-loans.html> | 13:36 |
| Balancer V3 | not stated | not stated | unknown | `unlock` then the caller's own function (example `receiveFlashLoan(bytes)`) | transfer to the Vault, then `settle(token, amount)` before the transaction ends | <https://docs.balancer.fi/concepts/vault/flash-loans.html> | 13:34 |
| Aave V3 | "set to 0.05% at deployment and can be changed by governance vote", read from `FLASHLOAN_PREMIUM_TOTAL` (5 bps at deployment) | not stated | no | `executeOperation` | pulled: the Pool takes `amount + premium` through an allowance | <https://aave.com/docs/aave-v3/guides/flash-loans> | 13:34 |
| Spark (SparkLend) | bps, governance-set via `updateFlashloanPremiumTotal`; no value stated, read `FLASHLOAN_PREMIUM_TOTAL()` | not stated | unknown | `executeOperation(assets, amounts, premiums, initiator, params) returns (bool)` | pulled: approve `amount + premium`, Pool calls `safeTransferFrom` | <https://docs.spark.finance/dev/sparklend/features/flash-loans> | 13:34 |
| Morpho Blue | not stated | Ethereum, Base, Arbitrum per the address page, read from a summary only (needs a word-for-word check) | unknown from docs | `onMorphoFlashLoan(uint256 assets, bytes data)` | pulled: "must approve Morpho to pull back the borrowed amount" | <https://docs.morpho.org/learn/concepts/flashloans/> | 13:35 |
| Uniswap V3 | "withdrawn amount, plus the swap fees, will be due to the pool"; no bps stated | not stated | no | `uniswapV3FlashCallback(fee0, fee1, data)` (call site only) | owed to the pool by the end of the call | <https://developers.uniswap.org/contracts/v3/guides/flash-integrations/inheritance-constructors> | 13:35 |
| Uniswap V4 | not stated for flash accounting | not stated | unknown | `unlockCallback(bytes) returns (bytes)` | `take` the tokens; repay with `sync`, transfer, `settle`; every delta must net to zero or the transaction reverts | <https://developers.uniswap.org/contracts/v4/concepts/flash-accounting> | 13:35 |
| Sky / Maker DssFlash | `toll` in wad, paid to the `vow`; value not stated. Cap: `line` in rad, set by governance, value not stated | not stated | unknown | ERC-3156 `onFlashLoan(initiator, token, amount, fee, data)` | ERC-3156: approve `amount + fee` for the lender to pull; the Vat-Dai variant pushes the balance | <https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/> | 13:35 |
| ERC-3156 (standard) | `flashFee(token, amount)`; reference code `amount * fee / 10000`, so integer division rounds down | n/a | n/a | `onFlashLoan` must return `keccak256("ERC3156FlashBorrower.onFlashLoan")` | pulled: approve `amount + fee` before returning | <https://eips.ethereum.org/EIPS/eip-3156> | 13:35 |
| Euler v2 | no official flash-loan page; a summary of the EVK whitepaper says `flashLoan` "normally" takes no fee and a hook can add one. Not word for word, so no number is recorded | not stated | unverified | not stated | not stated | FAILED: <https://docs.euler.finance/concepts/advanced/flash-loans>; partial: <https://github.com/euler-xyz/euler-vault-kit/blob/master/docs/whitepaper.md> | 13:35 |
| dYdX (Solo Margin) | no official flash-loan doc found; current docs cover the v4 chain only | not stated | unknown | not stated | not stated | FAILED: <https://legacy-docs.dydx.exchange/>; no content: <https://docs.dydx.xyz/> | 13:35 |
| Fluid | no official flash-loan doc found; only the names `InstaFlashInterface` and `InstaFlashReceiverInterface` appear | not stated | unknown | not stated | not stated | <https://docs.fluid.instadapp.io/> | 13:35 |
| DODO | no official flash-loan doc found | not stated | unknown | not stated | not stated | FAILED: <https://docs.dodoex.io/en/developer/contracts/dodo-v2/flash-loan>; no content: <https://docs.dodoex.io/en/developer/contracts> | 13:36 |
| Compound V3, Equalizer, Uniswap V2 | not fetched in this half (in code, not in the requested list) | — | — | — | — | — | — |

No official page that loaded named any other zero-fee lender.

Rounding: no lender page states a rounding rule in prose. The only rule found is
ERC-3156's reference code, which uses integer division (rounds down). The repo
floors a WAD fee to whole bps (`src/flash-fee.ts:67`).

## 3. Cheapest order per chain

Only one fee is stated as zero by an official page that loaded: Balancer V2.
Only one fee is stated as a number: Aave V3, 5 bps at deployment. Every other
fee is either "read it on chain" or not stated, so it cannot be ranked from docs.

| Chain | Order from the docs | Note |
| --- | --- | --- |
| Ethereum (1) | Balancer V2 (0, "currently") → Aave V3 (5 bps at deployment) → Uniswap V3 (pool fee tier) | Morpho, Balancer V3, Uniswap V4, DssFlash, Spark: fee not stated; read on chain before ranking |
| Base (8453) | Balancer V2 (0, "currently") → Aave V3 (5 bps at deployment) → Uniswap V3 (pool fee tier) | the deployed contract can only borrow from Balancer V2 (`src/loan-source.ts:76`, `:88`); Morpho presence from a summary only |
| Arbitrum (42161) | Balancer V2 (0, "currently") → Aave V3 (5 bps at deployment) → Uniswap V3 (pool fee tier) | same gaps as Ethereum |

Chain presence for Balancer V2, Aave V3 and Uniswap V3 on each chain was not
stated on any page read in this half; the order is the fee order, not a proof of
deployment.

## 4. Where repo code disagrees with the docs

| # | Code | Doc | Verdict |
| --- | --- | --- | --- |
| D1 | `contracts/FlashLiquidator.sol:654` says DssFlash fee is "none in the interface" | Sky: a `toll` is charged and ERC-3156 passes it as `fee` | the comment is wrong; the code at `:1017` and `:1031` does pass `fee` to `_settle`, so behaviour matches the doc |
| D2 | `contracts/FlashLiquidator.sol:1280-1282` says "Euler and Morpho are not here" | Morpho: approve and pull | the comment contradicts its own code: `:1284` does include `PROVIDER_MORPHO`, which matches the doc |
| D3 | `src/loan-source.ts:75` falls back to 0 bps for Balancer when no reading is passed | Balancer V2: "Currently there are 0 fees" | agrees with the doc today, but disagrees with the repo's own rule in `src/flash-fee.ts:18-21` and `src/market.ts:540` that an unmeasured fee is priced at the 10 bps stop |
| D4 | `src/flash-universe.ts:6` and `contracts/FlashLiquidator.sol:646` say Morpho charges 0 / none | Morpho's flash-loan page states no fee | unsourced, not contradicted; needs a source in half 2 |
| D5 | `contracts/FlashLiquidator.sol:1035-1038` says the Euler vault passes no fee and checks its own balance | Euler's flash-loan page is FAILED; the whitepaper summary says a hook can add a fee | unverified; the hooked-vault refusal at `:1299` is the safe side of that claim |
| D6 | `src/flash-universe.ts:30` lists a `uniswap-v4` provider kind | V4 flash is `unlock` / `take` / `settle` | the contract has no V4 flash provider id (`:741-751`), so a V4 universe entry cannot be executed |
| D7 | `src/loan-source.ts:51` `AAVE_V3_PREMIUM_TOTAL = 5` | Aave: 0.05% at deployment, governance can change it, read `FLASHLOAN_PREMIUM_TOTAL` | agrees; the constant is only a fallback, and a measured premium wins (`:84-87`) |
| D8 | Balancer V3, Fluid, DODO | Balancer V3 has a flash pattern; Fluid and DODO have no doc found | not in code; a gap, not a disagreement |

## 5. What to change

1. Fix the comment at `contracts/FlashLiquidator.sol:654`: DssFlash fee source is
   `fee` (the `toll`), not "none". Comment-only, but it changes the contract file
   and therefore its hash; do it with the next real contract change.
2. Fix the comment at `contracts/FlashLiquidator.sol:1280-1282` so it says Morpho
   is a puller, matching `:1284` and Morpho's doc.
3. Make `src/loan-source.ts:75` fall back to `DEFAULT_MAX_FLASH_FEE_BPS`
   (`src/flash-fee.ts:33`) instead of 0, so the ranking follows the repo's own
   "an unmeasured fee is never the cheap assumption" rule.
4. Drop `uniswap-v4` from the executable universe, or mark it quote-only, until
   the contract has a V4 flash provider id.
5. Half 2: read on chain or find word-for-word sources for Morpho's fee, the
   DssFlash `toll` and `line`, Spark's `FLASHLOAN_PREMIUM_TOTAL`, Euler's flash
   fee, and each lender's chain deployments; fetch Compound V3, Equalizer and
   Uniswap V2.

## 6. Pages that failed

- FAILED (HTTP 404): <https://docs.balancer.fi/reference/contracts/flash-loans.html>
- FAILED (HTTP 404): <https://docs-v2.balancer.fi/concepts/vault/flash-loans.html>
- FAILED (HTTP 404): <https://docs.balancer.fi/reference/contracts/deployment-addresses/mainnet.html>
- FAILED (HTTP 301 then 404): <https://docs.aave.com/developers/guides/flash-loans>
- FAILED (HTTP 301 then 404): <https://docs.aave.com/developers/deployed-contracts>
- FAILED (body empty, title only): <https://aave.com/docs/resources/addresses>
- FAILED (HTTP 404): <https://docs.euler.finance/concepts/advanced/flash-loans>
- FAILED (DNS, host does not resolve): <https://legacy-docs.dydx.exchange/>
- FAILED (HTTP 404): <https://docs.dodoex.io/en/developer/contracts/dodo-v2/flash-loan>
- FAILED (wrong page served, overview instead of the interface): <https://developers.uniswap.org/contracts/v3/reference/core/interfaces/callback/IUniswapV3FlashCallback>
- FAILED (wrong page served, overview instead of the interface): <https://developers.uniswap.org/contracts/v3/reference/core/interfaces/pool/IUniswapV3PoolActions>
- FAILED (HTTP 307 to the Sky home page): <https://docs.makerdao.com/smart-contract-modules/flash-mint-module>
