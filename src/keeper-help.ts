// PURPOSE: The phone keeper's guide: commands, daily checks, hints and the guided menu.
/**
 * The phone keeper's guide: commands, daily checks, hints and the guided menu.
 *
 * Everything here is pure text so the help can be checked without a terminal
 * and without touching the network or any key. `keeper help` prints all of it;
 * `keeper guide` opens the numbered menu in a terminal and prints the same list
 * in a pipe.
 */
import { hintLine, sectionHeader, styleText } from './terminal-style.js';

export interface HelpCommand {
  readonly name: string;
  readonly summary: string;
}

export interface KeeperSituation {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly commands: readonly string[];
}

export const KEEPER_HELP_COMMANDS: readonly HelpCommand[] = [
  { name: 'keeper help', summary: 'Show this guide: commands, checks, hints and safety.' },
  { name: 'keeper guide', summary: 'Open the guided menu of next steps and hints.' },
  { name: 'keeper status', summary: 'Up or down, chain and block, operator, readiness, live blockers.' },
  { name: 'keeper logs [dry|live]', summary: 'Last 30 log lines, colored and aligned for the phone.' },
  { name: 'keeper start', summary: 'Start the mainnet keeper in DRY_RUN=true; signs nothing.' },
  { name: 'keeper live', summary: 'Start live only after readiness PASS 40/40 and a funded operator.' },
  { name: 'keeper stop', summary: 'Stop the keeper cleanly and wait for state/keeper.lock to release.' },
  { name: 'keeper rotate-operator', summary: 'Owner step: set the contract operator; --dry-run signs nothing.' },
  { name: 'keeper allow-paths', summary: 'Owner step: allow the mainnet swap paths; --dry-run signs nothing.' },
  { name: 'keeper save-owner-keystore', summary: 'Save the owner key once as an encrypted keystore; nothing is printed.' },
];

export const DAILY_COMMANDS: readonly HelpCommand[] = [
  { name: 'npm run ready', summary: 'Run all 40 readiness checks; signs nothing.' },
  { name: 'npm run preflight', summary: 'Print every PASS/FAIL readiness row with its reason.' },
  { name: 'npm run gate:100', summary: 'Check the 100-send money gate before a live run.' },
  { name: 'npm run replay', summary: 'Replay current opportunities without sending a transaction.' },
  { name: 'npm run report', summary: 'Print the execution report and the roll.' },
  { name: 'npm run status:mainnet', summary: 'Print the one-page mainnet status snapshot.' },
  { name: 'npm run once', summary: 'Run one dry pass and exit; signs nothing.' },
  { name: 'npm run verify', summary: 'Run all repository checks: types, tests, docs and gates.' },
];

export const KEEPER_SITUATIONS: readonly KeeperSituation[] = [
  {
    id: 'readiness-failed',
    title: 'Readiness fails',
    hint: 'Fix each FAIL row from "npm run ready", then run the gate again before keeping live.',
    commands: ['npm run preflight', 'npm run ready', 'keeper live'],
  },
  {
    id: 'stale-lock',
    title: 'Lock is stale',
    hint: 'The pid in state/keeper.lock is dead; the next "keeper start" replaces it. Do not delete a lock while a keeper runs.',
    commands: ['keeper status', 'keeper start'],
  },
  {
    id: 'keeper-stopped',
    title: 'Keeper is stopped',
    hint: 'Start a dry run, or fix readiness and run live. Read "keeper logs" to see why it stopped.',
    commands: ['keeper start', 'keeper live', 'keeper logs'],
  },
  {
    id: 'live-blocked',
    title: 'Live mode is blocked',
    hint: 'Read the BLOCKED reason in "keeper status", fix it, then run "keeper live" again.',
    commands: ['keeper status', 'npm run ready'],
  },
  {
    id: 'keeper-running',
    title: 'Keeper is already running',
    hint: 'One keeper per key. Stop it cleanly before starting another.',
    commands: ['keeper status', 'keeper stop'],
  },
  {
    id: 'low-operator-balance',
    title: 'Operator balance is low',
    hint: 'Top up the operator address to at least the 0.005 ETH signer floor, then recheck.',
    commands: ['keeper status'],
  },
  {
    id: 'wrong-operator',
    title: 'Operator is not the target',
    hint: 'Run the owner step in dry run first, then for real with the owner key or keystore.',
    commands: ['keeper rotate-operator --dry-run', 'keeper rotate-operator', 'keeper status'],
  },
  {
    id: 'no-log-yet',
    title: 'No log file yet',
    hint: 'Start the keeper once; it writes logs/keeper-dry.log or logs/keeper-live.log.',
    commands: ['keeper start', 'keeper logs'],
  },
  {
    id: 'no-color',
    title: 'Plain output without color',
    hint: 'Color turns off by itself in pipes and log files. Set NO_COLOR=1 to turn it off in a terminal.',
    commands: ['NO_COLOR=1 keeper status', 'NO_COLOR=1 keeper logs'],
  },
];

const NAME_WIDTH = 28;

function commandLines(commands: readonly HelpCommand[], color: boolean): string[] {
  return commands.map(
    (command) => `  ${styleText(command.name.padEnd(NAME_WIDTH), 'info', color)} ${command.summary}`,
  );
}

/** The full `keeper help` page. Color is applied only when color is true. */
export function renderHelp(color: boolean): string {
  const lines: string[] = [];
  lines.push(sectionHeader('KEEPER HELP — PHONE MAINNET KEEPER (CHAIN 1)', color));
  lines.push('');
  lines.push(styleText('Quick start', 'header', color));
  lines.push(`  ${styleText('keeper status', 'info', color)}   check state and live blockers`);
  lines.push(`  ${styleText('keeper start', 'info', color)}    start a dry run (signs nothing)`);
  lines.push(`  ${styleText('keeper logs', 'info', color)}     read the last 30 log lines`);
  lines.push(`  ${styleText('keeper guide', 'info', color)}    open the guided menu and hints`);
  lines.push('');
  lines.push(styleText('Commands', 'header', color));
  lines.push(...commandLines(KEEPER_HELP_COMMANDS, color));
  lines.push('');
  lines.push(styleText('Checks and tools (npm run)', 'header', color));
  lines.push(...commandLines(DAILY_COMMANDS, color));
  lines.push('');
  lines.push(styleText('Hints: when something is wrong', 'header', color));
  for (const situation of KEEPER_SITUATIONS) {
    lines.push(
      `  ${styleText(situation.title.padEnd(NAME_WIDTH), 'warn', color)} ${situation.hint}`,
    );
    lines.push(`  ${' '.repeat(NAME_WIDTH)} next: ${situation.commands.join('  |  ')}`);
  }
  lines.push('');
  lines.push(styleText('Safety and color', 'header', color));
  lines.push('  keeper start is always a dry run; keeper live needs readiness PASS 40/40 and a funded operator.');
  lines.push('  No key or password is ever printed. Secret-shaped text is redacted before output.');
  lines.push('  Color is on only in a terminal; pipes, log files and CI get plain text. NO_COLOR=1 turns it off.');
  lines.push('  Log files keep the plain timestamp | level | message format; color is added only when shown.');
  return lines.join('\n');
}

export interface GuideChoice {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly commands: readonly string[];
}

export const GUIDE_CHOICES: readonly GuideChoice[] = [
  {
    key: '1',
    label: 'Check the keeper now',
    hint: 'Shows up/down, chain and block, operator, readiness and the live blocker.',
    commands: ['keeper status'],
  },
  {
    key: '2',
    label: 'Read the last 30 log lines',
    hint: 'Colored log tail with a hint; the log file stays plain.',
    commands: ['keeper logs', 'keeper logs live'],
  },
  {
    key: '3',
    label: 'Start a dry run (signs nothing)',
    hint: 'Runs the readiness recheck, then starts DRY_RUN=true.',
    commands: ['keeper start'],
  },
  {
    key: '4',
    label: 'Start live',
    hint: 'Allowed only after readiness PASS 40/40 and a funded operator.',
    commands: ['keeper live'],
  },
  {
    key: '5',
    label: 'Stop the keeper cleanly',
    hint: 'Sends SIGTERM and waits for the lock to release.',
    commands: ['keeper stop'],
  },
  {
    key: '6',
    label: 'Fix readiness',
    hint: 'Print the FAIL rows, fix them, then run the whole gate again.',
    commands: ['npm run preflight', 'npm run ready'],
  },
  {
    key: '7',
    label: 'Lock, logs or live is stuck',
    hint: 'Read status and logs first, then use the matching hint in keeper help.',
    commands: ['keeper status', 'keeper logs', 'keeper help'],
  },
  {
    key: '8',
    label: 'Replay and report (no sending)',
    hint: 'Replay current opportunities and print the execution report.',
    commands: ['npm run replay', 'npm run report'],
  },
];

function guideChoiceLines(choice: GuideChoice, color: boolean): string[] {
  return [
    `  ${styleText(`${choice.key}. ${choice.label}`, 'success', color)}`,
    `     ${choice.hint}`,
    `     ${styleText('run:', 'dim', color)} ${choice.commands.map((command) => styleText(command, 'info', color)).join('  |  ')}`,
  ];
}

/** The menu shown while the terminal waits for a choice. */
export function renderGuideMenu(color: boolean): string {
  const lines: string[] = [];
  lines.push(sectionHeader('KEEPER GUIDE — CHOOSE A NEXT STEP', color));
  lines.push('');
  for (const choice of GUIDE_CHOICES) lines.push(...guideChoiceLines(choice, color));
  lines.push('');
  lines.push(styleText('Type a number and press Enter; q quits. Nothing runs until you run the command shown.', 'dim', color));
  return lines.join('\n');
}

/** One guide choice's hint and commands, or undefined for an unknown key. */
export function guideChoice(key: string, color: boolean): string | undefined {
  const choice = GUIDE_CHOICES.find((entry) => entry.key === key.trim() || entry.label.toLowerCase() === key.trim().toLowerCase());
  if (choice === undefined) return undefined;
  return guideChoiceLines(choice, color).join('\n');
}

/** The whole guide printed in a pipe (non-TTY), so it is still useful without input. */
export function renderGuide(color: boolean): string {
  const lines: string[] = [];
  lines.push(sectionHeader('KEEPER GUIDE — ALL NEXT STEPS', color));
  lines.push('');
  for (const choice of GUIDE_CHOICES) {
    lines.push(...guideChoiceLines(choice, color));
    lines.push('');
  }
  lines.push(hintLine('For the full command list and every situation, run "keeper help".', color));
  return lines.join('\n');
}

export interface StatusHintFacts {
  readonly pidAlive: boolean;
  readonly staleLock: boolean;
  readonly readinessPass: boolean;
  readonly liveBlocked: boolean;
  readonly operatorShort: boolean;
}

/** The one next step shown at the bottom of `keeper status`. */
export function statusHint(facts: StatusHintFacts): string {
  if (facts.staleLock) {
    return 'Lock is stale: the next "keeper start" replaces it. Do not delete state/keeper.lock while a keeper runs.';
  }
  if (!facts.pidAlive && facts.liveBlocked) {
    return 'Keeper is stopped and live is blocked. Run "npm run ready", fix each FAIL row, then "keeper live" (or "keeper start" for a dry run).';
  }
  if (!facts.pidAlive && facts.readinessPass) {
    return 'Keeper is stopped and ready. Run "keeper live" to start it live, or "keeper start" for a dry run.';
  }
  if (!facts.pidAlive) {
    return 'Keeper is stopped. Run "keeper start" for a dry run, or fix readiness and run "keeper live".';
  }
  if (facts.liveBlocked) {
    return 'Keeper is running but live is blocked. Fix the blocker above, use "keeper logs" to follow it, or "keeper stop" to stop it cleanly.';
  }
  if (facts.operatorShort) {
    return 'Keeper is running, but the operator is below the floor. Top up the operator before the next live start.';
  }
  return 'Keeper is running. Run "keeper logs" to follow it, or "keeper stop" to stop it cleanly.';
}

/** The one next step shown at the bottom of `keeper logs`. */
export function logsHint(lines: readonly string[]): string {
  if (lines.length === 0) {
    return 'The log is empty. Run "keeper start" or "keeper live", then "keeper logs" again.';
  }
  const last = lines[lines.length - 1] ?? '';
  if (/\bERROR\b|FAILED|liquidation failed/.test(last)) {
    return 'The last line is an error. Fix the cause, then run "keeper status" and "keeper logs" again.';
  }
  if (/\bWARN\b/.test(last)) {
    return 'The last line is a warning. Run "keeper status" for readiness and live blockers.';
  }
  if (last.includes('keeper starting')) {
    return 'Keeper startup is in the log. Run "keeper status" to check it is up, or "keeper logs" again to follow it.';
  }
  return 'Run "keeper status" for current state, "keeper help" for all commands, or "keeper guide" for hints.';
}

/** Situation lookup used by tests and the help page; undefined for an unknown id. */
export function situationById(id: string): KeeperSituation | undefined {
  return KEEPER_SITUATIONS.find((entry) => entry.id === id);
}
