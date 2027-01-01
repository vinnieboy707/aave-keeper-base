#!/usr/bin/env node
// Check the ClickHouse interview kit.
// Fails if an answer has no source, no honesty note or no question.
// Fails if an answer claims a degree, a year count over the real record, or an invented employer.
// Usage: node scripts/check-interview-kit.mjs

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, isAbsolute } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = process.argv[2];
const kit = arg ? (isAbsolute(arg) ? arg : join(process.cwd(), arg)) : join(root, "applications/interview-kit/clickhouse-console-api");
const problems = [];
console.log(`Checking kit: ${kit}`);

const files = ["README.md", "company-role-brief.md", "technical-topics.md", "question-bank.md", "question-bank.json", "copilot.mjs"];
for (const f of files) {
  if (!existsSync(join(kit, f))) problems.push(`missing file: ${f}`);
}

let bank;
try {
  bank = JSON.parse(readFileSync(join(kit, "question-bank.json"), "utf8"));
} catch (err) {
  console.error(`FAIL: cannot read question-bank.json: ${err.message}`);
  process.exit(1);
}

if (!Array.isArray(bank.answers) || bank.answers.length === 0) problems.push("question bank has no answers");

const IDS = new Set();
const BANNED = [
  { re: /\b(bachelor'?s?|master'?s?|phd|b\.s\.|m\.s\.|degree in|graduated from|university of)\b/i, why: "claims a degree or school" },
  { re: /\b(?:[7-9]|1\d|2\d)\+?\s*years?\b/i, why: "claims a year count above the real record (one role since 2024)" },
  { re: /\b(?:i have|i've|i bring|over|more than)\s+(?:[1-9]|1\d)\+?\s*years?\b/i, why: "claims years of experience the record does not show" },
  { re: /\b(google|meta|facebook|amazon|microsoft|stripe|coinbase|binance|stanford)\b/i, why: "names a company or school not on the record" },
];
const NEG = /\b(not|no|never|cannot|can't|do not|don't|did not|without|will not|does not)\b/;

for (const a of bank.answers) {
  const id = a.id || "(no id)";
  if (!a.id) problems.push(`${id}: missing id`);
  if (IDS.has(a.id)) problems.push(`${id}: duplicate id`);
  IDS.add(a.id);
  for (const field of ["topic", "question", "answer", "source", "honesty"]) {
    if (!a[field] || !String(a[field]).trim()) problems.push(`${id}: missing ${field}`);
  }
  if (!Array.isArray(a.keywords) || a.keywords.length === 0) problems.push(`${id}: missing keywords`);
  // Check each sentence of the answer and the honesty note. The question line may quote
  // the job requirement ("6+ years"), so it is not checked. A claim is allowed only when
  // the same sentence negates it ("I do not have a degree", "I cannot show six years").
  const sentences = [a.answer, a.honesty]
    .join(" ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of sentences) {
    if (NEG.test(s)) continue;
    for (const b of BANNED) {
      const m = s.match(b.re);
      if (m) problems.push(`${id}: ${b.why} -> "${m[0]}" in: ${s.slice(0, 80)}`);
    }
  }
}

// Required honest answers must exist in the bank.
// Use meta.required_ids if present; otherwise fall back to the standard set.
const DEFAULT_REQUIRED = ["years-gap", "large-scale-gap", "education", "employer", "sponsorship-location", "take-home", "ai-help-now"];
const requiredIds = Array.isArray(bank.meta && bank.meta.required_ids) ? bank.meta.required_ids : DEFAULT_REQUIRED;
for (const need of requiredIds) {
  if (!IDS.has(need)) problems.push(`missing required answer id: ${need}`);
}

if (problems.length > 0) {
  console.error(`FAIL: ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`PASS: interview kit has ${bank.answers.length} answers; every answer has a question, a source, a keyword list and an honesty note. No answer claims a degree, an invented employer or a year count over the record.`);
