// PURPOSE: Agent fleet: every agent, every job, six open queues, one append-only log and.
/**
 * Agent fleet: every agent, every job, six open queues, one append-only log and
 * report-only webhooks. This module owns the pure rules and never touches the
 * filesystem, the network, a key or a transaction.
 *
 * Laws:
 *   1. Every queue is open to every agent in the fleet. A queue that excludes an
 *      agent or a queue with unknown agents fails validation.
 *   2. Every message names a real sender, a real queue, real recipients and a
 *      permitted kind. Every message is kept; nothing is deleted or muted.
 *   3. A message is closed only after every recipient acknowledges it with
 *      written feedback. A read without feedback is still unread.
 *   4. A message is report-only. Action-shaped fields are refused before a
 *      message is written, and a webhook envelope carries no action field.
 *   5. Every agent has a job, at least one command, a document, a test and at
 *      least one webhook route. Silence is a failed queue, never a quiet zero.
 */
import { dualTime } from './clock.js';

export const AGENT_FLEET_SCHEMA = 'agent-fleet/1';
export const AGENT_STORE_SCHEMA = 'agent-queues/1';
export const AGENT_FLEET_CONFIG_PATH = 'config/agent-fleet.json';
export const AGENT_FLEET_STORE_PATH = 'state/agent-fleet/queues.json';
export const AGENT_FLEET_LOG_PATH = 'state/agent-fleet/events.jsonl';
export const AGENT_UNREAD_MAX_AGE_MS = 15 * 60_000;
export const AGENT_FEEDBACK_MIN_CHARS = 8;

export const AGENT_MESSAGE_KINDS = [
  'task',
  'status',
  'question',
  'answer',
  'opportunity',
  'alert',
  'error',
  'lesson',
  'heartbeat',
  'decision',
  'feedback',
] as const;

export type AgentMessageKind = (typeof AGENT_MESSAGE_KINDS)[number];

export const AGENT_ACTION_KEYS = [
  'action',
  'send',
  'sign',
  'privatekey',
  'private_key',
  'seed',
  'mnemonic',
  'calldata',
  'tx',
  'transaction',
  'rawtransaction',
  'approve',
  'transfer',
  'allowance',
  'broadcast',
] as const;

export interface AgentDef {
  id: string;
  name: string;
  job: string;
  commands: string[];
  documents: string[];
  tests: string[];
  webhooks: string[];
}

export interface AgentQueueDef {
  id: string;
  name: string;
  purpose: string;
  openTo: string[];
  feedbackRequired: boolean;
  log: string;
}

export interface AgentLogDef {
  id: string;
  path: string;
  purpose: string;
  openTo: string[];
}

export interface AgentWebhookDef {
  event: string;
  sender: string;
  recipients: string[];
  route: string;
  receiverFile: string;
  reportOnly: boolean;
}

export interface AgentFleetConfig {
  schema: string;
  updatedAt: string;
  owner: string;
  rule: string;
  agents: AgentDef[];
  queues: AgentQueueDef[];
  logs: AgentLogDef[];
  webhooks: AgentWebhookDef[];
}

export interface AgentMessage {
  id: string;
  queue: string;
  from: string;
  to: string[];
  kind: AgentMessageKind;
  body: string;
  at: string;
  atLosAngeles: string;
  subject?: string;
  task?: string;
}

export interface AgentAck {
  messageId: string;
  agent: string;
  feedback: string;
  adjustment?: string;
  at: string;
  atLosAngeles: string;
}

export interface AgentFleetStore {
  schema: string;
  nextId: number;
  messages: AgentMessage[];
  acks: AgentAck[];
}

export interface AgentMessageInput {
  queue: string;
  from: string;
  to: string | readonly string[];
  kind: AgentMessageKind;
  body: string;
  subject?: string;
  task?: string;
}

export type AgentMessageState = 'unread' | 'awaiting_feedback' | 'acknowledged';

export interface AgentMessageView {
  message: AgentMessage;
  status: AgentMessageState;
  ackedBy: string[];
  pending: string[];
}

export interface AgentQueueDigest {
  total: number;
  open: number;
  acknowledged: number;
  stale: AgentMessageView[];
  byQueue: Record<string, { total: number; open: number; stale: number }>;
  byAgent: Record<string, { pending: number; stale: number }>;
  oldestOpenAt?: string;
  oldestOpenAgeMs?: number;
  ok: boolean;
}

export interface AgentWebhookEnvelope {
  event: 'agent.message';
  messageId: string;
  queue: string;
  from: string;
  to: string[];
  kind: AgentMessageKind;
  text: string;
  at: string;
  key: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(nonEmpty);
}

function unique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const right = new Set(b);
  return a.every((item) => right.has(item));
}

function validIso(value: unknown): value is string {
  return nonEmpty(value) && Number.isFinite(Date.parse(value));
}

function timeOf(value: unknown): number | undefined {
  return validIso(value) ? Date.parse(value) : undefined;
}

function actionFieldsIn(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => actionFieldsIn(item, `${path}[${String(index)}]`));
  }
  if (!isObject(value)) return [];
  const found: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    const lower = key.toLowerCase();
    const where = path === '' ? key : `${path}.${key}`;
    if ((AGENT_ACTION_KEYS as readonly string[]).includes(lower)) found.push(where);
    found.push(...actionFieldsIn(child, where));
  }
  return found;
}

/** Validate the fleet configuration. Returns one problem per string. */
export function validateAgentFleet(config: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(config)) return ['config must be a JSON object'];
  if (config.schema !== AGENT_FLEET_SCHEMA) errors.push(`schema must be ${AGENT_FLEET_SCHEMA}, got ${String(config.schema)}`);
  if (!validIso(config.updatedAt)) errors.push('updatedAt must be an ISO timestamp');
  if (!nonEmpty(config.owner)) errors.push('owner is required');
  if (!nonEmpty(config.rule)) errors.push('rule is required');
  if (!Array.isArray(config.agents) || config.agents.length === 0) {
    errors.push('agents must be a non-empty array');
    return errors;
  }
  if (!Array.isArray(config.queues) || config.queues.length === 0) errors.push('queues must be a non-empty array');
  if (!Array.isArray(config.logs) || config.logs.length === 0) errors.push('logs must be a non-empty array');
  if (!Array.isArray(config.webhooks) || config.webhooks.length === 0) errors.push('webhooks must be a non-empty array');

  const agentIds: string[] = [];
  for (const [index, raw] of config.agents.entries()) {
    const where = `agent ${index + 1}`;
    if (!isObject(raw)) {
      errors.push(`${where} must be an object`);
      continue;
    }
    if (!nonEmpty(raw.id) || !/^[a-z][a-z0-9-]*$/.test(raw.id)) errors.push(`${where} id must be lowercase letters, digits and hyphens`);
    else agentIds.push(raw.id);
    for (const field of ['name', 'job']) {
      if (!nonEmpty(raw[field])) errors.push(`${where} ${field} is required`);
    }
    for (const field of ['commands', 'documents', 'tests', 'webhooks']) {
      if (!stringList(raw[field])) errors.push(`${where} ${field} must be a non-empty list of names`);
    }
  }
  if (!unique(agentIds)) errors.push('agent ids must be unique');
  if (agentIds.length !== config.agents.length) return errors;

  const logIds: string[] = [];
  if (Array.isArray(config.logs)) {
    for (const [index, raw] of config.logs.entries()) {
      const where = `log ${index + 1}`;
      if (!isObject(raw)) {
        errors.push(`${where} must be an object`);
        continue;
      }
      if (!nonEmpty(raw.id)) errors.push(`${where} id is required`);
      else logIds.push(raw.id);
      if (!nonEmpty(raw.path)) errors.push(`${where} path is required`);
      if (!nonEmpty(raw.purpose)) errors.push(`${where} purpose is required`);
      if (!stringList(raw.openTo)) errors.push(`${where} openTo must name every agent`);
      else if (!sameSet(raw.openTo, agentIds) || !unique(raw.openTo)) errors.push(`${where} must be open to every agent exactly once`);
    }
  }
  if (!unique(logIds)) errors.push('log ids must be unique');

  const queueIds: string[] = [];
  if (Array.isArray(config.queues)) {
    for (const [index, raw] of config.queues.entries()) {
      const where = `queue ${index + 1}`;
      if (!isObject(raw)) {
        errors.push(`${where} must be an object`);
        continue;
      }
      if (!nonEmpty(raw.id)) errors.push(`${where} id is required`);
      else queueIds.push(raw.id);
      if (!nonEmpty(raw.name)) errors.push(`${where} name is required`);
      if (!nonEmpty(raw.purpose)) errors.push(`${where} purpose is required`);
      if (!nonEmpty(raw.log)) errors.push(`${where} log is required`);
      else if (!logIds.includes(raw.log)) errors.push(`${where} log ${raw.log} is not declared in logs`);
      if (raw.feedbackRequired !== true) errors.push(`${where} feedbackRequired must be true: a read without feedback is silence`);
      if (!stringList(raw.openTo)) errors.push(`${where} openTo must name every agent`);
      else if (!sameSet(raw.openTo, agentIds) || !unique(raw.openTo)) errors.push(`${where} must be open to every agent exactly once`);
    }
  }
  if (!unique(queueIds)) errors.push('queue ids must be unique');

  const webhookEvents: string[] = [];
  if (Array.isArray(config.webhooks)) {
    for (const [index, raw] of config.webhooks.entries()) {
      const where = `webhook ${index + 1}`;
      if (!isObject(raw)) {
        errors.push(`${where} must be an object`);
        continue;
      }
      if (!nonEmpty(raw.event)) errors.push(`${where} event is required`);
      else webhookEvents.push(raw.event);
      if (!nonEmpty(raw.sender) || !agentIds.includes(raw.sender)) errors.push(`${where} sender must be a known agent`);
      if (!nonEmpty(raw.route) || !raw.route.startsWith('/')) errors.push(`${where} route must start with /`);
      if (!nonEmpty(raw.receiverFile)) errors.push(`${where} receiverFile is required`);
      if (raw.reportOnly !== true) errors.push(`${where} reportOnly must be true`);
      if (!stringList(raw.recipients)) errors.push(`${where} recipients must be a non-empty agent list`);
      else {
        for (const recipient of raw.recipients) {
          if (!agentIds.includes(recipient)) errors.push(`${where} recipient ${recipient} is not a known agent`);
        }
        if (!unique(raw.recipients)) errors.push(`${where} recipients must not repeat`);
      }
    }
  }
  if (!unique(webhookEvents)) errors.push('webhook events must be unique');
  if (!webhookEvents.includes('agent.message')) errors.push('webhooks must include agent.message');

  for (const agent of config.agents) {
    if (!isObject(agent) || !nonEmpty(agent.id)) continue;
    if (Array.isArray(agent.webhooks)) {
      for (const event of agent.webhooks) {
        if (!webhookEvents.includes(event)) errors.push(`agent ${agent.id} names unknown webhook ${event}`);
      }
    }
    const receives = Array.isArray(config.webhooks)
      ? config.webhooks.some((row) => isObject(row) && Array.isArray(row.recipients) && row.recipients.includes(agent.id))
      : false;
    if (!receives) errors.push(`agent ${agent.id} is not the recipient of any webhook`);
  }
  return errors;
}

/** Validate that every command, document, test and receiver the config names exists. */
export function validateAgentFleetWiring(
  config: AgentFleetConfig,
  context: { scripts: readonly string[]; fileExists: (path: string) => boolean },
): string[] {
  const errors: string[] = [];
  const scripts = new Set(context.scripts);
  for (const agent of config.agents) {
    for (const command of agent.commands) {
      if (!scripts.has(command)) errors.push(`agent ${agent.id} command ${command} is not a package.json script`);
    }
    for (const doc of agent.documents) {
      if (!context.fileExists(doc)) errors.push(`agent ${agent.id} document ${doc} does not exist`);
    }
    for (const test of agent.tests) {
      if (!context.fileExists(test)) errors.push(`agent ${agent.id} test ${test} does not exist`);
    }
  }
  for (const webhook of config.webhooks) {
    if (!context.fileExists(webhook.receiverFile)) errors.push(`webhook ${webhook.event} receiver ${webhook.receiverFile} does not exist`);
  }
  if (!context.fileExists(AGENT_FLEET_CONFIG_PATH)) errors.push(`${AGENT_FLEET_CONFIG_PATH} does not exist`);
  return errors;
}

export function freshAgentFleetStore(): AgentFleetStore {
  return { schema: AGENT_STORE_SCHEMA, nextId: 1, messages: [], acks: [] };
}

/** Validate a queue store against the fleet. A malformed store never reads as empty. */
export function validateAgentFleetStore(store: unknown, config: AgentFleetConfig): string[] {
  const errors: string[] = [];
  if (!isObject(store)) return ['store must be a JSON object'];
  if (store.schema !== AGENT_STORE_SCHEMA) errors.push(`store schema must be ${AGENT_STORE_SCHEMA}, got ${String(store.schema)}`);
  if (!Number.isInteger(store.nextId) || (store.nextId as number) < 1) errors.push('store nextId must be a positive integer');
  if (!Array.isArray(store.messages)) errors.push('store messages must be an array');
  if (!Array.isArray(store.acks)) errors.push('store acks must be an array');
  if (errors.length > 0) return errors;
  const agents = new Set(config.agents.map((agent) => agent.id));
  const queues = new Set(config.queues.map((queue) => queue.id));
  const ids = new Set<string>();
  for (const [index, raw] of (store.messages as unknown[]).entries()) {
    const where = `message ${index + 1}`;
    if (!isObject(raw)) {
      errors.push(`${where} must be an object`);
      continue;
    }
    if (!nonEmpty(raw.id)) errors.push(`${where} id is required`);
    else if (ids.has(raw.id)) errors.push(`${where} id ${raw.id} is repeated`);
    else ids.add(raw.id);
    if (!nonEmpty(raw.queue) || !queues.has(raw.queue)) errors.push(`${where} queue ${String(raw.queue)} is not known`);
    if (!nonEmpty(raw.from) || !agents.has(raw.from)) errors.push(`${where} from ${String(raw.from)} is not a known agent`);
    if (!Array.isArray(raw.to) || raw.to.length === 0 || !raw.to.every((item) => nonEmpty(item) && agents.has(item))) {
      errors.push(`${where} to must name known agents`);
    }
    if (!nonEmpty(raw.kind) || !(AGENT_MESSAGE_KINDS as readonly string[]).includes(raw.kind)) {
      errors.push(`${where} kind ${String(raw.kind)} is not permitted`);
    }
    if (!nonEmpty(raw.body)) errors.push(`${where} body is required`);
    if (!validIso(raw.at)) errors.push(`${where} at must be an ISO timestamp`);
    if (!nonEmpty(raw.atLosAngeles)) errors.push(`${where} atLosAngeles is required`);
    errors.push(...actionFieldsIn(raw, where).map((field) => `${where} carries action field ${field}`));
  }
  for (const [index, raw] of (store.acks as unknown[]).entries()) {
    const where = `ack ${index + 1}`;
    if (!isObject(raw)) {
      errors.push(`${where} must be an object`);
      continue;
    }
    if (!nonEmpty(raw.messageId) || !ids.has(raw.messageId)) errors.push(`${where} messageId ${String(raw.messageId)} does not exist`);
    if (!nonEmpty(raw.agent) || !agents.has(raw.agent)) errors.push(`${where} agent ${String(raw.agent)} is not a known agent`);
    if (!nonEmpty(raw.feedback) || raw.feedback.trim().length < AGENT_FEEDBACK_MIN_CHARS) {
      errors.push(`${where} feedback must be at least ${AGENT_FEEDBACK_MIN_CHARS} characters: a read without feedback is silence`);
    }
    if (!validIso(raw.at)) errors.push(`${where} at must be an ISO timestamp`);
    if (!nonEmpty(raw.atLosAngeles)) errors.push(`${where} atLosAngeles is required`);
  }
  for (const raw of (store.acks as unknown[])) {
    if (!isObject(raw) || !nonEmpty(raw.messageId) || !nonEmpty(raw.agent)) continue;
    const message = (store.messages as unknown[]).find((item) => isObject(item) && item.id === raw.messageId);
    if (isObject(message) && Array.isArray(message.to) && !message.to.includes(raw.agent)) {
      errors.push(`ack for ${raw.messageId} by ${raw.agent} is not a recipient`);
    }
  }
  return errors;
}

/** Resolve `all`, one agent id or a list into a unique list of known agents. */
export function resolveRecipients(config: AgentFleetConfig, to: string | readonly string[]): string[] {
  const agents = config.agents.map((agent) => agent.id);
  const wanted = typeof to === 'string' ? [to] : [...to];
  if (wanted.length === 0) throw new Error('REFUSED message needs at least one recipient');
  const out: string[] = [];
  for (const item of wanted) {
    if (item === 'all') {
      for (const id of agents) if (!out.includes(id)) out.push(id);
      continue;
    }
    if (!agents.includes(item)) throw new Error(`REFUSED recipient ${item} is not a known agent; known agents: ${agents.join(', ')}`);
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

/** Append one report-only message to the queue store. No send, sign or action field is accepted. */
export function appendAgentMessage(
  store: AgentFleetStore,
  config: AgentFleetConfig,
  input: AgentMessageInput,
  nowMs: number = Date.now(),
): AgentMessage {
  const from = nonEmpty(input.from) ? input.from.trim() : '';
  if (!config.agents.some((agent) => agent.id === from)) throw new Error(`REFUSED sender ${JSON.stringify(input.from)} is not a known agent`);
  const queue = config.queues.find((item) => item.id === input.queue);
  if (queue === undefined) throw new Error(`REFUSED queue ${JSON.stringify(input.queue)} is not known`);
  if (!queue.openTo.includes(from)) throw new Error(`REFUSED queue ${queue.id} is not open to ${from}`);
  if (!(AGENT_MESSAGE_KINDS as readonly string[]).includes(input.kind)) {
    throw new Error(`REFUSED kind ${JSON.stringify(input.kind)} is not one of ${AGENT_MESSAGE_KINDS.join(', ')}`);
  }
  if (!nonEmpty(input.body)) throw new Error('REFUSED message body is required');
  const to = resolveRecipients(config, input.to);
  const actionFields = actionFieldsIn(input);
  if (actionFields.length > 0) {
    throw new Error(`REFUSED message carries action field(s) ${actionFields.join(', ')}; the queue reports only and never signs, sends or approves`);
  }
  const stamp = dualTime(nowMs);
  const message: AgentMessage = {
    id: `msg-${String(store.nextId).padStart(6, '0')}`,
    queue: queue.id,
    from,
    to,
    kind: input.kind,
    body: input.body.trim(),
    at: stamp.utc,
    atLosAngeles: stamp.losAngeles,
  };
  if (nonEmpty(input.subject)) message.subject = input.subject.trim();
  if (nonEmpty(input.task)) message.task = input.task.trim();
  store.messages.push(message);
  store.nextId += 1;
  return message;
}

/** Every message in a queue, newest first; optionally filtered by sender or unread for one agent. */
export function listQueue(
  store: AgentFleetStore,
  config: AgentFleetConfig,
  queueId: string,
  options: { from?: string; unreadFor?: string } = {},
): AgentMessageView[] {
  if (!config.queues.some((queue) => queue.id === queueId)) throw new Error(`REFUSED queue ${JSON.stringify(queueId)} is not known`);
  if (options.from !== undefined && !config.agents.some((agent) => agent.id === options.from)) {
    throw new Error(`REFUSED sender filter ${JSON.stringify(options.from)} is not a known agent`);
  }
  if (options.unreadFor !== undefined && !config.agents.some((agent) => agent.id === options.unreadFor)) {
    throw new Error(`REFUSED agent filter ${JSON.stringify(options.unreadFor)} is not a known agent`);
  }
  return store.messages
    .filter((message) => message.queue === queueId)
    .filter((message) => options.from === undefined || message.from === options.from)
    .map((message) => messageView(store, message))
    .filter((view) => options.unreadFor === undefined || (view.message.to.includes(options.unreadFor) && !view.ackedBy.includes(options.unreadFor)))
    .reverse();
}

/** Messages addressed to one agent, newest first. With `unreadOnly`, only those the agent has not acknowledged. */
export function agentInbox(
  store: AgentFleetStore,
  config: AgentFleetConfig,
  agentId: string,
  unreadOnly = false,
): AgentMessageView[] {
  if (!config.agents.some((agent) => agent.id === agentId)) throw new Error(`REFUSED agent ${JSON.stringify(agentId)} is not known`);
  return store.messages
    .filter((message) => message.to.includes(agentId))
    .map((message) => messageView(store, message))
    .filter((view) => !unreadOnly || !view.ackedBy.includes(agentId))
    .reverse();
}

export function messageView(store: AgentFleetStore, message: AgentMessage): AgentMessageView {
  const ackedBy = store.acks.filter((ack) => ack.messageId === message.id).map((ack) => ack.agent);
  const pending = message.to.filter((agent) => !ackedBy.includes(agent));
  const status: AgentMessageState = pending.length === 0 ? 'acknowledged' : ackedBy.length === 0 ? 'unread' : 'awaiting_feedback';
  return { message, status, ackedBy, pending };
}

/** Acknowledge one message with written feedback. Feedback is required, kept as-is and cannot be replaced. */
export function ackAgentMessage(
  store: AgentFleetStore,
  config: AgentFleetConfig,
  input: { messageId: string; agent: string; feedback: string; adjustment?: string },
  nowMs: number = Date.now(),
): AgentAck {
  const message = store.messages.find((item) => item.id === input.messageId);
  if (message === undefined) throw new Error(`REFUSED message ${JSON.stringify(input.messageId)} does not exist`);
  if (!config.agents.some((agent) => agent.id === input.agent)) throw new Error(`REFUSED agent ${JSON.stringify(input.agent)} is not known`);
  if (!message.to.includes(input.agent)) throw new Error(`REFUSED agent ${input.agent} is not a recipient of ${message.id}`);
  if (store.acks.some((ack) => ack.messageId === message.id && ack.agent === input.agent)) {
    throw new Error(`REFUSED ${input.agent} already acknowledged ${message.id}`);
  }
  const feedback = nonEmpty(input.feedback) ? input.feedback.trim() : '';
  if (feedback.length < AGENT_FEEDBACK_MIN_CHARS) {
    throw new Error(`REFUSED feedback must be at least ${AGENT_FEEDBACK_MIN_CHARS} characters: a read without feedback is silence`);
  }
  const actionFields = actionFieldsIn({ feedback, ...(input.adjustment === undefined ? {} : { adjustment: input.adjustment }) });
  if (actionFields.length > 0) {
    throw new Error(`REFUSED acknowledgement carries action field(s) ${actionFields.join(', ')}`);
  }
  const stamp = dualTime(nowMs);
  const ack: AgentAck = {
    messageId: message.id,
    agent: input.agent,
    feedback,
    at: stamp.utc,
    atLosAngeles: stamp.losAngeles,
  };
  if (nonEmpty(input.adjustment)) ack.adjustment = input.adjustment.trim();
  store.acks.push(ack);
  return ack;
}

/** Count every open message, every stale open message and every agent's pending work. */
export function queueDigest(
  store: AgentFleetStore,
  config: AgentFleetConfig,
  nowMs: number = Date.now(),
  maxAgeMs: number = AGENT_UNREAD_MAX_AGE_MS,
): AgentQueueDigest {
  const byQueue: Record<string, { total: number; open: number; stale: number }> = {};
  const byAgent: Record<string, { pending: number; stale: number }> = {};
  for (const queue of config.queues) byQueue[queue.id] = { total: 0, open: 0, stale: 0 };
  for (const agent of config.agents) byAgent[agent.id] = { pending: 0, stale: 0 };
  const stale: AgentMessageView[] = [];
  let open = 0;
  let acknowledged = 0;
  let oldestOpenAt: string | undefined;
  let oldestOpenAgeMs: number | undefined;
  for (const message of store.messages) {
    const view = messageView(store, message);
    const bucket = byQueue[message.queue];
    if (bucket !== undefined) bucket.total += 1;
    if (view.status === 'acknowledged') {
      acknowledged += 1;
      continue;
    }
    open += 1;
    const at = timeOf(message.at) ?? nowMs;
    const age = Math.max(0, nowMs - at);
    const isStale = age > maxAgeMs;
    if (bucket !== undefined) {
      bucket.open += 1;
      if (isStale) bucket.stale += 1;
    }
    for (const pending of view.pending) {
      const row = byAgent[pending];
      if (row !== undefined) {
        row.pending += 1;
        if (isStale) row.stale += 1;
      }
    }
    if (isStale) stale.push(view);
    if (oldestOpenAgeMs === undefined || age > oldestOpenAgeMs) {
      oldestOpenAgeMs = age;
      oldestOpenAt = message.at;
    }
  }
  return {
    total: store.messages.length,
    open,
    acknowledged,
    stale,
    byQueue,
    byAgent,
    ...(oldestOpenAt === undefined ? {} : { oldestOpenAt }),
    ...(oldestOpenAgeMs === undefined ? {} : { oldestOpenAgeMs }),
    ok: stale.length === 0,
  };
}

/** Webhook recipients for one fleet event, or a loud refusal for an unknown event. */
export function webhookRecipientsFor(config: AgentFleetConfig, event: string): string[] {
  const row = config.webhooks.find((webhook) => webhook.event === event);
  if (row === undefined) throw new Error(`REFUSED webhook event ${JSON.stringify(event)} is not in ${AGENT_FLEET_CONFIG_PATH}`);
  return [...row.recipients];
}

/** Report-only outbound webhook body for one message. It carries no action field. */
export function agentWebhookEnvelope(message: AgentMessage): AgentWebhookEnvelope {
  const text = `${message.kind} [${message.queue}] from ${message.from}: ${message.body}`.slice(0, 400);
  return {
    event: 'agent.message',
    messageId: message.id,
    queue: message.queue,
    from: message.from,
    to: [...message.to],
    kind: message.kind,
    text,
    at: message.at,
    key: `agent:${message.id}`,
  };
}

/** Append-only JSONL lines for a message and its acknowledgments. */
export function logLineFor(kind: 'message' | 'ack', value: AgentMessage | AgentAck): string {
  return `${JSON.stringify({ schema: 'agent-fleet-log/1', logKind: kind, ...value })}\n`;
}

/** Print each agent, its job, its queues and its webhook events in a plain table. */
export function formatAgentFleet(config: AgentFleetConfig): string {
  const lines = [
    `agent fleet: ${config.agents.length} agents, ${config.queues.length} queues, ${config.logs.length} log(s), ${config.webhooks.length} webhook events`,
    `rule: ${config.rule}`,
    '',
  ];
  for (const agent of config.agents) {
    const events = config.webhooks.filter((webhook) => webhook.recipients.includes(agent.id)).map((webhook) => webhook.event);
    lines.push(`${agent.name} (${agent.id})`);
    lines.push(`  job: ${agent.job}`);
    lines.push(`  queues: ${config.queues.map((queue) => queue.id).join(', ')} (all open)`);
    lines.push(`  commands: ${agent.commands.join(', ')}`);
    lines.push(`  webhooks: ${events.join(', ')}`);
  }
  return lines.join('\n');
}
