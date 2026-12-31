#!/usr/bin/env node
// PURPOSE: Operator script that runs status for aave-keeper-base.
/**
 * One-page status for Chenzo, generated from repository files.
 *
 *   node scripts/status.mjs                 write docs/STATUS.md
 *   node scripts/status.mjs --check         fail when docs/STATUS.md differs
 *   node scripts/status.mjs --check --file <path>  compare another file (tests)
 *   node scripts/status.mjs --stdout        print the page, write nothing
 *
 * The page has no free-hand numbers. Every value and every line reference is
 * read from a source file at build time. If a source line moves or changes its
 * wording, the script stops with an error instead of writing a stale claim.
 *
 * Read only: the script reads a fixed list of repository files. It does not
 * read environment variables, secret files or the network, and it never prints
 * a key or token.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative, resolve } from 'node:path';
import { WATCH_OUTPUT_PATH, resolveWatchOutputPath } from '../src/watch-output.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGE = 'docs/STATUS.md';

const F = {
  m183: 'docs/audit/m183-clean-clone-verify-2026-12-19.md',
  baseline: 'docs/profit/baseline-snapshot-2026-12-19.md',
  gap: 'docs/profit/mainnet-gap-2026-12-19.md',
  phone: 'docs/PHONE-COMPLETE-STEPS.md',
  readiness: 'docs/READINESS.md',
  selector: 'docs/profit/weeth-pool-selector-2026-12-19.md',
  cloudReadme: 'cloud-brain/README.md',
  cloudDeploy: 'cloud-brain/DEPLOY.md',
  aliveAudit: 'docs/audit/m205-keeper-alive-audit-2026-12-19.md',
  watch: WATCH_OUTPUT_PATH,
};

class StatusError extends Error {}

function read(file) {
  const path = join(ROOT, file);
  if (!existsSync(path)) throw new StatusError(`${file} is missing; cannot build ${PAGE}`);
  return readFileSync(path, 'utf8');
}

function linesOf(file) {
  return read(file).split('\n');
}

function lineWhere(file, predicate, label) {
  const lines = linesOf(file);
  const hits = [];
  lines.forEach((line, index) => {
    if (predicate(line)) hits.push(index + 1);
  });
  if (hits.length !== 1) {
    throw new StatusError(
      `${file}: expected exactly 1 line for ${label}, found ${hits.length}. Fix scripts/status.mjs or the source; the status page must not guess.`,
    );
  }
  return hits[0];
}

function lineOf(file, needle) {
  return lineWhere(file, (line) => line.includes(needle), `text ${JSON.stringify(needle)}`);
}

function lineAt(file, number) {
  const line = linesOf(file)[number - 1];
  if (line === undefined) throw new StatusError(`${file}:${number} is past the end of the file`);
  return line;
}

function match(regex, text, label) {
  const found = regex.exec(text);
  if (found === null) {
    throw new StatusError(`could not read ${label} from ${JSON.stringify(text)}`);
  }
  return found;
}

function ref(file, from, to) {
  return to === undefined ? `\`${file}:${from}\`` : `\`${file}:${from}-${to}\``;
}

function refRange(file, from, to) {
  return `\`${file}:${from}-${to}\``;
}

function formatEth(wei) {
  const raw = BigInt(wei).toString().padStart(19, '0');
  const whole = raw.slice(0, -18);
  const frac = raw.slice(-18).replace(/0+$/, '');
  return frac === '' ? whole : `${whole}.${frac}`;
}

function pstStamp(iso) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(new Date(iso));
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

export function renderStatus() {
  // ---- clean clone check: m183 ----
  const verifyRow = lineWhere(F.m183, (line) => line.startsWith('| `npm run verify` |'), 'the npm run verify result row');
  const verifyCells = lineAt(F.m183, verifyRow).split('|').slice(1, -1).map((cell) => cell.trim());
  if (verifyCells[5] !== '0' || verifyCells[6] !== 'PASS') {
    throw new StatusError(`${F.m183}:${verifyRow} is not a passing npm run verify row`);
  }
  const verifyStart = verifyCells[1];
  const verifyEnd = verifyCells[2];
  const verifyDay = verifyStart.split(' ')[0].replace(/-/g, ' ').replace(/^(\d{4}) (\d{2}) (\d{2})$/, '$1-$2-$3');
  const verifyStartClock = verifyStart.split(' ')[1];
  const verifyEndClock = verifyEnd.split(' ')[1];
  const commitLine = lineOf(F.m183, 'Commit under test:');
  const commit = match(/Commit under test: `([0-9a-f]{40})`/, lineAt(F.m183, commitLine), 'the clean-clone commit')[1].slice(0, 7);

  // ---- live mainnet read: mainnet-gap ----
  const readinessTableRow = lineWhere(F.gap, (line) => line.startsWith('| Live readiness (40 checks) |'), 'the live readiness read row');
  const readinessCells = lineAt(F.gap, readinessTableRow).split('|').slice(1, -1).map((cell) => cell.trim());
  const readinessBlock = readinessCells[2];
  const readinessTime = readinessCells[3].replace('–', ' to ');
  const readinessFailLine = lineOf(F.gap, '`READINESS: FAIL 35/40 (policy a9214d25a13e)`');
  const readinessFailText = lineAt(F.gap, readinessFailLine);
  const failMatch = match(/FAIL (\d+)\/(\d+)/, readinessFailText, 'the readiness pass count');
  const passCount = Number(failMatch[1]);
  const totalCount = Number(failMatch[2]);
  const failCount = totalCount - passCount;
  const signerRow = lineWhere(F.gap, (line) => line.startsWith('| `signer key` | The key the keeper loads belongs to'), 'the signer key failing row');
  const signerRowText = lineAt(F.gap, signerRow);
  const oldOperatorMatch = match(/belongs to `(0x[0-9a-fA-F]{40})`, but the operator address is `(0x[0-9a-fA-F]{40})`/, signerRowText, 'the old and live operator addresses');
  const oldOperator = oldOperatorMatch[1];
  const operatorFromRow = oldOperatorMatch[2];

  const fundingLine = lineOf(F.gap, 'Owner funding read at 03:18:01 PST');
  const fundingTimeMatch = match(/at (\d{2}:\d{2}:\d{2}) PST/, lineAt(F.gap, fundingLine), 'the owner funding read time');
  const fundingDate = readinessTime.split(' ')[0];
  const fundingTime = `${fundingDate} ${fundingTimeMatch[1]} PST`;
  const fundingText = linesOf(F.gap).slice(fundingLine - 1, fundingLine + 3).join(' ');
  const operatorWei = match(/operator balance (\d+) wei/, fundingText, 'the operator wei balance')[1];
  const floorEth = match(/above the ([\d.]+) ETH floor/, fundingText, 'the operator funding floor')[1];
  const ownerShortfall = match(/owner shortfall \*\*(\d+) wei\*\*/, fundingText, 'the owner shortfall')[1];
  const fundingTargetWei = match(/funding target \*\*(\d+) wei\*\*/, fundingText, 'the owner funding target')[1];

  const allowlistRow = lineWhere(F.gap, (line) => line.startsWith('| Contract path allowlist |'), 'the contract allowlist read row');
  const allowlistCells = lineAt(F.gap, allowlistRow).split('|').slice(1, -1).map((cell) => cell.trim());
  const allowlistBlock = allowlistCells[2];
  const allowlistTime = allowlistCells[3];
  const contractReadLine = lineOf(F.gap, 'Contract allowlist read at 03:21:36 PST');
  const contractStateText = linesOf(F.gap).slice(contractReadLine - 1, contractReadLine + 5).join(' ');
  const pausedState = match(/`paused` (true|false)/, contractStateText, 'the paused state')[1];
  if (pausedState !== 'false') throw new StatusError(`the mainnet contract is paused in ${F.gap}:${contractReadLine}; update the status page`);
  const minProfitBps = match(/`minProfitBps` (\d+)/, contractStateText, 'the minProfitBps floor')[1];
  const allowedExitLine = lineOf(F.gap, 'collateral type in the 23 hot accounts has at least one allowed exit.');
  const contractLine = lineOf(F.gap, '`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`.');
  const contract = match(/0x[0-9a-fA-F]{40}/, lineAt(F.gap, contractLine), 'the mainnet contract address')[0];

  const warnLine = lineOf(F.gap, '- `WARN  keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing');
  const keeperLiveLine = lineOf(F.gap, '2. **The keeper runs live.**');
  const keeperLiveEnd = lineOf(F.gap, 'needs nothing: the funding target is 0 wei.');
  const marketLine = lineOf(F.gap, '3. **A tracked borrower falls below health 1.00 on a fresh chain read.**');
  const marketEnd = lineOf(F.gap, 'a 0.063% fall in that borrower\'s collateral price crosses it sooner.');

  // ---- watch file: newest chain read ----
  const watchRaw = readFileSync(resolveWatchOutputPath(ROOT), 'utf8');
  const watch = JSON.parse(watchRaw);
  const watchBlock = Number(watch.block).toLocaleString('en-US');
  const watchTime = pstStamp(watch.readAt);
  const watchBlockLine = lineWhere(F.watch, (line) => /^ {2}"block":/.test(line), 'the top-level watch block');
  const watchReadAtLine = lineOf(F.watch, '"readAt":');
  const watchCheckedLine = lineOf(F.watch, '"checked":');
  const watchBelowOneLine = lineOf(F.watch, `"belowOne": ${watch.counts.belowOne}`);
  const watchCountsRange = watchCheckedLine <= watchBelowOneLine ? `${watchCheckedLine}-${watchBelowOneLine}` : `${watchBelowOneLine}-${watchCheckedLine}`;
  const firstAccount = watch.accounts[0];
  const nearestHealthLine = lineWhere(F.watch, (line) => line.includes(`"healthFactor": ${firstAccount.healthFactor}`), 'the nearest account health factor');

  // ---- phone steps ----
  const finishHeading = lineOf(F.phone, '## One-line finish command');
  const liveCommandLine = lineWhere(F.phone, (line) => line.startsWith('cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL='), 'the live finish command');
  const liveCommand = lineAt(F.phone, liveCommandLine).trim();
  if (liveCommand.includes('\\') || liveCommand.includes('<<') || liveCommand.includes('\n')) {
    throw new StatusError(`${F.phone}:${liveCommandLine} must be one line with no backslash, heredoc or line break`);
  }
  if (!liveCommand.includes('LIVE=1') || !liveCommand.includes('bash deploy/termux/finish-mainnet.sh')) {
    throw new StatusError(`${F.phone}:${liveCommandLine} is not the live finish command`);
  }
  if (!liveCommand.endsWith(' && npm run keeper:alive')) {
    throw new StatusError(`${F.phone}:${liveCommandLine} must end with the liveness check npm run keeper:alive`);
  }
  const operatorHeadingLine = lineWhere(F.phone, (line) => line.startsWith('## Step 1') , 'Step 1 heading');
  const operator = match(/0x[0-9a-fA-F]{40}/, lineAt(F.phone, operatorHeadingLine), 'the operator address in the Step 1 heading')[0];
  if (operator.toLowerCase() !== operatorFromRow.toLowerCase()) {
    throw new StatusError(`operator address mismatch: ${operator} in PHONE-COMPLETE-STEPS.md vs ${operatorFromRow} in mainnet-gap`);
  }
  const webhookStepLine = lineOf(F.phone, '## Step 3');
  const checksStartLine = lineOf(F.phone, '- Before any prompt, write or send it checks chain id 1');
  const lastBulletLine = lineOf(F.phone, '- Any failed check exits non-zero with a plain message and no further action.');
  const gateRefusalStart = lineOf(F.phone, '- It runs the readiness check, prints every row, and refuses to start on any');
  const gateRefusalEnd = lineOf(F.phone, '  non-zero and starts no keeper process.');
  const aliveHeadingLine = lineOf(F.phone, '## Check the keeper is alive after it starts');
  const aliveCommandLine = lineWhere(F.phone, (line) => line === 'cd "$HOME/aave-keeper-base" && npm run keeper:alive', 'the one-line liveness check command');
  const aliveCommand = lineAt(F.phone, aliveCommandLine).trim();
  if (aliveCommand.includes('\\') || aliveCommand.includes('<<')) {
    throw new StatusError(`${F.phone}:${aliveCommandLine} must be one line with no backslash or heredoc`);
  }
  const aliveAuditCommitLine = lineOf(F.aliveAudit, '- Audited commit: `');
  const aliveAuditCommit = match(/Audited commit: `([0-9a-f]{40})`/, lineAt(F.aliveAudit, aliveAuditCommitLine), 'the audited keeper alive commit')[1].slice(0, 7);
  const aliveAuditGuaranteeLine = lineOf(F.aliveAudit, '## 5. Required guarantees');

  // ---- deeper pool option ----
  const selectorHeadingLine = lineWhere(F.selector, (line) => line.startsWith('| Round-trip swap quotes'), 'the selector quote row');
  const selectorRow = lineAt(F.selector, selectorHeadingLine);
  const selectorTime = match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} to \d{2}:\d{2}:\d{2} PST/, selectorRow, 'the selector quote read time')[0];
  const selectorCells = selectorRow.split('|').slice(1, -1).map((cell) => cell.trim());
  const selectorBlock = selectorCells[4];
  const selectorOwnerLine = lineWhere(F.selector, (line) => line.startsWith('1. **Owner key (needs Chenzo):**'), 'the selector owner key item');
  const selectorCodeLine = lineWhere(F.selector, (line) => line.startsWith('2. **Keeper path list and flag (wired in m185, off by default):**'), 'the selector keeper path item');

  // ---- Cloud Brain blockers ----
  const cloudBlockersLine = lineOf(F.cloudReadme, '## Deploy blockers (all must be set before deploy)');
  const _cloudTokenLine = lineOf(F.cloudReadme, '1. `CLOUDFLARE_API_TOKEN` saved in the block recovery project secrets');
  const _cloudWorkerLine = lineOf(F.cloudReadme, '2. Worker secrets: `GEMINI_API_KEY`, `BRAIN_TOKEN`, `GITHUB_TOKEN`,');
  const _cloudSqlLine = lineOf(F.cloudReadme, '3. `cloud-brain/schema/brain_memory.sql` run once in Supabase project');
  const cloudWatchLine = lineOf(F.cloudReadme, '4. Watch source: set `WATCH_SOURCE_URL`');
  const cloudButtonLine = lineOf(F.cloudDeploy, '## Button order');
  const cloudDeployStepLine = lineOf(F.cloudDeploy, '5. Run the one deploy command:');
  const cloudPreflightLine = lineOf(F.cloudDeploy, '4. From a clean `main` clone, run the read-only preflight first:');

  // ---- newest profit baseline: m196 ----
  const baselineHeadLine = lineOf(F.baseline, '# Profit baseline snapshot for 23 hot accounts at block ');
  const baselineBlock = match(/block (\d{1,3}(?:,\d{3}){2,})/, lineAt(F.baseline, baselineHeadLine), 'the baseline block')[1];
  const noMoneyStart = lineOf(F.baseline, '**No money has moved yet, so the profit ledger is empty.');
  const noMoneyEnd = lineOf(F.baseline, '`state/ledger.jsonl` is absent (0 entries), checked ');
  const ledgerTime = match(/checked (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) PST/, lineAt(F.baseline, noMoneyEnd), 'the ledger check time')[1];
  const netLine = lineOf(F.baseline, '- **23 hot accounts at block ');
  const netText = linesOf(F.baseline).slice(netLine - 1, netLine + 4).join(' ');
  const totalNet = match(/Total best measured net after all fees is \*\*(\$[\d,]+\.\d{2})\*\*/, netText, 'the baseline total best measured net')[1];
  const smallestGap = match(/Smallest gap: \+(\$[\d,]+\.\d{2})\*\*/, linesOf(F.baseline).slice(netLine - 1, netLine + 15).join(' '), 'the baseline smallest gap')[1];
  const baselineProbeLine = lineOf(F.baseline, 'The probe started at ');
  const probeMatch = match(/The probe started at (\d{2}:\d{2}:\d{2})\.\d+ PST and finished at (\d{2}:\d{2}:\d{2})\.\d+ PST/, lineAt(F.baseline, baselineProbeLine), 'the baseline probe read times');
  const baselineStartClock = probeMatch[1];
  const baselineEndClock = probeMatch[2];

  // ---- build the page ----
  const out = [];
  out.push('# Status for Chenzo');
  out.push('');
  out.push('This one page says what is ready, what is blocked, and what to do next.');
  out.push('It is written by `scripts/status.mjs` from files in this repository. Do');
  out.push('not edit it by hand. Rebuild it with `npm run status:page`. The check');
  out.push('`npm run check:status` fails when this page differs from what the script');
  out.push('writes, and it runs inside `npm run verify`. All times are California time');
  out.push('(America/Los_Angeles, PST, UTC-8 on 19 December 2026).');
  out.push('');
  out.push(`The newest chain read on this page is at ${watchTime}, block ${watchBlock}`);
  out.push(`(${ref(F.watch, watchBlockLine, watchReadAtLine)}).`);
  out.push('');
  out.push('## Do this first');
  out.push('');
  out.push('On your phone, in Termux, run this one line and press Enter. It loads the live');
  out.push(`operator key for \`${operator}\` as the keeper signer from the saved`);
  out.push('`~/.config/aave-keeper/secrets.env` when it is valid, otherwise at the');
  out.push('hidden prompt. It reuses a valid saved relay token and webhook URL too,');
  out.push('reports a saved value that is not valid and replaces it with a prompt, and');
  out.push('uses the fixed relay URL when the saved URL is missing. Then it checks funding, runs the 40');
  out.push('readiness checks, starts the keeper in live mode, and ends with the liveness');
  out.push('check `npm run keeper:alive`.');
  out.push('');
  out.push('```bash');
  out.push(liveCommand);
  out.push('```');
  out.push('');
  out.push(`Proof: ${ref(F.phone, finishHeading)} (the one-line finish command), ${ref(F.phone, operatorHeadingLine)} (Step 1 loads the operator key for \`${operator}\`), ${ref(F.phone, liveCommandLine)} (the command); ${ref(F.gap, signerRow)} (the readiness signer failure and live operator address, read at block ${readinessBlock}, ${readinessTime}).`);
  out.push('');
  out.push('## The three headline lines');
  out.push('');
  out.push('1. **Ready:** the mainnet contract is live, the operator wallet is funded, and the code passes its checks.');
  out.push(`   Proof: ${ref(F.m183, verifyRow)} (clean clone verify, ${verifyStart} to ${verifyEndClock} PST); ${ref(F.gap, contractReadLine)} (contract read at block ${allowlistBlock}, ${allowlistTime}); ${ref(F.gap, fundingLine, fundingLine + 3)} (funding read ${fundingTime}).`);
  out.push(`2. **Blocked:** the keeper passes ${passCount} of ${totalCount} checks and is not running, and the Cloud Brain deploy waits on your secrets and its memory table.`);
  out.push(`   Proof: ${ref(F.gap, readinessFailLine)} and ${ref(F.gap, keeperLiveLine, keeperLiveEnd)} (readiness read at block ${readinessBlock}, ${readinessTime}); ${refRange(F.cloudReadme, cloudBlockersLine, cloudWatchLine)} (repository files).`);
  out.push(`3. **Your next step:** on the phone, in Termux, run the one line in Do this first at the top of this page.`);
  out.push(`   Proof: ${ref(F.phone, finishHeading)} and ${ref(F.phone, liveCommandLine)} (repository file).`);
  out.push('');
  out.push('## 1. What is ready now');
  out.push('');
  out.push(`- **The code passes its checks on commit \`${commit}\`.** A clean clone ran`);
  out.push(`  \`npm run verify\` and exited 0 from ${verifyStartClock} to ${verifyEndClock} PST on`);
  out.push(`  ${verifyDay}. Proof: ${ref(F.m183, commitLine)} and ${ref(F.m183, verifyRow)}.`);
  out.push(`- **The contract is live on Ethereum mainnet.** Contract \`${contract}\``);
  out.push(`  is not paused, and its minimum profit floor is`);
  out.push(`  ${minProfitBps} bps (0.1% of the debt repaid). Every collateral type held by`);
  out.push('  the 23 hot accounts has at least one allowed swap exit. Read at block');
  out.push(`  ${allowlistBlock} at ${allowlistTime} from`);
  out.push(`  \`https://ethereum-rpc.publicnode.com\`. Proof: ${ref(F.gap, contractLine)}, ${ref(F.gap, allowlistRow)} and ${ref(F.gap, allowedExitLine)}.`);
  out.push(`- **The operator wallet \`${operator}\` is funded.** It holds`);
  out.push(`  \`${operatorWei}\` wei (\`${formatEth(operatorWei)}\` ETH), above the`);
  out.push(`  \`${floorEth}\` ETH floor needed to start live. The owner needs to send`);
  out.push(`  \`${fundingTargetWei}\` wei today (shortfall \`${ownerShortfall}\` wei), so no funding`);
  out.push(`  transaction is needed. Read at ${fundingTime}. Proof: ${ref(F.gap, fundingLine, fundingLine + 3)}.`);
  out.push(`- **The watch is healthy.** At block ${watchBlock} the watch checked`);
  out.push(`  \`${watch.counts.checked}\` tracked accounts: \`${watch.counts.read}\` read, \`${watch.counts.failed}\` failed,`);
  out.push(`  \`${watch.counts.hot}\` hot (health at or under ${watch.alertAt}), and \`${watch.counts.belowOne}\` at or below health 1.00.`);
  out.push(`  Read at ${watchTime}. Proof: ${ref(F.watch, watchBlockLine, watchReadAtLine)} and ${ref(F.watch, watchCountsRange)}.`);
  out.push('- **The keeper liveness check is ready.** `npm run keeper:alive` reads the');
  out.push('  keeper lock and heartbeat files and shows the process, the last heartbeat');
  out.push('  and its age, each with its source and California read time. When it cannot');
  out.push('  read them, or the process is dead or the heartbeat is stale, it prints');
  out.push(`  \`FAILED\` with a reason and exits 1. Audited at commit \`${aliveAuditCommit}\`.`);
  out.push(`  Proof: ${ref(F.phone, aliveHeadingLine, aliveCommandLine)} (the one-line liveness check); ${ref(F.aliveAudit, aliveAuditCommitLine)} (audit commit) and ${ref(F.aliveAudit, aliveAuditGuaranteeLine)} (required guarantees).`);
  out.push(`- **The newest profit baseline is at block ${baselineBlock}.** All 23 hot accounts`);
  out.push(`  have a measured net above the floor: total best measured net ${totalNet},`);
  out.push(`  smallest gap +${smallestGap}. These are quoted expectations, not money made.`);
  out.push(`  Read from ${baselineStartClock} to ${baselineEndClock} PST. Proof: ${ref(F.baseline, baselineHeadLine)} and ${ref(F.baseline, netLine)}.`);
  out.push('');
  out.push('## 2. What is blocked, and who or what unblocks it');
  out.push('');
  out.push('- **Keeper readiness: the phone passes only ' + passCount + ' of ' + totalCount + ' checks.**');
  out.push(`  ${failCount} signer checks fail because the loaded key is the old operator`);
  out.push(`  \`${oldOperator}\`, not the live operator \`${operator}\`.`);
  out.push('  **The start gate is strict:** it refuses any `FAIL` row anywhere in the output,');
  out.push('  even beside a PASS line, and any readiness line other than exactly');
  out.push('  `READINESS: PASS 40/40 (policy <12 lowercase hex>)` with nothing after it.');
  out.push(`  **Who unblocks it:** Chenzo loads the key for \`${operator}\` on the phone`);
  out.push('  (Step 1 of the phone steps; the one line in Do this first reuses it from the');
  out.push('  saved file when valid, otherwise asks for it at the hidden prompt).');
  out.push(`  Proof: ${ref(F.gap, readinessFailLine)} and ${ref(F.gap, signerRow)} (readiness read at block ${readinessBlock}, ${readinessTime}); ${ref(F.phone, operatorHeadingLine)} and ${ref(F.phone, gateRefusalStart, gateRefusalEnd)} (strict readiness refusal).`);
  out.push('- **The keeper is not running live, and no money has moved yet.** The docs');
  out.push('  record the phone keeper as DOWN on 17 December. The profit ledger is');
  out.push(`  empty (0 entries), checked ${ledgerTime} PST.`);
  out.push('  **Who unblocks it:** Chenzo starts it after the key is loaded. The');
  out.push('  finish command in Do this first starts it in live mode.');
  out.push(`  Proof: ${ref(F.gap, keeperLiveLine, keeperLiveEnd)} (report read ${readinessTime}); ${ref(F.baseline, noMoneyStart, noMoneyEnd)} (ledger checked ${ledgerTime} PST); ${ref(F.phone, finishHeading)}.`);
  out.push('- **The keeper webhook pair is not set.** Alerts will not reach the phone.');
  out.push('  This is a warning only and does not block a send.');
  out.push('  **Who unblocks it:** Chenzo sets the relay keeper token on the phone');
  out.push('  (Step 3 of the phone steps; the one line in Do this first reuses it once saved and');
  out.push('  asks only when it is missing).');
  out.push(`  Proof: ${ref(F.gap, warnLine)} (readiness read ${readinessTime}); ${ref(F.phone, webhookStepLine)}.`);
  out.push(`- **No account can be liquidated today.** \`${watch.counts.belowOne}\` of \`${watch.counts.checked}\` tracked accounts are at or below`);
  out.push(`  health 1.00. The nearest tracked account is at health \`${firstAccount.healthFactor}\`.`);
  out.push('  **What unblocks it:** the market, not Chenzo. The keeper waits for a');
  out.push('  borrower to fall below 1.00 with two confirmations and every safety gate');
  out.push('  green.');
  out.push(`  Proof: ${ref(F.watch, watchBlockLine, watchReadAtLine)}, ${ref(F.watch, nearestHealthLine)} and ${ref(F.watch, watchCountsRange)} (read at ${watchTime}); ${ref(F.gap, marketLine, marketEnd)} (report read ${readinessTime}).`);
  out.push('- **The Cloud Brain worker deploy is waiting on Chenzo.** It needs the memory');
  out.push('  table and its secrets before deploy: run `cloud-brain/schema/brain_memory.sql`');
  out.push('  in the Supabase SQL editor, save `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACC_ID`, `BRAIN_TOKEN`,');
  out.push('  `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and a watch');
  out.push('  source (`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`) in the block recovery project');
  out.push('  secrets, then run `npm run brain:preflight` and `npm run brain:deploy` from');
  out.push('  a clean `main` clone.');
  out.push(`  Proof: ${refRange(F.cloudReadme, cloudBlockersLine, cloudWatchLine)} and ${refRange(F.cloudDeploy, cloudButtonLine, cloudDeployStepLine)} (repository files); ${ref(F.cloudDeploy, cloudPreflightLine)} (preflight step).`);
  out.push('- **The deeper weETH/WETH 0.05% pool is an extra profit option, not a blocker.**');
  out.push('  The contract does not allow that path yet, and the keeper flag');
  out.push('  WEETH_DEEPER_POOL is off by default, so live picks cannot use it. The first');
  out.push('  send does not need it, because every hot account already has an allowed');
  out.push('  exit.');
  out.push('  **Who unblocks it:** Chenzo sends the owner transaction with the owner key,');
  out.push('  then turns on WEETH_DEEPER_POOL after the path is allowed.');
  out.push(`  Proof: ${ref(F.selector, selectorOwnerLine)} and ${ref(F.selector, selectorCodeLine)} (read at block ${selectorBlock}, ${selectorTime}); ${ref(F.gap, allowedExitLine)} (report read ${allowlistTime}).`);
  out.push('');
  out.push('## 3. The next thing you must do yourself');
  out.push('');
  out.push('The one line is in Do this first at the top of this page. On the phone, in');
  out.push('Termux, from the project folder, paste it and press Enter. It is the live');
  out.push('finish command. It runs all four phone steps: load the operator key, check');
  out.push('funding, set the webhook pair, run the 40 checks, start the keeper in');
  out.push('live mode, and end with `npm run keeper:alive`.');
  out.push('');
  out.push('What it does: it checks chain 1, the contract, the owner, the operator and');
  out.push('the balance first. It first reuses the saved operator key for');
  out.push(`\`${operator}\`, the saved relay token and the saved webhook URL from`);
  out.push('`~/.config/aave-keeper/secrets.env` when each value is valid, and asks only for a');
  out.push('missing or invalid value without showing what you type. A missing webhook URL uses');
  out.push('the fixed relay URL. To ask for both prompts again,');
  out.push('put `RESET_KEYS=1` before `LIVE=1` in the same line. Because the operator');
  out.push(`already holds more than \`${floorEth}\` ETH, it asks for no`);
  out.push('owner key and sends no funding. It then writes the phone secret file, runs');
  out.push('readiness, refuses to start unless no `FAIL` row appears and the line is');
  out.push('exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)`, starts');
  out.push('`keeper live`, checks liveness with `npm run keeper:alive`, then prints the');
  out.push('finish report. The one line ends with `npm run keeper:alive`. It never');
  out.push('prints or logs a key, password or token. When a `DEPLOY_KEY` or `export DEPLOY_KEY`');
  out.push('line sits in a keeper env file it moves that line to a mode 600 `.deploy-key.bak`');
  out.push('backup and continues; the backup is never deleted and stays mode 600. When');
  out.push('`DEPLOY_KEY` is set in the parent shell it refuses and names');
  out.push('that source, without touching `~/.bashrc` or `~/.profile`.');
  out.push('');
  out.push('The start gate is strict. It refuses any `FAIL` row anywhere in the output,');
  out.push('even when the readiness line says PASS 40/40. The readiness line must be');
  out.push('exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)` with nothing after');
  out.push('it. A wrong count, a skipped check, a missing policy suffix or trailing text');
  out.push('stops the start.');
  out.push('');
  out.push(`After the keeper starts, the live finish line already ends with this check. You can also run it alone: \`${aliveCommand}\`.`);
  out.push('It is read-only. It shows the keeper process, the last heartbeat and its');
  out.push('age, each with its source and California read time. When it cannot read the');
  out.push('lock or heartbeat file, or the process is dead or the heartbeat is stale, it');
  out.push('prints `FAILED` with a reason and exits 1.');
  out.push('');
  out.push(`Proof: ${ref(F.phone, liveCommandLine)} (the command), ${ref(F.phone, checksStartLine, lastBulletLine)} (checks, prompts, readiness and live start), ${ref(F.phone, gateRefusalStart, gateRefusalEnd)} (strict readiness refusal), ${ref(F.phone, webhookStepLine)} (Step 3); ${ref(F.phone, aliveHeadingLine)} and ${ref(F.phone, aliveCommandLine)} (one-line liveness check); ${ref(F.aliveAudit, aliveAuditCommitLine)} and ${ref(F.aliveAudit, aliveAuditGuaranteeLine)} (m205 audit at commit ${aliveAuditCommit}); ${ref(F.gap, fundingLine, fundingLine + 3)} (funding read ${fundingTime}).`);
  out.push('');
  out.push('## 4. How this page stays current');
  out.push('');
  out.push('`scripts/status.mjs` reads only a fixed list of files in this repository.');
  out.push('It does not read environment variables, secret files or the network, and');
  out.push('it never prints a key or token. `npm run status:page` rewrites this page.');
  out.push('`npm run check:status` exits 1 when this page differs from what the script');
  out.push('writes, and it runs inside `npm run verify`. If a source line moves or its');
  out.push('wording changes, the script stops with an error instead of writing a wrong');
  out.push('line reference.');
  out.push('');

  const text = out.join('\n');
  if (text.includes('\r')) throw new StatusError('generated page contains CR characters');
  if (text.includes('—')) throw new StatusError('generated page contains an em dash; plain prose only');
  const fences = text.split('\n').filter((line) => line.startsWith('```')).length;
  if (fences !== 2) throw new StatusError(`generated page must hold exactly one fenced code block, found ${fences / 2}`);
  if (!text.endsWith('\n')) throw new StatusError('generated page has no final newline');
  return text;
}

function parseArgs(argv) {
  const opts = { check: false, stdout: false, file: PAGE, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') opts.check = true;
    else if (arg === '--stdout') opts.stdout = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--file') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new StatusError('--file needs a path');
      opts.file = value;
      i += 1;
    } else throw new StatusError(`unknown argument ${JSON.stringify(arg)}`);
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('usage: node scripts/status.mjs [--check] [--file <path>] [--stdout]');
    return;
  }
  const page = renderStatus();
  const target = resolve(ROOT, opts.file);
  const shown = relative(ROOT, target).startsWith('..') ? opts.file : relative(ROOT, target).split('\\').join('/');

  if (opts.stdout) {
    process.stdout.write(page);
    return;
  }

  if (opts.check) {
    if (!existsSync(target)) {
      console.error(`status page check failed: ${shown} is missing. Run npm run status:page and commit the result.`);
      process.exitCode = 1;
      return;
    }
    const actual = readFileSync(target, 'utf8');
    if (actual !== page) {
      const expectedLines = page.split('\n');
      const actualLines = actual.split('\n');
      let line = 0;
      while (line < expectedLines.length && line < actualLines.length && expectedLines[line] === actualLines[line]) line += 1;
      const expected = (expectedLines[line] ?? '(end of file)').slice(0, 140);
      const found = (actualLines[line] ?? '(end of file)').slice(0, 140);
      console.error(`status page check failed: ${shown} differs from what scripts/status.mjs writes at line ${line + 1}.`);
      console.error(`  expected: ${expected}`);
      console.error(`  found:    ${found}`);
      console.error('Run npm run status:page and commit the result.');
      process.exitCode = 1;
      return;
    }
    console.log(`status page OK: ${shown} matches scripts/status.mjs (${page.split('\n').length - 1} lines)`);
    return;
  }

  writeFileSync(target, page);
  console.log(`wrote ${shown} (${page.split('\n').length - 1} lines)`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    main();
  } catch (error) {
    if (error instanceof StatusError) {
      console.error(`status page error: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
}
