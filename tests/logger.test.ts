// PURPOSE: Test file that checks logger.test for aave-keeper-base.
/**
 * Logger: the line shape every audit and incident report reads back.
 *
 * The send path logs before and after it broadcasts, so a logger that throws or
 * reorders output turns a race loss into a blind one. These tests pin the shape
 * (timestamp, padded level, message, optional JSON meta), the debug gate, and
 * that nothing in the module can throw on odd input.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { log, redactSecrets, setDebug, usd } from '../src/logger.js';

type Line = { channel: 'log' | 'warn' | 'error'; text: string };

let lines: Line[] = [];
const original = { log: console.log, warn: console.warn, error: console.error, noColor: process.env.NO_COLOR };

beforeEach(() => {
  lines = [];
  // Pin plain output even when the test runner itself is attached to a terminal.
  process.env.NO_COLOR = '1';
  console.log = (...args: unknown[]) => lines.push({ channel: 'log', text: args.join(' ') });
  console.warn = (...args: unknown[]) => lines.push({ channel: 'warn', text: args.join(' ') });
  console.error = (...args: unknown[]) => lines.push({ channel: 'error', text: args.join(' ') });
});

afterEach(() => {
  console.log = original.log;
  console.warn = original.warn;
  console.error = original.error;
  if (original.noColor === undefined) delete process.env.NO_COLOR;
  else process.env.NO_COLOR = original.noColor;
  setDebug(false);
});

describe('log line shape', () => {
  it('writes timestamp, padded level and message', () => {
    log.info('hello');
    assert.equal(lines.length, 1);
    assert.match(
      lines[0]!.text,
      /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| \d{4}-\d{2}-\d{2} \d{2}:\d{2} (AM|PM) (PST|PDT)\] INFO {2}hello$/,
    );
  });

  it('routes warn and error to their own streams', () => {
    log.warn('careful');
    log.error('broken');
    assert.deepEqual(
      lines.map((l) => l.channel),
      ['warn', 'error'],
    );
  });

  it('writes the success level in the same machine-readable line shape', () => {
    log.success('liquidation confirmed', { block: 123 });
    assert.equal(lines.length, 1);
    assert.equal(lines[0]!.channel, 'log');
    assert.match(
      lines[0]!.text,
      /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| \d{4}-\d{2}-\d{2} \d{2}:\d{2} (AM|PM) (PST|PDT)\] SUCCESS liquidation confirmed \{"block":123\}$/,
    );
  });

  it('adds no section lines when output is plain, so log files stay unchanged', () => {
    log.section('STARTUP');
    log.info('hello');
    assert.equal(lines.length, 1);
    assert.match(lines[0]!.text, /INFO {2}hello$/);
  });

  it('appends meta as JSON only when it has keys', () => {
    log.info('position', { user: '0xabc', hf: 0.98 });
    assert.match(lines[0]!.text, /\{"user":"0xabc","hf":0.98\}$/);
    log.info('position', {});
    assert.doesNotMatch(lines[1]!.text, /\{/);
  });

  it('suppresses debug until it is enabled', () => {
    log.debug('hidden');
    assert.equal(lines.length, 0);
    setDebug(true);
    log.debug('shown');
    assert.equal(lines.length, 1);
    assert.match(lines[0]!.text, /DEBUG/);
  });

  it('never throws on a value JSON cannot serialize', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    assert.doesNotThrow(() => log.info('circular', circular));
    assert.doesNotThrow(() => log.info('bigint', { wei: 10n }));
  });
});

describe('redactSecrets', () => {
  it('strips a key carried in a viem error URL', () => {
    const message =
      'HTTP request failed.\n\nURL: https://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop123456\nRequest body: {}';
    assert.equal(
      redactSecrets(message),
      'HTTP request failed.\n\nURL: https://base-mainnet.g.alchemy.com/v2/***\nRequest body: {}',
    );
  });

  it('strips query keys, discord webhook tokens and telegram bot tokens', () => {
    assert.equal(redactSecrets('https://rpc.example/?apikey=abc123&x=1'), 'https://rpc.example/?apikey=***&x=1');
    assert.equal(
      redactSecrets('https://discord.com/api/webhooks/1234567890/abcdefghijklmnopqrstuvwx'),
      'https://discord.com/api/webhooks/1234567890/***',
    );
    assert.equal(redactSecrets('https://api.telegram.org/bot123456:ABC-def_ghi/getMe'), 'https://api.telegram.org/bot***/getMe');
  });

  it('strips a key carried in a wss URL', () => {
    assert.equal(
      redactSecrets('wss://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop123456'),
      'wss://base-mainnet.g.alchemy.com/v2/***',
    );
    assert.equal(
      redactSecrets('wss://rpc.example/abcdefghijklmnopqrstuvwxyz0123456789'),
      'wss://rpc.example/***',
    );
    assert.equal(redactSecrets('wss://example.quiknode.pro/abc123/'), 'https://*.quiknode.pro/***');
  });

  it('is applied to the message and to metadata before output', () => {
    log.error('rpc down: https://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop123456');
    log.warn('delivery', { webhook: 'https://discord.com/api/webhooks/42/abcdefghijklmnopqrstuvwx' });
    assert.doesNotMatch(lines[0]!.text, /abcdefghijklmnop123456/);
    assert.doesNotMatch(lines[1]!.text, /abcdefghijklmnopqrstuvwx/);
  });
});

describe('usd', () => {
  it('uses four decimals below one dollar and two above', () => {
    assert.equal(usd(0.123456), '$0.1235');
    assert.equal(usd(12.3456), '$12.35');
  });

  it('keeps the sign in front of the dollar mark', () => {
    assert.equal(usd(-3.5), '-$3.50');
    assert.equal(usd(0), '$0.0000');
  });
});
