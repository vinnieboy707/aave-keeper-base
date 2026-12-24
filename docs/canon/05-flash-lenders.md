# Flash lender families canon (18 families)

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## L01 — https://docs-v2.balancer.fi/reference/contracts/flash-loans.html

- Requested URL: <https://docs-v2.balancer.fi/reference/contracts/flash-loans.html>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 77966 bytes, SHA-256 `619c28f2a065e67e5efa1867a9f6bce662ae85993ec89b1d0cfef44aa7efcd32`
- Claims:
  - `L01-1` (STATED): Balancer V2 flash loans currently charge 0 fees; the Vault holds tokens for all pools and calls receiveFlashLoan(tokens, amounts, feeAmounts, userData)

## L02 — https://docs.balancer.fi/concepts/vault/flash-loans.html

- Requested URL: <https://docs.balancer.fi/concepts/vault/flash-loans.html>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 68059 bytes, SHA-256 `c2bf949e8d633798e362d53d69708a833618535d69301a99762646d49737712f`
- Claims:
  - `L02-1` (STATED): Balancer V3 flash loans borrow assets without collateral and must return the borrowed amount before the transaction ends while the Vault is in a transient unlocked state
  - `L02-2` (NOT STATED): No numeric flash-loan fee is stated on this page; the repository provider audit records no callback fee (0 bps)

## L03 — https://docs.morpho.org/learn/concepts/flashloans/

- Requested URL: <https://docs.morpho.org/learn/concepts/flashloans/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 5785 bytes, SHA-256 `009d32a6c4b244c0e00861fa53c3454bad25baa896e43828940e5cb49f5a67dc`
- Claims:
  - `L03-1` (STATED): Morpho flashLoan(token, amount, data) transfers the token, calls onMorphoFlashLoan(amount, data), and pulls repayment with approval; transaction reverts on failed repayment
  - `L03-2` (NOT STATED): No fee is stated on this page; the repository provider audit records none (0 bps)

## L04 — https://docs.compound.finance/

- Requested URL: <https://docs.compound.finance/>
- Final URL after redirect: <https://docs.compound.xyz/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 286846 bytes, SHA-256 `bbfb1cd6261d585ab80ae6d8675dd380ace05d1a168eeb54533d3f116bb4a983`
- Claims:
  - `L04-1` (STATED): Compound III docs home fetched; no flashLoan function or numeric flash fee is present; the repository provider audit (2026-12-21) records deployed Comet has no flashLoan and is NOT A FLASH LENDER

## L05 — https://docs.euler.finance/build/evk/interacting-with-vaults

- Requested URL: <https://docs.euler.finance/build/evk/interacting-with-vaults>
- Final URL after redirect: <https://docs.euler.finance/build/evk/interacting-with-vaults/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 102625 bytes, SHA-256 `310f0016ea31bf509af1fc14903f78bab37fa57e9af09bcf8cb0627acf599e11`
- Claims:
  - `L05-1` (STATED): Euler EVault flashLoan(uint256 amount, bytes data) transfers the asset, calls onFlashLoan(data), and requires the vault asset balance restored before the callback completes
  - `L05-2` (NOT STATED): A configured hook can impose additional policy or fees; no numeric fee is stated on this page

## L06 — https://docs.euler.finance/curate/vaults/evk/hooks-custom-logic

- Requested URL: <https://docs.euler.finance/curate/vaults/evk/hooks-custom-logic>
- Final URL after redirect: <https://docs.euler.finance/curate/vaults/evk/hooks-custom-logic/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 47552 bytes, SHA-256 `32e1249f1d81784158e0a46800e4af5486e1ccf8a68f2aefdd8e671dc736dccf`
- Claims:
  - `L06-1` (STATED): Euler EVK hooks can enforce a percentage flash-loan fee and block vault utilization above a cap; no numeric fee or cap value is stated on this page

## L07 — https://github.com/euler-xyz/euler-vault-kit/blob/master/docs/whitepaper.md

- Requested URL: <https://github.com/euler-xyz/euler-vault-kit/blob/master/docs/whitepaper.md>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 771386 bytes, SHA-256 `b1e4446420b9d4dd25405581569c9323da83856bd2d8122fd28298d411045c01`
- Claims:
  - `L07-1` (STATED): Euler credit vaults are ERC-4626; shares use the underlying token decimals (vault assumes 18 if unspecified); IRM interest rates use per-second compounded SPY values scaled by 1e27; zero IRM means 0% interest; no flash-loan fee number on this page

## L08 — https://docs.spark.finance/dev/sparklend/features/flash-loans

- Requested URL: <https://docs.spark.finance/dev/sparklend/features/flash-loans>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 61462 bytes, SHA-256 `dabaef2171d728cb91d0edd956a542a715193de87723ebf32514d9d6938c03de`
- Claims:
  - `L08-1` (STATED): SparkLend flash-loan fee is split between LPs and protocol treasury; both shares are bps governance-set and read from FLASHLOAN_PREMIUM_TOTAL() and FLASHLOAN_PREMIUM_TO_PROTOCOL(); the total fee is waived for msg.sender holding FLASH_BORROWER_ROLE on multi-asset flashLoan and never waived for flashLoanSimple
  - `L08-2` (STATED): Flash loans must repay in-transaction; executeOperation must return true or reverts INVALID_FLASHLOAN_EXECUTOR_RETURN (error 13); reserve flash flag is bit 63 and disabled error is 91
  - `L08-3` (STATED): Upstream Aave v3 flashLoan borrowing via non-zero interestRateModes is disabled in SparkLend and reverts FLASHLOAN_INTO_BORROW_DEPRECATED; call Pool.borrow() to take debt

## L09 — https://docs.equalizer.exchange/

- Requested URL: <https://docs.equalizer.exchange/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 16240 bytes, SHA-256 `3f7258a61d1e29ee8f728faa71e21a4e1166ecd3471121305dec34f105a5cd54`
- Claims:
  - `L09-1` (NOT STATED): Equalizer docs home fetched; no numeric flash-loan fee or cap stated; repository provider audit (2026-12-21) records no mainnet deployment, with a proof test only

## L10 — https://docs.equalizer.exchange/Equity/overview

- Requested URL: <https://docs.equalizer.exchange/Equity/overview>
- Final URL after redirect: <https://docs.equalizer.exchange/Equity/overview/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 16643 bytes, SHA-256 `a1a38b1b091e68911baa5973389b5113e5d584581c7a114815c0821e1935f887`
- Claims:
  - `L10-1` (STATED): Equalizer Equity rewards veEQUAL NFT holders from three fee sources: market-making liquidity provisioning, spot trading simple exchange, and flash loans; no fee rate stated

## L11 — https://docs.dydx.xyz/

- Requested URL: <https://docs.dydx.xyz/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 31008 bytes, SHA-256 `fb5db5097a27f74fd9488e061f045c6a3a4c8a2e86f0ace69b6259bc54bb9f39`
- Claims:
  - `L11-1` (NOT STATED): dYdX docs home fetched; no numeric flash-loan fee or rate stated; repository provider audit (2026-12-21) records Solo Margin markets closing and not lendable today, with a proof test only

## L12 — https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/

- Requested URL: <https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 75127 bytes, SHA-256 `fbb9a5ea8eb97c678753037c2ad401400741f85a5afd6f8fb305ae02006da4cf`
- Claims:
  - `L12-1` (STATED): Sky DssFlash conforms to ERC-3156; maximum debt ceiling is line in rad units and minting fee is toll in wad units transferred to the vow; exposes flashLoan(receiver, token, amount, data) and vatDaiFlashLoan
  - `L12-2` (STATED): Borrower approves amount + flashFee(token, amount); a failed repayment reverts

## L13 — https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade

- Requested URL: <https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade>
- Final URL after redirect: <https://docs.pancake.xyz/trade/pancake-exchange/trade>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 108915 bytes, SHA-256 `a9c3d1fd7c3a0d795c77d9918e3b593d6c363472ab16d784cc4e7cbb30f448d9`
- Claims:
  - `L13-1` (STATED): PancakeSwap Exchange V3 fee tiers are 0.01%, 0.05%, 0.25% and 1%; V2 fixed 0.25% trading fee splits 0.17% to liquidity providers, 0.0225% to treasury and 0.0575% to CAKE buyback and burn; Aptos has only V2 with the same fixed 0.25%

## L14 — https://docs.pancakeswap.finance/trading-tools/building-trading-agents-on-pancakeswap-v3

- Requested URL: <https://docs.pancakeswap.finance/trading-tools/building-trading-agents-on-pancakeswap-v3>
- Final URL after redirect: <https://docs.pancake.xyz/trading-tools/building-trading-agents-on-pancake-v3>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 188573 bytes, SHA-256 `ac93f448bd9976e8d50786f8d19a775a65f1ad3174524d0342921f6100bbc09e`
- Claims:
  - `L14-1` (STATED): PancakeSwap V3 fee tiers and tick spacing: 0.01% fee 100 / spacing 1; 0.05% fee 500 / spacing 10; 0.25% fee 2500 / spacing 50; 1.00% fee 10000 / spacing 200; BNB Smart Chain chainId is 56

## L15 — https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan

- Requested URL: <https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 82796 bytes, SHA-256 `e760e95b8e905251a7146e66848416b6f02c2dccc18f4cc35d7bd941e7f1e491`
- Claims:
  - `L15-1` (STATED): DODO V2 flashLoan(baseAmount, quoteAmount, assetTo, data) calls DVMFlashLoanCall or DPPFlashLoanCall; it uses the preview transaction fee as the flash-loan fee and charges no other fees in other situations

## L16 — https://docs.fluid.instadapp.io/

- Requested URL: <https://docs.fluid.instadapp.io/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 782598 bytes, SHA-256 `b0638a633270d454f8d96ca80362516e7eb3b516c02e1b2aa8022fee5cc26649`
- Claims:
  - `L16-1` (STATED): Fluid docs home mentions up to 95% LTV on collateral and stETH redemption at 1:1; no flash-loan fee or limit detail is in the fetched home text

## L17 — https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html

- Requested URL: <https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 777307 bytes, SHA-256 `f05e7eabea47f98981c5eb224b1da204783f5ccef327ab04e2304190b7912dcb`
- Claims:
  - `L17-1` (STATED): Fluid InstaFlashInterface exposes flashLoan(address[] tokens, uint256[] amts, uint256 route, bytes data, bytes extraData); route is a function parameter; no fee number on the page

## L18 — https://eips.ethereum.org/EIPS/eip-3156

- Requested URL: <https://eips.ethereum.org/EIPS/eip-3156>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 46874 bytes, SHA-256 `b7ad0c8d44326679bc6e2dfb73d1885dfdd758e5eb0eca9427f6389e86c0afce`
- Claims:
  - `L18-1` (STATED): ERC-3156 final standard: maxFlashLoan(token) returns maximum or 0 if unsupported; flashFee(token, amount) reverts on unsupported token; flashLoan calls onFlashLoan and requires approval of amount + fee; callback must return keccak256("ERC3156FlashBorrower.onFlashLoan"); fee is optional and loan repays before transaction end
