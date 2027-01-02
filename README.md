# Aave liquidation keeper — plain-language guide / Guía en palabras simples del guardián de liquidaciones de Aave

> **Purpose (plain words):** This is an automatic helper called a keeper. It watches loans on Aave (Ethereum mainnet and Base). When a borrower's loan falls below the safe line, it repays part of the loan and takes the small liquidation bonus, but only when the profit is bigger than all costs and every safety rule allows it.
>
> **Status, verified 2026-12-31 (PT):** **PARTIAL.** Passing: `npm run check:conformance` exit 0 (55 AGENTS.md rules), `npm run check:purposes` exit 0, `npm test` 3,379 of 3,381 tests, `npm run test:relay` 23/23, `bash scripts/test-contract.sh` exit 0, `npm run check:stats`, `npm run check:criticality`, `npm run check:vocabulary`, `npm run check:docs`, `npm run check:layout`. Failing inside `npm run check:all`: `check-agent-rules` compares `docs/skills/CLOUD-RESOURCES.md` with the sibling clones in this workspace and one sibling clone held a different copy during a parallel edit (sibling drift, not a file in this tree). Re-run `npm run check:all` after the sibling repos sync their shared skill copies.
> **Needs:** sync the shared skill doc across sibling repos, then rerun `npm test`. The live keeper runs on Chenzo's phone (Base contract `0x112099031934f552A4e97c25E7F1746b02e89d91`); it cannot be verified from a fresh clone.
> **USB page:** https://vinnieboy707.github.io/chronos-docs/usb/out/INDEX.html

This page explains the project twice: first in English, then in Spanish. You do
not need to know how to code to read it.

Esta página explica el proyecto dos veces: primero en inglés y después en
español. No necesitas saber programar para leerla.

## English

### What is this?

This project is an automatic helper. People call it a **keeper**.

It watches a lending app called **Aave**. Aave lets people deposit
cryptocurrency and borrow other cryptocurrency against it. If a borrower's loan
becomes too risky, Aave allows someone to pay off part of that loan and take a
small extra piece of the borrower's collateral as a reward. That action is called
a **liquidation**.

The keeper does this job by itself. It watches the numbers, checks the safety
rules, and acts only when the rules allow it. It can run on a phone or on a
small computer.

The active path is **Ethereum mainnet** (chain 1), run on a phone with the
`keeper` command in [docs/TERMUX.md](docs/TERMUX.md). **Base** is the older test
path; **Base** (chain 8453) has the live universal contract
`0x112099031934f552A4e97c25E7F1746b02e89d91`, and its older version 4 contract
`0xb157626af1AFC4438222895540Fad665D97C807d` is history.

The repo is for the cold owner (who holds the contract and receives profit), the
phone operator (who runs the keeper), and the developer who maintains the checks.

### What it does, step by step

1. It watches borrower accounts and coin prices on the network.
2. It looks for an account that is below the safe line and where the reward is
   bigger than all costs.
3. It checks the safety rules first: size limits, profit floor, gas price limit,
   daily limits, and the list of blocked wallets.
4. If everything passes, it borrows the needed money for a few seconds with a
   **flash loan**. A flash loan is money that must be paid back in the same
   transaction.
5. It pays off part of the borrower's debt and takes some of their collateral.
6. It sells the collateral, pays back the flash loan and its fee, and sends the
   profit to the safe owner wallet. All of this happens in one transaction.
7. If no account qualifies, or if any rule fails, it does nothing and writes down
   why. It never guesses and never hides a failure.

### The two wallets

The project uses two wallets on purpose.

- **Owner (cold wallet).** This is the safe wallet. All profit goes here. The
  owner can pause the contract and change the operator. Its key does not need to
  live on the phone or computer that runs the keeper.
- **Operator (hot wallet).** This wallet pays the network fee. It is allowed to
  start liquidations and nothing else. It cannot receive profit and cannot move
  money out.

The operator key is the key that stays on the phone. If someone steals it, that
person can waste the gas money in that wallet, but cannot take money out of the
contract.

Never share a wallet key. Never type a key into a chat, a public file, or a
command line. Keys belong in a private file on your own device.

### Practice mode and real mode

- **Practice mode (dry run).** The keeper watches, checks prices, and prints
  what it would do. It sends no real transactions. Set `DRY_RUN=true` in your
  settings: `DRY_RUN` is a required boot setting, so a missing `DRY_RUN` stops
  boot with its name instead of guessing.
- **Real mode (live).** This mode can sign and send real transactions. On
  Ethereum mainnet, use `keeper live`, the only live route: it runs readiness
  and the operator balance check, then starts with `DRY_RUN=false`. Turn it on
  only after the readiness check passes and the operator wallet holds enough ETH
  for gas.

On Ethereum mainnet, the keeper refuses to start if the key on the device is not
the contract's current operator. That check is a safety guard. Do not remove it.

### Simple commands

You do not need to understand the code to run the checks. On a phone, the
terminal app is called **Termux**. Copy one line at a time, paste it into Termux,
and press Enter. Copy the whole line, including the `cd` at the start.

Show the current setup and what is missing:

```bash
cd "$HOME/aave-keeper-base" && npm run status
```

Check whether everything is ready for real money. This sends no money, and it
may send one test alert to your phone:

```bash
cd "$HOME/aave-keeper-base" && npm run ready
```

Do one practice pass. It looks at accounts and prints what it would do, and
sends nothing:

```bash
cd "$HOME/aave-keeper-base" && DRY_RUN=true npm run once
```

(`DRY_RUN=true` is required at boot; your secrets file or `.env` can set it too.)

If a keeper is running in the background and you need to stop it:

```bash
pkill -f "src/index.ts"
```

Phone setup is explained step by step in [docs/START-HERE.md](docs/START-HERE.md)
and [docs/TERMUX.md](docs/TERMUX.md). The Ethereum mainnet steps are in
[docs/MAINNET-DEPLOY.md](docs/MAINNET-DEPLOY.md).

### What the phone alerts mean

The keeper can send a message to your phone through a free notification service
called **ntfy**, or through a chat app such as Telegram. A message can say:

- **keeper started in dry run**: it is running in practice mode.
- **keeper alive**: it is still working.
- **keeper crashed: ...**: it stopped by itself. The message says why.
- **optimal range: ...**: a price move brought an account into the target range.
  The keeper alerts you and can try a trade.
- **refused (...): ...**: a safety rule stopped a trade. The message names the
  rule and the reason.

### What keeps the money safe

- Every trade must pass the rules in `policy.json`: the largest amount per
  trade, the daily total, net profit above zero after gas and swap cost, the gas
  price ceiling, and the daily gas limit.
- The contract itself enforces a minimum profit in basis points (`minProfitBps`,
  live 1, read 2026-12-25 11:54 PST at block 26,709,586; owner target 1), and it checks that the payout arrived. A normal route
  leaves the contract with no money; a remainder can sit after an under-pull or
  direct transfer, and the owner can rescue it with `rescueToken`.
- The owner and the operator are separate. The operator can start a trade but
  cannot redirect the profit.
- A failed read is reported as a failure, never as zero. A fault stops the
  keeper and sends an alert.
- Real mode is off unless someone turns it on on purpose.

### What was true on 17 December 2026 (reads 04:47–05:56 UTC = 20:47–21:56 PST on 16 December 2026)

- The active path is Ethereum mainnet (chain 1): contract
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`,
  operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, unpaused, `minProfitBps` 10.
  Fresh chain read on `https://ethereum-rpc.publicnode.com` at 05:43 UTC (21:43
  PST on 16 December 2026), block 26,648,042 (`docs/READINESS.md`).
- The readiness check reports `READINESS: FAIL 35/40` (`keeper status`, 04:47 UTC =
  20:47 PST on 16 December 2026).
  The signer key on the phone still resolves to the old operator
  `0xB2B3…13A0`, not the on-chain operator `0x7e0E…350f`.
- The operator holds `0.00688166998509984` ETH, above the `0.005` ETH finish
  target and the same `MIN_SIGNER_ETH` floor. The finish command sends no
  funding transaction and the owner needs no ETH.
- The keeper webhook pair (`KEEPER_WEBHOOK_URL`, `KEEPER_WEBHOOK_TOKEN`) is not
  set on the phone; this is a warning, not one of the 40 checks. The relay route
  `https://honeycomb-relay.chronos707.workers.dev/keeper` is live: a request with
  no token answered `401 bad or missing token` at 05:56 UTC (21:56 PST on 16 December 2026).
- The keeper process is down, live mode is blocked, and no real transaction was
  sent by these checks. Live mode is off by default.

### Words explained

| Word | What it means |
| --- | --- |
| Aave | A lending app where people deposit and borrow cryptocurrency |
| Borrower | A person or program that has borrowed money from Aave |
| Collateral | Money or coins a borrower puts up as security for a loan |
| Health factor | A score for how safe a loan is. At or below 1.00, the loan can be liquidated |
| Liquidation | Paying off part of an unsafe loan and taking some collateral as a reward |
| Flash loan | A loan that is borrowed and paid back in the same transaction |
| Contract | An automatic program that lives on the network and follows fixed rules |
| Wallet | An account that holds cryptocurrency |
| Key | The secret password that controls a wallet |
| Base | A fast, low-fee network built on Ethereum technology |
| Ethereum mainnet | The main Ethereum network |
| ETH | The coin used to pay network fees on Ethereum and Base |
| Gas | The small fee paid to the network to run a transaction |
| Transaction | A recorded action on the network, such as a trade or a transfer |
| Dry run | Practice mode. It checks everything and sends no real transactions |
| Live | Real mode. It can sign and send real transactions |
| Alert | A message sent to your phone or chat |
| ntfy | A free service used to send phone alerts |
| Owner | The safe wallet that receives profit and controls the contract |
| Operator | The hot wallet that may start liquidations but cannot take money |
| Policy | The written safety limits every trade must pass |

### Where to read more

- [Phone start page](docs/START-HERE.md)
- [Phone setup](docs/TERMUX.md)
- [Ethereum mainnet steps](docs/MAINNET-DEPLOY.md)
- [Readiness and open items](docs/READINESS.md)
- [Money safety rules](docs/POLICY.md)
- [Security and controls](docs/SECURITY.md)
- [Word list](docs/GLOSSARY.md)
- [Money-route documentation canon](docs/canon/00-index.md)
- [All documents](docs/INDEX.md)
- [Cloud Brain deploy](cloud-brain/DEPLOY.md)
- [What changed, and when](docs/CHANGELOG.md)

## Español

### ¿Qué es esto?

Este proyecto es un ayudante automático. La gente lo llama un **keeper** (guardián).

Vigila una aplicación de préstamos llamada **Aave**. Aave permite depositar
criptomonedas y pedir prestadas otras criptomonedas usando ese depósito como
garantía. Si el préstamo de una persona se vuelve demasiado riesgoso, Aave
permite que alguien pague una parte de ese préstamo y tome una pequeña parte
extra de la garantía del prestatario como recompensa. Esa acción se llama
**liquidación**.

El keeper hace este trabajo por sí solo. Vigila los números, revisa las reglas de
seguridad y actúa solo cuando las reglas lo permiten. Puede funcionar en un
teléfono o en una computadora pequeña.

La ruta activa es **Ethereum mainnet** (cadena 1), ejecutada en un teléfono con
el comando `keeper` de [docs/TERMUX.md](docs/TERMUX.md). **Base** es la ruta
antigua de prueba; su contrato versión 4 está reemplazado en esta ruta.

### Qué hace, paso a paso

1. Vigila las cuentas de los prestatarios y los precios de las monedas en la red.
2. Busca una cuenta que esté por debajo de la línea segura y donde la recompensa
   sea mayor que todos los costos.
3. Primero revisa las reglas de seguridad: límites de tamaño, piso de ganancia,
   límite de precio de gas, límites diarios y la lista de billeteras bloqueadas.
4. Si todo pasa, pide prestado el dinero necesario por unos segundos con un
   **préstamo flash**. Un préstamo flash es dinero que se debe devolver en la
   misma transacción.
5. Paga una parte de la deuda del prestatario y toma parte de su garantía.
6. Vende la garantía, devuelve el préstamo flash y su comisión, y envía la
   ganancia a la billetera segura del dueño. Todo ocurre en una sola transacción.
7. Si ninguna cuenta cumple las condiciones, o si alguna regla falla, no hace
   nada y escribe por qué. Nunca adivina y nunca oculta una falla.

### Las dos billeteras

El proyecto usa dos billeteras a propósito.

- **Dueño (billetera fría).** Es la billetera segura. Toda la ganancia llega
  aquí. El dueño puede pausar el contrato y cambiar al operador. Su clave no
  necesita estar en el teléfono ni en la computadora que ejecuta el keeper.
- **Operador (billetera caliente).** Esta billetera paga la comisión de la red.
  Solo puede iniciar liquidaciones y nada más. No puede recibir ganancias ni
  sacar dinero.

La clave del operador es la que se queda en el teléfono. Si alguien la roba,
puede gastar el dinero de gas de esa billetera, pero no puede sacar dinero del
contrato.

Nunca compartas la clave de una billetera. Nunca escribas una clave en un chat,
en un archivo público ni en una línea de comandos. Las claves van en un archivo
privado en tu propio dispositivo.

### Modo de práctica y modo real

- **Modo de práctica (dry run).** Es el modo por defecto. El keeper vigila,
  revisa precios e imprime lo que haría. No envía transacciones reales. En la
  configuración esto es `DRY_RUN=true`.
- **Modo real (live).** Este modo puede firmar y enviar transacciones reales. En
  Ethereum mainnet, usa `keeper live`, la única ruta live: ejecuta la revisión de
  preparación y la del saldo del operador, y luego arranca con `DRY_RUN=false`.
  Actívalo solo cuando la revisión de preparación pase y la billetera del
  operador tenga suficiente ETH para el gas.

En Ethereum mainnet, el keeper se niega a arrancar si la clave del dispositivo
no es el operador actual del contrato. Esa revisión es una protección. No la
quites.

### Comandos simples

No necesitas entender el código para ejecutar las revisiones. En un teléfono, la
aplicación de terminal se llama **Termux**. Copia una línea a la vez, pégala en
Termux y presiona Enter. Copia la línea completa, incluido el `cd` del principio.

Muestra la configuración actual y lo que falta:

```bash
cd "$HOME/aave-keeper-base" && npm run status
```

Revisa si todo está listo para dinero real. No envía dinero y puede enviar una
alerta de prueba a tu teléfono:

```bash
cd "$HOME/aave-keeper-base" && npm run ready
```

Haz una pasada de práctica. Mira las cuentas e imprime lo que haría, sin enviar
nada:

```bash
cd "$HOME/aave-keeper-base" && npm run once
```

Si un keeper está funcionando en segundo plano y necesitas detenerlo:

```bash
pkill -f "src/index.ts"
```

La configuración del teléfono se explica paso a paso en
[docs/START-HERE.md](docs/START-HERE.md) y [docs/TERMUX.md](docs/TERMUX.md). Los
pasos para Ethereum mainnet están en [docs/MAINNET-DEPLOY.md](docs/MAINNET-DEPLOY.md).

### Qué significan las alertas del teléfono

El keeper puede enviar un mensaje a tu teléfono por un servicio gratuito de
notificaciones llamado **ntfy**, o por una aplicación de chat como Telegram. Un
mensaje puede decir:

- **keeper started in dry run**: está funcionando en modo de práctica.
- **keeper alive**: sigue funcionando.
- **keeper crashed: ...**: se detuvo solo. El mensaje dice por qué.
- **optimal range: ...**: un movimiento de precio llevó una cuenta al rango
  objetivo. El keeper te avisa y puede intentar una operación.
- **refused (...): ...**: una regla de seguridad detuvo una operación. El mensaje
  dice la regla y el motivo.

### Qué protege el dinero

- Cada operación debe pasar las reglas de `policy.json`: el monto máximo por
  operación, el total diario, la ganancia mínima, el límite de precio de gas y el
  límite diario de gas.
- El contrato exige un piso de ganancia y verifica que el pago haya llegado. No
  guarda dinero entre operaciones.
- El dueño y el operador son distintos. El operador puede iniciar una operación,
  pero no puede redirigir la ganancia.
- Una lectura que falla se informa como falla, nunca como cero. Una falla detiene
  al keeper y envía una alerta.
- El modo real está apagado a menos que alguien lo active a propósito.

### Qué es cierto hoy (17 de diciembre de 2026, lecturas 04:47–05:56 UTC)

- La ruta activa es Ethereum mainnet (cadena 1): contrato
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, dueño `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`,
  operador `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, sin pausa, `minProfitBps` 10.
  Lectura fresca en `https://ethereum-rpc.publicnode.com` a las 05:43 UTC, bloque
  26,648,042 (`docs/READINESS.md`).
- La revisión de preparación informa `READINESS: FAIL 35/40` (`keeper status`, 04:47 UTC).
  La clave firmante del teléfono todavía es el operador antiguo `0xB2B3…13A0`,
  no el operador en cadena `0x7e0E…350f`.
- El operador tiene `0.00688166998509984` ETH, por encima del objetivo de
  finalización de `0.005` ETH y del mismo piso `MIN_SIGNER_ETH`. El comando de
  finalización no envía ninguna transacción de fondos y el dueño no necesita ETH.
- El par de webhook del keeper (`KEEPER_WEBHOOK_URL`, `KEEPER_WEBHOOK_TOKEN`) no
  está configurado en el teléfono; es un aviso, no una de las 40 revisiones. La
  ruta del relay `https://honeycomb-relay.chronos707.workers.dev/keeper` está
  activa: una petición sin token respondió `401 bad or missing token` a las 05:56 UTC.
- El proceso del keeper está apagado, el modo real está bloqueado y estas
  revisiones no enviaron ninguna transacción real. El modo real está apagado por defecto.

### Palabras explicadas

| Palabra | Qué significa |
| --- | --- |
| Aave | Una aplicación de préstamos donde la gente deposita y pide criptomonedas prestadas |
| Prestatario | Una persona o programa que pidió dinero prestado a Aave |
| Garantía | Dinero o monedas que un prestatario deja como respaldo de un préstamo |
| Factor de salud | Una puntuación de qué tan seguro es un préstamo. En 1.00 o menos, el préstamo puede liquidarse |
| Liquidación | Pagar parte de un préstamo inseguro y tomar parte de la garantía como recompensa |
| Préstamo flash | Un préstamo que se pide y se devuelve en la misma transacción |
| Contrato | Un programa automático que vive en la red y sigue reglas fijas |
| Billetera | Una cuenta que guarda criptomonedas |
| Clave | La contraseña secreta que controla una billetera |
| Base | Una red rápida y de comisiones bajas construida con tecnología de Ethereum |
| Ethereum mainnet | La red principal de Ethereum |
| ETH | La moneda que se usa para pagar comisiones de red en Ethereum y Base |
| Gas | La comisión pequeña que se paga a la red para ejecutar una transacción |
| Transacción | Una acción registrada en la red, como una operación o una transferencia |
| Dry run | Modo de práctica. Revisa todo y no envía transacciones reales |
| Live | Modo real. Puede firmar y enviar transacciones reales |
| Alerta | Un mensaje enviado a tu teléfono o chat |
| ntfy | Un servicio gratuito que se usa para enviar alertas al teléfono |
| Dueño | La billetera segura que recibe la ganancia y controla el contrato |
| Operador | La billetera caliente que puede iniciar liquidaciones pero no puede sacar dinero |
| Política | Los límites de seguridad escritos que toda operación debe cumplir |

### Dónde leer más

- [Página de inicio para el teléfono](docs/START-HERE.md)
- [Configuración del teléfono](docs/TERMUX.md)
- [Pasos para Ethereum mainnet](docs/MAINNET-DEPLOY.md)
- [Preparación y asuntos pendientes](docs/READINESS.md)
- [Reglas de seguridad del dinero](docs/POLICY.md)
- [Seguridad y controles](docs/SECURITY.md)
- [Lista de palabras](docs/GLOSSARY.md)
- [Canon de documentación de la ruta de dinero](docs/canon/00-index.md)
- [Todos los documentos](docs/INDEX.md)
- [Despliegue del Cloud Brain](cloud-brain/DEPLOY.md)
- [Qué cambió y cuándo](docs/CHANGELOG.md)

## Technical appendix

This part is for developers and auditors. It is generated and kept here so the
repository checks can find every module and document.

### Module map (generated)

Generated from `criticality.json` by `npm run layout:sync`. Do not edit this
table by hand.

<!-- repo-map:start -->
| Tier | Name | Members |
| --- | --- | --- |
| 0 | Custody | `contracts/FlashLiquidator.sol`, `contracts/UniversalExecutor.sol`, `src/abi.ts`, `src/arb-priority.ts`, `src/chain.ts`, `src/execute.ts`, `src/executor.ts`, `src/min-profit-bps.ts`, `src/owner-rescue.ts`, `src/payout-report.ts`, `src/payout.ts`, `src/prepared.ts`, `src/profit-floor.ts`, `src/rate-budget.ts`, `src/signer.ts`, `src/write-path.ts` |
| 1 | Money rules | `controls.json`, `data/sanctions.txt`, `policy.json`, `spec/keeper.spec.json`, `src/allow-paths.ts`, `src/api-routes.ts`, `src/arb-heartbeat.ts`, `src/arb-size.ts`, `src/arbitrage.ts`, `src/attempts.ts`, `src/bidder.ts`, `src/bundle-preflight.ts`, `src/bundle.ts`, `src/caps.ts`, `src/chain-paths.ts`, `src/chains.ts`, `src/clock.ts`, `src/config.ts`, `src/continuous-runner.ts`, `src/death-loop.ts`, `src/debt-loop.ts`, `src/direction.ts`, `src/dislocation.ts`, `src/end-to-end.ts`, `src/event-feed.ts`, `src/executor-double-tap.ts`, `src/finish-plan.mjs`, `src/fire-guardrails.ts`, `src/flash-fee.ts`, `src/flash-universe.ts`, `src/flash.ts`, `src/funding.ts`, `src/gas-bid.ts`, `src/health-exact.ts`, `src/hot-list.ts`, `src/l1-fee.ts`, `src/landing.ts`, `src/ledger.ts`, `src/lender-rules.ts`, `src/liquidation-math.ts`, `src/loan-source.ts`, `src/logger.ts`, `src/mainnet-allowlist.ts`, `src/market.ts`, `src/opportunity-queue.ts`, `src/opportunity-radar.ts`, `src/oracle-batch.ts`, `src/phone-command.ts`, `src/phone-finish.ts`, `src/policy.ts`, `src/pool-board.ts`, `src/pool-book.ts`, `src/pool-liquidity.ts`, `src/prepared-routes.ts`, `src/price-ping.ts`, `src/price-usd.ts`, `src/profit-track.ts`, `src/push-lane.ts`, `src/reconcile.ts`, `src/replay-loop.ts`, `src/replay.ts`, `src/revert-taxonomy.ts`, `src/route-encode.ts`, `src/route-plan.ts`, `src/runner-health.ts`, `src/sanctions.ts`, `src/scout-targets.mjs`, `src/secrets.ts`, `src/send-fees.ts`, `src/sizing.ts`, `src/swap-pause.ts`, `src/sweep.ts`, `src/terminal-style.ts`, `src/tip-shelf.ts`, `src/triggers.ts`, `src/tuning.ts`, `src/v3-math.ts` |
| 2 | Runtime control | `data/env-canon.json`, `docs/AUDIT-FIVE-PROPERTIES.md`, `docs/PROVIDER-AUDIT.md`, `scripts/arb-spray.ts`, `scripts/dashboard.sh`, `scripts/scout-radar.ts`, `scripts/system-one.ts`, `src/aave-health-sweep.ts`, `src/aave-history-scan.ts`, `src/access.ts`, `src/account-predictions.ts`, `src/accountability.ts`, `src/accuracy.ts`, `src/active-listening.ts`, `src/agent-fleet.ts`, `src/alerts.ts`, `src/arb-backlog-gaps.ts`, `src/arb-spray-measure.ts`, `src/arb-spray-ping.ts`, `src/arb-spray-ready.ts`, `src/arb-spray.ts`, `src/arbitrage-playbooks.ts`, `src/balance-report.ts`, `src/block-heartbeat.ts`, `src/borrowers.ts`, `src/brain-heartbeat.ts`, `src/close-approach.ts`, `src/competition.ts`, `src/cross-chain-bridges.ts`, `src/cross-chain-radar.ts`, `src/crossing-eta.ts`, `src/crossing-watch.ts`, `src/daily-ops.ts`, `src/decisions.ts`, `src/dive-board.mjs`, `src/dive-noise.ts`, `src/env-canon.ts`, `src/eyes.ts`, `src/fatal.ts`, `src/fee-ledger.ts`, `src/gap-watch.ts`, `src/heartbeat.ts`, `src/holdings.ts`, `src/hub-instructions.ts`, `src/hub-loop.ts`, `src/index.ts`, `src/integrations.ts`, `src/keeper-help.ts`, `src/keeper-repair.ts`, `src/keeper.ts`, `src/latency.ts`, `src/limit.ts`, `src/liquidation-score.ts`, `src/lock.ts`, `src/loop.ts`, `src/mainnet-gas.ts`, `src/mainnet-oracle.mjs`, `src/model-fallback.ts`, `src/money-alerts.ts`, `src/money-capabilities.ts`, `src/money-journey.ts`, `src/money-policies.ts`, `src/money-router.ts`, `src/multichain.ts`, `src/notices.ts`, `src/oneinch.ts`, `src/oracle-feed.ts`, `src/outcome-logs.ts`, `src/outcomes.ts`, `src/past-auto-heal.ts`, `src/path-cache-file.ts`, `src/price-hook.ts`, `src/price-shock.ts`, `src/records.ts`, `src/reliquidation-focus.ts`, `src/roll.ts`, `src/rounds.ts`, `src/rpc-pool.ts`, `src/scout-radar.ts`, `src/self-maintain.ts`, `src/self-repair.ts`, `src/send-proof.ts`, `src/solana.ts`, `src/supabase.ts`, `src/system-one.ts`, `src/telemetry.ts`, `src/venue-matrix.ts`, `src/vocabulary-canon.ts`, `src/watch-check.ts`, `src/watch-near-alerts.ts`, `src/watch-output.mjs`, `src/webhook.ts`, `src/ws-watch.ts`, `strictness.json`, `tests/rate-budget.test.ts`, `tests/self-maintain.test.ts`, `tests/startup-operator.test.ts`, `src/rate-monitor.ts`, `tests/rate-monitor.test.ts`, `src/liquidation-oracle.ts`, `src/backfill-cursor.ts`, `src/backfill-rpc.ts`, `src/liquidation-indicators.ts` |
| 3 | Operator tooling and guards | 624 entries — see [docs/CRITICALITY.md](docs/CRITICALITY.md) |
| 4 | Reference | 110 entries — see [docs/CRITICALITY.md](docs/CRITICALITY.md) |
<!-- repo-map:end -->

### All documents

[ACTIVATION.md](docs/ACTIVATION.md) · [ALLOW-PATHS-MAINNET.md](docs/ALLOW-PATHS-MAINNET.md) · [AUDIT-2026-12-06.md](docs/AUDIT-2026-12-06.md) · [AUDIT-CANONICAL-537f581.md](docs/AUDIT-CANONICAL-537f581.md) · [AUDIT-CLAIMS.md](docs/AUDIT-CLAIMS.md) · [AUDIT-FIVE-PROPERTIES.md](docs/AUDIT-FIVE-PROPERTIES.md) · [BUNDLE-SEND.md](docs/BUNDLE-SEND.md) · [CHANGELOG.md](docs/CHANGELOG.md) · [CI.md](docs/CI.md) · [COMPETITION-MAINNET.md](docs/COMPETITION-MAINNET.md) · [COMPETITION.md](docs/COMPETITION.md) · [COMPLIANCE.md](docs/COMPLIANCE.md) · [CONFORMANCE.md](docs/CONFORMANCE.md) · [CONTROLS.md](docs/CONTROLS.md) · [CRITICALITY.md](docs/CRITICALITY.md) · [EDGE-MEASUREMENT.md](docs/EDGE-MEASUREMENT.md) · [ERRORS.md](docs/ERRORS.md) · [FRONT-RUNNING.md](docs/FRONT-RUNNING.md) · [GETTING-STARTED.md](docs/GETTING-STARTED.md) · [GLOSSARY.md](docs/GLOSSARY.md) · [INCIDENTS.md](docs/INCIDENTS.md) · [INDEX.md](docs/INDEX.md) · [KEYS.md](docs/KEYS.md) · [LIQUIDATION-ORACLE.md](docs/LIQUIDATION-ORACLE.md) · [LIQUIDATION-SCOUT.md](docs/LIQUIDATION-SCOUT.md) · [LIQUIDATION.md](docs/LIQUIDATION.md) · [LOOP.md](docs/LOOP.md) · [MAINNET-DEPLOY.md](docs/MAINNET-DEPLOY.md) · [MAINNET-GO-NO-GO.md](docs/MAINNET-GO-NO-GO.md) · [MAKE-A-TRADE.md](docs/MAKE-A-TRADE.md) · [MAP.md](docs/MAP.md) · [MONEY-HANDLING-STANDARD.md](docs/MONEY-HANDLING-STANDARD.md) · [NAMES.md](docs/NAMES.md) · [OPERATOR-ROTATION.md](docs/OPERATOR-ROTATION.md) · [PHONE-COMPLETE-STEPS.md](docs/PHONE-COMPLETE-STEPS.md) · [POLICY.md](docs/POLICY.md) · [POOL-SEARCH.md](docs/POOL-SEARCH.md) · [PRICE-HOOK.md](docs/PRICE-HOOK.md) · [PROFIT-AUDIT-REAL.md](docs/PROFIT-AUDIT-REAL.md) · [PROFIT-OPTIONS.md](docs/PROFIT-OPTIONS.md) · [PROVIDER-AUDIT.md](docs/PROVIDER-AUDIT.md) · [READINESS.md](docs/READINESS.md) · [REBUILD.md](docs/REBUILD.md) · [REFERENCE.md](docs/REFERENCE.md) · [REPORTING.md](docs/REPORTING.md) · [RUNBOOK-OPS.md](docs/RUNBOOK-OPS.md) · [RUNBOOK.md](docs/RUNBOOK.md) · [SCHEMAS.md](docs/SCHEMAS.md) · [SECURITY.md](docs/SECURITY.md) · [SELF-REPAIR.md](docs/SELF-REPAIR.md) · [SERVER.md](docs/SERVER.md) · [STANDARDS.md](docs/STANDARDS.md) · [START-HERE.md](docs/START-HERE.md) · [STRICT.md](docs/STRICT.md) · [SYSTEM-MAP.md](docs/SYSTEM-MAP.md) · [TERMUX.md](docs/TERMUX.md) · [TIMELINE.md](docs/TIMELINE.md) · [TIMING.md](docs/TIMING.md) · [TRIGGERS-KEEPER.md](docs/TRIGGERS-KEEPER.md) · [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) · [VOCABULARY.md](docs/VOCABULARY.md) · [WEBHOOKS.md](docs/WEBHOOKS.md) · [flash-lender-conformance.md](docs/flash-lender-conformance.md)

### Operator quick start (technical)

- **Required environment:** Node.js 22 or newer; Foundry for the contract suite;
  secrets in `~/.config/aave-keeper/secrets.env` or `.env` (see `.env.example`
  and [docs/KEYS.md](docs/KEYS.md)). The phone path bakes `CHAIN_ID=1`, the
  contract, pool, oracle and router in `src/phone-command.ts`.
- **Install and run, dry:** `npm ci`, set `DRY_RUN=true` (required at boot), then
  `npm run ready`, then `npm run once`.
  On the phone use `keeper start` (dry run) or `keeper live` (readiness PASS 40/40
  and the 0.005 ETH operator floor); see [docs/TERMUX.md](docs/TERMUX.md).
- **Test:** `npm test`, `npm run test:contract`, `npm run verify`.
- **Deploy:** `npm run deploy:contract` (dry run, signs nothing) then
  `npm run deploy:contract -- --confirm`; steps in
  [docs/MAINNET-DEPLOY.md](docs/MAINNET-DEPLOY.md).
- **Rollback and pause:** owner pause/revoke steps are in
  [docs/RUNBOOK.md](docs/RUNBOOK.md) and [docs/POLICY.md](docs/POLICY.md).
- **Help:** [docs/START-HERE.md](docs/START-HERE.md),
  [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) and [docs/INDEX.md](docs/INDEX.md).

### Developer checks

```bash
npm run verify
npm run check:spec
npm run audit:verify
```

`npm run verify` runs the full gate. `npm run check:spec` compares this README
and the docs with the compiled contract and the spec. `npm run audit:verify`
checks the log chain. Every command must exit 0 before a change lands.
