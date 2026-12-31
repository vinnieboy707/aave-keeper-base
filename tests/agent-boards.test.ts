// PURPOSE: Test file that checks agent boards.test for aave-keeper-base.
/**
 * Tiered agent board tests (m259).
 *
 * Pins the store rules, the three linked boards, the three overseer roles in
 * root AGENTS.md and the no-skip approval gate. Every rule has a red case that
 * must fail. The CLI tests use a temporary store copy, never the live file.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  BOARD_STATUSES,
  BOARD_TIERS,
  TIER_ROLES,
  actAsVp,
  closeRefusal,
  decide,
  describeBoard,
  escalate,
  freshStore,
  openRows,
  postNeedsHelp,
  postRow,
  startTask,
  validateBoards,
} from '../src/agent-boards.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AGENTS = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8');
const STORE = JSON.parse(readFileSync(join(ROOT, 'data', 'agent-boards.json'), 'utf8'));

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function runNode(args: string[], env: NodeJS.ProcessEnv = {}): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function tempStore(contents = JSON.stringify(STORE, null, 2)): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-boards-'));
  const file = join(dir, 'agent-boards.json');
  writeFileSync(file, contents);
  return file;
}

describe('tiered agent boards rules', () => {
  it('passes the live store with three linked boards and all three overseers', () => {
    assert.deepEqual(validateBoards(STORE, AGENTS), []);
    assert.deepEqual([...BOARD_TIERS], [1, 2, 3]);
    assert.deepEqual([...BOARD_STATUSES], ['accepted', 'working', 'needs_help', 'needs_approval', 'done', 'refused']);
    assert.equal(TIER_ROLES[1]?.overseer, 'tier-1-overseer');
    assert.equal(TIER_ROLES[2]?.overseer, 'tier-2-reviewer');
    assert.equal(TIER_ROLES[3]?.overseer, 'main-vp');
    for (const role of Object.values(TIER_ROLES)) {
      assert.ok(AGENTS.includes(role.title), `AGENTS.md must define ${role.title}`);
    }
    assert.match(AGENTS, /Tier 1 overseer/);
    assert.match(AGENTS, /Tier 2 reviewer/);
    assert.match(AGENTS, /main VP/);
  });

  it('fails when a tier link is missing', () => {
    const noNext = clone(freshStore());
    const first = noNext.boards.find((board) => board.tier === 1);
    assert.ok(first?.links !== undefined);
    delete first.links.next;
    assert.ok(validateBoards(noNext).some((error: string) => error.includes('tier link missing')));
    const noSees = clone(freshStore());
    const third = noSees.boards.find((board) => board.tier === 3);
    assert.ok(third?.links !== undefined);
    third.links.sees = ['tier-1', 'tier-2'];
    assert.ok(validateBoards(noSees).some((error: string) => error.includes('tier 3 sees must include tier-3')));
    const noBack = clone(freshStore());
    const second = noBack.boards.find((board) => board.tier === 2);
    assert.ok(second?.links !== undefined);
    second.links.previous = 'tier-9';
    assert.ok(validateBoards(noBack).some((error: string) => error.includes('tier 2 previous must point at tier-1')));
  });

  it('fails when a tier has no overseer in the store or in AGENTS.md', () => {
    const blank = clone(freshStore());
    const second = blank.boards.find((board) => board.tier === 2);
    assert.ok(second !== undefined);
    second.overseer = '';
    assert.ok(validateBoards(blank).some((error: string) => error === 'tier 2 has no overseer'));
    const wrong = clone(freshStore());
    const first = wrong.boards.find((board) => board.tier === 1);
    assert.ok(first !== undefined);
    first.overseer = 'someone';
    assert.ok(validateBoards(wrong).some((error: string) => error.includes('expected tier-1-overseer')));
    const noRole = validateBoards(freshStore(), '# AGENTS\n\nNo board roles here.\n');
    for (const tier of [1, 2, 3]) {
      assert.ok(noRole.some((error: string) => error.includes(`tier ${tier} has no overseer role in AGENTS.md`)));
    }
  });

  it('fails when a lower tier skips a Tier 2 approval', () => {
    const store = clone(freshStore());
    startTask(store, { tier: 1, agent: 'agent-a', task: 'task-1', message: 'starting', at: '2026-12-22T10:00:00Z' });
    postRow(store, {
      tier: 3,
      agent: 'main-vp',
      task: 'task-1',
      status: 'working',
      message: 'acting without approval',
      at: '2026-12-22T10:01:00Z',
    });
    assert.ok(
      validateBoards(store).some((error: string) => error.includes('lower tier cannot skip Tier 2 approval')),
      validateBoards(store).join('; '),
    );
    assert.throws(
      () =>
        actAsVp(store, {
          agent: 'main-vp',
          task: 'task-1',
          status: 'working',
          message: 'still skipped',
          at: '2026-12-22T10:02:00Z',
        }),
      /skip Tier 2 approval/,
    );

    const escalated = clone(freshStore());
    startTask(escalated, { tier: 1, agent: 'agent-a', task: 'task-2', message: 'starting', at: '2026-12-22T10:00:00Z' });
    escalate(escalated, {
      tier: 1,
      agent: 'agent-a',
      task: 'task-2',
      question: 'May I spend the fee?',
      at: '2026-12-22T10:01:00Z',
    });
    postRow(escalated, {
      tier: 1,
      agent: 'agent-a',
      task: 'task-2',
      status: 'done',
      message: 'closed without approval',
      at: '2026-12-22T10:02:00Z',
    });
    assert.ok(
      validateBoards(escalated).some((error: string) => error.includes('lower tier cannot skip Tier 2 approval')),
      validateBoards(escalated).join('; '),
    );
  });

  it('runs the Tier 1 -> Tier 2 approval -> Tier 3 workflow and only main VP closes a refusal', () => {
    const store = clone(freshStore());
    startTask(store, { tier: 1, agent: 'agent-a', task: 'task-ok', message: 'starting', at: '2026-12-22T10:00:00Z' });
    assert.equal(openRows(store, 1).length, 1);
    assert.equal(openRows(store, 1)[0]?.status, 'accepted');

    assert.throws(
      () => postNeedsHelp(store, { tier: 1, agent: 'agent-a', task: 'task-ok', question: '  ', message: 'blocked' }),
      /exact question/,
    );
    const help = postNeedsHelp(store, {
      tier: 1,
      agent: 'agent-a',
      task: 'task-ok',
      question: 'Which RPC host should I use?',
      message: 'blocked: Which RPC host should I use?',
      at: '2026-12-22T10:01:00Z',
    });
    assert.equal(help.status, 'needs_help');
    assert.equal(help.question, 'Which RPC host should I use?');

    const escalated = escalate(store, {
      tier: 1,
      agent: 'agent-a',
      task: 'task-ok',
      question: 'May I send the transaction?',
      at: '2026-12-22T10:02:00Z',
    });
    assert.equal(escalated.tier2.status, 'needs_approval');
    assert.equal(escalated.tier2.agent, 'tier-2-reviewer');

    assert.throws(
      () => decide(store, { task: 'task-ok', by: 'tier-2-reviewer', outcome: 'approved', reason: ' ', at: '2026-12-22T10:03:00Z' }),
      /written reason/,
    );
    assert.throws(
      () => decide(store, { task: 'task-ok', by: 'agent-a', outcome: 'approved', reason: 'self approval', at: '2026-12-22T10:03:00Z' }),
      /Tier 2 reviewer/,
    );
    const decision = decide(store, {
      task: 'task-ok',
      by: 'tier-2-reviewer',
      outcome: 'approved',
      reason: 'The fee is under the daily cap.',
      at: '2026-12-22T10:03:00Z',
    });
    assert.equal(decision.outcome, 'approved');

    const acted = actAsVp(store, {
      agent: 'main-vp',
      task: 'task-ok',
      status: 'working',
      message: 'acting after approval',
      at: '2026-12-22T10:04:00Z',
    });
    assert.equal(acted.tier, 3);
    assert.deepEqual(validateBoards(store), []);
    const vpDone = actAsVp(store, {
      agent: 'main-vp',
      task: 'task-ok',
      status: 'done',
      message: 'closed on Tier 3',
      at: '2026-12-22T10:05:00Z',
    });
    assert.equal(vpDone.status, 'done');
    assert.equal(openRows(store, 1).some((row) => row.task === 'task-ok'), false);
    assert.deepEqual(validateBoards(store), []);

    const refusedStore = clone(freshStore());
    startTask(refusedStore, { tier: 1, agent: 'agent-b', task: 'task-no', message: 'starting', at: '2026-12-22T11:00:00Z' });
    escalate(refusedStore, {
      tier: 1,
      agent: 'agent-b',
      task: 'task-no',
      question: 'May I raise the cap?',
      at: '2026-12-22T11:01:00Z',
    });
    decide(refusedStore, {
      task: 'task-no',
      by: 'tier-2-reviewer',
      outcome: 'refused',
      reason: 'Raising the cap is outside the policy.',
      at: '2026-12-22T11:02:00Z',
    });
    assert.throws(
      () =>
        closeRefusal(refusedStore, {
          by: 'agent-b',
          task: 'task-no',
          message: 'closing my own refusal',
          at: '2026-12-22T11:03:00Z',
        }),
      /only the main VP/,
    );
    const closed = closeRefusal(refusedStore, {
      by: 'main-vp',
      task: 'task-no',
      message: 'Refusal confirmed; open a new item with a policy change.',
      at: '2026-12-22T11:03:00Z',
    });
    assert.equal(closed.by, 'main-vp');
    assert.deepEqual(validateBoards(refusedStore), []);
    assert.equal(openRows(refusedStore, 1).some((row) => row.task === 'task-no'), false);
    const view = describeBoard(refusedStore, 3);
    assert.equal(view.refusals?.length, 1);
    assert.equal(view.closures?.length, 1);
    assert.equal(view.boards?.length, 3);
  });

  it('refuses a closure without a Tier 2 refusal and a needs_help row without a question', () => {
    const store = clone(freshStore());
    assert.throws(
      () => closeRefusal(store, { by: 'main-vp', task: 'missing', message: 'close', at: '2026-12-22T12:00:00Z' }),
      /no Tier 2 refusal/,
    );
    const tier1 = store.boards.find((board) => board.tier === 1);
    assert.ok(tier1 !== undefined);
    tier1.rows.push({
      tier: 1,
      agent: 'agent-a',
      task: 'task-help',
      status: 'needs_help',
      message: 'I am blocked',
      at: '2026-12-22T12:00:00Z',
    });
    assert.ok(validateBoards(store).some((error: string) => error.includes('needs_help with no exact question')));
  });
});

describe('agent boards command and gate', () => {
  it('writes the workflow through the CLI and the gate goes red then green', () => {
    const file = tempStore();
    try {
      const start = runNode(['scripts/agent-board.mjs', 'start', '--tier', '1', '--agent', 'agent-a', '--task', 'cli-task', '--message', 'starting'], {
        AGENT_BOARDS_FILE: file,
      });
      assert.equal(start.status, 0, start.output);
      const help = runNode(
        ['scripts/agent-board.mjs', 'needs-help', '--tier', '1', '--agent', 'agent-a', '--task', 'cli-task', '--question', 'Which key?', '--message', 'blocked: Which key?'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.equal(help.status, 0, help.output);
      const escalateResult = runNode(
        ['scripts/agent-board.mjs', 'escalate', '--tier', '1', '--agent', 'agent-a', '--task', 'cli-task', '--question', 'May I use the key?'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.equal(escalateResult.status, 0, escalateResult.output);

      const skip = runNode(
        ['scripts/agent-board.mjs', 'act', '--agent', 'main-vp', '--task', 'cli-task', '--status', 'working', '--message', 'before approval'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.notEqual(skip.status, 0, skip.output);
      assert.match(skip.output, /skip Tier 2 approval/);

      const refused = runNode(
        ['scripts/agent-board.mjs', 'decide', '--agent', 'tier-2-reviewer', '--task', 'cli-task', '--outcome', 'refused', '--reason', 'No key use allowed.'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.equal(refused.status, 0, refused.output);
      const wrongClose = runNode(
        ['scripts/agent-board.mjs', 'close-refusal', '--agent', 'agent-a', '--task', 'cli-task', '--message', 'nope'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.notEqual(wrongClose.status, 0, wrongClose.output);
      const close = runNode(
        ['scripts/agent-board.mjs', 'close-refusal', '--agent', 'main-vp', '--task', 'cli-task', '--message', 'confirmed'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.equal(close.status, 0, close.output);
      const open = runNode(['scripts/agent-board.mjs', 'open', '--tier', '3'], { AGENT_BOARDS_FILE: file });
      assert.equal(open.status, 0, open.output);
      assert.match(open.output, /Tier 2 refusals \(1\)/);

      const green = runNode(['scripts/check-agent-boards.mjs'], { AGENT_BOARDS_FILE: file });
      assert.equal(green.status, 0, green.output);
      assert.match(green.output, /agent boards OK: 3 linked tier/);

      const broken = clone(JSON.parse(readFileSync(file, 'utf8')));
      delete broken.boards[0].links.next;
      const brokenFile = tempStore(JSON.stringify(broken, null, 2));
      try {
        const red = runNode(['scripts/check-agent-boards.mjs'], { AGENT_BOARDS_FILE: brokenFile });
        assert.notEqual(red.status, 0, red.output);
        assert.match(red.output, /tier link missing/);
      } finally {
        rmSync(join(brokenFile, '..'), { recursive: true, force: true });
      }
    } finally {
      rmSync(join(file, '..'), { recursive: true, force: true });
    }
  });

  it('cascades a Tier 3 VP close to Tier 1 and Tier 2 done rows and leaves unrelated rows open', () => {
    const file = tempStore();
    try {
      for (const task of ['cli-closed-task', 'cli-open-task']) {
        const started = runNode(
          ['scripts/agent-board.mjs', 'start', '--tier', '1', '--agent', 'agent-a', '--task', task, '--message', 'starting'],
          { AGENT_BOARDS_FILE: file },
        );
        assert.equal(started.status, 0, started.output);
      }
      const escalateResult = runNode(
        ['scripts/agent-board.mjs', 'escalate', '--tier', '1', '--agent', 'agent-a', '--task', 'cli-closed-task', '--question', 'May I close this?'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.equal(escalateResult.status, 0, escalateResult.output);
      const approved = runNode(
        ['scripts/agent-board.mjs', 'decide', '--agent', 'tier-2-reviewer', '--task', 'cli-closed-task', '--outcome', 'approved', '--reason', 'Read-only and local.'],
        { AGENT_BOARDS_FILE: file },
      );
      assert.equal(approved.status, 0, approved.output);
      const vpCloseMessage = 'Main VP closed the item; no send was made.';
      const close = runNode(
        ['scripts/agent-board.mjs', 'act', '--agent', 'main-vp', '--task', 'cli-closed-task', '--status', 'done', '--message', vpCloseMessage],
        { AGENT_BOARDS_FILE: file },
      );
      assert.equal(close.status, 0, close.output);

      const open = runNode(['scripts/agent-board.mjs', 'open', '--tier', '1'], { AGENT_BOARDS_FILE: file });
      assert.equal(open.status, 0, open.output);
      assert.equal(open.output.includes('cli-closed-task'), false, `open --tier 1 still shows closed task:\n${open.output}`);
      assert.equal(open.output.includes('cli-open-task'), true, open.output);

      const liveClosed = STORE.boards
        .find((board: { tier: number }) => board.tier === 3)
        .rows.filter((row: { status: string }) => row.status === 'done')
        .map((row: { task: string }) => row.task as string);
      for (const row of openRows(STORE, 1)) {
        assert.equal(
          liveClosed.includes(row.task as string),
          false,
          `open --tier 1 still shows live task closed on Tier 3: ${String(row.task)}`,
        );
      }

      const store = JSON.parse(readFileSync(file, 'utf8'));
      const rowsOf = (tier: number): Array<{ task: string; status: string; agent: string; message: string; at: string; closedByTier3?: unknown }> => {
        const board = store.boards.find((candidate: { tier: number }) => candidate.tier === tier);
        return board.rows as Array<{ task: string; status: string; agent: string; message: string; at: string; closedByTier3?: unknown }>;
      };
      const vpDone = rowsOf(3).find((row) => row.task === 'cli-closed-task' && row.status === 'done');
      assert.ok(vpDone !== undefined);
      for (const tier of [1, 2]) {
        const cascaded = rowsOf(tier).find((row) => row.task === 'cli-closed-task' && row.status === 'done' && row.closedByTier3 !== undefined);
        assert.ok(cascaded !== undefined, `tier ${tier} has no cascaded done row`);
        assert.deepEqual(cascaded.closedByTier3, { task: 'cli-closed-task', tier: 3, by: 'main-vp', at: vpDone.at });
        assert.equal(cascaded.message.includes(vpCloseMessage), false, 'lower row must point at the Tier 3 close, not copy its reason');
      }
      for (const tier of [1, 2, 3]) {
        assert.equal(
          rowsOf(tier).some((row) => row.task === 'cli-open-task' && ['done', 'refused'].includes(row.status)),
          false,
          `cascade closed unrelated task on tier ${tier}`,
        );
      }
      assert.deepEqual(validateBoards(store, AGENTS), []);
      const green = runNode(['scripts/check-agent-boards.mjs'], { AGENT_BOARDS_FILE: file });
      assert.equal(green.status, 0, green.output);

      const missingTier1 = clone(store);
      const tier1 = missingTier1.boards.find((board: { tier: number }) => board.tier === 1);
      tier1.rows = tier1.rows.filter(
        (row: { task: string; closedByTier3?: unknown }) => !(row.task === 'cli-closed-task' && row.closedByTier3 !== undefined),
      );
      assert.ok(validateBoards(missingTier1, AGENTS).some((error: string) => error.includes('tier 3 done row for task cli-closed-task has no cascaded done row on tier 1')));
    } finally {
      rmSync(join(file, '..'), { recursive: true, force: true });
    }
  });

  it('the real gate passes and the writer is wired into package.json, verify, RUNBOOK and AGENTS.md', () => {
    const gate = runNode(['scripts/check-agent-boards.mjs']);
    assert.equal(gate.status, 0, gate.output);
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    assert.equal(pkg.scripts?.['agent:board'], 'node scripts/agent-board.mjs');
    assert.equal(pkg.scripts?.['check:agent-boards'], 'node scripts/check-agent-boards.mjs');
    assert.match(pkg.scripts?.verify ?? '', /npm run check:agent-boards/);
    const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
    assert.ok(runbook.includes('npm run agent:board'));
    assert.ok(runbook.includes('npm run check:agent-boards'));
    const writer = readFileSync(join(ROOT, 'scripts', 'agent-board.mjs'), 'utf8');
    for (const pattern of [/eth_sendRawTransaction|eth_sendTransaction|sendTransaction|writeContract/, /privateKey|PRIVATE_KEY|KEYSTORE|viem\/accounts/]) {
      assert.equal(pattern.test(writer), false, `agent-board.mjs must not contain ${pattern}`);
    }
  });
});
