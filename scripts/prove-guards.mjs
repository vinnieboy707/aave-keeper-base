// Proves each guard fails a check when the guard is broken (red), then passes
// again when the guard is restored (green). Files are restored in a finally block.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

const guards = [
  {
    name: "G1 auth: a missing key must be refused 401 MISSING_API_KEY",
    file: "src/index.ts",
    find: '  const raw = readApiKey(request);\n  if (raw === null) {\n    throw new ApiError(\n      401,\n      "MISSING_API_KEY",',
    replace: '  const raw = readApiKey(request);\n  if (raw === null && false) {\n    throw new ApiError(\n      401,\n      "MISSING_API_KEY",',
    command: ["npm", "run", "test:e2e"],
    expectRed: /FAIL G1 missing key is refused 401/,
  },
  {
    name: "G2 free key cap: call 3 on a 2-call key must be refused 429 PLAN_DAILY_LIMIT",
    file: "src/metering.ts",
    find: "  AND COALESCE(json_extract(usage_day.keys, '$.\"' || ?2 || '\"'), 0) < ?4",
    replace: "  AND (COALESCE(json_extract(usage_day.keys, '$.\"' || ?2 || '\"'), 0) < ?4 OR 1 = 1)",
    command: ["npm", "run", "test:e2e"],
    expectRed: /FAIL G2 free key is refused on call 3 with 429 PLAN_DAILY_LIMIT/,
  },
  {
    name: "G3 global cap: the call past the global daily cap must be refused 503 GLOBAL_DAILY_CAP",
    file: "src/metering.ts",
    find: "WHERE usage_day.calls < ?3\n  AND COALESCE",
    replace: "WHERE (usage_day.calls < ?3 OR 1 = 1)\n  AND COALESCE",
    command: ["npm", "run", "test:e2e"],
    expectRed: /FAIL G3 6th metered call is refused 503 GLOBAL_DAILY_CAP/,
  },
  {
    name: "G4 fail closed: an upstream RPC failure must return 503 and no numbers",
    file: "src/aave.ts",
    find: '  throw new UpstreamError(`All RPC hosts failed, so no data is returned. ${failures.join(" | ")}`);',
    replace:
      '  return { block: 0n, rpcHost: "failed", results: addresses.map(() => ({ totalCollateralBase: 0n, totalDebtBase: 0n, availableBorrowsBase: 0n, currentLiquidationThreshold: 0n, ltv: 0n, healthFactor: 0n })) };',
    command: ["npm", "run", "test:e2e"],
    expectRed: /FAIL G4 upstream failure returns 503 UPSTREAM_READ_FAILED/,
  },
  {
    name: "G5 docs headings: every public page heading must be 4 or 5 words",
    file: "src/pages/home.html",
    find: "<h2>How to start calling</h2>",
    replace: "<h2>Start calling</h2>",
    command: ["npm", "run", "check:docs"],
    expectRed: /FAIL src\/pages\/home\.html: <h2> "Start calling" has 2 words/,
  },
  {
    name: "G6 apis.json: the profile baseURL must match openapi.json servers[0].url",
    file: "apis.json",
    find: '      "baseURL": "https://aave-health-api.chronos707.workers.dev",',
    replace: '      "baseURL": "https://wrong.example",',
    command: ["npm", "run", "check:docs"],
    expectRed: /FAIL apis\.json: baseURL must match openapi\.json servers\[0\]\.url/,
  },
  {
    name: "G7 listing sites: docs/LISTING-SITES.md must name all six links",
    file: "docs/LISTING-SITES.md",
    find: "| 6 | https://publicapis.dev/ |",
    replace: "| 6 | (link removed) |",
    command: ["npm", "run", "check:docs"],
    expectRed: /FAIL docs\/LISTING-SITES\.md: missing link https:\/\/publicapis\.dev\//,
  },
  {
    name: "G8 capabilities sample: the capability page sample must cite the real California read time",
    file: "src/pages/capabilities.html",
    find: '"readAtCalifornia": "2026-12-30 22:02:54 PST"',
    replace: '"readAtCalifornia": "2026-12-30 22:02:54 UTC"',
    command: ["npm", "run", "check:docs"],
    expectRed: /FAIL src\/pages\/capabilities\.html: sample response JSON does not match the live read/,
  },
  {
    name: "G9 apis.json pricing: the profile must state the paid price and free tier",
    file: "apis.json",
    find: '"description": "Purpose: live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, $29/month for 300,000 units. Free: 100 calls a day via POST /v1/keys/free. Paid: $29 a month for 300,000 units',
    replace: '"description": "Purpose: live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, a monthly price for 300,000 units. Free: 100 calls a day via POST /v1/keys/free. Paid: a monthly fee for 300,000 units',
    command: ["npm", "run", "check:docs"],
    expectRed: /FAIL apis\.json: Pricing property must state \$29 a month and the free 100 calls a day/,
  },
];

function run(command) {
  const result = spawnSync(command[0], command.slice(1), {
    cwd: ROOT,
    encoding: "utf8",
    shell: command[0] === "npm",
  });
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}\n${result.stderr ?? ""}` };
}

let bad = 0;
for (const guard of guards) {
  const path = join(ROOT, guard.file);
  const original = readFileSync(path, "utf8");
  if (!original.includes(guard.find)) {
    console.log(`ERROR ${guard.name}: anchor text not found in ${guard.file}`);
    bad += 1;
    continue;
  }
  let red;
  try {
    writeFileSync(path, original.replace(guard.find, guard.replace));
    red = run(guard.command);
  } finally {
    writeFileSync(path, original);
  }
  const green = run(guard.command);
  const redOk = red.status !== 0 && guard.expectRed.test(red.output);
  const greenOk = green.status === 0;
  console.log(`${redOk && greenOk ? "PASS" : "FAIL"} ${guard.name}`);
  console.log(`  red:   exit ${red.status}${redOk ? " (expected failure seen)" : " (expected failure NOT seen)"}`);
  console.log(`  green: exit ${green.status}`);
  if (!redOk) console.log(red.output.split("\n").filter((line) => line.startsWith("FAIL") || line.includes("check-docs:")).join("\n"));
  if (!redOk || !greenOk) bad += 1;
}
console.log(`\nprove-guards: ${bad === 0 ? `ALL ${guards.length} GUARDS PROVEN RED THEN GREEN` : `${bad} GUARD(S) NOT PROVEN`}`);
process.exit(bad === 0 ? 0 : 1);
