// PURPOSE: Operator script that runs model providers for aave-keeper-base.
/**
 * Print the model provider status table: OpenRouter, Groq, Google Gemini,
 * Cloudflare Workers AI and Pollinations Classic API in the fixed fallback
 * order, each as READY, OFF (key missing), FAILED or KEYLESS with its last PT
 * read time.
 *
 *   npm run model:status
 *   npm run model:status -- --json
 *
 * Keys are read only from env by exact name through src/model-fallback.ts and
 * are never printed. Pollinations is KEYLESS: no key at all, model openai-fast
 * only, weak last resort for small text tasks only, never for code edits or
 * money decisions. Read-only: no sign, no send, no file write.
 */
import {
  collectModelStatuses,
  formatModelStatusTable,
  scrubModelValues,
} from '../src/model-fallback.js';
import { loadEnvLayers } from '../src/secrets.js';

async function main(): Promise<void> {
  loadEnvLayers();
  const json = process.argv.slice(2).includes('--json');
  const readAt = new Date();
  const rows = await collectModelStatuses(process.env, { now: () => new Date() });
  if (json) {
    const body = JSON.stringify({ readAtUtc: readAt.toISOString(), readAtPt: rows[0]?.readAtPt, providers: rows }, null, 2);
    console.log(scrubModelValues(body, process.env));
  } else {
    console.log(formatModelStatusTable(rows, { env: process.env, now: readAt }));
  }
  if (rows.some((row) => row.status === 'FAILED')) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const first = error instanceof Error ? (error.message.split('\n')[0] ?? error.name) : String(error);
  console.error(`model providers FAILED: ${scrubModelValues(first, process.env)}`);
  process.exitCode = 1;
});
