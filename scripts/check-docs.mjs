// Documentation and content guards. Exits 1 on any failed guard.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const problems = [];
const passes = [];

function fail(message) {
  problems.push(message);
}
function ok(message) {
  passes.push(message);
}

function read(relative) {
  const path = join(ROOT, relative);
  if (!existsSync(path)) {
    fail(`${relative}: file is missing`);
    return "";
  }
  return readFileSync(path, "utf8");
}

function decodeEntities(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

// 1. Public pages: every heading is a full phrase of four or five words.
const pageFiles = ["src/pages/home.html", "src/pages/docs.html", "src/pages/capabilities.html", "src/pages/pricing.html"];
for (const file of pageFiles) {
  const html = read(file);
  if (html === "") continue;
  const headings = [...html.matchAll(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi)];
  if (headings.length === 0) fail(`${file}: no headings found`);
  for (const match of headings) {
    const tag = `h${match[1]}`;
    const text = decodeEntities(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const words = text.split(" ").filter((word) => word.length > 0);
    if (words.length < 4 || words.length > 5) {
      fail(`${file}: <${tag}> "${text}" has ${words.length} words; every heading must have 4 or 5 words`);
    }
  }
  if (headings.length > 0) ok(`${file}: ${headings.length} headings, all 4 or 5 words`);

  // Wide white margins: white background, bounded measure, generous side padding.
  if (!/background:\s*#ffffff/i.test(html)) fail(`${file}: body background must be white`);
  if (!/main\s*\{[^}]*max-width:\s*\d+px/s.test(html)) fail(`${file}: main needs a max-width for wide margins`);
  if (!/main\s*\{[^}]*padding:\s*\d+px\s+\d+vw/s.test(html)) fail(`${file}: main needs side padding in vw for wide margins`);
  if (!/background:\s*#ffffff/i.test(html) || !/padding:\s*\d+px\s+\d+vw/s.test(html)) {
    // already failed above
  } else {
    ok(`${file}: white background, bounded width and wide side padding`);
  }
  if (html.includes("{{")) fail(`${file}: unreplaced placeholder marker found`);
}

// 2. Docs page explains every response field in plain words.
const docsHtml = read("src/pages/docs.html");
const requiredFields = [
  "schema",
  "source.chain",
  "source.chainId",
  "source.pool",
  "source.multicall3",
  "source.watchlist",
  "block",
  "rpcHost",
  "readAt",
  "readAtCalifornia",
  "counts.watchlistSize",
  "counts.withDebt",
  "counts.zeroDebt",
  "counts.belowOne",
  "counts.hot",
  "counts.failed",
  "accounts[].address",
  "accounts[].healthFactor",
  "accounts[].healthFactorRaw",
  "accounts[].totalDebtUsd",
  "accounts[].totalCollateralUsd",
  "accounts[].liquidationThresholdBps",
  "accounts[].liquidationBonusBps",
  "accounts[].bonusUsd",
  "accounts[].belowOne",
  "accounts[].hot",
  "usage.plan",
  "usage.callsToday",
  "usage.dailyLimit",
  "usage.remaining",
  "usage.globalCallsToday",
  "usage.globalDailyCap",
  "usage.resetsAt",
];
if (docsHtml !== "") {
  const docsText = decodeEntities(docsHtml.replace(/<[^>]+>/g, " "));
  for (const field of requiredFields) {
    if (!docsText.includes(field)) fail(`src/pages/docs.html: field ${field} is not explained`);
  }
  if (!docsText.includes("zeroDebtAddresses")) fail("src/pages/docs.html: zeroDebtAddresses is not explained");
  if (requiredFields.every((field) => docsText.includes(field))) ok(`src/pages/docs.html: all ${requiredFields.length} response fields are explained`);

  // 3. The example response is real, valid JSON with the expected shape.
  const match = /<pre id="example-feed">([\s\S]*?)<\/pre>/.exec(docsHtml);
  if (match === null) {
    fail("src/pages/docs.html: the real example response block is missing");
  } else {
    try {
      const example = JSON.parse(decodeEntities(match[1]));
      const data = example.data;
      const usage = example.usage;
      const checks = [
        data?.schema === "aave-health-feed/v1",
        typeof data?.block === "string" && /^\d+$/.test(data.block),
        data?.source?.chainId === 1,
        data?.source?.watchlist?.size === 97,
        data?.counts?.watchlistSize === 97,
        Array.isArray(data?.accounts) && data.accounts.length === 2,
        typeof data?.accounts?.[0]?.healthFactor === "string" && data.accounts[0].healthFactor.length === 20,
        typeof data?.accounts?.[0]?.bonusUsd === "string",
        typeof data?.readAtCalifornia === "string" && data.readAtCalifornia.endsWith("PST"),
        usage?.dailyLimit === 100,
      ];
      if (checks.every(Boolean)) ok("src/pages/docs.html: example response parses and has the real feed shape");
      else fail("src/pages/docs.html: example response JSON does not match the expected feed shape");
    } catch (error) {
      fail(`src/pages/docs.html: example response is not valid JSON (${error instanceof Error ? error.message : "parse error"})`);
    }
  }

  // 4. Docs page names the limits and the marketplace call header.
  const docsPlain = decodeEntities(docsHtml.replace(/<[^>]+>/g, " "));
  for (const needle of ["100 calls a day", "10,000 calls a day", "100,000", "x-api-market-key", "prod.api.market"]) {
    if (!docsPlain.includes(needle)) fail(`src/pages/docs.html: missing required statement "${needle}"`);
  }
  if (["100 calls a day", "10,000 calls a day", "100,000", "x-api-market-key", "prod.api.market"].every((needle) => docsPlain.includes(needle))) {
    ok("src/pages/docs.html: plan limits and marketplace call details are stated");
  }
}

// 4b. Capabilities page carries the listing facts and a real live sample.
const capHtml = read("src/pages/capabilities.html");
if (capHtml !== "") {
  const capPlain = decodeEntities(capHtml.replace(/<[^>]+>/g, " "));
  const needed = ["97", "100 calls a day", "$29 a month", "10,000 calls a day", "300,000 calls a month", "12 seconds", "2026-12-30 22:02:54 PST", "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2"];
  let capMissing = 0;
  for (const needle of needed) {
    if (!capPlain.includes(needle)) {
      fail(`src/pages/capabilities.html: missing required statement \"${needle}\"`);
      capMissing += 1;
    }
  }
  for (const anchor of ['id="pricing"', 'id="sample"']) {
    if (!capHtml.includes(anchor)) {
      fail(`src/pages/capabilities.html: missing anchor ${anchor}`);
      capMissing += 1;
    }
  }
  const capMatch = /<pre id="capability-sample">([\s\S]*?)<\/pre>/.exec(capHtml);
  if (capMatch === null) {
    fail("src/pages/capabilities.html: the real sample response block is missing");
    capMissing += 1;
  } else {
    try {
      const sample = JSON.parse(decodeEntities(capMatch[1]));
      const data = sample.data;
      const usage = sample.usage;
      const checks = [
        data?.schema === "aave-health-feed/v1",
        data?.block === "26748350",
        data?.rpcHost === "https://mainnet.gateway.tenderly.co",
        data?.counts?.watchlistSize === 97,
        data?.counts?.withDebt === 81,
        data?.counts?.zeroDebt === 16,
        data?.counts?.hot === 18,
        Array.isArray(data?.accounts) && data.accounts.length === 2,
        data?.accounts?.[0]?.healthFactor === "1.000912728895206783",
        data?.accounts?.[0]?.bonusUsd === "183066.2120080245",
        Array.isArray(data?.zeroDebtAddresses) && data.zeroDebtAddresses.length === 16,
        typeof data?.readAtCalifornia === "string" && data.readAtCalifornia === "2026-12-30 22:02:54 PST",
        usage?.dailyLimit === 100 && usage?.plan === "free",
      ];
      if (checks.every(Boolean)) ok("src/pages/capabilities.html: real live sample parses and matches the read at 2026-12-30 22:02:54 PST");
      else fail("src/pages/capabilities.html: sample response JSON does not match the live read of 2026-12-30 22:02:54 PST");
    } catch (error) {
      fail(`src/pages/capabilities.html: sample response is not valid JSON (${error instanceof Error ? error.message : "parse error"})`);
    }
  }
  if (capMissing === 0) ok("src/pages/capabilities.html: account count, fields, cadence, pricing and live sample are stated with anchors");
}

// 4c. Pricing page states the purpose, plans and limits, and links to the docs.
const pricingHtml = read("src/pages/pricing.html");
if (pricingHtml !== "") {
  const pricingPlain = decodeEntities(pricingHtml.replace(/<[^>]+>/g, " "));
  const needed = [
    "Purpose:",
    "live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, $29/month for 300,000 units",
    "100 calls a day",
    "$29 a month",
    "300,000 units",
    "100,000 metered calls a day",
    "/docs",
    "/pricing",
    "/health",
  ];
  let pricingMissing = 0;
  for (const needle of needed) {
    if (!pricingPlain.includes(needle)) {
      fail(`src/pages/pricing.html: missing required statement \"${needle}\"`);
      pricingMissing += 1;
    }
  }
  if (!pricingHtml.includes('id="purpose"')) {
    fail("src/pages/pricing.html: missing purpose anchor");
    pricingMissing += 1;
  }
  if (pricingMissing === 0) ok("src/pages/pricing.html: purpose statement, plans, limits and docs links are present");
}
for (const file of ["src/pages/home.html", "src/pages/capabilities.html"]) {
  const html = read(file);
  if (html === "" || !html.includes("live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, $29/month for 300,000 units")) {
    fail(`${file}: missing the purpose statement`);
  } else if (!html.includes('href="/pricing"')) {
    fail(`${file}: missing a link to /pricing`);
  } else {
    ok(`${file}: purpose statement is shown and links to /pricing`);
  }
}

// 5. OpenAPI spec is valid JSON and exposes both endpoints.
const specText = read("openapi.json");
if (specText !== "") {
  try {
    const spec = JSON.parse(specText);
    const hasPaths = Boolean(spec.paths?.["/v1/health"]?.get) && Boolean(spec.paths?.["/v1/health/{address}"]?.get);
    const hasAuth = spec.components?.securitySchemes?.ApiKeyAuth?.name === "X-API-Key";
    const hasFields = ["healthFactor", "totalDebtUsd", "bonusUsd", "belowOne", "hot", "liquidationBonusBps"].every((field) =>
      spec.components?.schemas?.AccountHealth?.properties?.[field] !== undefined,
    );
    if (hasPaths && hasAuth && hasFields) ok("openapi.json: both endpoints, API key scheme and account fields are present");
    else fail("openapi.json: missing endpoint, security scheme or account field");
  } catch (error) {
    fail(`openapi.json: invalid JSON (${error instanceof Error ? error.message : "parse error"})`);
  }
}

// 6. Listing content carries every required part.
const listing = read("listing/api-market.md");
if (listing !== "") {
  const sections = ["## Title", "## Subtitle", "## Categories", "## Long description", "## Plan names and prices", "## Free tier terms", "## Example response"];
  let allPresent = true;
  for (const section of sections) {
    if (!listing.includes(section)) {
      fail(`listing/api-market.md: missing section "${section}"`);
      allPresent = false;
    }
  }
  const subtitle = /## Subtitle\n\n([^\n]+)/.exec(listing)?.[1] ?? "";
  if (subtitle.length === 0 || subtitle.length > 160) fail(`listing/api-market.md: subtitle must be 1 to 160 characters, got ${subtitle.length}`);
  for (const needle of ["$29", "300,000", "700", "100 calls a day", "100,000"]) {
    if (!listing.includes(needle)) fail(`listing/api-market.md: missing required term "${needle}"`);
  }
  if (allPresent) ok("listing/api-market.md: title, subtitle, categories, description, plans, free tier terms and example are present");
}
const rapid = read("listing/rapidapi.md");
if (rapid !== "" && !rapid.includes("25%")) fail("listing/rapidapi.md: must name the 25% RapidAPI fee");
if (rapid !== "") ok("listing/rapidapi.md: secondary listing content is present");

// 7. Required research, payout, deploy and remaining-items documents exist and cite sources.
for (const file of ["docs/MARKETPLACE-RESEARCH.md", "docs/PAYOUT.md", "docs/DEPLOY.md", "docs/REMAINING.md", "docs/REVENUE.md", "README.md"]) {
  const text = read(file);
  if (text === "") continue;
  if (!/https:\/\//.test(text)) fail(`${file}: no source link found`);
  else ok(`${file}: present with source links`);
}
const research = read("docs/MARKETPLACE-RESEARCH.md");
if (research !== "") {
  for (const url of [
    "https://api.market/seller",
    "https://docs.api.market/seller-docs/adding-payout-details.md",
    "https://docs.api.market/seller-docs/what-is-a-pricing-plan.md",
    "https://docs.api.market/seller-docs/submitting-for-review.md",
    "https://docs.rapidapi.com/docs/payouts-and-finance.md",
    "https://developers.cloudflare.com/workers/platform/limits/",
    "https://developers.cloudflare.com/d1/platform/pricing/",
  ]) {
    if (!research.includes(url)) fail(`docs/MARKETPLACE-RESEARCH.md: missing source ${url}`);
  }
  if (!research.includes("PST")) fail("docs/MARKETPLACE-RESEARCH.md: read times must be in California time (PST)");
  else ok("docs/MARKETPLACE-RESEARCH.md: every fee and limit source is cited with read time");
}

// 8. No secret-shaped strings in pages, listings or docs.
const secretPattern = /(ahk_[A-Za-z0-9_-]{40,}|service_role|SUPABASE_SERVICE|eyJhbGciOi)/;
for (const file of [...pageFiles, "listing/api-market.md", "listing/rapidapi.md", "listing/publicapis.md", "listing/apis-io.md", "listing/qveris.md", "listing/shibui.md", "listing/roic.md", "listing/public-apis-org.md", "listing/public-api-lists.md", "listing/apis-guru.md", "docs/MARKETPLACE-RESEARCH.md", "docs/LISTING-SITES.md", "docs/PAYOUT.md", "docs/DEPLOY.md", "docs/REMAINING.md", "docs/REVENUE.md", "README.md"]) {
  const text = read(file);
  if (text === "") continue;
  if (secretPattern.test(text)) fail(`${file}: contains a secret-shaped string`);
}
ok("no secret-shaped strings in pages, listings or docs");

// 9. One listing file per place, each with a source link and a California read time.
const placeFiles = {
  "listing/api-market.md": ["api.market/seller", "Submission status", "listing/assets/logo.png"],
  "listing/publicapis.md": ["marcelscruz/public-apis", "Custom domain required", "Custom domain", "`apiKey`", "## Exact entry", "Finance"],
  "listing/apis-io.md": ["apis.io/add", "api-search/inbox", "apis.json"],
  "listing/qveris.md": ["support@qveris.ai", "## Email draft"],
  "listing/shibui.md": ["cannot list", "No submission route exists"],
  "listing/roic.md": ["cannot list", "No submission route exists"],
  "listing/public-apis-org.md": ["public-apis/public-apis", "pull/11302", "`apiKey`", "## Exact row submitted"],
  "listing/public-api-lists.md": ["public-api-lists/public-api-lists", "pull/1339", "`apiKey`", "## Exact row submitted"],
  "listing/apis-guru.md": ["APIs-guru/openapi-directory", "issues/5802", "**Official**: true", "## Exact issue posted"],
};
let placeProblems = 0;
for (const [file, needles] of Object.entries(placeFiles)) {
  const text = read(file);
  if (text === "") {
    placeProblems += 1;
    continue;
  }
  if (!text.includes("PST")) {
    fail(`${file}: missing California read time (PST)`);
    placeProblems += 1;
  }
  if (!/https:\/\//.test(text)) {
    fail(`${file}: missing source link`);
    placeProblems += 1;
  }
  for (const needle of needles) {
    if (!text.includes(needle)) {
      fail(`${file}: missing required text \"${needle}\"`);
      placeProblems += 1;
    }
  }
}
if (placeProblems === 0) ok(`listing/: ${Object.keys(placeFiles).length} place files each cite a source URL and a PST read time`);

// 10. The six-link research page names all six links with California read times.
const sites = read("docs/LISTING-SITES.md");
if (sites !== "") {
  let missing = 0;
  for (const url of [
    "https://qveris.ai/guides/free-earnings-api",
    "https://shibui.finance/guide-financial-data-api",
    "https://api.market/",
    "https://apis.io/apis/revenue-io/revenue-io-api/",
    "https://www.roic.ai/api",
    "https://publicapis.dev/",
  ]) {
    if (!sites.includes(url)) {
      fail(`docs/LISTING-SITES.md: missing link ${url}`);
      missing += 1;
    }
  }
  if (!sites.includes("PST")) {
    fail("docs/LISTING-SITES.md: missing California read time (PST)");
    missing += 1;
  }
  if (missing === 0) ok("docs/LISTING-SITES.md: all six links are named with PST read times");
}

// 11. The apis.json profile is valid JSON and matches the OpenAPI host.
const apisProfile = read("apis.json");
if (apisProfile !== "") {
  try {
    const profile = JSON.parse(apisProfile);
    const spec = JSON.parse(specText === "" ? "{}" : specText);
    const api = profile.apis?.[0];
    const props = Array.isArray(api?.properties) ? api.properties : [];
    const hostOk = typeof api?.baseURL === "string" && api.baseURL === spec?.servers?.[0]?.url;
    const openapiOk = props.some((p) => p?.type === "OpenAPI" && typeof p?.url === "string" && p.url === `${api.baseURL}/openapi.json`);
    const docsOk = props.some((p) => p?.type === "Documentation" && typeof p?.url === "string" && p.url === `${api.baseURL}/docs`);
    const propOf = (type) => props.find((p) => p?.type === type);
    const capsOk = propOf("Capabilities")?.url === `${api.baseURL}/capabilities`;
    const pricingUrlOk = propOf("Pricing")?.url === `${api.baseURL}/pricing`;
    const statusOk = propOf("Status")?.url === `${api.baseURL}/health`;
    const authOk = typeof propOf("Authentication")?.description === "string" && propOf("Authentication").description.includes("X-API-Key");
    const pricingOk = typeof propOf("Pricing")?.description === "string" && propOf("Pricing").description.includes("$29") && propOf("Pricing").description.includes("100 calls a day");
    const sampleReqOk = typeof propOf("SampleRequest")?.description === "string" && propOf("SampleRequest").description.includes("curl") && propOf("SampleRequest").description.includes("/v1/health");
    const sampleResOk = typeof propOf("SampleResponse")?.description === "string" && propOf("SampleResponse").description.includes("2026-12-30 22:02:54 PST") && propOf("SampleResponse").description.includes("26748350");
    const commonHas = (type) => Array.isArray(profile.common) && profile.common.some((p) => p?.type === type && typeof p?.url === "string");
    if (typeof profile.name !== "string" || profile.name.length === 0) fail("apis.json: name is missing");
    if (typeof profile.description !== "string" || !profile.description.includes("$29") || !profile.description.includes("100 calls a day")) fail("apis.json: description must state the free and paid pricing");
    if (!hostOk) fail("apis.json: baseURL must match openapi.json servers[0].url");
    if (!openapiOk) fail("apis.json: OpenAPI property must point at /openapi.json on the baseURL");
    if (!docsOk) fail("apis.json: Documentation property must point at /docs on the baseURL");
    if (!capsOk) fail("apis.json: Capabilities property must point at /capabilities on the baseURL");
    if (!pricingUrlOk) fail("apis.json: Pricing property must point at /pricing on the baseURL");
    if (!statusOk) fail("apis.json: Status property must point at /health on the baseURL");
    if (!authOk) fail("apis.json: Authentication property must state the X-API-Key header");
    if (!pricingOk) fail("apis.json: Pricing property must state $29 a month and the free 100 calls a day");
    if (!sampleReqOk) fail("apis.json: SampleRequest property must include a curl request to /v1/health");
    if (!sampleResOk) fail("apis.json: SampleResponse property must cite the live read at 2026-12-30 22:02:54 PST and block 26748350");
    if (!commonHas("Authentication") || !commonHas("Pricing") || !commonHas("Capabilities")) fail("apis.json: common must carry Authentication, Pricing and Capabilities links");
    if (hostOk && openapiOk && docsOk && capsOk && pricingUrlOk && statusOk && authOk && pricingOk && sampleReqOk && sampleResOk) ok("apis.json: valid profile with endpoint, auth, pricing, sample request, sample response, capabilities, pricing page and health links");
  } catch (error) {
    fail(`apis.json: invalid JSON (${error instanceof Error ? error.message : "parse error"})`);
  }
}

// 12. Logo assets exist for the marketplaces and directories.
const svgLogo = read("listing/assets/logo.svg");
if (svgLogo !== "" && !svgLogo.includes("<svg")) fail("listing/assets/logo.svg: not an SVG file");
if (svgLogo.includes("<svg")) ok("listing/assets/logo.svg: present");
if (!existsSync(join(ROOT, "listing/assets/logo.png"))) {
  fail("listing/assets/logo.png: file is missing");
} else {
  const png = readFileSync(join(ROOT, "listing/assets/logo.png"));
  const isPng = png.length > 1000 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47;
  if (!isPng) fail("listing/assets/logo.png: not a PNG file or too small");
  else ok(`listing/assets/logo.png: valid PNG, ${png.length} bytes`);
}

for (const line of passes) console.log(`PASS ${line}`);
for (const line of problems) console.log(`FAIL ${line}`);
console.log(`\ncheck-docs: ${problems.length === 0 ? "ALL PASS" : `${problems.length} FAILED`}`);
process.exit(problems.length === 0 ? 0 : 1);
