// End-to-end guard checks against a local wrangler dev instance and local D1.
// The RPC host is a local mock, so this script needs no external network and
// no secret. Run: npm run test:e2e
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decodeFunctionData,
  encodeFunctionResult,
  parseAbi,
} from "viem";

const ROOT = new URL("..", import.meta.url).pathname;
const WATCHLIST = JSON.parse(readFileSync(join(ROOT, "src/data/watchlist.json"), "utf8")).accounts.map((a) => a.address);

const AGG_ABI = parseAbi([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
]);
const GUD_ABI = parseAbi([
  "function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)",
]);

const ADMIN = "e2e-admin-token";
const MARKET = "e2e-market-key";
const GLOBAL_CAP = 5;
const FREE_LIMIT = 2;
const PAID_LIMIT = 4;

function word(value) {
  return value.toString(16).padStart(64, "0");
}

/** Deterministic fake account data for a watchlist index. Last index has zero debt. */
function accountDataFor(address) {
  const index = WATCHLIST.findIndex((a) => a.toLowerCase() === address.toLowerCase());
  if (index < 0) throw new Error(`mock RPC got an address outside the watchlist: ${address}`);
  if (index === WATCHLIST.length - 1) {
    return `0x${[0n, 0n, 0n, 0n, 0n, 2n ** 256n - 1n].map(word).join("")}`;
  }
  const debt = 1_000_000_000_000n + BigInt(index) * 1_000_000n;
  const collateral = debt + 50_000_000_000n;
  const hf = 1_005_000_000_000_000_000n - BigInt(index) * 1_000_000_000_000_000n;
  return `0x${[collateral, debt, 0n, 9500n, 8000n, hf].map(word).join("")}`;
}

const MOCK_BLOCK = 26741955n;
const MOCK_BLOCK_HEX = `0x${MOCK_BLOCK.toString(16)}`;
let mockHits = 0;

const mockServer = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", () => {
    if (req.url === "/fail") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "mock upstream failure" } }));
      return;
    }
    mockHits += 1;
    try {
      const rpc = JSON.parse(body);
      let result;
      if (rpc.method === "eth_blockNumber") {
        result = MOCK_BLOCK_HEX;
      } else if (rpc.method === "eth_call") {
        const decoded = decodeFunctionData({ abi: AGG_ABI, functionName: "aggregate3", data: rpc.params[0].data });
        const calls = decoded.args[0];
        result = encodeFunctionResult({
          abi: AGG_ABI,
          functionName: "aggregate3",
          result: calls.map((call) => {
            const inner = decodeFunctionData({ abi: GUD_ABI, functionName: "getUserAccountData", data: call.callData });
            return { success: true, returnData: accountDataFor(inner.args[0]) };
          }),
        });
      } else {
        throw new Error(`unexpected method ${rpc.method}`);
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }));
    } catch (error) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32603, message: String(error) } }));
    }
  });
});

await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
const mockPort = mockServer.address().port;

const children = [];
const tempDirs = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function startWorker({ vars, label }) {
  const port = await freePort();
  const persistDir = mkdtempSync(join(tmpdir(), `aave-health-e2e-${label}-`));
  tempDirs.push(persistDir);
  const migrate = spawnSync(
    "npx",
    ["wrangler", "d1", "migrations", "apply", "aave-health-api", "--local", "--persist-to", persistDir],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (migrate.status !== 0) {
    throw new Error(`local migration failed for ${label}: ${migrate.stdout}\n${migrate.stderr}`);
  }
  const args = [
    "wrangler",
    "dev",
    "--port",
    String(port),
    "--ip",
    "127.0.0.1",
    "--persist-to",
    persistDir,
    "--var",
    `ADMIN_TOKEN:${ADMIN}`,
    "--var",
    `MARKETPLACE_KEY:${MARKET}`,
    ...Object.entries(vars).flatMap(([key, value]) => ["--var", `${key}:${value}`]),
  ];
  const child = spawn("npx", args, { cwd: ROOT, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  let output = "";
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`wrangler dev ${label} did not start in 60s:\n${output}`)), 60_000);
    const onData = (chunk) => {
      output += chunk.toString();
      if (output.includes("Ready on")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`wrangler dev ${label} exited early with ${code}:\n${output}`));
    });
  }).catch((error) => {
    throw error;
  });
  void ready;
  return { base: `http://127.0.0.1:${port}`, port };
}

async function call(base, path, { method = "GET", headers = {}, body } = {}) {
  const response = await fetch(base + path, { method, headers, body });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, json, text };
}

let failures = 0;
function check(name, condition, detail = "") {
  if (condition) {
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failures += 1;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function stopChildren() {
  for (const child of children) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        // already stopped
      }
    }
  }
  mockServer.close();
  for (const dir of tempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort cleanup
    }
  }
}
process.on("exit", stopChildren);
process.on("SIGINT", () => process.exit(130));

const healthyRpc = `http://127.0.0.1:${mockPort}/rpc`;
const failingRpc = `http://127.0.0.1:${mockPort}/fail`;

try {
  const worker = await startWorker({
    label: "main",
    vars: {
      GLOBAL_DAILY_CAP: String(GLOBAL_CAP),
      FREE_DAILY_LIMIT: String(FREE_LIMIT),
      PAID_DAILY_LIMIT: String(PAID_LIMIT),
      CACHE_TTL_SECONDS: "12",
      RPC_HOSTS: healthyRpc,
    },
  });
  const { base } = worker;

  // Public pages and health.
  const home = await call(base, "/");
  check("info page returns 200", home.status === 200 && home.text.includes("Live Aave health data feed"));
  const docs = await call(base, "/docs");
  check("docs page returns 200", docs.status === 200 && docs.text.includes("aave-health-feed/v1"));
  const capabilities = await call(base, "/capabilities");
  const capProps = capabilities.text;
  check(
    "capabilities page returns 200 with pricing, cadence and the live sample",
    capabilities.status === 200 &&
      capProps.includes('id="pricing"') &&
      capProps.includes('id="sample"') &&
      capProps.includes("$29 a month") &&
      capProps.includes("100 calls a day") &&
      capProps.includes("12 seconds") &&
      capProps.includes("2026-12-30 22:02:54 PST") &&
      capProps.includes('id="capability-sample"'),
  );
  const spec = await call(base, "/openapi.json");
  check("openapi returns 200 with both paths", spec.status === 200 && Boolean(spec.json?.paths?.["/v1/health"]) && Boolean(spec.json?.paths?.["/v1/health/{address}"]));
  const apisJson = await call(base, "/apis.json");
  const apiProps = Array.isArray(apisJson.json?.apis?.[0]?.properties) ? apisJson.json.apis[0].properties : [];
  const hasProp = (type) => apiProps.some((p) => p?.type === type && typeof p?.description === "string" && p.description.length > 0);
  check(
    "apis.json profile returns 200 with endpoint, auth, pricing, samples and docs",
    apisJson.status === 200 &&
      apisJson.json?.name === "Aave Health Feed" &&
      apiProps.some((p) => p?.type === "OpenAPI" && String(p?.url).endsWith("/openapi.json")) &&
      apiProps.some((p) => p?.type === "Documentation" && String(p?.url).endsWith("/docs")) &&
      apiProps.some((p) => p?.type === "Capabilities" && String(p?.url).endsWith("/capabilities")) &&
      hasProp("Authentication") &&
      hasProp("Pricing") &&
      hasProp("SampleRequest") &&
      hasProp("SampleResponse"),
  );
  const pricing = await call(base, "/pricing");
  check(
    "pricing page returns 200 with the purpose statement and plans",
    pricing.status === 200 &&
      pricing.text.includes('id="purpose"') &&
      pricing.text.includes("live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, $29/month for 300,000 units") &&
      pricing.text.includes("$29 a month") &&
      pricing.text.includes("300,000 units") &&
      pricing.text.includes("100 calls a day"),
  );
  const healthz = await call(base, "/healthz");
  check("healthz returns 200", healthz.status === 200 && healthz.json?.ok === true);
  const health = await call(base, "/health");
  check("health returns 200 for monitoring", health.status === 200 && health.json?.ok === true && health.json?.service === "aave-health-api");

  // G1: auth guard.
  const noKey = await call(base, "/v1/health");
  check("G1 missing key is refused 401", noKey.status === 401 && noKey.json?.error?.code === "MISSING_API_KEY");
  const badKey = await call(base, "/v1/health", { headers: { "X-API-Key": "ahk_" + "a".repeat(43) } });
  check("G1 unknown key is refused 401", badKey.status === 401 && badKey.json?.error?.code === "INVALID_API_KEY");

  // Free key issuance.
  const keyARes = await call(base, "/v1/keys/free", { method: "POST" });
  const keyA = keyARes.json?.data?.key;
  const keyAId = keyARes.json?.data?.id;
  check("free key is issued once", keyARes.status === 201 && typeof keyA === "string" && keyA.startsWith("ahk_") && keyARes.json?.data?.dailyLimit === FREE_LIMIT);
  check("free key response is not cached", (keyARes.headers.get("cache-control") ?? "").includes("no-store"));

  // Feed call 1 (MISS) and call 2 (HIT).
  const feed1 = await call(base, "/v1/health", { headers: { "X-API-Key": keyA } });
  const d1 = feed1.json?.data;
  check("feed call 1 returns 200 live data", feed1.status === 200 && d1?.schema === "aave-health-feed/v1" && d1?.block === MOCK_BLOCK.toString(), `${feed1.status} block ${d1?.block}`);
  check("feed counts match the watchlist and mock", d1?.counts?.watchlistSize === 97 && d1?.counts?.withDebt === 96 && d1?.counts?.zeroDebt === 1 && d1?.counts?.belowOne === 90 && d1?.counts?.hot === 96 && d1?.counts?.failed === 0, JSON.stringify(d1?.counts));
  check("feed sorts lowest health first", d1?.accounts?.[0]?.address === WATCHLIST[95] && d1?.accounts?.[95]?.address === WATCHLIST[0]);
  check("feed bonus is exact 5% of debt", d1?.accounts?.[0]?.totalDebtUsd === "10000.95000000" && d1?.accounts?.[0]?.bonusUsd === "500.0475000000" && d1?.accounts?.[0]?.healthFactor === "0.910000000000000000", `${d1?.accounts?.[0]?.totalDebtUsd} -> ${d1?.accounts?.[0]?.bonusUsd} hf ${d1?.accounts?.[0]?.healthFactor}`);
  check("feed excludes zero-debt accounts and lists them", d1?.accounts?.length === 96 && d1?.zeroDebtAddresses?.length === 1 && d1?.zeroDebtAddresses?.[0] === WATCHLIST[96]);
  check("feed first call is a cache miss and costs one call", feed1.headers.get("x-cache") === "MISS" && feed1.json?.usage?.callsToday === 1 && feed1.json?.usage?.remaining === 1 && feed1.json?.usage?.globalCallsToday === 1);

  const feed2 = await call(base, "/v1/health", { headers: { "X-API-Key": keyA } });
  check("feed second call is a cache hit with the same data", feed2.status === 200 && feed2.headers.get("x-cache") === "HIT" && feed2.json?.data?.block === MOCK_BLOCK.toString(), `${feed2.status} ${feed2.headers.get("x-cache")}`);
  check("cache hit still counts against the key and global caps", feed2.json?.usage?.callsToday === 2 && feed2.json?.usage?.remaining === 0 && feed2.json?.usage?.globalCallsToday === 2);

  // G2: free daily cap guard.
  const feed3 = await call(base, "/v1/health", { headers: { "X-API-Key": keyA } });
  check("G2 free key is refused on call 3 with 429 PLAN_DAILY_LIMIT", feed3.status === 429 && feed3.json?.error?.code === "PLAN_DAILY_LIMIT");
  check("G2 refused call does not increment the global counter", feed3.json?.error?.globalCallsToday === 2, String(feed3.json?.error?.globalCallsToday));

  // Marketplace gateway key.
  const market = await call(base, `/v1/health/${WATCHLIST[95]}`, { headers: { "X-API-Key": MARKET } });
  check("marketplace gateway key is accepted with plan marketplace", market.status === 200 && market.json?.usage?.plan === "marketplace" && market.json?.data?.address === WATCHLIST[95] && market.json?.data?.hasDebt === true);
  check("single-account call is exact and counts globally", market.json?.usage?.globalCallsToday === 3 && market.json?.data?.block === MOCK_BLOCK.toString(), JSON.stringify(market.json?.error ?? { block: market.json?.data?.block }));

  // Usage endpoint is not metered.
  const usage = await call(base, "/v1/usage", { headers: { "X-API-Key": keyA } });
  check("usage endpoint reports the key without spending a call", usage.status === 200 && usage.json?.data?.callsToday === 2 && usage.json?.data?.remaining === 0 && usage.json?.data?.globalCallsToday === 3);
  const badAddress = await call(base, "/v1/health/0x1234", { headers: { "X-API-Key": keyA } });
  check("bad address is refused 400 without metering", badAddress.status === 400 && badAddress.json?.error?.code === "INVALID_ADDRESS");
  const unknown = await call(base, "/v1/health/0x0000000000000000000000000000000000000001", { headers: { "X-API-Key": MARKET } });
  check("address outside the watchlist is 404 and costs no call", unknown.status === 404 && unknown.json?.error?.code === "ACCOUNT_NOT_IN_WATCHLIST");

  // Admin guard and paid key issuance.
  const adminWrong = await call(base, "/admin/keys", { method: "POST", headers: { "X-Admin-Token": "wrong", "Content-Type": "application/json" }, body: JSON.stringify({ plan: "paid" }) });
  check("admin route refuses a wrong token 401", adminWrong.status === 401 && adminWrong.json?.error?.code === "INVALID_ADMIN_TOKEN");
  const paidRes = await call(base, "/admin/keys", { method: "POST", headers: { "X-Admin-Token": ADMIN, "Content-Type": "application/json" }, body: JSON.stringify({ plan: "paid", note: "e2e paid" }) });
  const paidKey = paidRes.json?.data?.key;
  const paidId = paidRes.json?.data?.id;
  check("admin issues a paid key with the paid daily limit", paidRes.status === 201 && String(paidKey).startsWith("ahk_") && paidRes.json?.data?.plan === "paid" && paidRes.json?.data?.dailyLimit === PAID_LIMIT);
  const paidCall = await call(base, `/v1/health/${WATCHLIST[0]}`, { headers: { "X-API-Key": paidKey } });
  check("paid key reads an account with plan paid", paidCall.status === 200 && paidCall.json?.usage?.plan === "paid" && paidCall.json?.usage?.dailyLimit === PAID_LIMIT && paidCall.json?.usage?.globalCallsToday === 4);

  // G3: global daily cap guard.
  const keyCRes = await call(base, "/v1/keys/free", { method: "POST" });
  const keyC = keyCRes.json?.data?.key;
  const keyCId = keyCRes.json?.data?.id;
  const capLast = await call(base, "/v1/health", { headers: { "X-API-Key": keyC } });
  check("global cap allows the 5th metered call", capLast.status === 200 && capLast.json?.usage?.globalCallsToday === GLOBAL_CAP, `${capLast.status} ${capLast.json?.usage?.globalCallsToday}`);
  const capOver = await call(base, "/v1/health", { headers: { "X-API-Key": keyC } });
  check("G3 6th metered call is refused 503 GLOBAL_DAILY_CAP", capOver.status === 503 && capOver.json?.error?.code === "GLOBAL_DAILY_CAP", `${capOver.status} ${capOver.json?.error?.code}`);
  check("G3 refusal body has no data field", capOver.json?.data === undefined && capOver.json?.error?.globalCallsToday === GLOBAL_CAP);

  // Revoke guard.
  const revoke = await call(base, `/admin/keys/${paidId}/revoke`, { method: "POST", headers: { "X-Admin-Token": ADMIN } });
  check("admin revokes a key", revoke.status === 200 && revoke.json?.data?.revoked === true);
  const revokedCall = await call(base, `/v1/health/${WATCHLIST[0]}`, { headers: { "X-API-Key": paidKey } });
  check("revoked key is refused 401 KEY_REVOKED", revokedCall.status === 401 && revokedCall.json?.error?.code === "KEY_REVOKED");

  // Usage log after all calls.
  const adminUsage = await call(base, "/admin/usage", { headers: { "X-Admin-Token": ADMIN } });
  const au = adminUsage.json?.data;
  const keyCRow = au?.keys?.find((row) => row.id === keyCId);
  check("admin usage shows 5 metered calls total", adminUsage.status === 200 && au?.calls === GLOBAL_CAP, String(au?.calls));
  check("global cap refusal did not count against key C", keyCRow?.calls === 1, String(keyCRow?.calls));
  check("admin usage lists key A, key C and marketplace calls", au?.keys?.some((row) => row.id === keyAId && row.calls === 2) && au?.marketplaceGatewayCalls === 1);
  const adminNoToken = await call(base, "/admin/usage");
  check("admin usage refuses a missing token 401", adminNoToken.status === 401);

  // Usage and revenue tracker: calls by plan, money starts at $0.00.
  const utcDay = new Date().toISOString().slice(0, 10);
  const revenueBefore = await call(base, `/admin/revenue?day=${utcDay}`, { headers: { "X-Admin-Token": ADMIN } });
  const rev0 = revenueBefore.json?.data;
  check(
    "admin revenue reports calls by plan and starts at $0.00",
    revenueBefore.status === 200 &&
      rev0?.totals?.calls === GLOBAL_CAP &&
      rev0?.totals?.freeCalls === 3 &&
      rev0?.totals?.paidCalls === 1 &&
      rev0?.totals?.marketplaceCalls === 1 &&
      rev0?.totals?.revenueUsd === "0.00" &&
      rev0?.totals?.sales === 0,
    JSON.stringify(rev0?.totals),
  );
  const revenueNoToken = await call(base, "/admin/revenue");
  check("admin revenue refuses a missing token 401", revenueNoToken.status === 401);
  const badSale = await call(base, "/admin/revenue", {
    method: "POST",
    headers: { "X-Admin-Token": ADMIN, "Content-Type": "application/json" },
    body: JSON.stringify({ source: "api.market", amountUsd: "29.005" }),
  });
  check("admin revenue rejects a bad amount 400", badSale.status === 400 && badSale.json?.error?.code === "INVALID_SALE");
  const sale = await call(base, "/admin/revenue", {
    method: "POST",
    headers: { "X-Admin-Token": ADMIN, "Content-Type": "application/json" },
    body: JSON.stringify({ day: utcDay, source: "api.market", amountUsd: "29.00", note: "e2e sale" }),
  });
  check("admin revenue records one confirmed sale", sale.status === 201 && sale.json?.data?.amountUsd === "29.00" && sale.json?.data?.source === "api.market");
  const revenueAfter = await call(base, `/admin/revenue?day=${utcDay}`, { headers: { "X-Admin-Token": ADMIN } });
  const rev1 = revenueAfter.json?.data;
  check(
    "admin revenue shows the recorded dollars once",
    revenueAfter.status === 200 && rev1?.totals?.revenueUsd === "29.00" && rev1?.totals?.sales === 1 && rev1?.revenueEntries?.length === 1,
    JSON.stringify(rev1?.totals),
  );

  // G4: upstream failure is refused, never zero or stale.
  const failing = await startWorker({
    label: "fail",
    vars: {
      GLOBAL_DAILY_CAP: "100",
      FREE_DAILY_LIMIT: "10",
      PAID_DAILY_LIMIT: "10",
      CACHE_TTL_SECONDS: "12",
      RPC_HOSTS: failingRpc,
    },
  });
  const failKeyRes = await call(failing.base, "/v1/keys/free", { method: "POST" });
  const failKey = failKeyRes.json?.data?.key;
  const failFeed = await call(failing.base, "/v1/health", { headers: { "X-API-Key": failKey } });
  check("G4 upstream failure returns 503 UPSTREAM_READ_FAILED", failFeed.status === 503 && failFeed.json?.error?.code === "UPSTREAM_READ_FAILED", `${failFeed.status} ${failFeed.json?.error?.code}`);
  check("G4 failure body carries no accounts and no zeroed data", failFeed.json?.data === undefined && failFeed.json?.accounts === undefined && !failFeed.text.includes('"healthFactor"'));
  check("G4 failure names every host that failed", String(failFeed.json?.error?.message ?? "").includes("/fail"));

  console.log(`\ne2e summary: ${failures === 0 ? "ALL PASS" : `${failures} FAILED`}; mock RPC hits: ${mockHits}`);
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  console.error("e2e run error:", error);
  process.exit(1);
}
