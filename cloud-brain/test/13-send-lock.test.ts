// PURPOSE: 13 send lock.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { BrainState } from '../src/worker.js';
import {
  SEND_LOCK_ALARM_KEY,
  SEND_LOCK_KEY,
  SEND_LOCK_MAX_TTL_MS,
  SEND_LOCK_MIN_TTL_MS,
  SEND_LOCK_TTL_MS,
  type SendLockAlarmResult,
  type SendLockResult,
} from '../src/send-lock.js';
import type { Env } from '../src/types.js';

class FakeDoStorage {
  readonly map = new Map<string, unknown>();
  alarmAt: number | null = null;
  setAlarmCalls: number[] = [];
  deleteAlarmCalls = 0;
  failGet: Error | null = null;
  failPut: Error | null = null;
  failDelete: Error | null = null;
  failSetAlarm: Error | null = null;
  failDeleteAlarm: Error | null = null;
  private puts = 0;
  failPutOnCall: number | null = null;

  async get<T>(key: string): Promise<T | undefined> {
    if (this.failGet) throw this.failGet;
    return this.map.has(key) ? (structuredClone(this.map.get(key)) as T) : undefined;
  }

  async put<T>(key: string, value: T): Promise<void> {
    this.puts += 1;
    if (this.failPut) throw this.failPut;
    if (this.failPutOnCall !== null && this.puts === this.failPutOnCall) throw new Error('put failed on call');
    this.map.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<void> {
    if (this.failDelete) throw this.failDelete;
    this.map.delete(key);
  }

  async getAlarm(): Promise<number | null> {
    return this.alarmAt;
  }

  async setAlarm(scheduledTime: number | Date): Promise<void> {
    if (this.failSetAlarm) throw this.failSetAlarm;
    const ms = typeof scheduledTime === 'number' ? scheduledTime : scheduledTime.getTime();
    this.alarmAt = ms;
    this.setAlarmCalls.push(ms);
  }

  async deleteAlarm(): Promise<void> {
    if (this.failDeleteAlarm) throw this.failDeleteAlarm;
    this.alarmAt = null;
    this.deleteAlarmCalls += 1;
  }
}

const ENV: Env = { BRAIN_TOKEN: 'secret-token' };
const T0 = '2026-12-20T19:00:00.000Z';
const EXPIRY0 = '2026-12-20T19:02:00.000Z';
const LOCK_AUTH = { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' };

function lockRequest(path: string, body: unknown, headers: Record<string, string> = LOCK_AUTH, method = 'POST'): Request {
  return new Request(`https://brain.internal${path}`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body) });
}

test('send lock constants keep the lock short', () => {
  assert.equal(SEND_LOCK_TTL_MS, 120_000);
  assert.equal(SEND_LOCK_MIN_TTL_MS, 1_000);
  assert.equal(SEND_LOCK_MAX_TTL_MS, 600_000);
});

test('two callers racing for the send lock: exactly one wins, the other is refused loudly', async () => {
  const storage = new FakeDoStorage();
  let clock = new Date(T0);
  const state = new BrainState({ storage }, ENV, () => clock);

  const [a, b] = await Promise.all([state.acquireSendLock('caller-a'), state.acquireSendLock('caller-b')]);
  const winners = [a, b].filter((r) => r.ok);
  const losers = [a, b].filter((r) => !r.ok);
  assert.equal(winners.length, 1, 'only one caller may hold the send lock');
  assert.equal(losers.length, 1);

  const winner = winners[0];
  const loser = losers[0];
  assert.equal(winner.ok, true);
  if (winner.ok) {
    assert.equal(winner.status, 'acquired');
    assert.equal(winner.releasedStale, false);
    assert.equal(winner.lock.expiresAt, EXPIRY0);
  }
  assert.equal(loser.ok, false);
  if (!loser.ok) {
    assert.equal(loser.status, 'LOCKED');
    assert.equal(loser.code, 'SEND_LOCK_HELD');
    assert.match(loser.error, /^REFUSED: send lock is held by "caller-[ab]" until 2026-12-20T19:02:00\.000Z/);
    assert.equal(loser.heldBy, winner.owner);
  }
  assert.deepEqual(storage.setAlarmCalls, [Date.parse(EXPIRY0)]);
  const stored = await storage.get<{ owner: string; expiresAt: string }>(SEND_LOCK_KEY);
  assert.equal(stored?.owner, winner.owner);
  assert.equal(stored?.expiresAt, EXPIRY0);

  // The winner can check and renew its own lock; the loser cannot.
  const loserCheck = await state.checkSendLock(loser.owner);
  assert.equal(loserCheck.ok, false);
  if (!loserCheck.ok) {
    assert.equal(loserCheck.status, 'LOCK_LOST');
    assert.equal(loserCheck.code, 'SEND_LOCK_LOST');
    assert.match(loserCheck.error, /^FAILED: send lock lost: held by/);
  }
  const winnerCheck = await state.checkSendLock(winner.owner);
  assert.equal(winnerCheck.ok, true);
  if (winnerCheck.ok) assert.equal(winnerCheck.status, 'held');

  clock = new Date('2026-12-20T19:01:00.000Z');
  const renewed = await state.acquireSendLock(winner.owner);
  assert.equal(renewed.ok, true);
  if (renewed.ok) {
    assert.equal(renewed.status, 'renewed');
    assert.equal(renewed.lock.expiresAt, '2026-12-20T19:03:00.000Z');
  }
  assert.deepEqual(storage.setAlarmCalls, [Date.parse(EXPIRY0), Date.parse('2026-12-20T19:03:00.000Z')]);
});

test('the alarm releases a stale lock after its timeout, and an early alarm only reschedules it', async () => {
  const storage = new FakeDoStorage();
  let clock = new Date(T0);
  const state = new BrainState({ storage }, ENV, () => clock);

  const acquired = await state.acquireSendLock('caller-a');
  assert.equal(acquired.ok, true);

  // Alarm fires 60 seconds early: the lock is still live, so it is kept and the alarm is reset.
  clock = new Date('2026-12-20T19:01:00.000Z');
  await state.alarm();
  const early = await storage.get<SendLockAlarmResult>(SEND_LOCK_ALARM_KEY);
  assert.equal(early?.action, 'rescheduled');
  assert.equal(early?.owner, 'caller-a');
  assert.equal(early?.expiresAt, EXPIRY0);
  assert.equal(storage.alarmAt, Date.parse(EXPIRY0));
  assert.equal((await state.checkSendLock('caller-a')).ok, true, 'an early alarm must not release a live lock');

  // Alarm fires after the timeout: the stale lock is released and the alarm is cleared.
  clock = new Date('2026-12-20T19:02:00.001Z');
  await state.alarm();
  const released = await storage.get<SendLockAlarmResult>(SEND_LOCK_ALARM_KEY);
  assert.equal(released?.action, 'released-stale');
  assert.equal(released?.owner, 'caller-a');
  assert.equal(await storage.get(SEND_LOCK_KEY), undefined);
  assert.equal(storage.alarmAt, null);

  const check = await state.checkSendLock('caller-a');
  assert.equal(check.ok, false);
  if (!check.ok) {
    assert.equal(check.status, 'LOCK_LOST');
    assert.match(check.error, /^FAILED: send lock lost: no lock is held/);
  }
  const release = await state.releaseSendLock('caller-a');
  assert.equal(release.ok, false);
  if (!release.ok) {
    assert.equal(release.status, 'LOCK_LOST');
    assert.match(release.error, /^FAILED: send lock lost/);
  }

  const b = await state.acquireSendLock('caller-b');
  assert.equal(b.ok, true);
  if (b.ok) assert.equal(b.status, 'acquired');
});

test('a stale takeover makes the old holder report a lost lock loudly; a live release clears the alarm', async () => {
  const storage = new FakeDoStorage();
  let clock = new Date(T0);
  const state = new BrainState({ storage }, ENV, () => clock);

  assert.equal((await state.acquireSendLock('caller-a')).ok, true);
  clock = new Date('2026-12-20T19:02:01.000Z');
  const b = await state.acquireSendLock('caller-b');
  assert.equal(b.ok, true);
  if (b.ok) {
    assert.equal(b.status, 'acquired');
    assert.equal(b.releasedStale, true, 'an expired lock is taken over and flagged');
  }

  const lostCheck = await state.checkSendLock('caller-a');
  assert.equal(lostCheck.ok, false);
  if (!lostCheck.ok) {
    assert.equal(lostCheck.code, 'SEND_LOCK_LOST');
    assert.match(lostCheck.error, /^FAILED: send lock lost: held by "caller-b"/);
    assert.equal(lostCheck.heldBy, 'caller-b');
  }
  const lostRelease = await state.releaseSendLock('caller-a');
  assert.equal(lostRelease.ok, false);
  if (!lostRelease.ok) {
    assert.equal(lostRelease.code, 'SEND_LOCK_LOST');
    assert.match(lostRelease.error, /^FAILED: send lock lost: held by "caller-b".*cannot release it/);
  }
  assert.equal((await storage.get<{ owner: string }>(SEND_LOCK_KEY))?.owner, 'caller-b', 'the old holder must not release caller-b lock');

  const released = await state.releaseSendLock('caller-b');
  assert.equal(released.ok, true);
  if (released.ok) assert.equal(released.status, 'released');
  assert.equal(await storage.get(SEND_LOCK_KEY), undefined);
  assert.equal(storage.alarmAt, null);

  const releaseAgain = await state.releaseSendLock('caller-b');
  assert.equal(releaseAgain.ok, false);
  if (!releaseAgain.ok) {
    assert.equal(releaseAgain.code, 'SEND_LOCK_LOST');
    assert.match(releaseAgain.error, /^FAILED: send lock lost: no lock is held/);
  }
});

test('alarm and storage failures report loudly; a failed alarm rolls the acquire back', async () => {
  const alarmFailStorage = new FakeDoStorage();
  alarmFailStorage.failSetAlarm = new Error('alarm api down');
  const alarmFailState = new BrainState({ storage: alarmFailStorage }, ENV, () => new Date(T0));
  const alarmFail = await alarmFailState.acquireSendLock('caller-a');
  assert.equal(alarmFail.ok, false);
  if (!alarmFail.ok) {
    assert.equal(alarmFail.status, 'ALARM_FAILED');
    assert.equal(alarmFail.code, 'SEND_LOCK_ALARM_FAILED');
    assert.match(alarmFail.error, /^FAILED: send lock alarm could not be set: alarm api down; acquire rolled back/);
  }
  assert.equal(await alarmFailStorage.get(SEND_LOCK_KEY), undefined, 'no lock may remain without an expiry alarm');
  assert.equal(alarmFailStorage.alarmAt, null);

  const putFailStorage = new FakeDoStorage();
  putFailStorage.failPut = new Error('storage down');
  const putFailState = new BrainState({ storage: putFailStorage }, ENV, () => new Date(T0));
  const putFail = await putFailState.acquireSendLock('caller-a');
  assert.equal(putFail.ok, false);
  if (!putFail.ok) {
    assert.equal(putFail.status, 'STORAGE_FAILED');
    assert.equal(putFail.code, 'SEND_LOCK_STORAGE_FAILED');
    assert.match(putFail.error, /^FAILED: send lock storage failed: storage down/);
  }

  const deleteFailStorage = new FakeDoStorage();
  let clock = new Date(T0);
  const deleteFailState = new BrainState({ storage: deleteFailStorage }, ENV, () => clock);
  assert.equal((await deleteFailState.acquireSendLock('caller-a')).ok, true);
  clock = new Date('2026-12-20T19:02:00.001Z');
  deleteFailStorage.failDelete = new Error('delete down');
  await assert.rejects(() => deleteFailState.alarm(), /FAILED: send lock stale release failed: delete down/);
});

test('POST /_lock enforces auth, actions and returns 409 on a held or lost lock', async () => {
  const storage = new FakeDoStorage();
  const clock = new Date(T0);
  const state = new BrainState({ storage }, ENV, () => clock);

  const noAuth = await state.fetch(lockRequest('/_lock', { action: 'acquire', owner: 'a' }, {}));
  assert.equal(noAuth.status, 401);
  assert.equal(((await noAuth.json()) as { error: string }).error, 'AUTH_REQUIRED');
  const wrongAuth = await state.fetch(lockRequest('/_lock', { action: 'acquire', owner: 'a' }, { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' }));
  assert.equal(wrongAuth.status, 401);
  assert.equal(((await wrongAuth.json()) as { error: string }).error, 'AUTH_INVALID');

  const get = await state.fetch(lockRequest('/_lock', {}, LOCK_AUTH, 'GET'));
  assert.equal(get.status, 405);
  const badAction = await state.fetch(lockRequest('/_lock', { action: 'steal', owner: 'a' }));
  assert.equal(badAction.status, 400);
  assert.equal(((await badAction.json()) as { error: string }).error, 'BAD_ACTION');
  const noOwner = await state.fetch(lockRequest('/_lock', { action: 'acquire' }));
  assert.equal(noOwner.status, 400);
  assert.equal(((await noOwner.json()) as { error: string }).error, 'BAD_OWNER');
  const badTtl = await state.fetch(lockRequest('/_lock', { action: 'acquire', owner: 'a', ttlMs: SEND_LOCK_MAX_TTL_MS + 1 }));
  assert.equal(badTtl.status, 400);
  assert.equal(((await badTtl.json()) as { error: string }).error, 'BAD_TTL');
  const badJson = await state.fetch(new Request('https://brain.internal/_lock', { method: 'POST', headers: LOCK_AUTH, body: '{' }));
  assert.equal(badJson.status, 400);

  const acquireA = await state.fetch(lockRequest('/_lock', { action: 'acquire', owner: 'caller-a' }));
  assert.equal(acquireA.status, 200);
  const bodyA = (await acquireA.json()) as SendLockResult;
  assert.equal(bodyA.ok, true);
  if (bodyA.ok) {
    assert.equal(bodyA.status, 'acquired');
    assert.equal(bodyA.lock.expiresAt, EXPIRY0);
  }

  const acquireB = await state.fetch(lockRequest('/_lock', { action: 'acquire', owner: 'caller-b' }));
  assert.equal(acquireB.status, 409);
  const bodyB = (await acquireB.json()) as SendLockResult;
  assert.equal(bodyB.ok, false);
  if (!bodyB.ok) {
    assert.equal(bodyB.status, 'LOCKED');
    assert.equal(bodyB.code, 'SEND_LOCK_HELD');
    assert.match(bodyB.error, /^REFUSED: send lock is held by "caller-a"/);
  }

  const releaseB = await state.fetch(lockRequest('/_lock', { action: 'release', owner: 'caller-b' }));
  assert.equal(releaseB.status, 409);
  const bodyReleaseB = (await releaseB.json()) as SendLockResult;
  assert.equal(bodyReleaseB.ok, false);
  if (!bodyReleaseB.ok) {
    assert.equal(bodyReleaseB.status, 'LOCK_LOST');
    assert.equal(bodyReleaseB.code, 'SEND_LOCK_LOST');
    assert.match(bodyReleaseB.error, /^FAILED: send lock lost: held by "caller-a"/);
  }

  const checkA = await state.fetch(lockRequest('/_lock', { action: 'check', owner: 'caller-a' }));
  assert.equal(checkA.status, 200);

  const releaseA = await state.fetch(lockRequest('/_lock', { action: 'release', owner: 'caller-a' }));
  assert.equal(releaseA.status, 200);
  const bodyReleaseA = (await releaseA.json()) as SendLockResult;
  assert.equal(bodyReleaseA.ok, true);
  if (bodyReleaseA.ok) assert.equal(bodyReleaseA.status, 'released');
});

test('worker.fetch routes /_lock to the one Durable Object: two racing HTTP callers still give one winner', async () => {
  const storage = new FakeDoStorage();
  const clock = new Date(T0);
  const state = new BrainState({ storage }, ENV, () => clock);
  const env: Env = {
    BRAIN_TOKEN: 'secret-token',
    BRAIN: {
      idFromName: () => 'brain-id',
      get: () => ({
        fetch: async (input, init) => state.fetch(input instanceof Request ? input : new Request(input, init)),
      }),
    },
  };
  const make = (owner: string): Request =>
    new Request('https://honeycomb-cloud-brain.chronos707.workers.dev/_lock', {
      method: 'POST',
      headers: LOCK_AUTH,
      body: JSON.stringify({ action: 'acquire', owner }),
    });
  const [ra, rb] = await Promise.all([
    worker.fetch(make('caller-a'), env),
    worker.fetch(make('caller-b'), env),
  ]);
  const codes = [ra.status, rb.status].sort((x, y) => x - y);
  assert.deepEqual(codes, [200, 409]);
  const okBody = (await (ra.status === 200 ? ra : rb).json()) as SendLockResult;
  const refusedBody = (await (ra.status === 200 ? rb : ra).json()) as SendLockResult;
  assert.equal(okBody.ok, true);
  assert.equal(refusedBody.ok, false);
  if (okBody.ok && !refusedBody.ok) {
    assert.equal(refusedBody.heldBy, okBody.owner);
  }
});
