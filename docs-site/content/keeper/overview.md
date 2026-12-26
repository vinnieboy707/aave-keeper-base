## What this is

aave-keeper-base is a liquidation keeper for Aave V3. It watches borrower accounts, finds loans that are below the safe line, and pays off part of the debt to take a small reward from the collateral. It can do this by itself, but only when every written safety rule allows it. The default mode is a dry run that sends nothing.

The keeper uses two wallets on purpose. The **cold owner** holds the contract and receives all profit. The **hot operator** pays network fees and may start a liquidation, but cannot redirect profit or move money out. (Source: `README.md`, `AGENTS.md`, read 2026-12-25 22:06 PST.)

## What it does, step by step

1. Reads borrower health and coin prices on the network.
2. Looks for an account below health 1.00 where the reward is larger than every cost.
3. Checks the rules: size caps, profit floor, gas ceiling, daily limits and the sanctions list.
4. Borrows the needed money for a few seconds with a flash loan. A flash loan must be paid back in the same transaction.
5. Repays part of the borrower's debt and takes part of the collateral.
6. Swaps the collateral, repays the flash loan and its fee, and sends profit to the cold owner. This happens in one transaction.
7. If a rule fails or a read fails, it does not guess. It writes the reason and stops or refuses.

(Source: `README.md`, read 2026-12-25 22:06 PST.)

## The live path

| Fact | Value | Source and read time |
| --- | --- | --- |
| Active chain | Ethereum mainnet, chain id 1 | `AGENTS.md`; `src/chains.ts`; read 2026-12-25 22:06 PST |
| Mainnet contract | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `AGENTS.md`; m355 live read 2026-12-25 11:54 PST at block 26,709,586 |
| Cold owner | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `AGENTS.md`; `README.md`; read 2026-12-25 22:06 PST |
| Operator | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `AGENTS.md`; read 2026-12-25 22:06 PST |
| Contract floor | `minProfitBps` is 1 | `AGENTS.md`; m355 read 2026-12-25 11:54 PST |
| Base path | Older test path. The Base v4 contract `0xb157626af1AFC4438222895540Fad665D97C807d` is superseded for the mainnet path | `AGENTS.md`; `README.md`; read 2026-12-25 22:06 PST |
| Default mode | Dry run. Live mode must be turned on on purpose | `README.md`; `AGENTS.md`; read 2026-12-25 22:06 PST |

## What to read next

Use the sections in the left sidebar: **Start here** for install and phone steps, **How it works** for the liquidation route, fees and chains, **Run it** for commands and monitoring, and **Safety and reference** for keys, gates and open items.
