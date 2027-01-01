#!/usr/bin/env node
// Clone the interview kit template into a new kit directory.
// Usage: node scripts/new-interview-kit.mjs <slug>
import { cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const slug = process.argv[2];
if (!slug) {
  console.error("Usage: node scripts/new-interview-kit.mjs <slug>");
  process.exit(1);
}
const src = resolve("applications/interview-kit/_template");
const dst = resolve("applications/interview-kit", slug);
if (existsSync(dst)) {
  console.error(`Already exists: ${dst}`);
  process.exit(1);
}
cpSync(src, dst, { recursive: true });
console.log(`Created ${dst} from template.`);
console.log("Next steps:");
console.log(`  1. Fill ${dst}/question-bank.json with real facts.`);
console.log(`  2. node ${dst}/copilot.mjs --markdown`);
console.log(`  3. node scripts/check-interview-kit.mjs applications/interview-kit/${slug}`);
