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

Dry run — reads the roles, checks the key, prices the gas, signs nothing:

```bash
cd ~/aave-keeper-base && git pull && CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com npm run set:operator -- --address 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 --dry-run
```

The real rotation, the same line without `--dry-run`. Both ask for the **owner**
key at a hidden prompt. The key is not echoed, not stored, and not in the command.

## What it refuses

| Refusal | Why |
| --- | --- |
| The key is not `owner()` | `setOperator` is owner-only |
| The key disagrees with `OWNER_ADDRESS` | Two records of the owner disagree |
| The new operator is the owner | The contract reverts `BadRoles` |
| The new operator is the zero address | Not an address that can sign |
| `--as-contract` and the address has no code | A contract operator that is not deployed |
| The RPC answers as another chain | A rotation on the wrong chain is a rotation of nothing |
| The owner cannot pay the gas | The send would fail after the estimate |
| `operator()` does not read back as the new address | The rotation did not take |

## After the send

The step prints `operator()` as the chain reads it, then the new operator's ETH
balance and how many attempts that balance buys at the current fee. A rotation
that leaves the new operator unable to pay for one attempt is a half fix, and the
step says `HALF FIX` and exits non-zero.

## The next step

Fund the new operator, then run the allowlist step and start the keeper. The
owner key stays on the phone; it is only needed for owner-only calls like this one.
