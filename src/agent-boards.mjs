// PURPOSE: Pure rules for the tiered agent boards.
/**
 * Pure rules for the tiered agent boards.
 *
 * One board store holds three linked boards. Each row carries agent, task,
 * status, message and at. Tier 1 is the work board, Tier 2 is the approval
 * board and Tier 3 is the main VP board that sees every board.
 *
 * The rules this module enforces:
 *   - every tier 1..3 has a board and an overseer, and root AGENTS.md defines
 *     that overseer role;
 *   - the boards are linked both ways (Tier 1 -> Tier 2 -> Tier 3) and Tier 3
 *     sees every board;
 *   - an escalated item needs a Tier 2 approval with a written reason before a
 *     lower tier acts on it;
 *   - only the main VP (Tier 3 overseer) closes a Tier 2 refusal;
 *   - a Tier 3 VP close writes a done row on Tier 1 and Tier 2 for the same
 *     task id, and both lower rows point at the Tier 3 close instead of
 *     copying its reason.
 *
 * Kept in plain ESM so `scripts/agent-board.mjs`,
 * `scripts/check-agent-boards.mjs` and `tests/agent-boards.test.ts` share the
 * same rules with plain node and no dependencies.
 */

export const BOARD_TIERS = Object.freeze([1, 2, 3]);
export const BOARD_STATUSES = Object.freeze([
  'accepted',
  'working',
  'needs_help',
  'needs_approval',
  'done',
  'refused',
]);

export const TIER_ROLES = Object.freeze({
  1: Object.freeze({
    overseer: 'tier-1-overseer',
    title: 'Tier 1 overseer',
    duty: 'watches acceptances and blocked items',
  }),
  2: Object.freeze({
    overseer: 'tier-2-reviewer',
    title: 'Tier 2 reviewer',
    duty: 'approves or refuses each escalated item with a written reason',
  }),
  3: Object.freeze({
    overseer: 'main-vp',
    title: 'main VP',
    duty: 'sees every board, every escalation and every refusal; only the main VP closes a Tier 2 refusal',
  }),
});

export function freshStore() {
  return {
    version: 1,
    store: 'data/agent-boards.json',
    boards: [
      {
        tier: 1,
        id: 'tier-1',
        name: 'Tier 1 work board',
        overseer: 'tier-1-overseer',
        links: { next: 'tier-2' },
        rows: [],
      },
      {
        tier: 2,
        id: 'tier-2',
        name: 'Tier 2 approval board',
        overseer: 'tier-2-reviewer',
        links: { previous: 'tier-1', next: 'tier-3' },
        approvalRequired: true,
        rows: [],
      },
      {
        tier: 3,
        id: 'tier-3',
        name: 'Tier 3 main VP board',
        overseer: 'main-vp',
        links: { previous: 'tier-2', sees: ['tier-1', 'tier-2', 'tier-3'] },
        closesRefusals: true,
        rows: [],
      },
    ],
    decisions: [],
    closures: [],
  };
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function validTime(value) {
  if (!nonEmpty(value)) return false;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function timeOf(value) {
  return validTime(value) ? Date.parse(value) : undefined;
}

function boardOf(store, tier) {
  return (Array.isArray(store.boards) ? store.boards : []).find((board) => isObject(board) && board.tier === tier);
}

function rowsOf(store, tier) {
  const board = boardOf(store, tier);
  return board && Array.isArray(board.rows) ? board.rows : [];
}

function decisionsOf(store) {
  return Array.isArray(store.decisions) ? store.decisions : [];
}

function closuresOf(store) {
  return Array.isArray(store.closures) ? store.closures : [];
}

function approvedBefore(store, task, at) {
  const before = timeOf(at);
  return decisionsOf(store).some(
    (decision) =>
      isObject(decision) &&
      decision.task === task &&
      decision.tier === 2 &&
      decision.outcome === 'approved' &&
      nonEmpty(decision.reason) &&
      timeOf(decision.at) !== undefined &&
      (before === undefined || timeOf(decision.at) <= before),
  );
}

function refusedDecision(store, task) {
  return decisionsOf(store).some(
    (decision) => isObject(decision) && decision.task === task && decision.tier === 2 && decision.outcome === 'refused',
  );
}

/**
 * Validates a board store. `agentsText` is the root AGENTS.md text: when given,
 * every tier's overseer role must be defined there. Returns one string per
 * problem; an empty list means the store is valid.
 */
export function validateBoards(store, agentsText = '') {
  const errors = [];
  if (!isObject(store)) return ['store must be a JSON object'];
  if (store.version !== 1) errors.push(`store version must be 1, got ${String(store.version)}`);
  if (!Array.isArray(store.boards)) {
    errors.push('store has no boards array');
    return errors;
  }

  const seenTiers = new Set();
  for (const board of store.boards) {
    if (!isObject(board)) {
      errors.push('boards[] entry must be an object');
      continue;
    }
    if (!BOARD_TIERS.includes(board.tier)) {
      errors.push(`board has unknown tier ${String(board.tier)}`);
      continue;
    }
    if (seenTiers.has(board.tier)) errors.push(`tier ${board.tier} has more than one board`);
    seenTiers.add(board.tier);
    if (!nonEmpty(board.id)) errors.push(`tier ${board.tier} board has no id`);
    if (!nonEmpty(board.name)) errors.push(`tier ${board.tier} board has no name`);
  }

  const boardIds = new Map();
  for (const tier of BOARD_TIERS) {
    const board = boardOf(store, tier);
    const role = TIER_ROLES[tier];
    if (board === undefined) {
      errors.push(`tier ${tier} has no board`);
      errors.push(`tier ${tier} has no overseer`);
      continue;
    }
    boardIds.set(tier, board.id);
    if (!nonEmpty(board.overseer)) {
      errors.push(`tier ${tier} has no overseer`);
    } else if (board.overseer !== role.overseer) {
      errors.push(`tier ${tier} overseer is ${board.overseer}, expected ${role.overseer} (${role.title})`);
    }
    if (agentsText !== '' && !agentsText.includes(role.title)) {
      errors.push(`tier ${tier} has no overseer role in AGENTS.md: expected "${role.title}" (${role.duty})`);
    }
  }

  const id1 = boardIds.get(1) ?? 'tier-1';
  const id2 = boardIds.get(2) ?? 'tier-2';
  const id3 = boardIds.get(3) ?? 'tier-3';
  const b1 = boardOf(store, 1);
  const b2 = boardOf(store, 2);
  const b3 = boardOf(store, 3);
  if (b1 !== undefined && (!isObject(b1.links) || b1.links.next !== id2)) {
    errors.push(`tier link missing: tier 1 next must point at ${id2}`);
  }
  if (b2 !== undefined) {
    if (!isObject(b2.links) || b2.links.previous !== id1) {
      errors.push(`tier link missing: tier 2 previous must point at ${id1}`);
    }
    if (!isObject(b2.links) || b2.links.next !== id3) {
      errors.push(`tier link missing: tier 2 next must point at ${id3}`);
    }
    if (b2.approvalRequired !== true) {
      errors.push('tier link missing: tier 2 approvalRequired must be true');
    }
  }
  if (b3 !== undefined) {
    if (!isObject(b3.links) || b3.links.previous !== id2) {
      errors.push(`tier link missing: tier 3 previous must point at ${id2}`);
    }
    const sees = isObject(b3.links) && Array.isArray(b3.links.sees) ? b3.links.sees : [];
    for (const id of [id1, id2, id3]) {
      if (!sees.includes(id)) errors.push(`tier link missing: tier 3 sees must include ${id}`);
    }
    if (b3.closesRefusals !== true) {
      errors.push('tier link missing: tier 3 closesRefusals must be true');
    }
  }

  // Rows: required fields, status enum, time and the needs_help question.
  for (const board of store.boards) {
    if (!isObject(board) || !BOARD_TIERS.includes(board.tier)) continue;
    if (!Array.isArray(board.rows)) {
      errors.push(`tier ${board.tier} board rows must be an array`);
      continue;
    }
    board.rows.forEach((row, index) => {
      const where = `tier ${board.tier} row ${index + 1}`;
      if (!isObject(row)) {
        errors.push(`${where} must be an object`);
        return;
      }
      for (const field of ['agent', 'task', 'message', 'at']) {
        if (!nonEmpty(row[field])) errors.push(`${where} has no ${field}`);
      }
      if (!BOARD_STATUSES.includes(row.status)) {
        errors.push(`${where} status "${String(row.status)}" is not one of ${BOARD_STATUSES.join(', ')}`);
      }
      if (row.tier !== undefined && row.tier !== board.tier) {
        errors.push(`${where} has tier ${String(row.tier)} but sits on tier ${board.tier}`);
      }
      if (!validTime(row.at)) errors.push(`${where} at "${String(row.at)}" is not an ISO timestamp`);
      if (row.status === 'needs_help' && !nonEmpty(row.question)) {
        errors.push(`${where} is needs_help with no exact question`);
      }
    });
  }

  if (store.decisions !== undefined && !Array.isArray(store.decisions)) {
    errors.push('store decisions must be an array');
  }
  const overseer2 = b2 && nonEmpty(b2.overseer) ? b2.overseer : TIER_ROLES[2].overseer;
  for (const [index, decision] of decisionsOf(store).entries()) {
    const where = `decision ${index + 1}`;
    if (!isObject(decision)) {
      errors.push(`${where} must be an object`);
      continue;
    }
    if (!nonEmpty(decision.task)) errors.push(`${where} has no task`);
    if (decision.tier !== 2) errors.push(`${where} must be a Tier 2 decision`);
    if (decision.outcome !== 'approved' && decision.outcome !== 'refused') {
      errors.push(`${where} outcome "${String(decision.outcome)}" must be approved or refused`);
    }
    if (decision.by !== overseer2) {
      errors.push(`${where} by "${String(decision.by)}" must be the Tier 2 reviewer ${overseer2}`);
    }
    if (!nonEmpty(decision.reason)) errors.push(`${where} for task ${String(decision.task)} has no written reason`);
    if (!validTime(decision.at)) errors.push(`${where} at "${String(decision.at)}" is not an ISO timestamp`);
    if (nonEmpty(decision.task)) {
      const escalated = rowsOf(store, 2).some(
        (row) => isObject(row) && row.task === decision.task && row.status === 'needs_approval',
      );
      if (!escalated) errors.push(`${where} for task ${decision.task} has no Tier 2 needs_approval row`);
    }
  }

  if (store.closures !== undefined && !Array.isArray(store.closures)) {
    errors.push('store closures must be an array');
  }
  const overseer3 = b3 && nonEmpty(b3.overseer) ? b3.overseer : TIER_ROLES[3].overseer;
  for (const [index, closure] of closuresOf(store).entries()) {
    const where = `closure ${index + 1}`;
    if (!isObject(closure)) {
      errors.push(`${where} must be an object`);
      continue;
    }
    if (!nonEmpty(closure.task)) errors.push(`${where} has no task`);
    if (closure.by !== overseer3) {
      errors.push(`only the main VP (${overseer3}) can close a Tier 2 refusal; ${where} by "${String(closure.by)}" is refused`);
    }
    if (!nonEmpty(closure.message)) errors.push(`${where} has no message`);
    if (!validTime(closure.at)) errors.push(`${where} at "${String(closure.at)}" is not an ISO timestamp`);
    if (nonEmpty(closure.task) && !refusedDecision(store, closure.task)) {
      errors.push(`${where} for task ${closure.task} needs a Tier 2 refusal first`);
    }
  }

  // No skipped approval: Tier 3 acts only after a Tier 2 approval with a
  // written reason. Tier 1 cannot close an escalated item without approval.
  for (const board of store.boards) {
    if (!isObject(board) || !BOARD_TIERS.includes(board.tier) || !Array.isArray(board.rows)) continue;
    for (const row of board.rows) {
      if (!isObject(row) || !nonEmpty(row.task)) continue;
      if (board.tier !== 3 && row.closedByTier3 !== undefined) {
        if (row.status !== 'done' || !isObject(row.closedByTier3)) {
          errors.push(`tier ${board.tier} cascade row for task ${row.task} must be done with a Tier 3 close pointer`);
        } else {
          const link = row.closedByTier3;
          const points = rowsOf(store, 3).some(
            (other) =>
              isObject(other) &&
              other.tier === 3 &&
              other.task === row.task &&
              other.status === 'done' &&
              other.agent === link.by &&
              other.at === link.at,
          );
          if (link.tier !== 3 || link.task !== row.task || !nonEmpty(link.by) || !validTime(link.at) || !points) {
            errors.push(`tier ${board.tier} cascade row for task ${row.task} does not point at a Tier 3 done row`);
          }
        }
      }
      if (board.tier === 3 && row.status === 'done') {
        for (const lower of [1, 2]) {
          const cascaded = rowsOf(store, lower).some(
            (other) =>
              isObject(other) &&
              other.task === row.task &&
              other.status === 'done' &&
              isObject(other.closedByTier3) &&
              other.closedByTier3.tier === 3 &&
              other.closedByTier3.task === row.task &&
              other.closedByTier3.by === row.agent &&
              other.closedByTier3.at === row.at,
          );
          if (!cascaded) {
            errors.push(`tier 3 done row for task ${row.task} has no cascaded done row on tier ${lower}`);
          }
        }
      }
      if (board.tier === 3) {
        if (row.closesRefusal === true) {
          if (!refusedDecision(store, row.task)) {
            errors.push(`lower tier cannot skip Tier 2 approval: tier 3 closure row for task ${row.task} has no Tier 2 refusal`);
          }
          const closed = closuresOf(store).some(
            (closure) => isObject(closure) && closure.task === row.task && closure.by === overseer3,
          );
          if (!closed) errors.push(`tier 3 closure row for task ${row.task} has no main VP closure`);
          continue;
        }
        if (!approvedBefore(store, row.task, row.at)) {
          errors.push(
            `lower tier cannot skip Tier 2 approval: tier 3 row for task ${row.task} at ${row.at} needs an approved Tier 2 decision with a written reason first`,
          );
        }
      }
      if (board.tier === 1 && (row.status === 'done' || row.status === 'refused') && row.closedByTier3 === undefined) {
        const rowAt = timeOf(row.at) ?? 0;
        const escalatedBefore = rowsOf(store, 1).some(
          (other) =>
            isObject(other) &&
            other.task === row.task &&
            other.status === 'needs_approval' &&
            (timeOf(other.at) ?? Infinity) <= rowAt,
        );
        if (escalatedBefore && !approvedBefore(store, row.task, row.at)) {
          errors.push(
            `lower tier cannot skip Tier 2 approval: tier 1 ${row.status} row for task ${row.task} comes after needs_approval without an approved Tier 2 decision with a written reason`,
          );
        }
      }
      if (board.tier === 1 && row.status === 'needs_approval') {
        const linked = rowsOf(store, 2).some(
          (other) => isObject(other) && other.task === row.task && other.status === 'needs_approval',
        );
        if (!linked) {
          errors.push(`tier link missing: tier 1 needs_approval for task ${row.task} has no Tier 2 needs_approval row`);
        }
      }
    }
  }

  return errors;
}

function nowIso(at) {
  return nonEmpty(at) ? at.trim() : new Date().toISOString();
}

function requireTier(store, tier) {
  const board = boardOf(store, tier);
  if (board === undefined) throw new Error(`REFUSED tier ${tier} has no board`);
  if (!Array.isArray(board.rows)) board.rows = [];
  return board;
}

function isClosedRow(row) {
  return isObject(row) && ['done', 'refused'].includes(row.status);
}

function openFromRows(rows) {
  const present = rows.filter((row) => isObject(row));
  const latest = new Map();
  for (const row of present) {
    if (nonEmpty(row.task)) latest.set(row.task, row);
  }
  return present.filter((row) => {
    if (isClosedRow(row)) return false;
    const last = nonEmpty(row.task) ? latest.get(row.task) : undefined;
    return last !== undefined && !isClosedRow(last);
  });
}

export function openRows(store, tier) {
  if (tier === 3) {
    return openFromRows(BOARD_TIERS.flatMap((t) => rowsOf(store, t)));
  }
  return openFromRows(rowsOf(store, tier));
}

export function describeBoard(store, tier) {
  if (tier === 3) {
    return {
      tier: 3,
      boards: BOARD_TIERS.map((t) => {
        const board = boardOf(store, t);
        return { tier: t, id: board?.id ?? '', name: board?.name ?? '', overseer: board?.overseer ?? '', rows: rowsOf(store, t) };
      }),
      open: openRows(store, 3),
      decisions: decisionsOf(store),
      refusals: decisionsOf(store).filter((d) => isObject(d) && d.outcome === 'refused'),
      closures: closuresOf(store),
    };
  }
  const board = requireTier(store, tier);
  return {
    tier,
    id: board.id,
    name: board.name,
    overseer: board.overseer,
    rows: board.rows,
    open: openRows(store, tier),
    decisions: tier === 2 ? decisionsOf(store) : [],
  };
}

export function postRow(store, input) {
  const board = requireTier(store, input.tier);
  if (!nonEmpty(input.agent)) throw new Error('REFUSED agent is required');
  if (!nonEmpty(input.task)) throw new Error('REFUSED task is required');
  if (!BOARD_STATUSES.includes(input.status)) {
    throw new Error(`REFUSED status "${String(input.status)}" is not one of ${BOARD_STATUSES.join(', ')}`);
  }
  if (!nonEmpty(input.message)) throw new Error('REFUSED message is required');
  if (input.status === 'needs_help' && !nonEmpty(input.question)) {
    throw new Error('REFUSED needs_help needs the exact question');
  }
  if (input.status === 'needs_help' && !input.message.includes(input.question.trim())) {
    throw new Error('REFUSED needs_help message must carry the exact question');
  }
  const row = {
    tier: input.tier,
    agent: input.agent.trim(),
    task: input.task.trim(),
    status: input.status,
    message: input.message.trim(),
    at: nowIso(input.at),
  };
  if (nonEmpty(input.question)) row.question = input.question.trim();
  if (nonEmpty(input.reason)) row.reason = input.reason.trim();
  board.rows.push(row);
  return row;
}

export function startTask(store, input) {
  if (input.tier !== 1) throw new Error('REFUSED start posts accepted on the Tier 1 board (--tier 1)');
  const latest = rowsOf(store, 1).filter((row) => isObject(row) && row.task === input.task && row.agent !== input.agent);
  const held = latest.length > 0 ? [...rowsOf(store, 1)].reverse().find((row) => isObject(row) && row.task === input.task) : undefined;
  if (held !== undefined && !['done', 'refused'].includes(held.status) && held.agent !== input.agent) {
    throw new Error(`REFUSED task ${input.task} is held by ${held.agent}`);
  }
  return postRow(store, { ...input, tier: 1, status: 'accepted' });
}

export function postNeedsHelp(store, input) {
  if (input.tier !== 1) throw new Error('REFUSED needs-help posts on the Tier 1 board (--tier 1)');
  return postRow(store, { ...input, tier: 1, status: 'needs_help' });
}

export function escalate(store, input) {
  if (input.tier !== 1) throw new Error('REFUSED escalate starts on the Tier 1 board (--tier 1)');
  if (!nonEmpty(input.question)) throw new Error('REFUSED escalate needs the exact question');
  const board1 = requireTier(store, 1);
  const board2 = requireTier(store, 2);
  const latest = [...board1.rows].reverse().find((row) => isObject(row) && row.task === input.task);
  if (latest === undefined || latest.agent !== input.agent) {
    throw new Error(`REFUSED task ${input.task} is not held by ${input.agent}; post accepted first`);
  }
  if (!['accepted', 'working', 'needs_help'].includes(latest.status)) {
    throw new Error(`REFUSED task ${input.task} is ${latest.status} and cannot be escalated`);
  }
  const at = nowIso(input.at);
  const row1 = {
    tier: 1,
    agent: input.agent.trim(),
    task: input.task.trim(),
    status: 'needs_approval',
    message: `needs approval: ${input.question.trim()}`,
    question: input.question.trim(),
    at,
  };
  board1.rows.push(row1);
  const row2 = {
    tier: 2,
    agent: board2.overseer,
    task: input.task.trim(),
    status: 'needs_approval',
    message: `escalated from ${board1.id}: ${input.question.trim()}`,
    at,
  };
  board2.rows.push(row2);
  return { tier1: row1, tier2: row2 };
}

export function decide(store, input) {
  const board2 = requireTier(store, 2);
  if (input.by !== board2.overseer) {
    throw new Error(`REFUSED only the Tier 2 reviewer (${board2.overseer}) can approve or refuse`);
  }
  if (input.outcome !== 'approved' && input.outcome !== 'refused') {
    throw new Error('REFUSED outcome must be approved or refused');
  }
  if (!nonEmpty(input.reason)) throw new Error('REFUSED a Tier 2 decision needs a written reason');
  if (!nonEmpty(input.task)) throw new Error('REFUSED task is required');
  const pending = board2.rows.some((row) => isObject(row) && row.task === input.task && row.status === 'needs_approval');
  if (!pending) throw new Error(`REFUSED task ${input.task} has no escalated needs_approval row on the Tier 2 board`);
  const already = decisionsOf(store).some((decision) => isObject(decision) && decision.task === input.task);
  if (already) throw new Error(`REFUSED task ${input.task} already has a Tier 2 decision`);
  const at = nowIso(input.at);
  const decision = {
    task: input.task.trim(),
    tier: 2,
    by: input.by,
    outcome: input.outcome,
    reason: input.reason.trim(),
    at,
  };
  if (!Array.isArray(store.decisions)) store.decisions = [];
  store.decisions.push(decision);
  board2.rows.push({
    tier: 2,
    agent: input.by,
    task: input.task.trim(),
    status: input.outcome === 'approved' ? 'done' : 'refused',
    message: `${input.outcome}: ${input.reason.trim()}`,
    reason: input.reason.trim(),
    at,
  });
  return decision;
}

function cascadeClose(store, task, by, at) {
  const pointer = { task, tier: 3, by, at };
  const rows = [];
  for (const tier of [1, 2]) {
    const board = requireTier(store, tier);
    const already = board.rows.some(
      (row) =>
        isObject(row) &&
        row.task === task &&
        row.status === 'done' &&
        isObject(row.closedByTier3) &&
        row.closedByTier3.tier === 3 &&
        row.closedByTier3.task === task &&
        row.closedByTier3.by === by &&
        row.closedByTier3.at === at,
    );
    if (already) continue;
    const row = {
      tier,
      agent: board.overseer,
      task,
      status: 'done',
      message: `closed by Tier 3 main VP at ${at}; see tier 3 done row for ${task}`,
      closedByTier3: { ...pointer },
      at,
    };
    board.rows.push(row);
    rows.push(row);
  }
  return rows;
}

export function actAsVp(store, input) {
  const board3 = requireTier(store, 3);
  if (input.agent !== board3.overseer) {
    throw new Error(`REFUSED only the main VP (${board3.overseer}) acts on the Tier 3 board`);
  }
  if (!BOARD_STATUSES.includes(input.status)) {
    throw new Error(`REFUSED status "${String(input.status)}" is not one of ${BOARD_STATUSES.join(', ')}`);
  }
  if (!nonEmpty(input.task)) throw new Error('REFUSED task is required');
  if (!nonEmpty(input.message)) throw new Error('REFUSED message is required');
  if (input.status === 'needs_help' && !nonEmpty(input.question)) {
    throw new Error('REFUSED needs_help needs the exact question');
  }
  const at = nowIso(input.at);
  if (!approvedBefore(store, input.task.trim(), at)) {
    throw new Error(`REFUSED lower tier cannot skip Tier 2 approval: task ${input.task.trim()} has no approved Tier 2 decision with a written reason`);
  }
  const row = {
    tier: 3,
    agent: input.agent,
    task: input.task.trim(),
    status: input.status,
    message: input.message.trim(),
    at,
  };
  if (nonEmpty(input.question)) row.question = input.question.trim();
  board3.rows.push(row);
  if (row.status === 'done') cascadeClose(store, row.task, row.agent, row.at);
  return row;
}

export function closeRefusal(store, input) {
  const board3 = requireTier(store, 3);
  if (input.by !== board3.overseer) {
    throw new Error(`REFUSED only the main VP (${board3.overseer}) can close a Tier 2 refusal`);
  }
  if (!nonEmpty(input.task)) throw new Error('REFUSED task is required');
  if (!nonEmpty(input.message)) throw new Error('REFUSED closing message is required');
  if (!refusedDecision(store, input.task.trim())) {
    throw new Error(`REFUSED task ${input.task.trim()} has no Tier 2 refusal to close`);
  }
  if (closuresOf(store).some((closure) => isObject(closure) && closure.task === input.task.trim())) {
    throw new Error(`REFUSED task ${input.task.trim()} refusal is already closed`);
  }
  const at = nowIso(input.at);
  const closure = { task: input.task.trim(), tier: 3, by: input.by, message: input.message.trim(), at };
  if (!Array.isArray(store.closures)) store.closures = [];
  store.closures.push(closure);
  board3.rows.push({
    tier: 3,
    agent: input.by,
    task: input.task.trim(),
    status: 'done',
    message: `closed Tier 2 refusal: ${input.message.trim()}`,
    closesRefusal: true,
    at,
  });
  cascadeClose(store, closure.task, closure.by, closure.at);
  return closure;
}
