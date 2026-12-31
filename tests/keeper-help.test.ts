// PURPOSE: Test file that checks keeper help.test for aave-keeper-base.
/**
 * The phone keeper help and guide: every command, one-line summaries, the
 * situation hints, and the guided menu in color and plain modes.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DAILY_COMMANDS,
  GUIDE_CHOICES,
  KEEPER_HELP_COMMANDS,
  KEEPER_SITUATIONS,
  guideChoice,
  logsHint,
  renderGuide,
  renderGuideMenu,
  renderHelp,
  situationById,
  statusHint,
} from '../src/keeper-help.js';

const ESC = '\u001b[';

describe('the help command list', () => {
  it('names every keeper command with a one-line plain description', () => {
    const names = KEEPER_HELP_COMMANDS.map((command) => command.name);
    for (const expected of [
      'keeper help',
      'keeper guide',
      'keeper status',
      'keeper logs [dry|live]',
      'keeper start',
      'keeper live',
      'keeper stop',
      'keeper rotate-operator',
      'keeper allow-paths',
      'keeper save-owner-keystore',
    ]) {
      assert.ok(names.includes(expected), `help must list ${expected}`);
    }
    for (const command of [...KEEPER_HELP_COMMANDS, ...DAILY_COMMANDS]) {
      assert.equal(command.summary.includes('\n'), false, `${command.name} summary must be one line`);
      assert.ok(command.summary.trim().length > 10, `${command.name} needs plain words`);
    }
  });

  it('names the daily checks and tools the phone user needs', () => {
    const names = DAILY_COMMANDS.map((command) => command.name);
    for (const expected of [
      'npm run ready',
      'npm run preflight',
      'npm run gate:100',
      'npm run replay',
      'npm run report',
      'npm run status:mainnet',
      'npm run once',
      'npm run verify',
    ]) {
      assert.ok(names.includes(expected), `daily checks must list ${expected}`);
    }
  });
});

describe('renderHelp', () => {
  it('prints the full guide with no ANSI when color is off', () => {
    const text = renderHelp(false);
    assert.equal(text.includes(ESC), false);
    assert.ok(text.includes('== KEEPER HELP'));
    for (const expected of [
      'keeper status',
      'keeper logs',
      'keeper live',
      'keeper guide',
      'npm run ready',
      'npm run gate:100',
      'npm run replay',
      'Readiness fails',
      'Lock is stale',
      'Keeper is stopped',
      'NO_COLOR=1',
      'No key or password is ever printed',
    ]) {
      assert.ok(text.includes(expected), `plain help must include ${expected}`);
    }
  });

  it('adds color when color is on and keeps every hint', () => {
    const text = renderHelp(true);
    assert.ok(text.includes(ESC));
    assert.ok(text.includes('Readiness fails'));
    assert.ok(text.includes('keeper logs'));
  });
});

describe('the guided menu', () => {
  it('covers the next-step choices and answers a key with its commands', () => {
    assert.ok(GUIDE_CHOICES.length >= 8);
    const guide = renderGuide(false);
    assert.equal(guide.includes(ESC), false);
    assert.ok(guide.includes('Check the keeper now'));
    assert.ok(guide.includes('Read the last 30 log lines'));
    assert.ok(guide.includes('keeper status'));
    assert.ok(guide.includes('Hint:'));
    const menu = renderGuideMenu(true);
    assert.ok(menu.includes(ESC));
    assert.ok(menu.includes('q quits'));
    const reply = guideChoice('2', false);
    assert.ok(reply?.includes('keeper logs'));
    assert.ok(reply?.includes('Read the last 30 log lines'));
    assert.ok(guideChoice('1', true)?.includes(ESC));
    assert.equal(guideChoice('99', false), undefined);
  });
});

describe('situation hints', () => {
  it('lists every named situation with commands and a one-line hint', () => {
    for (const id of ['readiness-failed', 'stale-lock', 'keeper-stopped', 'live-blocked', 'no-color']) {
      const situation = situationById(id);
      assert.ok(situation !== undefined, `situation ${id} must exist`);
      assert.equal(situation.hint.includes('\n'), false);
      assert.ok(situation.commands.length > 0);
    }
    assert.ok(KEEPER_SITUATIONS.some((situation) => situation.title === 'Lock is stale'));
    assert.equal(situationById('no-such-situation'), undefined);
  });

  it('gives the matching next step for status facts', () => {
    const base = { pidAlive: false, staleLock: false, readinessPass: false, liveBlocked: false, operatorShort: false };
    assert.match(statusHint({ ...base, staleLock: true }), /Lock is stale/);
    assert.match(statusHint({ ...base, liveBlocked: true }), /npm run ready/);
    assert.match(statusHint({ ...base, readinessPass: true }), /keeper live/);
    assert.match(statusHint(base), /keeper start/);
    assert.match(statusHint({ ...base, pidAlive: true, liveBlocked: true }), /keeper logs/);
    assert.match(statusHint({ ...base, pidAlive: true, operatorShort: true }), /operator is below the floor/i);
    assert.match(statusHint({ ...base, pidAlive: true }), /keeper running|Keeper is running/i);
  });

  it('gives the matching next step for a log tail', () => {
    assert.match(logsHint([]), /empty/);
    assert.match(logsHint(['[2026-12-18T10:00:00.000Z | 2026-12-18 02:00 AM PST] ERROR rpc down']), /error/);
    assert.match(logsHint(['[2026-12-18T10:00:00.000Z | 2026-12-18 02:00 AM PST] WARN gas high']), /warning/);
    assert.match(logsHint(['[2026-12-18T10:00:00.000Z | 2026-12-18 02:00 AM PST] INFO  keeper starting']), /startup/);
    assert.match(logsHint(['2026-12-18T10:00:00.000Z INFO hot list ready']), /keeper status/);
  });
});
