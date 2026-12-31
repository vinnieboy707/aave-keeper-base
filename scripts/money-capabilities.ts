// PURPOSE: Operator script that runs money capabilities for aave-keeper-base.
/**
 * Money capabilities status (m335, read-only).
 *
 *   npm run money:capabilities
 *   npm run money:capabilities -- --json
 *   npm run money:capabilities -- --send-alerts
 *
 * Prints the five integrated capabilities in expected payout order, the
 * canonical watch summary and oracle flags, the price API status, ranked READY
 * routes if any were supplied (none are supplied by this stage; the pure
 * router is covered by tests), the OPEN register for money, key or contract
 * work, and the money alerts. Keys are read only through src/api-routes.ts and
 * src/alerts.ts; no key value is printed. No sign, no send, no file write.
 * The only network effect is --send-alerts, which needs a configured channel.
 */
import {
  alertChannelCount,
  alertConfigFromEnv,
  sendAlert,
} from '../src/alerts.js';
import {
  collectApiStatuses,
  formatPtTime,
  scrubKeyValues,
} from '../src/api-routes.js';
import {
  buildMoneyCapabilityReport,
  formatCapabilityReport,
  priceAlertStatusFromApiRows,
  watchSummaryFromOutput,
} from '../src/money-capabilities.js';
import { MoneyAlertGate } from '../src/money-alerts.js';
import { loadEnvLayers } from '../src/secrets.js';
import { readWatchOutput } from '../src/watch-output.mjs';

async function main(): Promise<void> {
  loadEnvLayers();
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const sendAlerts = args.includes('--send-alerts');
  const readAt = new Date();
  const readAtPt = formatPtTime(readAt);
  const apiRows = await collectApiStatuses(process.env, { now: () => new Date() });

  let watchOutput: Record<string, unknown>;
  try {
    watchOutput = readWatchOutput(process.cwd());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(scrubKeyValues(`money capabilities FAILED: ${message}`, process.env));
    process.exitCode = 1;
    return;
  }

  const watch = watchSummaryFromOutput(watchOutput);
  const price = priceAlertStatusFromApiRows(apiRows, readAtPt);
  const report = buildMoneyCapabilityReport({ readAtPt, routes: [], watch, price, apiRows });

  if (json) {
    console.log(scrubKeyValues(JSON.stringify(report, null, 2), process.env));
  } else {
    console.log(scrubKeyValues(formatCapabilityReport(report), process.env));
  }

  if (sendAlerts) {
    const cfg = alertConfigFromEnv(process.env);
    if (alertChannelCount(cfg) === 0) {
      console.error(
        'money capabilities FAILED: --send-alerts needs one alert channel: ALERT_WEBHOOK_URL, TELEGRAM_BOT_TOKEN with TELEGRAM_CHAT_ID, or ALERT_NTFY_URL with ALERT_NTFY_TOPIC',
      );
      process.exitCode = 1;
    } else {
      const gate = new MoneyAlertGate();
      const due = gate.due(report.alerts, readAt.getTime());
      for (const alert of due) {
        await sendAlert(cfg, {
          level: alert.level,
          message: `${alert.title}: ${alert.message}${alert.fix === null ? '' : ` | fix: ${alert.fix}`}`,
          meta: { key: alert.key, expectedPayoutUsd: alert.expectedPayoutUsd, readAtPt: alert.readAtPt },
        });
      }
      console.log(`alerts sent: ${due.length} of ${report.alerts.length} (one-shot run; repeat gate applies in a loop)`);
    }
  }

  if (apiRows.some((row) => row.working && row.status === 'FAILED')) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const first = error instanceof Error ? (error.message.split('\n')[0] ?? error.name) : String(error);
  console.error(`money capabilities FAILED: ${scrubKeyValues(first, process.env)}`);
  process.exitCode = 1;
});
