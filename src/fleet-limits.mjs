// PURPOSE: Pure rules for the five-agent fleet limits.
/**
 * Pure rules for the five-agent fleet limits.
 *
 * The limits are fixed by the fleet rules: 5 agents, at most 40 messages per
 * rolling hour in total, at most 8 per agent per rolling hour, at most 1 send
 * per rolling minute in the rotation 124e55c4, e1d2386b, bd229a74, c0b40c0e,
 * 76c1c65c, at most 5 chats running, and an immediate queue of at most 2
 * agents while at least 3 agents stay on the main queue.
 *
 * Kept in plain ESM so `scripts/fleet-check.mjs` can load it with plain node
 * and `tests/fleet-limits.test.ts` can pin each cap without network, filesystem
 * or a key. A fresh state (empty object) has zero of everything and passes.
 */

export const FLEET_LIMITS = Object.freeze({
  maxAgents: 5,
  maxMessagesPerHour: 40,
  maxMessagesPerAgentPerHour: 8,
  maxSendsPerMinute: 1,
  maxRunningChats: 5,
  maxImmediateAgents: 2,
  minMainQueueAgents: 3,
  hourMs: 3_600_000,
  minuteMs: 60_000,
  rotation: Object.freeze(['124e55c4', 'e1d2386b', 'bd229a74', 'c0b40c0e', '76c1c65c']),
});

function timeOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function nonNegativeInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/**
 * Check a fleet state against every limit.
 *
 * `state` is the parsed fleet state file: `agents` (list of agent ids),
 * `messages` and `sends` (lists of `{ agent, at }` with an ISO time or epoch
 * ms), `running` (chats running) and `queues` (`{ immediate, main }`). A
 * missing field is zero only for a fresh state; a malformed field is a
 * violation, never silently treated as zero.
 *
 * Returns `{ ok, violations, counts }`. Each violation starts with its rule
 * name so the CLI can print one PASS/FAIL line per rule.
 */
export function checkFleetLimits(state, now = Date.now()) {
  const limits = FLEET_LIMITS;
  const violations = [];
  const counts = {
    agents: 0,
    messagesLastHour: 0,
    messagesPerAgent: {},
    maxMessagesForOneAgent: 0,
    sendsLastMinuteMax: 0,
    running: 0,
    immediate: 0,
    main: 0,
  };
  const source = typeof state === 'object' && state !== null ? state : {};

  // Agents.
  if (source.agents !== undefined) {
    if (!Array.isArray(source.agents)) {
      violations.push('state: agents must be a list of agent ids');
    } else {
      counts.agents = source.agents.length;
      if (counts.agents > limits.maxAgents) {
        violations.push(`agents: ${counts.agents} agents is above the limit ${limits.maxAgents}`);
      }
    }
  }

  // Messages in the rolling hour ending at `now`.
  const hourStart = now - limits.hourMs;
  const perAgent = new Map();
  if (source.messages !== undefined) {
    if (!Array.isArray(source.messages)) {
      violations.push('state: messages must be a list');
    } else {
      source.messages.forEach((entry, index) => {
        const item = typeof entry === 'object' && entry !== null ? entry : {};
        const at = timeOf(item.at);
        const agent = typeof item.agent === 'string' && item.agent.trim() !== '' ? item.agent.trim() : undefined;
        if (at === undefined) {
          violations.push(`state: message ${index + 1} has an invalid time`);
          return;
        }
        if (agent === undefined) {
          violations.push(`state: message ${index + 1} has no agent id`);
          return;
        }
        if (at < hourStart || at > now) return;
        counts.messagesLastHour += 1;
        perAgent.set(agent, (perAgent.get(agent) ?? 0) + 1);
      });
    }
  }
  for (const [agent, count] of [...perAgent.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    counts.messagesPerAgent[agent] = count;
    if (count > counts.maxMessagesForOneAgent) counts.maxMessagesForOneAgent = count;
    if (count > limits.maxMessagesPerAgentPerHour) {
      violations.push(
        `messagesPerAgent: agent ${agent} has ${count} messages in the last hour, above the limit ${limits.maxMessagesPerAgentPerHour}`,
      );
    }
  }
  if (counts.messagesLastHour > limits.maxMessagesPerHour) {
    violations.push(
      `messagesPerHour: ${counts.messagesLastHour} messages in the last hour is above the limit ${limits.maxMessagesPerHour}`,
    );
  }

  // Sends: at most one per rolling minute, in rotation order.
  const sends = [];
  if (source.sends !== undefined) {
    if (!Array.isArray(source.sends)) {
      violations.push('state: sends must be a list');
    } else {
      source.sends.forEach((entry, index) => {
        const item = typeof entry === 'object' && entry !== null ? entry : {};
        const at = timeOf(item.at);
        const agent = typeof item.agent === 'string' && item.agent.trim() !== '' ? item.agent.trim() : undefined;
        if (at === undefined) {
          violations.push(`state: send ${index + 1} has an invalid time`);
          return;
        }
        if (agent === undefined) {
          violations.push(`state: send ${index + 1} has no agent id`);
          return;
        }
        sends.push({ agent, at });
      });
    }
  }
  sends.sort((a, b) => a.at - b.at);
  for (let i = 0; i < sends.length; i += 1) {
    let inWindow = 0;
    for (let j = i; j < sends.length; j += 1) {
      if (sends[j].at - sends[i].at < limits.minuteMs) inWindow += 1;
    }
    if (inWindow > counts.sendsLastMinuteMax) counts.sendsLastMinuteMax = inWindow;
  }
  if (counts.sendsLastMinuteMax > limits.maxSendsPerMinute) {
    violations.push(
      `sendsPerMinute: ${counts.sendsLastMinuteMax} sends in one minute is above the limit ${limits.maxSendsPerMinute}`,
    );
  }
  for (let i = 0; i < sends.length; i += 1) {
    const current = sends[i];
    const position = limits.rotation.indexOf(current.agent);
    if (position < 0) {
      violations.push(`sendsPerMinute: send agent ${current.agent} is not in the rotation`);
      continue;
    }
    if (i > 0) {
      const previous = sends[i - 1];
      const previousPosition = limits.rotation.indexOf(previous.agent);
      if (previousPosition >= 0) {
        const expected = limits.rotation[(previousPosition + 1) % limits.rotation.length];
        if (current.agent !== expected) {
          violations.push(
            `sendsPerMinute: send agent ${current.agent} is out of rotation order; expected ${expected}`,
          );
        }
      }
    }
  }

  // Running chats.
  if (source.running !== undefined) {
    const running = nonNegativeInteger(source.running);
    if (running === undefined) {
      violations.push('state: running chats must be a non-negative integer');
    } else {
      counts.running = running;
      if (running > limits.maxRunningChats) {
        violations.push(`running: ${running} running chats is above the limit ${limits.maxRunningChats}`);
      }
    }
  }

  // Queues: immediate max 2, and at least 3 on main while immediate is used.
  const queues = typeof source.queues === 'object' && source.queues !== null ? source.queues : {};
  if (queues.immediate !== undefined) {
    const immediate = nonNegativeInteger(queues.immediate);
    if (immediate === undefined) {
      violations.push('state: queues.immediate must be a non-negative integer');
    } else {
      counts.immediate = immediate;
      if (immediate > limits.maxImmediateAgents) {
        violations.push(
          `immediate: ${immediate} immediate agents is above the limit ${limits.maxImmediateAgents}`,
        );
      }
    }
  }
  if (queues.main !== undefined) {
    const main = nonNegativeInteger(queues.main);
    if (main === undefined) {
      violations.push('state: queues.main must be a non-negative integer');
    } else {
      counts.main = main;
    }
  }
  if (counts.immediate > 0 && counts.main < limits.minMainQueueAgents) {
    violations.push(
      `main: ${counts.main} main queue agents is below the minimum ${limits.minMainQueueAgents} ` +
        `while the immediate queue has ${counts.immediate} agent(s)`,
    );
  }

  return { ok: violations.length === 0, violations, counts };
}
