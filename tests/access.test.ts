// PURPOSE: Test file that checks access.test for aave-keeper-base.
/**
 * Device-only access: a dashboard with no token is an open dashboard.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACCESS,
  AttemptLimiter,
  clearedCookie,
  digest,
  isPrivateBindHost,
  parseCookies,
  parseDeviceTokens,
  sessionCookie,
  tokenMatches,
} from '../src/access.js';

const GOOD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

describe('DASH_TOKEN', () => {
  it('accepts one or several long tokens', () => {
    const one = parseDeviceTokens(GOOD);
    assert.equal(one.ok, true);
    if (one.ok) assert.deepEqual(one.tokens, [GOOD]);
    const two = parseDeviceTokens(`${GOOD}, ${OTHER}`);
    assert.equal(two.ok, true);
    if (two.ok) assert.equal(two.tokens.length, 2);
  });

  it('refuses a missing, short, repeated or placeholder token', () => {
    for (const raw of [undefined, '', ' ', 'short', `${GOOD},${GOOD}`, '<your-token>', 'changeme']) {
      assert.equal(parseDeviceTokens(raw).ok, false, String(raw));
    }
  });

  it('refuses more entries than devices the policy allows', () => {
    const many = Array.from({ length: ACCESS.maxTokens + 1 }, (_, i) => `${i}`.padStart(40, 'x')).join(',');
    assert.equal(parseDeviceTokens(many).ok, false);
  });
});

describe('token comparison', () => {
  it('matches only the exact token, constant-time over every digest', () => {
    const digests = [digest(GOOD), digest(OTHER)];
    assert.equal(tokenMatches(GOOD, digests), true);
    assert.equal(tokenMatches(OTHER, digests), true);
    assert.equal(tokenMatches(`${GOOD} `, digests), false);
    assert.equal(tokenMatches('c'.repeat(40), digests), false);
    assert.equal(tokenMatches(GOOD, []), false);
  });
});

describe('bind address policy', () => {
  it('accepts loopback, RFC1918, Tailscale and link-local addresses', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1', '10.0.0.5', '172.16.4.2', '192.168.1.20', '100.101.102.103', 'fd7a:115c:a1e0::1']) {
      assert.equal(isPrivateBindHost(host), true, host);
    }
  });

  it('refuses a public address so accidental exposure needs an override', () => {
    for (const host of ['0.0.0.0', '8.8.8.8', '172.32.0.1', '100.128.0.1', 'base.example.com']) {
      assert.equal(isPrivateBindHost(host), false, host);
    }
  });
});

describe('sessions', () => {
  it('marks the cookie HttpOnly, SameSite=Strict and optionally Secure', () => {
    const cookie = sessionCookie('dash', 'abc', { secure: true });
    assert.match(cookie, /^dash=abc/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.match(cookie, /Secure/);
    assert.match(clearedCookie('dash', { secure: false }), /Max-Age=0/);
  });

  it('parses cookies without duplicating a name', () => {
    const cookies = parseCookies('a=1; dash=xyz; a=2');
    assert.equal(cookies.get('a'), '1');
    assert.equal(cookies.get('dash'), 'xyz');
    assert.equal(parseCookies(undefined).size, 0);
  });
});

describe('attempt limiter', () => {
  it('allows the policy number, then refuses until the window resets', () => {
    let now = 0;
    const limiter = new AttemptLimiter(() => now);
    for (let i = 0; i < ACCESS.maxAttempts; i += 1) assert.equal(limiter.allow('1.2.3.4'), true);
    assert.equal(limiter.allow('1.2.3.4'), false);
    now += ACCESS.attemptWindowMs;
    assert.equal(limiter.allow('1.2.3.4'), true);
    assert.equal(limiter.allow('5.6.7.8'), true);
  });
});
