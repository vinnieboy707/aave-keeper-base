# Incomplete contract pieces

**Nothing in this directory is deployed, built, tested or imported.** The
canonical deployable Solidity file in this repository is
`contracts/FlashLiquidator.sol`. One older compiled contract sits beside it:
`contracts/UniversalExecutor.sol`, deployed by `npm run universal:deploy` and
documented in [../docs/UNIVERSAL-EXECUTOR.md](../docs/UNIVERSAL-EXECUTOR.md);
`contracts/test/` holds test doubles; everything else lives here.

A second file that plausibly deploys is how the wrong one gets audited — a copy
that looks cleaner, an earlier attempt, a "fixed" variant saved next to the real
one. So the quarantine is a directory with a rule, not a habit:

- one directory per attempt, named for what it was;
- every `.sol` file here opens with a header saying what it is, what it does not
  do, and why it is not the canonical contract;
- `scripts/contracts-check.mjs` fails `npm run verify` if a `.sol` file appears
  anywhere outside `contracts/FlashLiquidator.sol`, `contracts/test/` and this
  directory, or if a file here is missing its header.

Nothing here is compiled: `foundry.toml` builds `contracts/`, and
`npm run compile:contract` names the canonical path, so a quarantined file cannot
break the build or reach the artifact the deploy script reads.

| Attempt | What it is | Why it is here |
| --- | --- | --- |
| [`audited-parallel-design/`](audited-parallel-design/) | The first complete liquidator, audited and fixed on branch `freebuff/f0d97a7bf7a5eb0781a35384`, plus the adversarial suite written for it | Superseded: its floor is a deploy-time slippage band with `minProfit` inside the call parameters, where the canonical contract prices the floor from the owner's `minProfitBps` |
