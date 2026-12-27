# Getting started — fresh clone to a dry run in ten minutes

This is the short path. It signs nothing and sends nothing: the last command is a
dry pass. Every command is run from the project folder.

## 1. Clone and install

```bash
git clone https://github.com/vinnieboy707/aave-keeper-base.git
cd aave-keeper-base
node -v
npm ci
```

`node -v` must be `v20.6.0` or higher. `npm ci` takes a few minutes on a phone and
under a minute on a laptop.

## 2. Create the two secret files at mode 600

```bash
npm run env:init
```

This writes the project `.env` and `~/.config/aave-keeper/secrets.env`, both read
only by you. Every value in both files starts commented out.

## 3. Put three values in the user file

Open `~/.config/aave-keeper/secrets.env` and uncomment exactly three lines for
the Ethereum mainnet keeper (chain 1; the chain the phone keeper is meant to run):

```text
CHAIN_ID=1
FLASH_LIQUIDATOR=0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa
PROFIT_FLOOR_BPS=1
```

`0xeD36Fb8…C0Fa` is the live Ethereum mainnet contract. On chain 1 you can also
leave `FLASH_LIQUIDATOR` unset and the chain table supplies the same address; if
you set it, `CHAIN_ID` and `FLASH_LIQUIDATOR` must belong to the same chain.
The phone project `.env` must not hold `CHAIN_ID=8453` beside the mainnet
contract; `npm run check:env-canon` refuses that pair and names the value to set.
The Base deployment is separate (`0xb157626…807d` on chain 8453); v3
`0xe6d017…0e2ee` and v2 `0x931aD…E083` are superseded and still unpaused. The
repo default and owner target are 1 bps. Leave `PROFIT_FLOOR_BPS` unset and the
keeper and preflight adopt the contract's live `minProfitBps`; set it to pin the
value, and a mismatch refuses to start and names both numbers.

## 4. Prove the documentation matches the code

```bash
npm run compile:contract
npm run check:spec
```

`check:spec` needs no network. It re-reads the spec, the compiled ABI, both
generated pages, every address in the docs and the changelog, and exits non-zero
when any of them drifted.

## 5. Run one dry pass

```bash
npm run once
```

`npm run once` reads Base, prices every borrower it found, and signs nothing.
`DRY_RUN` is true by default. The start line prints the contract it will call, the
layer `FLASH_LIQUIDATOR` came from, and both profit floors.

## 6. See the full readiness gate

```bash
npm run ready
```

`ready` runs the config check, the key check and `preflight`, which prints
read-only checks. The total moves with your setup: a check that needs a key, an
alert channel or a deployed contract is skipped until you have it. It will report
failures you have not solved yet: no alert channel, and a keeper balance below
`MIN_SIGNER_ETH`. Both are real blockers for a live run, not for this dry run.

## The first thing that will bite you

**The same setting in two places.** `FLASH_LIQUIDATOR`, `PROFIT_FLOOR_BPS` and the
RPC URL can arrive from the shell, from PM2's saved environment, from
`~/.config/aave-keeper/secrets.env` or from the project `.env`. A value already in
the environment wins over both files, and until this audit nothing said so — a
process kept calling v1 after the file said v2.

The keeper now collects every copy and **refuses to start** when two of them
disagree:

```text
FLASH_LIQUIDATOR is set to 2 different addresses, and the keeper will not guess
which contract to call: 0x1d80… in /home/you/.config/aave-keeper/secrets.env;
0x931a… in /home/you/aave-keeper-base/.env.
```

Delete every copy but one. If the extra copy is in PM2's saved environment,
`pm2 delete` then `pm2 start` reads the file again; `pm2 restart` does not.

On Termux there is a second trap: run every command from
`~/aave-keeper-base`, never from `$HOME`. The home folder has its own
`package.json`, so `npm run` there answers for that project and prints
`Missing script: "check:spec"`. See [TERMUX.md](TERMUX.md).

## What to read next

| Question | Document |
| --- | --- |
| What every function, error and address is | [REFERENCE.md](REFERENCE.md) and [ERRORS.md](ERRORS.md) |
| What changed, and when | [CHANGELOG.md](CHANGELOG.md) |
| What the system does with money, and where it stops | [SYSTEM-MAP.md](SYSTEM-MAP.md) |
| What to do when a send fails | [TROUBLESHOOTING.md](TROUBLESHOOTING.md) |
| The full procedure before a live send | [RUNBOOK.md](RUNBOOK.md) |
