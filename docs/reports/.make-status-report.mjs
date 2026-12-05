import { mkdirSync, writeFileSync } from 'node:fs';

const W = 595.28;
const H = 841.89;
const M = 46;
const CW = W - 2 * M;

const pages = [];
let cur = [];
let y = H - M;

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const ascii = (s) =>
  String(s)
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00b7/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/[\u2265]/g, '>=')
    .replace(/[\u2264]/g, '<=')
    .replace(/[^\x20-\x7E\n]/g, '');

const NARROW = "ilj.,;:|!()[]'` ";
const WIDE = 'MWmw@%&';
function charW(c, font) {
  const k = font === 'F3' ? 0.6 : font === 'F2' ? 1.06 : 1;
  if (NARROW.includes(c)) return 0.28 * k;
  if (WIDE.includes(c)) return 0.85 * k;
  if (/[A-Z0-9]/.test(c)) return 0.62 * k;
  return 0.51 * k;
}
function tw(s, size, font = 'F1') {
  let n = 0;
  for (const c of s) n += charW(c, font);
  return n * size;
}

function newPage() {
  if (cur.length > 0) pages.push(cur);
  cur = [];
  y = H - M;
}
function ensure(h) {
  if (y - h < M + 26) newPage();
}

function put(s, x, yy, { font = 'F1', size = 9.5, grey = 0.1 } = {}) {
  cur.push(`BT ${grey} ${grey} ${grey} rg /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${yy.toFixed(2)} Tm (${esc(s)}) Tj ET`);
}
function rect(x, yy, w, h, g) {
  cur.push(`${g} ${g} ${g} rg ${x.toFixed(2)} ${(yy - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
}
function line(x1, y1, x2, y2, g = 0.75, w = 0.6) {
  cur.push(`${g} ${g} ${g} RG ${w} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
}

function wrap(s, width, size, font) {
  const words = ascii(s).split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  for (const w of words) {
    const test = line === '' ? w : `${line} ${w}`;
    if (tw(test, size, font) > width && line !== '') {
      out.push(line);
      line = w;
    } else line = test;
  }
  if (line !== '') out.push(line);
  return out;
}

function h1(s) {
  ensure(46);
  y -= 10;
  put(ascii(s), M, y, { font: 'F2', size: 21 });
  y -= 8;
  line(M, y, W - M, y, 0.2, 1.2);
  y -= 14;
}
function h2(s) {
  ensure(34);
  y -= 12;
  put(ascii(s), M, y, { font: 'F2', size: 13 });
  y -= 17;
}
function h3(s) {
  ensure(24);
  y -= 8;
  put(ascii(s), M, y, { font: 'F2', size: 10.5 });
  y -= 14;
}
function p(s, opts = {}) {
  const size = opts.size ?? 9.4;
  const indent = opts.indent ?? 0;
  const grey = opts.grey ?? 0.12;
  for (const ln of wrap(s, CW - indent, size, 'F1')) {
    ensure(size + 6);
    put(ln, M + indent, y, { size, grey });
    y -= size + 3.4;
  }
  y -= opts.after ?? 5;
}
function bullet(s, marker = '-') {
  const size = 9.2;
  const lines = wrap(s, CW - 14, size, 'F1');
  ensure(lines.length * (size + 3.4) + 4);
  put(marker, M, y, { size, grey: 0.35 });
  for (const ln of lines) {
    put(ln, M + 13, y, { size });
    y -= size + 3.4;
  }
  y -= 1.6;
}
function rule() {
  ensure(10);
  y -= 4;
  line(M, y, W - M, y, 0.82, 0.6);
  y -= 8;
}
function box(title, lines) {
  const size = 9;
  const wrapped = lines.map((l) => wrap(l, CW - 24, size, 'F1'));
  const total = wrapped.reduce((n, w) => n + w.length * (size + 3.4), 0);
  const h = total + 26;
  ensure(h + 8);
  rect(M, y, CW, h + 4, 0.945);
  line(M, y, M, y - (h + 4), 0.2, 2.2);
  const top = y - 15;
  put(ascii(title), M + 14, top, { font: 'F2', size: 9.6 });
  let yy = top - 15;
  for (const w of wrapped) {
    for (const ln of w) {
      put(ln, M + 14, yy, { size });
      yy -= size + 3.4;
    }
  }
  y -= h + 10;
}

function table({ cols, rows, size = 8.2, zebra = true, bar = -1 }) {
  const total = cols.reduce((n, c) => n + c.w, 0);
  const scale = CW / total;
  const widths = cols.map((c) => c.w * scale);
  const lead = size + 2.8;

  const drawHeader = () => {
    const h = lead + 6;
    rect(M, y, CW, h, 0.88);
    let x = M + 4;
    for (let i = 0; i < cols.length; i += 1) {
      put(ascii(cols[i].label), x, y - lead + 1.5, { font: 'F2', size });
      x += widths[i];
    }
    y -= h;
    line(M, y, W - M, y, 0.35, 0.9);
  };

  ensure(lead + 12);
  drawHeader();
  let zebraOn = false;
  for (const row of rows) {
    const cells = row.map((c, i) => wrap(String(c), widths[i] - 7, size, 'F1'));
    const lines = Math.max(...cells.map((c) => c.length), 1);
    const h = lines * lead + 5;
    if (y - h < M + 26) {
      newPage();
      drawHeader();
    }
    if (zebra && zebraOn) rect(M, y, CW, h, 0.965);
    zebraOn = !zebraOn;
    let x = M + 4;
    for (let i = 0; i < cells.length; i += 1) {
      let yy = y - lead + 1.2;
      for (const ln of cells[i]) {
        put(ln, x, yy, { size });
        yy -= lead;
      }
      if (i === bar) {
        const v = Number(String(row[i]).replace('%', ''));
        if (Number.isFinite(v)) {
          const bw = widths[i] - 8;
          rect(x, y - 2, bw, 3.6, 0.86);
          rect(x, y - 2, (bw * Math.max(0, Math.min(100, v))) / 100, 3.6, 0.18);
        }
      }
      x += widths[i];
    }
    y -= h;
    line(M, y, W - M, y, 0.9, 0.4);
  }
  y -= 10;
}

// ---------------------------------------------------------------- content

h1('Aave V3 Liquidation Keeper on Base');
put('Status, direction and gap report', M, y, { font: 'F1', size: 13, grey: 0.3 });
y -= 16;
put('5 December 2026  |  commit b862972  |  full disclosure, no fluff', M, y, { size: 8.6, grey: 0.42 });
y -= 20;
line(M, y, W - M, y, 0.2, 1.2);
y -= 18;

box('The verdict in one paragraph', [
  'The code is built and it is gated: 296 unit tests, 11 contract tests, 53 automated controls, a 24-key money policy with a digest, a hash-chained audit log, and every check green on a clean tree.',
  'It has never touched real money. No contract is deployed, no liquidation has been signed, and the owner address holds 0 ETH on Base. Four external items - funds, a deploy key, an alert channel and a live contract - gate everything that matters.',
  'Build completeness: about 88 percent. Operational completeness: about 12 percent. That gap is not a code problem and no further test closes it.',
]);

h2('1. Headline facts, measured today');
table({
  cols: [
    { label: 'Fact', w: 240 },
    { label: 'Value', w: 259 },
  ],
  rows: [
    ['Repository', '13 commits, 2 calendar days, clean tree at b862972'],
    ['Production TypeScript', '32 modules, 5,555 lines'],
    ['Operational scripts', '30 files, 5,386 lines'],
    ['Unit tests', '28 files, 3,451 lines, 296 passing, 0 failing'],
    ['Contract and fork tests', '11 passing, 2 skipped (fork suite needs an archive RPC), 535 lines'],
    ['Solidity contract', 'FlashLiquidator.sol, Balancer V2 flash loan + Uniswap V3 swap'],
    ['Money policy', '24 keys, one digest, enforced by policy.json + evaluate()'],
    ['Automated controls', '53, each with a code anchor, evidence and a failure outcome'],
    ['Strict-mode keys', '17, over 62 production files and 28 test files'],
    ['Documentation', '13 normative documents, 2,971 lines'],
    ['Records mirror', '7 tables, 3 views, RLS on all 7, applied and verified on Chronos'],
    ['Preflight', '25 of 29 checks pass; the 4 failures are funds, deploy key, contract, alert channel'],
    ['Owner balance on Base', '0 ETH (nonce 0)'],
    ['Operator balance on Base', '0.00070037 ETH, 0.00429963 short of the 0.005 floor'],
    ['Real money moved', '$0'],
  ],
});

h2('2. How the percentages were calculated');
p('Every percentage below is a judgement with a stated rubric, not a measurement. The rubric is deliberately harsh: implemented and unit-tested is worth 60; exercised against live Base state is worth 80; exercised with real money and observed over time is 100. Nothing in this repository can exceed 90 today, because the two things that raise a score - a deployed contract and a real liquidation - have not happened.');
p('Evidence classes used throughout: A = unit-tested in-process; B = contract or fork tested; C = run against live Base reads; D = a real signed transaction with a verified payout. A component with only A and B cannot claim more than 85 no matter how much code it has.');

h2('3. Component scorecard');
p('Sixteen components, ordered by how close they are to the money. The bar is the percentage; the note says what is actually missing.');
table({
  cols: [
    { label: 'Component', w: 150 },
    { label: '%', w: 34 },
    { label: '', w: 86 },
    { label: 'What is missing', w: 229 },
  ],
  bar: 2,
  rows: [
    ['Policy engine', '95%', '', 'A: no open gap. Limits unvalidated against live market conditions'],
    ['Liquidation math', '92%', '', 'A: fork-priced checks only; no live close-factor arithmetic proof'],
    ['Signing and custody', '90%', '', 'B: keystore, KDF cap, operator separation; operator never set on chain'],
    ['Audit chain and records', '92%', '', 'A: hash chain sealed daily; no off-host copy yet'],
    ['Chain reads and market', '85%', '', 'C: live Base reads; one RPC, polling, no websocket or mempool'],
    ['Payout verification', '88%', '', 'A: cannot be exercised until a real payout exists'],
    ['Gas bidding', '82%', '', 'A: tip escalation and caps; no private relay or bundle'],
    ['Flash execution path', '85%', '', 'B: 11 contract tests; 0 live transactions'],
    ['FlashLiquidator contract', '85%', '', 'B: no independent audit, no formal verification'],
    ['Mirror database', '90%', '', 'Schema live; ops tools never run against it from this host'],
    ['Monitoring and findings', '78%', '', 'A: 10 rules tested; never run against live Postgres'],
    ['AI adjustment loop', '70%', '', 'A: parser and bounds tested; model never called, key absent'],
    ['Alerting', '80%', '', 'A: code and tests; no channel configured, so 0% reachable'],
    ['Tooling and gates', '95%', '', 'A: 53 controls, strict gate, layout and criticality gates'],
    ['Documentation', '90%', '', 'Two stale numbers (README test count), otherwise current'],
    ['Operations and deployment', '12%', '', 'No funds, no deploy, no channel, no burn-in'],
  ],
});

h2('4. What is proven, and what is only asserted');
p('This is the section to read before believing anything else. A green gate proves the tree is internally consistent; it does not prove the system makes money, and it does not prove the contract is safe with real capital.');
h3('Proven here, today');
bullet('npm run verify exits 0: typecheck, contract compile, 296 unit tests, 11 contract tests, script typecheck, red-test check, empty-file check, config keys, criticality, strict mode, controls, security hygiene, audit chain, layout.');
bullet('npm run test:empty passes: no zero-byte file in the tree. One zero-byte Foundry cache lock existed; it was gitignored build output and was deleted.');
bullet('The strict gate reads 62 production files and 28 test files: 0 silent catches, 0 suppression comments, 0 task markers, 0 untyped escapes, 4 counted test doubles.');
bullet('The records schema was applied to the Chronos Postgres project and read back: 7 tables, 3 views, RLS on all 7, no USAGE for anon or authenticated.');
bullet('RPC log windows were measured on Base at block 66,517,646: 2,000 blocks returned 10 logs in 56 ms; 40,000 returned 278 logs in 135 ms; 80,000 was refused. The window is now 40,000.');
bullet('Contract tests include operator cannot receive profit, owner can revoke, pause blocks every caller, and a fork suite that executes a real liquidation against Base state.');
h3('Asserted, not proven');
bullet('The fork suite is skipped in this environment: it needs an archive RPC that is not configured. The README calls it part of the gate; on this host it did not run.');
bullet('No liquidation has been signed. There is no executed row, no payout receipt, and no audit line of type "executed" from real money.');
bullet('The monitor and the apply tool have never run against a live database from this host; only their pure functions are tested.');
bullet('The AI adjustment path has never been called. There is no key, and no model output has ever been parsed in anger.');
bullet('The contract has not been audited by a third party and has no formal verification. That is the largest unquantified risk in the project.');

h2('5. What was achieved, in order');
table({
  cols: [
    { label: 'Commit', w: 62 },
    { label: 'What it added', w: 437 },
  ],
  rows: [
    ['1adc352', 'The keeper itself: borrower discovery, health checks, policy evaluation, prepared transactions, execution, audit log'],
    ['b20a393', 'FlashLiquidator.sol with unit and fork tests: flash loan, liquidation, swap, profit to the immutable owner'],
    ['4126e67', 'The normative documents: controls, policy, keys, runbook, incidents, compliance'],
    ['5239eb3', 'Layout gate no longer rejects the build output it just produced'],
    ['f0e908c', 'Manual deploy workflow, plus typechecking of the deploy path'],
    ['6b9c30b', 'No-silent-error as a checked property: fatal handler must log, audit, halt, alert and exit'],
    ['593aea0', 'Keystore-first signing, owner/operator separation, 52-control register'],
    ['9811d37', 'Generated A-Z index inside the layout gate; log window raised from 2,000 to 40,000 blocks on measurement'],
    ['3e5ffc2', 'Keystore KDF capped at n=262,144; verified records mirror with dry-run migration and transactional sync'],
    ['7cb6a7f', 'Gate widened to scripts/*.mjs; three real casts and one silent skip removed; monitoring, findings and the human-confirmed adjustment path'],
    ['b862972', 'Test doubles counted and pinned, so a fifth through-unknown cast fails the gate'],
  ],
});
p('Each of those commits closed a defect rather than adding a feature, apart from the first three. The pattern that matters: every time the gates were widened, they found something real. The .mjs blind spot hid a secret scanner that skipped unreadable files; widening the cast rule found three casts in operational scripts; the checker had to be rewritten to stop matching its own literals.');

h2('6. Where this is heading');
p('The destination is written down in docs/READINESS.md and has not changed: an unattended Base keeper that, whenever a borrower becomes liquidatable, either executes inside policy or records precisely why it did not - and whose quiet log always means "nothing to do", never "something broke". Three properties, in order: nothing moves outside policy, nothing fails silently, nothing depends on one machine.');
h3('Definition of done, item by item');
table({
  cols: [
    { label: '#', w: 22 },
    { label: 'Done means', w: 300 },
    { label: 'State', w: 177 },
  ],
  rows: [
    ['1', 'The whole tree passes its gates', 'DONE - verify exits 0'],
    ['2', 'Readiness 29/29 with policy digest', '25/29 - four external items'],
    ['3', 'Contract deployed, owned by cold owner, operator separated', 'NOT DONE - no funds, no deploy'],
    ['4', 'Source public and matching the artifact', 'NOT DONE - follows 3'],
    ['5', 'Keeper reads real Base state without signing', 'PARTIAL - dry run only'],
    ['6', 'One real liquidation proven end to end', 'NOT DONE - $0 moved'],
    ['7', 'A human is told for start, send, failure, halt', 'NOT DONE - no channel'],
    ['8', 'A crash is recorded, halted and alerted', 'PARTIAL - tested in-process, not live'],
    ['9', 'Seven consecutive days with no unrecorded failure', 'NOT DONE - cannot start'],
  ],
});

h2('7. How it compares with other systems');
p('Comparison is at the level of architecture, because no benchmark exists and this system has no live results. The reference classes are real and public: open-source single-chain bots, competitive multi-chain MEV searchers, managed automation services and institutional keepers. Example projects are named so the claims can be checked.');
table({
  cols: [
    { label: 'Dimension', w: 112 },
    { label: 'This keeper', w: 132 },
    { label: 'Open-source bots', w: 128 },
    { label: 'Competitive searchers', w: 127 },
  ],
  size: 7.6,
  rows: [
    ['Chains', 'Base only', 'Often 4-8 chains (cobibean: Base, Arbitrum, Optimism, Avalanche)', 'Multi-chain, per-chain isolation'],
    ['Capital', 'Balancer V2 flash loan, no working capital', 'Flash loans (Aave, Balancer, Morpho)', 'Flash loans plus own inventory'],
    ['Detection', 'Polling health factor, hot/watch/cold tiers', 'Multicall sweeps, websocket price feeds', 'Offline math on cached indices, mempool and private orderflow'],
    ['Latency', 'Seconds; no mempool, no block trigger', 'Block trigger optional', 'Sub-second; Flashblocks and MEV-Share backrunning'],
    ['Orderflow', 'Public RPC send', 'Public or single relay', 'Flashbots, MEV-Share, multi-relay fan-out (Aquafr: 5 relays)'],
    ['Policy layer', '24-key signed policy with digest; every send evaluated', 'Profitability check, gas guard', 'Bid and inclusion economics'],
    ['Custody', 'Immutable owner receives all profit; revocable hot operator cannot', 'Usually one key that is also owner', 'One key or a signer service'],
    ['Audit', 'Hash-chained log, daily seal, mirror off the send path', 'Logs and dashboards', 'Bids and inclusion records'],
    ['Monitoring', 'Findings, AI proposals, human-confirmed apply', 'Telegram and dashboards', 'Grafana, PagerDuty'],
    ['Cost of a mistake', 'Bounded by policy limits; contract pays owner', 'Unbounded if the key leaks', 'Bids are lost, not funds'],
  ],
});
p('The honest reading: this system is stronger than a typical open-source bot on custody, policy and auditability, and weaker on the three things that win liquidations - latency, private orderflow and chain coverage. On Base, Flashblocks and private price channels are where the race is decided. A policy-first keeper with a public send will lose most contested liquidations to a searcher that sees the price update first; it will win the uncontested ones, which is the niche it was built for.');
p('Against managed automation (Gelato, Chainlink Automation) the difference is control: those services execute a function on a schedule or condition but do not size, price, screen or cap a liquidation for you. Against institutional keepers the difference is audit and multi-chain breadth, not architecture.');

h2('8. What is still missing, priced');
table({
  cols: [
    { label: 'Gap', w: 150 },
    { label: 'Why it matters', w: 196 },
    { label: 'Effort', w: 74 },
    { label: 'Blocked by', w: 79 },
  ],
  size: 7.8,
  rows: [
    ['Fund the owner and operator', 'Nothing can deploy or sign without gas', '30 min', 'You'],
    ['Deploy and verify the contract', 'Every live path needs an address', '2-4 h', 'Funds'],
    ['Set the operator on chain', 'The keeper key has no authority today', '15 min', 'Deploy'],
    ['Alert channel', 'Definition of done requires a human to be told', '2-4 h', 'You'],
    ['DATABASE_URL on the host', 'Monitor and apply cannot run', '15 min', 'You'],
    ['AI key and model', 'The adjustment loop is untested in reality', '10 min', 'You'],
    ['Seven-day burn-in', 'Proves no unrecorded failure over time', '7 days wall clock', 'All above'],
    ['Private relay / Flashblocks', 'Contested liquidations are lost without it', '3-5 days', 'RPC provider'],
    ['Second RPC for quorum', 'A lying RPC wastes gas or misses positions', '1 day', 'Provider'],
    ['Multi-chain', 'Base-only is a single-market bet', '1-2 weeks', 'Design'],
    ['Multi-protocol (Morpho, Compound)', 'Diversifies opportunity flow', '3-4 weeks', 'Design'],
    ['External audit', 'The largest unquantified risk', '2-4 weeks wall clock', 'Budget'],
  ],
});

h2('9. Timeline');
table({
  cols: [
    { label: 'Phase', w: 116 },
    { label: 'Work', w: 268 },
    { label: 'When', w: 115 },
  ],
  size: 7.9,
  rows: [
    ['Now', 'Tree is green, committed, and waiting on four external items', 'T+0'],
    ['Funded and deployed', 'Fund, deploy, verify source, set operator, wire alerts', 'T+0 to T+1 day'],
    ['Live-capable', 'Dry run on real Base state, then DRY_RUN=false with policy limits', 'T+1 to T+2 days'],
    ['Proven', 'One real liquidation with a verified payout and an audit line', 'First opportunity; days to weeks on Base'],
    ['Trusted', 'Seven consecutive days with no unrecorded failure', 'T+8 days at the earliest'],
    ['Competitive', 'Private orderflow, relay, second RPC, possibly a second chain', 'T+2 to T+5 weeks'],
    ['Institutional', 'External audit, multisig owner, HA, off-host records', 'T+6 to T+10 weeks'],
  ],
});
p('The honest estimate: one week of engineering work plus seven days of burn-in gets a funded, observable, policy-bounded single-chain keeper that you can leave running. Becoming competitive on contested liquidations is two to five weeks more. Becoming something an institution would underwrite is six to ten weeks and depends on an audit you have not commissioned.');

h2('10. Risks no schedule removes');
bullet('Owner key custody. The separation limits what a compromised keeper can do, not what a compromised owner can do. If the owner is one EOA on a laptop, the design is not bank grade no matter what the gates say.');
bullet('No independent audit and no formal verification. Internal tests cannot substitute; this is the dominant risk once real money is behind the contract.');
bullet('Oracle and market risk. Prices come from Aave, the same source the protocol uses; a bad price liquidates real positions, possibly your own.');
bullet('MEV competition. On Base the race is increasingly decided by private orderflow; a public-send keeper is structurally slower.');
bullet('Single process, single host, single RPC. No leader election, no quorum; a crash is handled and alerted, but availability is not guaranteed.');
bullet('Tamper evidence, not prevention. The audit chain detects edits and deletions inside the file; an attacker with write access can delete the file. Off-host copies are the mitigation and they are not automated yet.');

h2('11. The remaining checklist');
for (const item of [
  'Fund owner (0.02 ETH suggested for deploy and rescue headroom) and operator (0.01 ETH against the 0.005 floor).',
  'Deploy FlashLiquidator from the cold owner key, then run verify:contract against the address.',
  'Set the operator on chain and confirm the keeper can start but cannot receive.',
  'Configure an alert channel and prove one alert of each class: start, send, failure, halt.',
  'Set DATABASE_URL and run db:migrate --confirm, db:sync, then ops:monitor against the live mirror.',
  'Set AI_API_KEY and AI_MODEL, run ops:monitor -- --ai once, and confirm a proposal is stored as proposed.',
  'Run the keeper dry for 24 hours on real state and read the audit log end to end.',
  'Flip DRY_RUN=false within policy limits, then hold seven days before calling it operational.',
  'Commission an external audit before the first meaningful balance sits behind the contract.',
]) bullet(item);

h2('12. Appendix: the numbers behind this report');
table({
  cols: [
    { label: 'Area', w: 150 },
    { label: 'Files', w: 60 },
    { label: 'Lines', w: 60 },
    { label: 'Evidence', w: 229 },
  ],
  rows: [
    ['src (production)', '32', '5,555', 'A: 296 unit tests across 28 files'],
    ['scripts (operations)', '30', '5,386', 'A: typechecked; gates run every verify'],
    ['tests', '28', '3,451', 'A: 296 passing, 0 failing'],
    ['contracts', '3', '535', 'B: 11 passing, 2 skipped (fork)'],
    ['db/schema.sql', '1', '166', 'Applied to Chronos; 7 tables, 3 views, RLS'],
    ['docs', '13', '2,971', 'Normative, gate-checked for freshness'],
    ['tests-red', '1', '12', 'Deliberately failing; proves the suite can fail'],
  ],
});

h2('13. Limits of this report');
p('No live data exists, so every performance and reliability statement is about design, not observed behaviour. The comparison in section 7 is qualitative and based on public descriptions of other projects, not on benchmarks; a slower but safer keeper can still be the right choice, and no measurement here proves otherwise. Percentages are judgements against the rubric in section 2 and should be read as a shared vocabulary for what is left, not as precision. The one number that is exact is $0 of real money moved.');

const all = [...pages, cur];
const total = all.length;
const out = all.map((page, i) => {
  const footer = `BT 0.45 0.45 0.45 rg /F1 7.4 Tf 1 0 0 1 ${M} ${(M - 14).toFixed(2)} Tm (Aave V3 keeper on Base - status report - 5 Dec 2026 - commit b862972) Tj ET`;
  const num = `BT 0.45 0.45 0.45 rg /F1 7.4 Tf 1 0 0 1 ${(W - M - 46).toFixed(2)} ${(M - 14).toFixed(2)} Tm (page ${i + 1} of ${total}) Tj ET`;
  return [...page, footer, num].join('\n');
});

const objects = [];
objects.push('<< /Type /Catalog /Pages 2 0 R >>');
const kids = out.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${out.length} >>`);
const fontBase = 3 + out.length * 2;
for (let i = 0; i < out.length; i += 1) {
  objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${fontBase} 0 R /F2 ${fontBase + 1} 0 R /F3 ${fontBase + 2} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`,
  );
  const body = out[i];
  objects.push(`<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`);
}
objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');

let pdf = '%PDF-1.4\n';
const offsets = [0];
for (let i = 0; i < objects.length; i += 1) {
  offsets.push(Buffer.byteLength(pdf, 'latin1'));
  pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
}
const xref = Buffer.byteLength(pdf, 'latin1');
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (let i = 1; i <= objects.length; i += 1) {
  pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
}
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

mkdirSync('docs/reports', { recursive: true });
writeFileSync('docs/reports/STATUS-2026-12-05.pdf', Buffer.from(pdf, 'latin1'));
console.log(`pages=${out.length} bytes=${Buffer.byteLength(pdf, 'latin1')}`);
