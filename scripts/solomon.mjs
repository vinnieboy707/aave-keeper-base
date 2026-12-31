#!/usr/bin/env node
// PURPOSE: Operator script that runs solomon for aave-keeper-base.
/**
 * Solomon pass: read every new error row, write a fix lesson to
 * public.shared_lessons, fill public.known_issues.solomon_feedback_ref and post
 * to the agent boards.
 *
 *   npm run solomon -- --since 2026-12-22T00:00:00Z
 *
 * Needs SUPABASE_URL and a service key in the environment. Without them it
 * prints FAILED and exits 1, and writes nothing. The key is never printed.
 */
import { runSolomon } from '../src/solomon.mjs';

function argValue(name) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) return process.argv[index + 1];
  const match = process.argv.find((part) => part.startsWith(`--${name}=`));
  return match ? match.slice(name.length + 3) : undefined;
}

async function main() {
  const since = argValue('since') ?? process.env.SOLOMON_SINCE?.trim() ?? undefined;
  const now = argValue('now') ?? new Date().toISOString();
  const result = await runSolomon({ since, now });
  if (!result.ok) {
    console.error(`solomon: ${result.reason}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `solomon: read ${result.read} new error row(s) from ${result.table} since ${result.since}; ` +
      `wrote ${result.lessons} lesson(s), ${result.known_issues} known_issues row(s), ` +
      `posted ${result.boards_posted} board row(s), skipped ${result.boards_skipped} already posted`,
  );
  for (const row of result.processed) {
    console.log(`  error ${String(row.error_id)} -> ${row.lesson_ref} (${row.severity}) board ${row.task}`);
  }
  console.log(`solomon: read time ${result.read_at}; no secret printed and no money moved`);
}

main().catch((error) => {
  console.error(`solomon: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
