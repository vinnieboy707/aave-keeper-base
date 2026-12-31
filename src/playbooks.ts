// PURPOSE: Failure playbooks.
/**
 * Failure playbooks.
 *
 * Every failure this system can produce has a written answer *before* it
 * happens: what it means, what the code already did about it, what a human does
 * next, where to click, and whether retrying is safe. The activation runner and
 * the live watcher both classify through this module, so an operator never has
 * to invent a next step at 3am — and the report can print the same text the
 * terminal shows.
 *
 * The catalogue is data, not prose: `classifyFailure` matches in order, most
 * specific first, and always returns something (`unknown` asks for the log line
 * rather than guessing).
 */

export interface PlaybookLink {
  label: string;
  url: string;
}

export interface PlaybookRetry {
  attempts: number;
  backoffMs: number;
  maxBackoffMs: number;
  /** False when a retry could spend money or send a transaction twice. */
  safe: boolean;
}

export interface Playbook {
  code: string;
  title: string;
  /** Lowercase substrings that identify this failure in a message or log line. */
  matches: readonly string[];
  meaning: string;
  /** What the system does without a human: failover, halt, backoff, isolate. */
  automatic: readonly string[];
  /** Ordered human steps. The first one is the one that unblocks. */
  steps: readonly string[];
  links: readonly PlaybookLink[];
  retry: PlaybookRetry;
  /** What keeps running while this is being fixed. */
  stayOnline: string;
}

const BASE = 'https://basescan.org';
const SUPABASE = 'https://supabase.com/dashboard/project/cgahfflzotplqsanetbb';
const BRIDGE = 'https://bridge.base.org/deposit';
const PROVIDERS = 'https://docs.base.org/tools/node-providers';

function retry(attempts: number, backoffMs: number, safe: boolean): PlaybookRetry {
  return { attempts, backoffMs, maxBackoffMs: Math.min(backoffMs * 8, 120_000), safe };
}

export const PLAYBOOKS: readonly Playbook[] = [
  {
    code: 'secret_missing',
    title: 'A required key is not set',
    matches: ['not set', 'requires ai_api_key', 'no alert channel', 'needs private_key', 'no signing source', 'set one'],
    meaning:
      'The step needs a credential that is not in the environment. Nothing was signed and nothing was spent; the step stopped before its first side effect.',
    automatic: [
      'The step is marked blocked, not failed, so its dependents are skipped and every unrelated step still runs.',
      'The missing name is printed without its value and recorded in the activation state file.',
    ],
    steps: [
      'Open Settings -> Project settings -> Secrets (or the local .env, mode 600) and add the named variable.',
      'Start a new turn or restart the shell so the value reaches the process; secrets are read at start, never reloaded mid-run.',
      'Re-run the step with `npm run activate -- --run --from <step>`.',
    ],
    links: [
      { label: 'Open the records dashboard', url: SUPABASE },
      { label: 'Telegram bot token', url: 'https://t.me/BotFather' },
      { label: 'Discord webhook instructions', url: 'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks' },
      { label: 'OpenAI API keys', url: 'https://platform.openai.com/api-keys' },
    ],
    retry: retry(0, 0, true),
    stayOnline: 'The keeper process is untouched; only the step that needed the key is blocked.',
  },
  {
    code: 'secret_rejected',
    title: 'A provider rejected the key',
    matches: ['401', '403', 'unauthorized', 'forbidden', 'invalid api key', 'rejected alert'],
    meaning: 'The credential exists but the provider refused it: revoked, mistyped, or issued for another project.',
    automatic: [
      'The call is recorded as a failure with its lane and latency, so the report can show which key failed and when.',
      'A rejected alert channel is not retried in a loop: repeating a 403 mostly locks the credential.',
    ],
    steps: [
      'Confirm which key the failing lane uses, then rotate it at the provider.',
      'Write the new value to Settings -> Project settings -> Secrets; never paste it into chat or a tracked file.',
      'Run `npm run keys:check` to prove the new value is accepted before a step depends on it.',
    ],
    links: [
      { label: 'Base node providers', url: PROVIDERS },
      { label: 'OpenAI API keys', url: 'https://platform.openai.com/api-keys' },
      { label: 'Records dashboard', url: SUPABASE },
    ],
    retry: retry(1, 2_000, true),
    stayOnline: 'Every lane is independent: an AI or alert key failure never stops the keeper from reading chain state.',
  },
  {
    code: 'insufficient_gas',
    title: 'A wallet is below its gas floor',
    matches: ['insufficient funds', 'below', 'short of', 'gas floor', 'min_sign', '0x0 balance', 'nonce 0'],
    meaning:
      'The address cannot pay for the transaction it is about to send. On Base this is the one external item that stops deployment and live signing.',
    automatic: [
      'Preflight reports the exact shortfall against MIN_SIGNER_ETH rather than a generic failure.',
      'The deploy gate refuses to deploy when the deploy would leave the keeper under its floor.',
    ],
    steps: [
      'Bridge or transfer ETH to the address named in the failure (owner for deploy, operator for signing).',
      'Wait for the balance to appear, then run `npm run balance` to read it back from Base.',
      'Re-run the step; the runner re-checks the balance before it spends anything.',
    ],
    links: [
      { label: 'Bridge to Base', url: BRIDGE },
      { label: 'Owner address on Basescan', url: `${BASE}/address/0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` },
      { label: 'Operator address on Basescan', url: `${BASE}/address/0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` },
    ],
    retry: retry(2, 5_000, true),
    stayOnline: 'Nothing is running live yet at this stage; once live, a low balance halts sends but keeps monitoring and alerting.',
  },
  {
    code: 'wrong_chain',
    title: 'The RPC is not Base mainnet',
    matches: ['chain 8453', 'expected 8453', 'wrong chain', 'chain id'],
    meaning: 'The configured RPC answered with a chain id other than 8453. A testnet or a fork would sign the wrong transaction.',
    automatic: [
      'Startup refuses before any read is trusted and exits non-zero; no state is written.',
      'The chain id is printed so the mistake is one line, not a hunt.',
    ],
    steps: [
      'Correct RPC_URL to a Base mainnet endpoint (the first URL in the list is tried first).',
      'Run `npm run preflight` and confirm the line "chain is Base mainnet" passes.',
      'Re-run the step.',
    ],
    links: [{ label: 'Base node providers', url: PROVIDERS }],
    retry: retry(0, 0, false),
    stayOnline: 'This is a startup refusal, so nothing is running to protect; fixing the URL is the whole resolution.',
  },
  {
    code: 'rpc_unreachable',
    title: 'The RPC is unreachable or throttled',
    matches: ['429', 'timeout', 'timed out', 'econnrefused', 'fetch failed', 'rate limit', 'rpc'],
    meaning:
      'The endpoint did not answer in time or refused the request rate. Reads are stale while this lasts, and a stale price is not a reason to send.',
    automatic: [
      'The client fails over to the next URL in RPC_URL on the next attempt.',
      'The runner backs off exponentially (capped at two minutes) and keeps the rest of the ramp moving.',
      'If no endpoint answers, the step is blocked and the audit line records the last successful block.',
    ],
    steps: [
      'Check the provider status page and the key quota for the endpoint.',
      'Add a second provider to RPC_URL so failover has somewhere to go.',
      'Re-run the step; the log window and polling intervals are unchanged by a failover.',
    ],
    links: [
      { label: 'Base node providers', url: PROVIDERS },
      { label: 'Base status', url: 'https://status.base.org' },
    ],
    retry: retry(3, 1_000, true),
    stayOnline: 'Monitoring pauses reads but never signs against stale data; the keeper stays up and keeps trying.',
  },
  {
    code: 'contract_missing',
    title: 'The liquidator contract is not deployed',
    matches: ['flash_liquidator', 'not deployed', 'no contract', 'deploy first'],
    meaning: 'Flash-funding needs an address. Without it the keeper falls back to direct funding, which policy refuses in live mode.',
    automatic: [
      'Preflight reports contract wiring as "deploy first" instead of pretending it passed.',
      'Live mode refuses direct funding while requireFlashFunding is on, so it cannot silently trade with working capital.',
    ],
    steps: [
      'Fund the owner address, then run `npm run deploy:contract -- --confirm` from the cold owner key.',
      'Run `npm run verify:contract -- --address <address>` and confirm the source matches.',
      'Put the address in FLASH_LIQUIDATOR, then re-run the step.',
    ],
    links: [
      { label: 'Owner address on Basescan', url: `${BASE}/address/0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` },
      { label: 'Foundry book', url: 'https://book.getfoundry.sh/' },
    ],
    retry: retry(0, 0, false),
    stayOnline: 'Dry-run monitoring continues against real Base state; only sends wait for an address.',
  },
  {
    code: 'operator_not_authorised',
    title: 'The keeper key has no on-chain authority',
    matches: ['operator', 'not authorised', 'not authorized', 'keeper authorised'],
    meaning: 'The contract does not recognise the hot key as its operator, so a signed liquidation would revert.',
    automatic: [
      'Deploy sets the operator in the same transaction, so this normally cannot happen after a clean deploy.',
      'Preflight reads `operator()` back from the contract and fails the row rather than trusting the deploy receipt.',
    ],
    steps: [
      'Compare the address printed by preflight with OPERATOR_ADDRESS.',
      'From the owner key, call setOperator with the operator address (the runbook has the exact step).',
      'Re-run preflight and confirm "keeper authorised" passes.',
    ],
    links: [{ label: 'Contract on Basescan', url: BASE }],
    retry: retry(0, 0, false),
    stayOnline: 'Reads and alerts keep working; sends stay refused until authority matches.',
  },
  {
    code: 'keystore_locked',
    title: 'The keystore will not open',
    matches: ['keystore', 'password', 'mac', 'decrypt', 'mode 600', 'owner-only'],
    meaning:
      'The signing key is encrypted and could not be opened with the supplied password, or the file permissions are wider than owner-only.',
    automatic: [
      'A keystore readable by another local user is refused before decryption is attempted.',
      'A decrypted address that differs from OPERATOR_ADDRESS is refused before a wallet exists.',
    ],
    steps: [
      'Fix permissions: `chmod 600 <keystore>` and `chmod 600 <password file>`.',
      'Confirm the password file is the one that encrypted this keystore.',
      'Re-run `npm run keys:check`; it names the failing check without printing the key.',
    ],
    links: [{ label: 'Foundry keystore guide', url: 'https://book.getfoundry.sh/reference/cli/cast/wallet' }],
    retry: retry(0, 0, false),
    stayOnline: 'No live process exists without a signer; the monitoring steps do not need one.',
  },
  {
    code: 'alert_channel_missing',
    title: 'No alert channel is configured',
    matches: ['alert channel', 'no channel', 'webhook', 'telegram_chat_id', 'telegram_bot_token'],
    meaning:
      'The definition of done requires a human to be told for start, send, failure and halt. With no channel, silence is indistinguishable from a quiet market.',
    automatic: [
      'A half-configured channel (token without chat id) is refused at startup instead of silently dropping messages.',
      'Delivery is attempted once per event with an eight-second timeout; the audit line is written before the alert.',
    ],
    steps: [
      'Create a Telegram bot with @BotFather, or copy a Discord webhook URL from Server Settings -> Integrations.',
      'Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID, or ALERT_WEBHOOK_URL, in Settings -> Project settings -> Secrets.',
      'Run `npm run ready` and confirm the alert row is PASS, then send one test event.',
    ],
    links: [
      { label: 'Create a Telegram bot', url: 'https://t.me/BotFather' },
      { label: 'Discord webhooks', url: 'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks' },
    ],
    retry: retry(0, 0, true),
    stayOnline: 'The keeper runs; it just cannot tell you. That is a readiness failure, not a runtime one.',
  },
  {
    code: 'db_unreachable',
    title: 'The records mirror is unreachable',
    matches: ['database_url', 'postgres', 'relation does not exist', 'schema is missing', 'statement timeout'],
    meaning:
      'The mirror is off the send path, so this never blocks a liquidation. It does block monitoring, findings and the weekly report numbers.',
    automatic: [
      'The keeper never opens the database, so a mirror outage cannot affect a send.',
      'A per-statement timeout fails the sync job instead of holding the connection open.',
    ],
    steps: [
      'Confirm DATABASE_URL points at the project you mean and that the database is awake.',
      'Run `npm run db:migrate -- --confirm` if the keeper schema is missing.',
      'Run `npm run db:sync` then `npm run ops:monitor` and read the finding count.',
    ],
    links: [{ label: 'Records dashboard', url: SUPABASE }],
    retry: retry(2, 3_000, true),
    stayOnline: 'The local hash-chained audit log stays the authority; nothing about a send depends on Postgres.',
  },
  {
    code: 'audit_chain_broken',
    title: 'The audit chain does not verify',
    matches: ['audit', 'chain broken', 'seq', 'hash mismatch', 'tamper'],
    meaning:
      'A line was edited, deleted or reordered, or the file was truncated. Tamper evidence is the point: a broken chain must stop the trust, not be repaired in place.',
    automatic: [
      '`npm run audit:verify` fails non-zero and names the first bad sequence number.',
      'The keeper refuses to append to a chain it cannot verify.',
    ],
    steps: [
      'Copy logs/audit.jsonl aside byte-for-byte before touching anything; the copy is the evidence.',
      'Find the first bad seq, then compare with the off-host copy for that day.',
      'Seal the damaged file with `npm run audit:seal` only after the copy exists, and record the incident.',
    ],
    links: [{ label: 'Records dashboard', url: SUPABASE }],
    retry: retry(0, 0, false),
    stayOnline: 'Reads continue, but no new money decision is recorded into a chain that cannot be trusted.',
  },
  {
    code: 'policy_refusal',
    title: 'Policy refused the trade',
    matches: ['policy', 'refus', 'max', 'exceeds', 'below min', 'not allowed', 'sanctioned'],
    meaning:
      'A money rule said no: size, budget, gas, health factor, bonus, slippage, asset allowlist or sanctions. This is the system working, not failing.',
    automatic: [
      'The refusal is written to the audit chain with the rule name and the value that breached it.',
      'The keeper keeps scanning; a refused candidate does not halt it.',
    ],
    steps: [
      'Read the rule name in the audit line and the limit it compared against in policy.json.',
      'If the limit is wrong for the market, change policy.json deliberately and re-run `npm run verify`; never widen it in code.',
      'If the limit is right, nothing to do: the refusal is the correct outcome.',
    ],
    links: [{ label: 'Aave V3 documentation', url: 'https://aave.com/docs/aave-v3/overview' }],
    retry: retry(0, 0, false),
    stayOnline: 'Scanning continues at the configured poll interval; a refusal costs one decision, not the process.',
  },
  {
    code: 'gate_failed',
    title: 'A repository gate failed',
    matches: ['verify', 'strict', 'criticality', 'layout', 'controls', 'typecheck', 'test'],
    meaning:
      'The tree is internally inconsistent: a test, a type, a control anchor, a tier, a link or a generated doc does not match the code. Nothing external is involved.',
    automatic: [
      '`npm run verify` stops at the first failing gate and exits non-zero; later gates do not run on an unproven tree.',
      'The failing gate prints the file and line it objected to.',
    ],
    steps: [
      'Read the first failure line, not the last: later gates are skipped, so a cascade is not the problem.',
      'Fix the cause in the code or the ledger; never lower a threshold to make the gate pass.',
      'Re-run the single failing gate, then `npm run verify` end to end.',
    ],
    links: [],
    retry: retry(0, 0, false),
    stayOnline: 'This runs before anything live; a failed gate is a stop sign, which is the design.',
  },
  {
    code: 'unknown',
    title: 'Unclassified failure',
    matches: [],
    meaning:
      'The message did not match a known pattern. The system still recorded it, and the step it belonged to is marked failed rather than guessed at.',
    automatic: [
      'The full message is written to the activation state and to the audit chain; the step and its dependents are isolated.',
      'No retry is attempted on an unknown failure, because repeating an unexplained action is how a small fault becomes an incident.',
    ],
    steps: [
      'Read the recorded message and the step it came from with `npm run activate -- --status`.',
      'Reproduce the single step with `npm run activate -- --run --only <step>` and capture the output.',
      'Add a playbook for it once the cause is known, so the next occurrence is a known failure.',
    ],
    links: [],
    retry: retry(0, 0, false),
    stayOnline: 'Every unrelated step keeps its state; a ramp resumes from the failed step, not from the beginning.',
  },
];

/** The catalogue entry for a code, or `unknown`. Never returns undefined. */
export function playbook(code: string): Playbook {
  const found = PLAYBOOKS.find((entry) => entry.code === code);
  if (found !== undefined) return found;
  const fallback = PLAYBOOKS.find((entry) => entry.code === 'unknown');
  if (fallback === undefined) throw new Error('the playbook catalogue has no unknown entry');
  return fallback;
}

/**
 * Classifies a failure message by the most specific matching phrase, so
 * "the keeper schema is missing" is a database problem rather than a missing
 * key. Ties go to the earlier entry in the catalogue; `unknown` is the fallback.
 */
export function classifyFailure(message: string): Playbook {
  const text = message.toLowerCase();
  let best: { entry: Playbook; score: number } | undefined;
  for (const entry of PLAYBOOKS) {
    for (const needle of entry.matches) {
      if (!text.includes(needle)) continue;
      if (best === undefined || needle.length > best.score) best = { entry, score: needle.length };
    }
  }
  return best?.entry ?? playbook('unknown');
}

/** Terminal rendering: meaning, what already happened, then what to do. */
export function renderPlaybook(entry: Playbook, indent = ''): string {
  const lines = [
    `${indent}${entry.code} — ${entry.title}`,
    `${indent}  what it means: ${entry.meaning}`,
    `${indent}  already handled: ${entry.automatic.join(' ')}`,
    ...entry.steps.map((step, index) => `${indent}  ${index + 1}. ${step}`),
    `${indent}  while you fix it: ${entry.stayOnline}`,
  ];
  if (entry.links.length > 0) lines.push(`${indent}  links: ${entry.links.map((link) => `${link.label} <${link.url}>`).join(', ')}`);
  if (entry.retry.safe && entry.retry.attempts > 0) {
    lines.push(`${indent}  retry: up to ${entry.retry.attempts} automatic attempt(s), starting at ${entry.retry.backoffMs} ms`);
  } else {
    lines.push(`${indent}  retry: not automatic — a human decides when to run this again`);
  }
  return lines.join('\n');
}
