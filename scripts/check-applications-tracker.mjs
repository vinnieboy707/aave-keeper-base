#!/usr/bin/env node
// Check applications/tracker.json.
// Fails if a tracked item has no deadline, no requirement list or no owner.
// Usage: node scripts/check-applications-tracker.mjs [path-to-tracker.json]
//        node scripts/check-applications-tracker.mjs --md [path]   (also print tracker table markdown)

import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const wantMd = args.includes("--md");
const given = args.find((a) => !a.startsWith("--"));
const path = given || new URL("../applications/tracker.json", import.meta.url).pathname;

let data;
try {
  data = JSON.parse(readFileSync(path, "utf8"));
} catch (err) {
  console.error(`FAIL: cannot read tracker JSON at ${path}: ${err.message}`);
  process.exit(1);
}

const items = data.items;
if (!Array.isArray(items) || items.length === 0) {
  console.error("FAIL: tracker has no items");
  process.exit(1);
}

const STATUS = new Set(["not started", "drafted", "awaiting info", "submitted"]);
const KINDS = new Set(["grant", "job", "outreach", "funding", "form", "doc"]);
const problems = [];
const seen = new Set();

const filled = (v) => typeof v === "string" ? v.trim().length > 0 : Array.isArray(v) ? v.length > 0 : false;

for (const item of items) {
  const id = item.id || "(no id)";
  if (!filled(item.id)) problems.push(`${id}: missing id`);
  if (seen.has(item.id)) problems.push(`${id}: duplicate id`);
  seen.add(item.id);

  if (!filled(item.deadline)) problems.push(`${id}: missing deadline`);
  if (!Array.isArray(item.requirements) || item.requirements.filter((r) => filled(r)).length === 0) {
    problems.push(`${id}: missing requirement list`);
  }
  if (!filled(item.owner)) problems.push(`${id}: missing owner`);

  if (!filled(item.name)) problems.push(`${id}: missing name`);
  if (!filled(item.link)) problems.push(`${id}: missing link`);
  if (!KINDS.has(item.kind)) problems.push(`${id}: kind must be one of ${[...KINDS].join(", ")}`);
  if (!STATUS.has(item.status)) problems.push(`${id}: status must be one of ${[...STATUS].join(", ")}`);
  if (!filled(item.location)) problems.push(`${id}: missing location (where the document or draft lives)`);
  if (!filled(item.submitter)) problems.push(`${id}: missing submitter`);
}

if (problems.length > 0) {
  console.error(`FAIL: ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const byKind = {};
for (const it of items) byKind[it.kind] = (byKind[it.kind] || 0) + 1;
console.log(`PASS: ${items.length} tracked items, each has a deadline, a requirement list and an owner.`);
console.log("Kinds: " + Object.entries(byKind).map(([k, n]) => `${k}=${n}`).join(", "));
const byStatus = {};
for (const it of items) byStatus[it.status] = (byStatus[it.status] || 0) + 1;
console.log("Status: " + Object.entries(byStatus).map(([k, n]) => `${k}=${n}`).join(", "));

if (wantMd) {
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  console.log("\n| # | Name | Kind | Deadline | Status | Owner | Draft / doc location | Fit | Complete |");
  console.log("|---|---|---|---|---|---|---|---|---|");
  items.forEach((it, i) => {
    console.log(`| ${i + 1} | [${esc(it.name)}](${it.link}) | ${it.kind} | ${esc(it.deadline)} | ${esc(it.status)} | ${esc(it.owner)} | ${esc(it.location)} | ${esc(it.score_fit)} | ${esc(it.score_complete)} |`);
  });
}
