#!/usr/bin/env tsx
// PURPOSE: Operator script that runs debt loop for aave-keeper-base.
/**
 * Runs the six-link debt loop check on one confirmed liquidation's evidence and
 * alerts on any break.
 *
 *   npm run debt-loop
 *   npm run debt-loop -- state/debt-loop.json
 *
 * The evidence file holds the six link reads (borrower health, oracle price,
 * liquidation call, swap path, owner credit, gas spent) with source and UTC
 * read times. This command reads no key, sends no transaction and writes no
 * file. Any failed link prints FAILED, tries every configured alert channel and
 * exits 1; all six passing links exit 0.
 */
import { existsSync, readFileSync } from 'node:fs';
import { alertChannelCount, alertConfigFromEnv, sendAlert } from '../src/alerts.js';
import { evaluateDebtLoop, formatDebtLoopReport, type DebtLoopEvidence } from '../src/debt-loop.js';
import { loadEnvLayers } from '../src/secrets.js';
import { colorEnabled, hintLine } from '../src/terminal-style.js';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message.split('\n')[0] ?? error.message : String(error);
}

async function main(): Promise<void> {
  loadEnvLayers();
  const file = process.argv[2] ?? process.env.DEBT_LOOP_FILE ?? 'state/debt-loop.json';
  const color = colorEnabled(process.stdout);

  if (!existsSync(file)) {
    console.error(
      `DEBT LOOP FAILED: evidence file ${file} is missing. After a confirmed liquidation, write the six link reads from the receipt and logs to ${file}.`,
    );
    process.exitCode = 1;
    return;
  }

  let evidence: DebtLoopEvidence;
  try {
    evidence = JSON.parse(readFileSync(file, 'utf8')) as DebtLoopEvidence;
  } catch (error) {
    console.error(`DEBT LOOP FAILED: ${file} is not valid JSON: ${messageOf(error)}`);
    process.exitCode = 1;
    return;
  }

  const verdict = evaluateDebtLoop(evidence);
  for (const line of formatDebtLoopReport(verdict, color)) console.log(line);

  if (verdict.ok) {
    console.log(hintLine('keep the evidence file with the receipt; all six links passed', color));
    return;
  }

  const alert = verdict.alert;
  if (alert === undefined) {
    console.error('DEBT LOOP FAILED: no alert was built for a failed check; refusing to report success');
    process.exitCode = 1;
    return;
  }

  let sent = 0;
  try {
    const config = alertConfigFromEnv();
    const channels = alertChannelCount(config);
    if (channels > 0) {
      await sendAlert(config, {
        level: alert.level,
        message: alert.message,
        meta: { txHash: verdict.txHash, block: verdict.block, failed: verdict.failed, fix: alert.fix },
      });
      sent = channels;
    }
  } catch (error) {
    console.error(`ALERT DELIVERY FAILED: ${messageOf(error)}`);
  }

  if (sent === 0) {
    console.error(
      `ALERT NOT SENT: no alert channel delivered the break. Set ALERT_WEBHOOK_URL, TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID, or ALERT_NTFY_URL + ALERT_NTFY_TOPIC. Fix: ${alert.fix}`,
    );
  } else {
    console.error(`ALERT SENT on ${String(sent)} channel(s): ${alert.message}`);
  }
  console.error(hintLine(alert.fix, color));
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(`DEBT LOOP FAILED: ${messageOf(error)}`);
  process.exitCode = 1;
});
