# Uniswap V2, V3 and V4 canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## U01 — https://developers.uniswap.org/contracts/v3/guides/flash-integrations/inheritance-constructors

- Requested URL: <https://developers.uniswap.org/contracts/v3/guides/flash-integrations/inheritance-constructors>
- Final URL after redirect: <https://developers.uniswap.org/docs/protocols/v3/guides/flash-swaps/getting-started>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 345533 bytes, SHA-256 `0ea896c9c3cd65cba70192e8b2fcbf41323e9e19ad1693d2dd369b581b15d2b0`
- Claims:
  - `U01-1` (STATED): Uniswap v3 flash(amount0, amount1, data) calls uniswapV3FlashCallback(fee0, fee1, data) on msg.sender; v3 has three callbacks: uniswapV3SwapCallback, uniswapV3MintCallback and uniswapV3FlashCallback
  - `U01-2` (NOT STATED): No flash fee or pool fee number is stated on this getting-started page

## U02 — https://developers.uniswap.org/contracts/v3/concepts/fees

- Requested URL: <https://developers.uniswap.org/contracts/v3/concepts/fees>
- Status: FAILED — HTTP 404
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 0 bytes, SHA-256 `not captured`
- Claims:
  - `U02-1` (FAILED): FAILED — HTTP 404

## U02B — https://developers.uniswap.org/docs/get-started/concepts/fees

- Requested URL: <https://developers.uniswap.org/docs/get-started/concepts/fees>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:36:25 PST (America/Los_Angeles)
- Raw response: 318048 bytes, SHA-256 `49caf6dc5f18b165fc9b2e4efbe01db2010a02b5180bcf724b5476cd2e94edb3`
- Claims:
  - `U02B-1` (STATED): Uniswap v2 single fee 0.30% on every pool; v3 standard tiers 0.05%, 0.30% and 1%, additional tiers can be enabled by UNI governance; v4 removes fixed tiers and allows any fee from 0% to 100% in 0.0001% increments
  - `U02B-2` (STATED): Protocol fee caps: v2 fixed at 1/6 of swap fee; v3 1/4 to 1/10 of swap fee by tier; v4 up to 0.1% of swap amount via V4FeePolicy/V4FeeAdapter, with fees collected in TokenJar and UNI burned through Firepit to claim

## U03 — https://developers.uniswap.org/contracts/v4/concepts/flash-accounting

- Requested URL: <https://developers.uniswap.org/contracts/v4/concepts/flash-accounting>
- Final URL after redirect: <https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 332722 bytes, SHA-256 `fc18b8bf3a420ec7632d2417f4b9f71adecaf2acbb92b232cd72243948721e1f`
- Claims:
  - `U03-1` (STATED): Uniswap v4 flash accounting: unlock the PoolManager, implement unlockCallback, perform swap, modifyLiquidity, donate, take, settle, mint, burn or sync; all currency deltas must resolve to zero before unlock returns

## U04 — https://developers.uniswap.org/contracts/v4/concepts/fees

- Requested URL: <https://developers.uniswap.org/contracts/v4/concepts/fees>
- Status: FAILED — HTTP 404
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 0 bytes, SHA-256 `not captured`
- Claims:
  - `U04-1` (FAILED): FAILED — HTTP 404

## U04B — https://developers.uniswap.org/docs/protocols/v4/concepts/dynamic-fees

- Requested URL: <https://developers.uniswap.org/docs/protocols/v4/concepts/dynamic-fees>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:36:25 PST (America/Los_Angeles)
- Raw response: 324780 bytes, SHA-256 `25bb25254dba30edb0afb8f4a024393d7123e97752497dd784c7dac0dda42b1d`
- Claims:
  - `U04B-1` (STATED): Uniswap v4 pool creators can set any fee from 0% to 100% in 0.0001% increments (hundredths of a bip); dynamic fees update via updateDynamicLPFee on PoolManager (periodic) or a fee returned by the beforeSwap hook (per swap)

## U04C — https://developers.uniswap.org/docs/protocols/v4/guides/swapping/routing

- Requested URL: <https://developers.uniswap.org/docs/protocols/v4/guides/swapping/routing>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:36:26 PST (America/Los_Angeles)
- Raw response: 422857 bytes, SHA-256 `4cc87c90812c54dd69255c474b11bab977f544817bf10df4e2f4138b1bf1aaa1`
- Claims:
  - `U04C-1` (STATED): Uniswap v4 PoolKey LP fee is capped at 1,000,000; when the highest bit is 1 the pool has a dynamic fee and the fee field must be exactly 0x800000
  - `U04C-2` (STATED): Universal Router executes complex swaps across protocols including v4; swapExactInputSingle takes amountOutMinimum as the minimum output

## U05 — https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps

- Requested URL: <https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps>
- Final URL after redirect: <https://developers.uniswap.org/docs/protocols/v2/guides/flash-swaps>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 344541 bytes, SHA-256 `a6c9f4e2ba8194b261c52c91c92972b5d3fd1a6482a9faa82bb59182e23c29a8`
- Claims:
  - `U05-1` (STATED): Uniswap v2 flash swap requires the pair invariant after the 0.3% LP fee: DAIReservePre - DAIWithdrawn + (DAIReturned * .997) >= DAIReservePre; callback is uniswapV2Call
  - `U05-2` (STATED): Approximate fee comparison on the page: about 30 bps for a swap fee versus 30.09 bps for a direct repayment
