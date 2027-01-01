#!/usr/bin/env node
// Run the interview-kit check on every kit under applications/interview-kit/.
// Usage: node scripts/check-all-interview-kits.mjs
import { readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve("applications/interview-kit");
let failed = 0;
let checked = 0;
for (const name of readdirSync(root)) {
  const dir = join(root, name);
  if (!statSync(dir).isDirectory()) continue;
  if (name.startsWith("_")) continue;
  if (!existsSync(join(dir, "question-bank.json"))) continue;
  checked++;
  console.log(`\n=== ${name} ===`);
  try {
    execFileSync(process.execPath, [resolve("scripts/check-interview-kit.mjs"), dir], { stdio: "inherit" });
  } catch (e) {
    failed++;
  }
}
console.log(`\nChecked ${checked} kit(s). ${failed} failed.`);
if (failed > 0) process.exit(1);
