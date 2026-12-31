// PURPOSE: Test file that checks m328 doc sweep.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import '../src/replay.js';
import '../src/profit-floor.js';

/**
 * Tokens that describe a local profit floor above the zero line. The on-chain
 * `minProfitBps` owner setting is separate and is allowed to stay.
 */
const STALE_TOKENS: RegExp[] = [
  /REPLAY_FLOOR_BPS/,
  /floor30bps/i,
  /floor_30bps/i,
  /30 bps replay floor/i,
  /gas \+ \$?0\.01/,
  /gas plus \$?0\.01/i,
  /gas plus one cent/i,
  /0\.01 (USD )?floor/i,
  /one[- ]cent floor/i,
];

const ENGINE_DOCS = [
  'docs/POLICY.md',
  'docs/COMPETITION.md',
  'docs/FRONT-RUNNING.md',
  'docs/PROFIT-OPTIONS.md',
  'docs/REFERENCE.md',
];

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function walkSrc(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkSrc(full, out);
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('m328: no doc or comment describes a local floor above zero', () => {
  it('engine docs do not describe a local floor above zero', () => {
    for (const doc of ENGINE_DOCS) {
      const text = read(doc);
      for (const token of STALE_TOKENS) {
        assert.doesNotMatch(text, token, `${doc} still describes a local floor above zero (${token})`);
      }
      // A line that names minProfitOverGasUsd and 0.01 together is a stale floor.
      for (const line of text.split('\n')) {
        if (/minProfitOverGasUsd/.test(line) && /0\.01/.test(line)) {
          assert.fail(`${doc} line still ties minProfitOverGasUsd to 0.01: ${line.trim()}`);
        }
      }
    }
  });

  it('src comments do not describe a local floor above zero', () => {
    for (const file of walkSrc('src')) {
      const text = read(file);
      for (const token of STALE_TOKENS) {
        assert.doesNotMatch(text, token, `${file} still describes a local floor above zero (${token})`);
      }
      for (const line of text.split('\n')) {
        if (/minProfitOverGasUsd/.test(line) && /0\.01/.test(line)) {
          assert.fail(`${file} line still ties minProfitOverGasUsd to 0.01: ${line.trim()}`);
        }
      }
    }
  });
});
