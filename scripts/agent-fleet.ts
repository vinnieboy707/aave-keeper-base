#!/usr/bin/env tsx
// PURPOSE: Operator script that runs agent fleet for aave-keeper-base.
/**
 * Agent fleet CLI: list the agents, list the open queues, post a message, read
 * an inbox or queue, acknowledge with written feedback, and check the wiring.
 * Only `post` and `ack` write; `check` and every read command are read-only.
 * It prints FAILED and exits 1 on any invalid config, store, wiring or stale open
 * message, and exits 0 with a clear OK line when the fleet is sound.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_FLEET_CONFIG_PATH,
  AGENT_FLEET_LOG_PATH,
  AGENT_FLEET_STORE_PATH,
  ackAgentMessage,
  agentInbox,
  agentWebhookEnvelope,
  appendAgentMessage,
  formatAgentFleet,
  freshAgentFleetStore,
  listQueue,
  logLineFor,
  queueDigest,
  validateAgentFleet,
  validateAgentFleetStore,
  validateAgentFleetWiring,
  type AgentFleetConfig,
  type AgentFleetStore,
  type AgentMessageKind,
  type AgentMessageView,
} from '../src/agent-fleet.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function fail(lines: readonly string[]): never {
  for (const line of lines) process.stdout.write(`FAILED ${line}\n`);
  process.exit(1);
}

function loadConfig(): AgentFleetConfig {
  const path = resolve(ROOT, AGENT_FLEET_CONFIG_PATH);
  if (!existsSync(path)) fail([`${AGENT_FLEET_CONFIG_PATH} does not exist`]);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail([`${AGENT_FLEET_CONFIG_PATH} cannot be read as JSON: ${error instanceof Error ? error.message : String(error)}`]);
  }
  const errors = validateAgentFleet(raw);
  if (errors.length > 0) fail(errors);
  return raw as AgentFleetConfig;
}

function option(name: string): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) fail([`--${name} needs a value`]);
  return value;
}

function required(name: string): string {
  const value = option(name);
  if (value === undefined || value.trim() === '') fail([`--${name} is required`]);
  return value;
}

function storePath(): string {
  const override = option('store');
  return resolve(ROOT, override ?? AGENT_FLEET_STORE_PATH);
}

function loadStore(config: AgentFleetConfig): { store: AgentFleetStore; exists: boolean } {
  const path = storePath();
  if (!existsSync(path)) return { store: freshAgentFleetStore(), exists: false };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail([`${path} cannot be read as JSON: ${error instanceof Error ? error.message : String(error)}`]);
  }
  const errors = validateAgentFleetStore(raw, config);
  if (errors.length > 0) fail(errors);
  return { store: raw as AgentFleetStore, exists: true };
}

function saveStore(store: AgentFleetStore): void {
  const path = storePath();
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  writeFileSync(temp, `${JSON.stringify(store, null, 2)}\n`);
  renameSync(temp, path);
}

function appendLog(line: string): void {
  const override = option('log');
  const path = resolve(ROOT, override ?? AGENT_FLEET_LOG_PATH);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, line);
}

function printView(view: AgentMessageView): void {
  const m = view.message;
  process.stdout.write(
    `${m.id} [${m.queue}] ${m.kind} from=${m.from} to=${m.to.join(',')} status=${view.status} pending=${view.pending.join(',') || 'none'} at=${m.at}\n`,
  );
  if (m.subject !== undefined) process.stdout.write(`  subject: ${m.subject}\n`);
  if (m.task !== undefined) process.stdout.write(`  task: ${m.task}\n`);
  process.stdout.write(`  ${m.body}\n`);
  for (const ack of view.ackedBy) process.stdout.write(`  ack ${ack}\n`);
}

function checkFleet(config: AgentFleetConfig): void {
  let pkg: unknown;
  try {
    pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  } catch (error) {
    fail([`package.json cannot be read as JSON: ${error instanceof Error ? error.message : String(error)}`]);
  }
  if (typeof pkg !== 'object' || pkg === null || !('scripts' in pkg) || typeof pkg.scripts !== 'object' || pkg.scripts === null) {
    fail(['package.json has no scripts object']);
  }
  const scripts = Object.keys(pkg.scripts as Record<string, unknown>);
  const wiring = validateAgentFleetWiring(config, { scripts, fileExists: (path) => existsSync(resolve(ROOT, path)) });
  if (wiring.length > 0) fail(wiring);
  const { store, exists } = loadStore(config);
  const digest = queueDigest(store, config);
  if (!digest.ok) {
    fail([
      `${digest.stale.length} open message(s) are older than 15 minutes with missing feedback; the queue is silent`,
      ...digest.stale.map((view) => `${view.message.id} [${view.message.queue}] pending=${view.pending.join(',') || 'none'} at=${view.message.at}`),
    ]);
  }
  process.stdout.write(
    `OK agent fleet: ${config.agents.length} agents, ${config.queues.length} queues all open to all agents, ${config.webhooks.length} webhook events wired, ${digest.total} message(s), ${digest.open} open, ${digest.stale.length} stale${exists ? '' : ' (no stored message yet)'}\n`,
  );
}

function main(): void {
  const args = process.argv.slice(2);
  const command = args[0] ?? 'agents';
  const config = loadConfig();

  if (args.includes('--json') && command === 'agents') {
    process.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
    return;
  }

  if (command === 'agents' || command === 'queues') {
    if (command === 'queues') {
      process.stdout.write(`${config.queues.length} queues, each open to all ${config.agents.length} agents:\n`);
      for (const queue of config.queues) {
        process.stdout.write(`- ${queue.id}: ${queue.name}: ${queue.purpose} (openTo=${queue.openTo.join(',')}, feedbackRequired=${String(queue.feedbackRequired)}, log=${queue.log})\n`);
      }
      return;
    }
    process.stdout.write(`${formatAgentFleet(config)}\n`);
    return;
  }

  if (command === 'check') {
    checkFleet(config);
    return;
  }

  if (command === 'post') {
    const { store } = loadStore(config);
    const from = required('from');
    const toRaw = required('to');
    const to = toRaw === 'all' ? 'all' : toRaw.split(',').map((item) => item.trim()).filter((item) => item !== '');
    const kind = required('kind') as AgentMessageKind;
    const queue = required('queue');
    const body = required('body');
    let message;
    try {
      message = appendAgentMessage(store, config, {
        queue,
        from,
        to,
        kind,
        body,
        ...(option('subject') === undefined ? {} : { subject: option('subject') }),
        ...(option('task') === undefined ? {} : { task: option('task') }),
      });
    } catch (error) {
      fail([error instanceof Error ? error.message : String(error)]);
    }
    saveStore(store);
    appendLog(logLineFor('message', message));
    process.stdout.write(`${message.id} posted to ${message.queue} from ${message.from} to ${message.to.join(',')}\n`);
    process.stdout.write(`webhook: ${JSON.stringify(agentWebhookEnvelope(message))}\n`);
    return;
  }

  if (command === 'list') {
    const { store } = loadStore(config);
    const queue = required('queue');
    const from = option('from');
    const unreadFor = option('unread-for');
    let views: AgentMessageView[];
    try {
      views = listQueue(store, config, queue, {
        ...(from === undefined ? {} : { from }),
        ...(unreadFor === undefined ? {} : { unreadFor }),
      });
    } catch (error) {
      fail([error instanceof Error ? error.message : String(error)]);
    }
    if (views.length === 0) process.stdout.write(`OK no messages in ${queue}\n`);
    for (const view of views) printView(view);
    return;
  }

  if (command === 'inbox') {
    const { store } = loadStore(config);
    const agent = required('agent');
    const unread = args.includes('--unread');
    let views: AgentMessageView[];
    try {
      views = agentInbox(store, config, agent, unread);
    } catch (error) {
      fail([error instanceof Error ? error.message : String(error)]);
    }
    if (views.length === 0) process.stdout.write(`OK no ${unread ? 'unread ' : ''}messages for ${agent}\n`);
    for (const view of views) printView(view);
    return;
  }

  if (command === 'ack') {
    const { store } = loadStore(config);
    const messageId = required('message-id');
    const agent = required('agent');
    const feedback = required('feedback');
    let ack;
    try {
      ack = ackAgentMessage(store, config, {
        messageId,
        agent,
        feedback,
        ...(option('adjustment') === undefined ? {} : { adjustment: option('adjustment') }),
      });
    } catch (error) {
      fail([error instanceof Error ? error.message : String(error)]);
    }
    saveStore(store);
    appendLog(logLineFor('ack', ack));
    process.stdout.write(`OK ${ack.agent} acknowledged ${ack.messageId} with feedback at ${ack.at}\n`);
    return;
  }

  if (command === 'pending') {
    const { store } = loadStore(config);
    const digest = queueDigest(store, config);
    process.stdout.write(
      `pending: ${digest.open} open of ${digest.total} messages, ${digest.stale.length} stale, acknowledged=${digest.acknowledged}\n`,
    );
    for (const queue of config.queues) {
      const row = digest.byQueue[queue.id];
      if (row !== undefined) process.stdout.write(`  queue ${queue.id}: total=${row.total} open=${row.open} stale=${row.stale}\n`);
    }
    for (const agent of config.agents) {
      const row = digest.byAgent[agent.id];
      if (row !== undefined) process.stdout.write(`  agent ${agent.id}: pending=${row.pending} stale=${row.stale}\n`);
    }
    if (!digest.ok) fail(digest.stale.map((view) => `${view.message.id} is stale with pending=${view.pending.join(',') || 'none'}`));
    process.stdout.write('OK no stale open message\n');
    return;
  }

  fail([`unknown command ${JSON.stringify(command)}; use agents, queues, post, list, inbox, ack, pending or check`]);
}

main();
