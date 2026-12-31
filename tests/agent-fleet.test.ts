// PURPOSE: Test file that checks agent fleet.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { AGENT_WEBHOOK_PATH, agentWebhookRoute } from '../deploy/relay/agent-webhook.js';
import {
  AGENT_FEEDBACK_MIN_CHARS,
  AGENT_FLEET_CONFIG_PATH,
  AGENT_UNREAD_MAX_AGE_MS,
  ackAgentMessage,
  agentInbox,
  agentWebhookEnvelope,
  appendAgentMessage,
  formatAgentFleet,
  freshAgentFleetStore,
  listQueue,
  logLineFor,
  messageView,
  queueDigest,
  resolveRecipients,
  validateAgentFleet,
  validateAgentFleetStore,
  validateAgentFleetWiring,
  webhookRecipientsFor,
  type AgentFleetConfig,
} from '../src/agent-fleet.js';

function loadConfig(): AgentFleetConfig {
  const raw: unknown = JSON.parse(readFileSync(AGENT_FLEET_CONFIG_PATH, 'utf8'));
  const errors = validateAgentFleet(raw);
  assert.deepEqual(errors, []);
  return raw as AgentFleetConfig;
}

const NOW = Date.parse('2026-12-27T00:00:00Z');
const AGENT_IDS = ['scout', 'heartbeat', 'solomon', 'executor', 'keeper', 'relay', 'accountant', 'watchdog'];
const QUEUE_IDS = ['work', 'opportunities', 'alerts', 'errors', 'decisions', 'heartbeat'];

describe('agent fleet registry and queues', () => {
  it('lists all eight agents with jobs, commands, docs, tests and webhooks, and six queues all open to every agent', () => {
    const config = loadConfig();
    assert.deepEqual(config.agents.map((agent) => agent.id), AGENT_IDS);
    assert.deepEqual(config.queues.map((queue) => queue.id), QUEUE_IDS);
    for (const agent of config.agents) {
      assert.ok(agent.job.length > 20, `${agent.id} has a real job`);
      assert.ok(agent.commands.length > 0);
      assert.ok(agent.documents.length > 0);
      assert.ok(agent.tests.length > 0);
      assert.ok(agent.webhooks.length > 0);
    }
    for (const queue of config.queues) {
      assert.deepEqual([...queue.openTo].sort(), [...AGENT_IDS].sort());
      assert.equal(queue.feedbackRequired, true);
    }
    for (const webhook of config.webhooks) {
      assert.equal(webhook.reportOnly, true);
      for (const recipient of webhook.recipients) assert.ok(AGENT_IDS.includes(recipient));
    }
    assert.deepEqual(webhookRecipientsFor(config, 'agent.message'), AGENT_IDS);
    assert.deepEqual(resolveRecipients(config, 'all'), AGENT_IDS);
    assert.deepEqual(resolveRecipients(config, ['executor', 'executor', 'solomon']), ['executor', 'solomon']);
    assert.throws(() => resolveRecipients(config, 'ghost'), /REFUSED recipient ghost/);
    const text = formatAgentFleet(config);
    assert.match(text, /Scout \(scout\)/);
    assert.match(text, /all open/);
  });

  it('red then green: refuses a closed queue, a missing job, a repeated agent and an unknown webhook recipient', () => {
    const config = loadConfig();
    const closed = structuredClone(config);
    const firstQueue = closed.queues[0];
    assert.ok(firstQueue !== undefined);
    firstQueue.openTo = firstQueue.openTo.filter((id) => id !== 'scout');
    assert.match(validateAgentFleet(closed).join('\n'), /must be open to every agent/);

    const noJob = structuredClone(config);
    const firstAgent = noJob.agents[0];
    assert.ok(firstAgent !== undefined);
    firstAgent.job = ' ';
    assert.match(validateAgentFleet(noJob).join('\n'), /job is required/);

    const repeated = structuredClone(config);
    const secondAgent = repeated.agents[1];
    assert.ok(secondAgent !== undefined);
    secondAgent.id = 'scout';
    assert.match(validateAgentFleet(repeated).join('\n'), /agent ids must be unique/);

    const badReceiver = structuredClone(config);
    const hook = badReceiver.webhooks[0];
    assert.ok(hook !== undefined);
    hook.recipients = [...hook.recipients, 'ghost'];
    assert.match(validateAgentFleet(badReceiver).join('\n'), /recipient ghost is not a known agent/);

    assert.deepEqual(validateAgentFleet(config), []);
  });

  it('refuses a queue without feedbackRequired and a webhook that is not report-only', () => {
    const config = loadConfig();
    const noFeedback = structuredClone(config);
    const queue = noFeedback.queues[0];
    assert.ok(queue !== undefined);
    queue.feedbackRequired = false;
    assert.match(validateAgentFleet(noFeedback).join('\n'), /feedbackRequired must be true/);

    const active = structuredClone(config);
    const hook = active.webhooks[0];
    assert.ok(hook !== undefined);
    hook.reportOnly = false;
    assert.match(validateAgentFleet(active).join('\n'), /reportOnly must be true/);
  });

  it('the real config wires every command, document, test and receiver that exists in the repository', () => {
    const config = loadConfig();
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    const errors = validateAgentFleetWiring(config, {
      scripts: Object.keys(pkg.scripts),
      fileExists: (path) => {
        try {
          readFileSync(path);
          return true;
        } catch {
          return false;
        }
      },
    });
    assert.deepEqual(errors, []);
    const missing = validateAgentFleetWiring(config, { scripts: [], fileExists: () => true });
    assert.match(missing.join('\n'), /command .* is not a package\.json script/);
    assert.ok(readdirSync('deploy/relay').includes('agent-webhook.js'));
  });
});

describe('agent fleet messages, acknowledgements and silence', () => {
  it('posts one message to every agent, keeps it in the append-only store and mirrors it as a report-only webhook', () => {
    const config = loadConfig();
    const store = freshAgentFleetStore();
    const message = appendAgentMessage(store, config, {
      queue: 'opportunities',
      from: 'heartbeat',
      to: 'all',
      kind: 'opportunity',
      subject: 'Base WETH/USDC discrepancy',
      body: 'quoted route net is positive; plan is unsigned and needs executor feedback',
    }, NOW);
    assert.equal(message.id, 'msg-000001');
    assert.deepEqual(message.to, AGENT_IDS);
    assert.equal(message.at, '2026-12-27T00:00:00.000Z');
    assert.ok(message.atLosAngeles.length > 0);
    assert.equal(listQueue(store, config, 'opportunities').length, 1);
    assert.equal(agentInbox(store, config, 'executor', true).length, 1);
    const envelope = agentWebhookEnvelope(message);
    assert.equal(envelope.event, 'agent.message');
    assert.equal(envelope.key, 'agent:msg-000001');
    assert.equal(envelope.queue, 'opportunities');
    assert.equal(JSON.stringify(envelope).toLowerCase().includes('"action"'), false);
    assert.deepEqual(validateAgentFleetStore(store, config), []);
    const view = messageView(store, message);
    assert.equal(view.status, 'unread');
    assert.deepEqual(view.pending, AGENT_IDS);
    const line = logLineFor('message', message);
    assert.equal(line.endsWith('\n'), true);
    const parsed = JSON.parse(line) as { schema: string; logKind: string; kind: string; id: string };
    assert.equal(parsed.schema, 'agent-fleet-log/1');
    assert.equal(parsed.logKind, 'message');
    assert.equal(parsed.kind, 'opportunity');
    assert.equal(parsed.id, message.id);
  });

  it('refuses an unknown sender, queue or recipient and an action-shaped field before writing', () => {
    const config = loadConfig();
    const store = freshAgentFleetStore();
    assert.throws(() => appendAgentMessage(store, config, { queue: 'work', from: 'ghost', to: 'all', kind: 'status', body: 'x' }, NOW), /REFUSED sender/);
    assert.throws(() => appendAgentMessage(store, config, { queue: 'nowhere', from: 'scout', to: 'all', kind: 'status', body: 'x' }, NOW), /REFUSED queue/);
    assert.throws(() => appendAgentMessage(store, config, { queue: 'work', from: 'scout', to: 'ghost', kind: 'status', body: 'x' }, NOW), /REFUSED recipient/);
    assert.throws(() => appendAgentMessage(store, config, { queue: 'work', from: 'scout', to: 'all', kind: 'bogus' as 'status', body: 'x' }, NOW), /REFUSED kind/);
    const action = { queue: 'work', from: 'scout', to: 'all', kind: 'status' as const, body: 'x', send: true };
    assert.throws(() => appendAgentMessage(store, config, action, NOW), /action field\(s\) send/);
    assert.equal(store.messages.length, 0);
  });

  it('keeps a message open until every recipient gives written feedback; a read without feedback does not close it', () => {
    const config = loadConfig();
    const store = freshAgentFleetStore();
    const message = appendAgentMessage(store, config, {
      queue: 'work',
      from: 'solomon',
      to: ['executor', 'watchdog'],
      kind: 'lesson',
      body: 'fix lesson: a failed read must be reported as FAILED, never zero',
    }, NOW);
    assert.throws(() => ackAgentMessage(store, config, { messageId: message.id, agent: 'executor', feedback: 'ok' }, NOW), /at least 8 characters/);
    assert.throws(() => ackAgentMessage(store, config, { messageId: message.id, agent: 'scout', feedback: 'not a recipient here' }, NOW), /not a recipient/);
    ackAgentMessage(store, config, { messageId: message.id, agent: 'executor', feedback: 'I will apply this to quote errors', adjustment: 'check quote failures first' }, NOW);
    let view = listQueue(store, config, 'work')[0];
    assert.ok(view !== undefined);
    assert.equal(view.status, 'awaiting_feedback');
    assert.deepEqual(view.pending, ['watchdog']);
    assert.throws(() => ackAgentMessage(store, config, { messageId: message.id, agent: 'executor', feedback: 'a second ack is refused' }, NOW), /already acknowledged/);
    assert.equal(queueDigest(store, config, NOW).open, 1);
    ackAgentMessage(store, config, { messageId: message.id, agent: 'watchdog', feedback: 'I added the stale queue check', adjustment: 'watch the next sweep' }, NOW);
    view = listQueue(store, config, 'work')[0];
    assert.ok(view !== undefined);
    assert.equal(view.status, 'acknowledged');
    assert.equal(agentInbox(store, config, 'watchdog', true).length, 0);
    const digest = queueDigest(store, config, NOW);
    assert.equal(digest.ok, true);
    assert.equal(digest.open, 0);
    assert.equal(digest.acknowledged, 1);
    assert.equal(store.acks.length, 2);
    assert.deepEqual(validateAgentFleetStore(store, config), []);
  });

  it('reports a stale open message as failed silence after the max age and clears it when feedback arrives', () => {
    const config = loadConfig();
    const store = freshAgentFleetStore();
    const message = appendAgentMessage(store, config, {
      queue: 'heartbeat',
      from: 'heartbeat',
      to: 'all',
      kind: 'heartbeat',
      body: 'block 123 all-chain sweep finished with a positive route',
    }, NOW);
    const late = NOW + AGENT_UNREAD_MAX_AGE_MS + 1;
    const stale = queueDigest(store, config, late);
    assert.equal(stale.ok, false);
    assert.equal(stale.stale.length, 1);
    assert.equal(stale.byQueue.heartbeat?.stale, 1);
    assert.equal(stale.byAgent.executor?.stale, 1);
    for (const agent of AGENT_IDS) {
      ackAgentMessage(store, config, { messageId: message.id, agent, feedback: `feedback from ${agent} recorded` }, late);
    }
    const cleared = queueDigest(store, config, late);
    assert.equal(cleared.ok, true);
    assert.equal(cleared.stale.length, 0);
    assert.equal(cleared.open, 0);
  });

  it('rejects a malformed store, a short stored feedback and an acknowledgement for a non-recipient', () => {
    const config = loadConfig();
    const store = freshAgentFleetStore();
    const message = appendAgentMessage(store, config, { queue: 'alerts', from: 'watchdog', to: ['relay'], kind: 'alert', body: 'webhook receiver gave no answer' }, NOW);
    assert.deepEqual(validateAgentFleetStore(store, config), []);
    const short = structuredClone(store);
    short.acks.push({ messageId: message.id, agent: 'relay', feedback: 'ok', at: '2026-12-27T00:00:00.000Z', atLosAngeles: '2026-12-26' });
    assert.match(validateAgentFleetStore(short, config).join('\n'), /at least 8 characters/);
    const outsider = structuredClone(store);
    outsider.acks.push({ messageId: message.id, agent: 'scout', feedback: 'I am not a recipient of this', at: '2026-12-27T00:00:00.000Z', atLosAngeles: '2026-12-26' });
    assert.match(validateAgentFleetStore(outsider, config).join('\n'), /not a recipient/);
    assert.match(validateAgentFleetStore({ schema: 'wrong' }, config).join('\n'), /store schema/);
    assert.ok(AGENT_FEEDBACK_MIN_CHARS >= 8);
  });
});

describe('agent webhook receiver', () => {
  const TOKEN = 'agent-webhook-test-token';
  const ENV = { RELAY_KEEPER_TOKEN: TOKEN };
  const good = {
    event: 'agent.message',
    messageId: 'msg-000001',
    queue: 'work',
    from: 'scout',
    to: ['executor', 'watchdog'],
    kind: 'opportunity',
    text: 'candidate route on Base',
    at: '2026-12-27T00:00:00.000Z',
    key: 'agent:msg-000001',
  };
  function post(body: unknown, token: string | null = TOKEN) {
    return new Request(`https://relay.example${AGENT_WEBHOOK_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token === null ? {} : { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });
  }

  it('accepts a report-only agent.message and returns the recipients without claiming a write', async () => {
    const res = await agentWebhookRoute(post(good), ENV);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; accepted: boolean; written: boolean; recipients: string[] };
    assert.equal(body.ok, true);
    assert.equal(body.accepted, true);
    assert.equal(body.written, false);
    assert.deepEqual(body.recipients, ['executor', 'watchdog']);
  });

  it('refuses a missing token, a GET and an action field', async () => {
    assert.equal((await agentWebhookRoute(post(good, null), ENV)).status, 401);
    assert.equal((await agentWebhookRoute(post(good, 'wrong'), ENV)).status, 401);
    const get = new Request(`https://relay.example${AGENT_WEBHOOK_PATH}`, { method: 'GET' });
    assert.equal((await agentWebhookRoute(get, ENV)).status, 405);
    const action = await agentWebhookRoute(post({ ...good, send: true }, TOKEN), ENV);
    assert.equal(action.status, 400);
    assert.match(((await action.json()) as { error: string }).error, /cannot send/);
    const unknown = await agentWebhookRoute(post({ ...good, event: 'invented' }, TOKEN), ENV);
    assert.equal(unknown.status, 400);
    assert.match(((await unknown.json()) as { error: string }).error, /not a known agent webhook event/);
    const ghost = await agentWebhookRoute(post({ ...good, to: ['ghost'] }, TOKEN), ENV);
    assert.equal(ghost.status, 400);
  });
});
