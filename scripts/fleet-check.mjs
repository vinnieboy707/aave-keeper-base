#!/usr/bin/env node
// PURPOSE: Operator script that runs fleet check for aave-keeper-base.
/**
 * The fleet-limits check.
 *
 *   npm run check:fleet
 *   node scripts/fleet-check.mjs
 *
 * Reads the fleet state file (`FLEET_STATE_FILE`, default
 * `state/fleet-state.json`) and checks every limit: 5 agents, at most 40
 * messages per rolling hour, at most 8 per agent per rolling hour, at most 1
 * send per rolling minute in rotation 124e55c4, e1d2386b, bd229a74, c0b40c0e,
 * 76c1c65c, at most 5 chats running, and an immediate queue of at most 2
 * agents while at least 3 agents stay on the main queue.
 *
 * A missing state file is a fresh state and passes with zero counts. An
 * unreadable or malformed state file prints FAILED and exits non-zero; it is
 * never treated as a fresh state. Read-only: no sends, no keys, no writes.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFleetLimits, FLEET_LIMITS } from '../src/fleet-limits.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function reasonOf(error) {
  const text = error instanceof Error ? error.message : String(error);
  return text.split(/\r?\n/)[0] ?? text;
}

function formatUtc(date) {
  return date.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function readState(path) {
  try {
    const text = readFileSync(path, 'utf8');
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { ok: false, error: `${path}: state file must hold a JSON object` };
      }
      return { ok: true, state: parsed, fresh: false };
    } catch (error) {
      return { ok: false, error: `${path}: ${reasonOf(error)}` };
    }
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : '';
    if (code === 'ENOENT') return { ok: true, state: {}, fresh: true };
    return { ok: false, error: `${path}: ${reasonOf(error)}` };
  }
}

function main() {
  const rawPath = typeof process.env.FLEET_STATE_FILE === 'string' ? process.env.FLEET_STATE_FILE.trim() : '';
  const statePath = rawPath === '' ? join(ROOT, 'state', 'fleet-state.json') : resolve(rawPath);
  const readAt = new Date();
  const read = readState(statePath);
  const lines = [];
  const add = (ok, label, value) => {
    lines.push({ status: ok ? 'PASS' : 'FAIL', label, value });
  };

  if (!read.ok) {
    add(false, 'state file', `FAILED — ${read.error}`);
    for (const label of [
      'agents',
      'messages per hour',
      'messages per agent',
      'sends per minute',
      'running chats',
      'immediate queue',
      'main queue',
    ]) {
      add(false, label, 'FAILED — state file was not read');
    }
  } else {
    const result = checkFleetLimits(read.state, readAt.getTime());
    const failed = (rule) => result.violations.filter((violation) => violation.startsWith(`${rule}:`));
    const detail = (rule, passText) => {
      const hits = failed(rule);
      return hits.length === 0 ? passText : `FAILED — ${hits.map((hit) => hit.slice(rule.length + 2)).join('; ')}`;
    };
    const counts = result.counts;
    const perAgent =
      Object.keys(counts.messagesPerAgent).length === 0
        ? 'no agent messages in the last hour'
        : Object.entries(counts.messagesPerAgent)
            .map(([agent, count]) => `${agent} ${count}`)
            .join(', ');
    add(
      true,
      'state file',
      read.fresh ? `fresh state (file not found: ${statePath})` : `read ${statePath}`,
    );
    add(
      failed('agents').length === 0,
      'agents',
      detail('agents', `${counts.agents} of ${FLEET_LIMITS.maxAgents}`),
    );
    add(
      failed('messagesPerHour').length === 0,
      'messages per hour',
      detail(
        'messagesPerHour',
        `${counts.messagesLastHour} of ${FLEET_LIMITS.maxMessagesPerHour} in the last rolling hour`,
      ),
    );
    add(
      failed('messagesPerAgent').length === 0,
      'messages per agent',
      detail(
        'messagesPerAgent',
        `max ${counts.maxMessagesForOneAgent} of ${FLEET_LIMITS.maxMessagesPerAgentPerHour} per agent (${perAgent})`,
      ),
    );
    add(
      failed('sendsPerMinute').length === 0,
      'sends per minute',
      detail(
        'sendsPerMinute',
        `max ${counts.sendsLastMinuteMax} of ${FLEET_LIMITS.maxSendsPerMinute} in any rolling minute; ` +
          `rotation ${FLEET_LIMITS.rotation.join(', ')}`,
      ),
    );
    add(
      failed('running').length === 0,
      'running chats',
      detail('running', `${counts.running} of ${FLEET_LIMITS.maxRunningChats}`),
    );
    add(
      failed('immediate').length === 0,
      'immediate queue',
      detail('immediate', `${counts.immediate} of ${FLEET_LIMITS.maxImmediateAgents}`),
    );
    add(
      failed('main').length === 0,
      'main queue',
      detail(
        'main',
        `${counts.main} on main with ${counts.immediate} immediate ` +
          `(minimum ${FLEET_LIMITS.minMainQueueAgents} main while immediate is used)`,
      ),
    );
    const stateErrors = failed('state');
    if (stateErrors.length > 0) {
      add(false, 'state values', `FAILED — ${stateErrors.map((hit) => hit.slice('state:'.length).trim()).join('; ')}`);
    }
  }

  const pass = lines.filter((line) => line.status === 'PASS').length;
  const fail = lines.filter((line) => line.status === 'FAIL').length;
  const readText = formatUtc(readAt);
  console.log(
    'fleet limits check: read-only — no sends, no keys, no writes. Limits: 5 agents, 40 messages per hour, ' +
      '8 per agent per hour, 1 send per minute in rotation, 5 chats running, immediate max 2 with at least 3 on main.',
  );
  for (const line of lines) {
    console.log(
      `${line.status}  ${line.label.padEnd(18)}: ${line.value} — source ${statePath} — read ${readText}`,
    );
  }
  console.log(`SUMMARY: PASS ${pass} FAIL ${fail} of ${lines.length} lines`);
  if (fail > 0) process.exitCode = 1;
}

main();
