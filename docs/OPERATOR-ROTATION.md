# Rotating the operator

[← docs map](INDEX.md)

The contract has two roles. The **owner** sets the rules: swap paths, the profit
floor, the operator, and where the money goes. The **operator** does one thing:
call `liquidate`. It cannot move funds out. The proceeds are paid to the owner.

`setOperator(address)` is owner-only. So a rotation needs the owner key, never the
operator key. An operator key that is lost or wrong cannot fix itself.

## When you need it

The keeper refuses to start when its key is not `operator()`. That is correct: an
operator key that does not match signs transactions the contract reverts. The fix
is a rotation to the key the keeper actually holds.

## The command

`keeper rotate-operator` runs the step for
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` on chain 1 with the baked mainnet
env. On 2026-12-16 the owner completed this rotation in tx
`0xd7aa7d01ef7e26aa02c3c3743e1a1138f58191420f513fda3865ddfc1b1dc2c5`, and the
baked `OPERATOR_ADDRESS` now matches it. Dry run — reads the roles, checks the
key, prices the gas, signs nothing:

```bash
keeper rotate-operator --dry-run
```

The real rotation. It needs `--confirm`: without it the step is a dry run, and
`DRY_RUN=true` wins over `--confirm`.

```bash
keeper rotate-operator --confirm
```

Both prefer the saved owner keystore at
`~/.config/aave-keeper/owner-keystore.json` (written once by
`keeper save-owner-keystore`) and ask only for its password. With no keystore
they ask for the **owner key** at a hidden prompt that removes Termux
bracketed-paste markers and control characters. The key is not echoed, not
stored, and not in the command. `keeper status` shows the operator the chain
reads now and the expected rotation target.

## What it refuses

| Refusal | Why |
| --- | --- |
| The key is not `owner()` | `setOperator` is owner-only |
| The key disagrees with `OWNER_ADDRESS` | Two records of the owner disagree |
| The new operator is the owner | The contract reverts `BadRoles` |
| The new operator is the zero address | Not an address that can sign |
| `--as-contract` and the address has no code | A contract operator that is not deployed |
| The RPC answers as another chain | A rotation on the wrong chain is a rotation of nothing |
| The owner cannot pay the gas | The send would fail after the estimate; the check prices gas at the pinned `maxFeePerGas` from `estimateFeesPerGas` |
| The fee estimate or balance read fails | A missing fee or balance is a loud refusal, never a zero fallback |
| `operator()` does not read back as the new address | The rotation did not take |

## The send carries the pinned fee

The step prices the gas once with `estimateFeesPerGas`, checks that the owner's
balance covers gas times `maxFeePerGas`, and sends `setOperator` with that same
`maxFeePerGas` and `maxPriorityFeePerGas`. A fee rise between the check and the
send therefore cannot fail the send or underpay it.

## After the send

The step prints `operator()` as the chain reads it, then the new operator's ETH
balance and how many attempts that balance buys at the current fee. A rotation
that leaves the new operator unable to pay for one attempt is a half fix, and the
step says `HALF FIX` and exits non-zero.

## The next step

Fund the new operator, then run the allowlist step (`keeper allow-paths`) and
start the keeper (`keeper start`). The owner key stays on the phone; it is only
needed for owner-only calls like this one.
