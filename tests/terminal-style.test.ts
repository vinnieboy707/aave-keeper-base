// PURPOSE: Test file that checks terminal style.test for aave-keeper-base.
/**
 * Terminal styling: color only on a clean TTY, aligned PT-time output, plain
 * text when piped, and secret redaction before display.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { redactSecrets } from '../src/logger.js';
import {
  colorEnabled,
  fieldLine,
  formatLogEntry,
  formatLogLine,
  hintLine,
  parseLogLine,
  ptTimeStamp,
  restyleFieldLine,
  sectionHeader,
  styleText,
  valueTone,
} from '../src/terminal-style.js';

const ESC = '\u001b[';

describe('colorEnabled', () => {
  it('turns color off for pipes, files, CI and the standard off switches', () => {
    assert.equal(colorEnabled({ isTTY: false }, {}), false);
    assert.equal(colorEnabled({}, {}), false);
    assert.equal(colorEnabled({ isTTY: true }, { NO_COLOR: '1' }), false);
    assert.equal(colorEnabled({ isTTY: true }, { FORCE_COLOR: '0' }), false);
    assert.equal(colorEnabled({ isTTY: true }, { TERM: 'dumb' }), false);
    assert.equal(colorEnabled({ isTTY: true }, { CI: 'true' }), false);
    assert.equal(colorEnabled({ isTTY: true }, { CI: '1' }), false);
  });

  it('turns color on only for a clean terminal', () => {
    assert.equal(colorEnabled({ isTTY: true }, {}), true);
    assert.equal(colorEnabled({ isTTY: true }, { TERM: 'xterm-256color', CI: 'false' }), true);
    assert.equal(colorEnabled({ isTTY: true }, { NO_COLOR: '' }), true);
  });
});

describe('styles and plain fallbacks', () => {
  it('uses ANSI codes only when color is on', () => {
    assert.equal(styleText('hello', 'info', false), 'hello');
    assert.equal(styleText('hello', 'info', true), `${ESC}36mhello\u001b[0m`);
    assert.equal(styleText('bad', 'error', true), `${ESC}31mbad\u001b[0m`);
    assert.equal(sectionHeader('STARTUP', false), '== STARTUP ==');
    assert.ok(sectionHeader('STARTUP', true).includes(ESC));
    assert.equal(hintLine('run keeper status', false), 'Hint: run keeper status');
    assert.ok(hintLine('run keeper status', true).includes(ESC));
  });

  it('aligns status fields with the value colored by tone', () => {
    assert.equal(fieldLine('keeper process', 'UP — pid 42', false), `${'keeper process'.padEnd(18)}: UP — pid 42`);
    const colored = fieldLine('keeper process', 'UP — pid 42', true, { tone: 'success' });
    assert.ok(colored.includes(ESC));
    assert.ok(colored.includes('UP — pid 42'));
    assert.equal(restyleFieldLine('operator now      : 0xabc (on chain)', false), 'operator now      : 0xabc (on chain)');
    assert.equal(valueTone('UP — pid 1'), 'success');
    assert.equal(valueTone('DOWN — stale lock from pid 9'), 'warn');
    assert.equal(valueTone('FAILED — rpc down'), 'error');
    assert.equal(valueTone('BLOCKED — readiness is FAIL 39/40'), 'error');
    assert.equal(valueTone('READY — readiness PASS 40/40'), 'success');
    assert.equal(valueTone('1 (ethereum mainnet) — block 1'), 'plain');
  });
});

describe('Pacific time and log line parsing', () => {
  it('formats a UTC instant as readable Pacific time with seconds', () => {
    assert.equal(ptTimeStamp(new Date('2026-12-18T10:36:11.000Z')), '2026-12-18 02:36:11 AM PST');
    assert.equal(ptTimeStamp(new Date('2026-07-01T19:00:00.000Z')), '2026-07-01 12:00:00 PM PDT');
  });

  it('parses the plain logger line shape and keeps message braces that are not meta', () => {
    const parsed = parseLogLine(
      '[2026-12-18T10:36:11.000Z | 2026-12-18 02:36 AM PST] INFO  keeper starting {"mode":"DRY RUN"}',
    );
    assert.deepEqual(parsed, {
      utc: '2026-12-18T10:36:11.000Z',
      pt: '2026-12-18 02:36 AM PST',
      level: 'INFO',
      message: 'keeper starting',
      meta: '{"mode":"DRY RUN"}',
    });
    const noMeta = parseLogLine('[2026-12-18T10:36:11.000Z | 2026-12-18 02:36 AM PST] WARN  x {not json');
    assert.equal(noMeta?.message, 'x {not json');
    assert.equal(noMeta?.meta, '');
    assert.equal(parseLogLine('not a logger line'), undefined);
  });
});

describe('log formatting', () => {
  it('aligns level badges the same width for info and success', () => {
    const pt = '2026-12-18 02:36:11 AM PST';
    const info = formatLogEntry('INFO', pt, 'started', '', false);
    const success = formatLogEntry('SUCCESS', pt, 'confirmed', '', false);
    assert.equal(info.indexOf('started'), success.indexOf('confirmed'), 'message columns line up across levels');
    assert.equal(info.includes(ESC), false);
    assert.equal(success.includes(ESC), false);
  });

  it('colors each level and turns color off cleanly when plain', () => {
    const pt = '2026-12-18 02:36:11 AM PST';
    const info = formatLogEntry('INFO', pt, 'message', '', true);
    const success = formatLogEntry('SUCCESS', pt, 'message', '', true);
    const warn = formatLogEntry('WARN', pt, 'message', '', true);
    const error = formatLogEntry('ERROR', pt, 'message', '', true);
    assert.ok(info.includes(`${ESC}36m[INFO]`));
    assert.ok(success.includes(`${ESC}32m[SUCCESS]`));
    assert.ok(warn.includes(`${ESC}33m[WARN]`));
    assert.ok(error.includes(`${ESC}31m[ERROR]`));
    const plain = formatLogEntry('ERROR', pt, 'message', '{"a":1}', false);
    assert.equal(plain.includes(ESC), false);
    assert.equal(plain, `${pt}  [ERROR]    message  {"a":1}`);
  });

  it('formats a stored log line with PT time first and redacts secrets before display', () => {
    const stored =
      '[2026-12-18T10:36:11.000Z | 2026-12-18 02:36 AM PST] ERROR rpc https://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop123456';
    const plain = formatLogLine(stored, false, redactSecrets);
    assert.equal(plain.includes(ESC), false);
    assert.equal(plain.includes('abcdefghijklmnop123456'), false);
    assert.ok(plain.startsWith('2026-12-18 02:36:11 AM PST  [ERROR]'));
    assert.ok(plain.includes('/v2/***'));
    const colored = formatLogLine(stored, true, redactSecrets);
    assert.ok(colored.includes(`${ESC}31m[ERROR]`));
    assert.equal(colored.includes('abcdefghijklmnop123456'), false);
  });

  it('keeps and lightly tones non-logger lines such as readiness rows', () => {
    assert.equal(formatLogLine('FAIL  keeper funded  short', false), 'FAIL  keeper funded  short');
    assert.ok(formatLogLine('FAIL  keeper funded  short', true).includes(`${ESC}31m`));
    assert.ok(formatLogLine('WARN  gas high', true).includes(`${ESC}33m`));
    assert.ok(formatLogLine('PASS  config ok', true).includes(`${ESC}32m`));
  });
});
