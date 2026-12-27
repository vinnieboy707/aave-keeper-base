# Daily reconciliation

- Report date: 2026-12-27 (Pacific)
- Generated: 2026-12-27 04:34 AM PST (2026-12-27T12:34:05.795Z)
- Result: FAIL

## Checks

| Check | Result | Detail |
| --- | --- | --- |
| ledger | PASS | state/ledger.jsonl is absent; not opened yet |
| reconcile ethereum | FAIL | 1 discrepancy(ies): ETH missing-from-books |
| reconcile base | FAIL | 1 discrepancy(ies): ETH missing-from-books |

## Details

Ledger: absent (not opened yet).
ethereum reconcile at block 26721693 (read 2026-12-27 04:34 AM PST, ethereum-rpc.publicnode.com; source FlashLiquidator 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa owner/operator and Aave V3 Pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 reserve holdings): profit wallet 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, gas wallet 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, tolerance 10 bps.
- ETH: chain 0.00688166998509984 books 0 (chain read at block 26721693 via ethereum-rpc.publicnode.com, read 2026-12-27 04:34 AM PST; books from state/ledger.jsonl)
base reconcile at block 75922353 (read 2026-12-27 04:34 AM PST, base-rpc.publicnode.com; source FlashLiquidator 0xb157626af1AFC4438222895540Fad665D97C807d owner/operator and Aave V3 Pool 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5 reserve holdings): profit wallet 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, gas wallet 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, tolerance 10 bps.
- ETH: chain 0.005009860812694344 books 0 (chain read at block 75922353 via base-rpc.publicnode.com, read 2026-12-27 04:34 AM PST; books from state/ledger.jsonl)
Arbitrum: no FlashLiquidator recorded (zero placeholder); reconciliation skipped with the reason named.

Read-only: nothing was signed, sent or moved.
