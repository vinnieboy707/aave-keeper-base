#!/usr/bin/env node
// Regenerate the table in applications/tracker.md from applications/tracker.json.
// Usage: node scripts/sync-tracker-md.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";

const jsonPath = resolve("applications/tracker.json");
const mdPath = resolve("applications/tracker.md");

const out = execSync(`node scripts/check-applications-tracker.mjs --md ${jsonPath}`, { encoding: "utf8" });
const tableLines = out.split("\n").filter((l) => l.trim().startsWith("|"));
if (tableLines.length === 0) {
  console.error("No table generated.");
  process.exit(1);
}

const md = readFileSync(mdPath, "utf8");
const idx = md.indexOf("| # | Name");
if (idx === -1) {
  console.error("Could not find table in tracker.md.");
  process.exit(1);
}
const header = md.slice(0, idx);
const newMd = header + tableLines.join("\n") + "\n";
writeFileSync(mdPath, newMd);
console.log(`Wrote table to ${mdPath} (${tableLines.length} lines).`);
