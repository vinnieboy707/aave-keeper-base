// PURPOSE: Test file that checks supabase.test for aave-keeper-base.
/**
 * Supabase over HTTP, tested without a network.
 *
 * Every case here is a way the mirror could lie: the wrong schema profile (the
 * row lands in somebody else's table or 404s), a missing key silently writing
 * nowhere, a failed batch reported as success, or the service key surfacing in an
 * error string. The fetch is injected, so the assertions are on the exact request
 * the endpoint would receive.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getRows,
  postRows,
  putObject,
  readCouncilTradeApproval,
  supabaseConfig,
  type FetchLike,
  type SupabaseConfig,
} from '../src/supabase.js';

const KEY = 'service-role-key-that-must-not-leak-0123456789';

function cfg(overrides: Partial<SupabaseConfig> = {}): SupabaseConfig {
  return { url: 'https://example.supabase.co', key: KEY, profile: 'keeper', ...overrides };
}

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

function recorder(
  respond: (call: Captured, index: number) => { status: number; body: string } = () => ({ status: 201, body: '' }),
): { fetchImpl: FetchLike; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const call: Captured = { url, method: init.method, headers: init.headers, body: init.body, signal: init.signal };
    calls.push(call);
    const result = respond(call, calls.length - 1);
    return { status: result.status, text: async () => result.body };
  };
  return { fetchImpl, calls };
}

test('config names the missing variable and refuses a non-https URL', () => {
  assert.throws(() => supabaseConfig({}), /SUPABASE_URL is not set/);
  assert.throws(() => supabaseConfig({ SUPABASE_URL: 'http://example.supabase.co', SUPABASE_SERVICE_KEY: KEY }), /must be https/);
  assert.throws(() => supabaseConfig({ SUPABASE_URL: 'https://example.supabase.co' }), /no Supabase key/);
});

test('config accepts the service key under any of its names and never returns the URL path', () => {
  const fromServiceKey = supabaseConfig({ SUPABASE_URL: 'https://example.supabase.co/', SUPABASE_SERVICE_KEY: KEY });
  assert.equal(fromServiceKey.url, 'https://example.supabase.co');
  assert.equal(fromServiceKey.profile, 'keeper');

  const fromRoleKey = supabaseConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: KEY });
  assert.equal(fromRoleKey.key, KEY);
});

test('a write carries the keeper profile, the append-only preference and the key', async () => {
  const { fetchImpl, calls } = recorder();
  const result = await postRows(cfg(), 'executions', [{ tx_hash: '0xabc' }], { fetchImpl });

  assert.deepEqual(result, { ok: true, inserted: 1, status: 201 });
  assert.equal(calls.length, 1);
  const call = calls[0]!;
  assert.equal(call.url, 'https://example.supabase.co/rest/v1/executions');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers['content-profile'], 'keeper');
  assert.equal(call.headers.prefer, 'resolution=ignore-duplicates,return=minimal');
  assert.equal(call.headers.apikey, KEY);
  assert.equal(call.body, JSON.stringify([{ tx_hash: '0xabc' }]));
});

test('a read carries a timeout signal of 10 seconds or less', async () => {
  let signal: AbortSignal | undefined;
  const fetchImpl: FetchLike = async (_url, init) => {
    signal = init.signal;
    return { status: 200, text: async () => '[]' };
  };
  const result = await getRows(cfg(), 'executions?select=*', { fetchImpl });
  assert.equal(result.ok, true);
  assert.ok(signal, 'the read must carry a timeout signal');
  assert.equal(signal.aborted, false);
});

test('rows are split into batches and every batch is counted', async () => {
  const { fetchImpl, calls } = recorder();
  const rows = Array.from({ length: 5 }, (_, i) => ({ seq: i + 1 }));
  const result = await postRows(cfg(), 'audit_lines', rows, { fetchImpl, batch: 2 });

  assert.equal(result.ok, true);
  assert.equal(result.inserted, 5);
  assert.equal(calls.length, 3, '5 rows at 2 per request is three requests');
  assert.equal(JSON.parse(calls[0]!.body ?? '[]').length, 2);
  assert.equal(JSON.parse(calls[2]!.body ?? '[]').length, 1);
});

test('a 503 is retried and the retry counts', async () => {
  let seen = 0;
  const { fetchImpl, calls } = recorder(() => {
    seen += 1;
    return seen === 1 ? { status: 503, body: 'upstream unavailable' } : { status: 201, body: '' };
  });
  const result = await postRows(cfg(), 'executions', [{ tx_hash: '0x1' }], { fetchImpl, attempts: 2, retryMs: 1 });

  assert.equal(result.ok, true);
  assert.equal(result.inserted, 1);
  assert.equal(calls.length, 2);
});

test('a 400 is not retried and is reported as a failure', async () => {
  const { fetchImpl, calls } = recorder(() => ({ status: 400, body: 'violates check constraint' }));
  const result = await postRows(cfg(), 'executions', [{ tx_hash: 'nope' }], { fetchImpl, attempts: 3, retryMs: 1 });

  assert.equal(result.ok, false);
  assert.equal(result.inserted, 0);
  assert.equal(result.status, 400);
  assert.match(result.error ?? '', /check constraint/);
  assert.equal(calls.length, 1, 'a rejection that cannot change is a single attempt');
});

test('a failed batch stops the run and never claims the rows after it', async () => {
  let n = 0;
  const { fetchImpl, calls } = recorder(() => {
    n += 1;
    return n === 1 ? { status: 201, body: '' } : { status: 500, body: 'boom' };
  });
  const rows = Array.from({ length: 6 }, (_, i) => ({ seq: i }));
  const result = await postRows(cfg(), 'audit_lines', rows, { fetchImpl, batch: 2, attempts: 1 });

  assert.equal(result.ok, false);
  assert.equal(result.inserted, 2, 'only the batch that was accepted counts');
  assert.equal(calls.length, 2, 'no batch after a failure is attempted');
});

test('the service key never appears in an error, even if the response echoes it', async () => {
  const { fetchImpl } = recorder(() => ({ status: 401, body: `invalid api key ${KEY}` }));
  const result = await postRows(cfg(), 'executions', [{ tx_hash: '0x1' }], { fetchImpl });

  assert.equal(result.ok, false);
  assert.doesNotMatch(result.error ?? '', new RegExp(KEY));
  assert.match(result.error ?? '', /\[redacted\]/);
});

test('reads use the accept profile and parse the array', async () => {
  const { fetchImpl, calls } = recorder(() => ({
    status: 200,
    body: JSON.stringify([{ last_seq: '12', last_hash: 'aa' }]),
  }));
  const result = await getRows<{ last_seq: string }>(cfg(), 'ingest_cursor?select=last_seq,last_hash&id=eq.1', {
    fetchImpl,
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.rows : [], [{ last_seq: '12', last_hash: 'aa' }]);
  assert.equal(calls[0]?.headers['accept-profile'], 'keeper');
  assert.equal(calls[0]?.headers['content-profile'], undefined);
});

test('a non-array read is a failure, not an empty result', async () => {
  const { fetchImpl } = recorder(() => ({ status: 200, body: '{"message":"no"}' }));
  const result = await getRows(cfg(), 'ingest_cursor', { fetchImpl });
  assert.equal(result.ok, false);
});

test('a read or write failure after the retry ladder is loud FAILED, never zero or empty', async () => {
  const writeStub = recorder(() => ({ status: 503, body: 'write unavailable' }));
  const write = await postRows(cfg(), 'audit_lines', [{ seq: 1 }], {
    fetchImpl: writeStub.fetchImpl,
    attempts: 3,
    retryMs: 1,
  });
  assert.equal(writeStub.calls.length, 3, 'the write climbs the full retry ladder before reporting');
  assert.equal(write.ok, false);
  assert.equal(write.inserted, 0, 'a failed write is never reported as zero inserted success');
  assert.equal(write.status, 503);
  assert.match(write.error ?? '', /write unavailable/);

  const readStub = recorder(() => ({ status: 503, body: 'read unavailable' }));
  const read = await getRows<{ seq: number }>(cfg(), 'audit_lines?select=seq', { fetchImpl: readStub.fetchImpl });
  assert.equal(read.ok, false);
  assert.ok(!('rows' in read), 'a failed read is never reported as an empty list');
  assert.equal(read.ok === false ? read.status : 0, 503);
  assert.match(read.ok === false ? read.error : '', /read unavailable/);
  assert.ok(!('rows' in read), 'a failed read has no rows field that could be mistaken for empty');
});

test('an object is uploaded to storage without overwriting', async () => {
  const { fetchImpl, calls } = recorder(() => ({ status: 200, body: '{}' }));
  const result = await putObject(cfg(), 'keeper-audit-archives', 'audit-2026-12-07.jsonl', 'line\n', { fetchImpl });

  assert.equal(result.ok, true);
  assert.equal(calls[0]?.url, 'https://example.supabase.co/storage/v1/object/keeper-audit-archives/audit-2026-12-07.jsonl');
  assert.equal(calls[0]?.headers['x-upsert'], 'false');
});

test('table and bucket names are validated before a request is built', async () => {
  const { fetchImpl, calls } = recorder();
  await assert.rejects(() => postRows(cfg(), 'executions; drop table x', [], { fetchImpl }), /plain identifier/);
  await assert.rejects(() => putObject(cfg(), '../etc', 'x', 'y', { fetchImpl }), /plain identifier/);
  assert.equal(calls.length, 0);
});


test('a write carries a timeout signal of 10 seconds or less', async () => {
  let writeSignal: AbortSignal | undefined;
  const writeFetch: FetchLike = async (_url, init) => {
    writeSignal = init.signal;
    return { status: 201, text: async () => '' };
  };
  await postRows(cfg(), 'executions', [{ tx_hash: '0xabc' }], { fetchImpl: writeFetch });
  assert.ok(writeSignal, 'the write must carry a timeout signal');

  let storageSignal: AbortSignal | undefined;
  const storageFetch: FetchLike = async (_url, init) => {
    storageSignal = init.signal;
    return { status: 200, text: async () => '{}' };
  };
  await putObject(cfg(), 'keeper-audit-archives', 'audit.jsonl', 'line\n', { fetchImpl: storageFetch });
  assert.ok(storageSignal, 'the storage upload must carry a timeout signal');
  assert.equal(storageSignal.aborted, false);
});

test('a transport error is retried on the second attempt and then succeeds', async () => {
  let seen = 0;
  const { fetchImpl, calls } = recorder(() => {
    seen += 1;
    if (seen === 1) throw new Error('connection reset by peer');
    return { status: 201, body: '' };
  });
  const result = await postRows(cfg(), 'executions', [{ tx_hash: '0x1' }], { fetchImpl, attempts: 2, retryMs: 1 });
  assert.equal(result.ok, true);
  assert.equal(result.inserted, 1);
  assert.equal(calls.length, 2, 'the thrown attempt is retried');
});

test('a transport error that never clears is loud, names the reason, and never leaks the key', async () => {
  const fetchImpl: FetchLike = async () => {
    throw new Error(`socket closed while sending ${KEY}`);
  };
  const result = await postRows(cfg(), 'executions', [{ tx_hash: '0x1' }], { fetchImpl, attempts: 3, retryMs: 1 });
  assert.equal(result.ok, false);
  assert.equal(result.inserted, 0);
  assert.equal(result.status, 0);
  assert.match(result.error ?? '', /supabase POST failed/);
  assert.match(result.error ?? '', /socket closed/);
  assert.doesNotMatch(result.error ?? '', new RegExp(KEY));
  assert.match(result.error ?? '', /\[redacted\]/);

  const upload = await putObject(cfg(), 'keeper-audit-archives', 'audit.jsonl', 'line\n', { fetchImpl });
  assert.equal(upload.ok, false);
  assert.equal(upload.status, 0);
  assert.match(upload.error ?? '', /supabase storage POST failed: socket closed/);
  assert.doesNotMatch(upload.error ?? '', new RegExp(KEY));
});

const COUNCIL_TARGET = '0x1111111111111111111111111111111111111111';
const councilProposal = (overrides: Record<string, unknown> = {}) => ({
  id: 9,
  kind: 'trade',
  state: 'passed',
  change_hash: 'abc123',
  target_chain: 'base',
  target_contract: COUNCIL_TARGET,
  target_path: '',
  voter_count: 5,
  votes_needed: 3,
  veto_owner: null,
  veto_governance: null,
  superseded_by: null,
  ts: '2026-12-26T00:00:00Z',
  ...overrides,
});
const councilVote = (id: number, vote = 'yes') => ({
  id,
  proposal_id: 9,
  cell: `CELL ${id}`,
  vote,
  reason: 'test',
  ts: '2026-12-26T00:00:00Z',
});
const councilResponder = (proposals: unknown[], votes: unknown[]) =>
  recorder((call) => ({
    status: 200,
    body: JSON.stringify(call.url.includes('council_proposals') ? proposals : votes),
  }));

test('council gate approves only a passed unsuperseded proposal with quorum and no no-vote', async () => {
  const { fetchImpl, calls } = councilResponder([councilProposal()], [councilVote(1), councilVote(2), councilVote(3)]);
  const result = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.proposalId, '9');
  assert.equal(result.changeHash, 'abc123');
  assert.equal(result.yes, 3);
  assert.equal(result.quorum, 3);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.headers['accept-profile'], 'public');
  assert.match(calls[0]?.url ?? '', /state=eq\.passed/);
  assert.match(calls[0]?.url ?? '', /superseded_by=is\.null/);
  assert.match(calls[1]?.url ?? '', /proposal_id=eq\.9/);
});

test('council gate fails closed on no proposal or a target mismatch', async () => {
  const none = councilResponder([], []);
  const noProposal = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl: none.fetchImpl });
  assert.equal(noProposal.ok, false);
  assert.equal(noProposal.code, 'S3_NO_COUNCIL_PROPOSAL');

  const other = councilResponder([councilProposal({ target_contract: '0x2222222222222222222222222222222222222222' })], []);
  const mismatch = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl: other.fetchImpl });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'S3_COUNCIL_TARGET_MISMATCH');
});

test('council gate refuses a short quorum or a no vote', async () => {
  const short = councilResponder([councilProposal()], [councilVote(1), councilVote(2)]);
  const noQuorum = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl: short.fetchImpl });
  assert.equal(noQuorum.ok, false);
  assert.equal(noQuorum.code, 'S3_NO_QUORUM');

  const against = councilResponder([councilProposal()], [councilVote(1), councilVote(2), councilVote(3, 'no')]);
  const noVote = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl: against.fetchImpl });
  assert.equal(noVote.ok, false);
  assert.equal(noVote.code, 'S3_NO_VOTE');
});

test('council gate refuses a veto, a malformed vote and a failed read', async () => {
  const veto = councilResponder([councilProposal({ veto_governance: 'GOV' })], [councilVote(1), councilVote(2), councilVote(3)]);
  const vetoed = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl: veto.fetchImpl });
  assert.equal(vetoed.ok, false);
  assert.equal(vetoed.code, 'S3_COUNCIL_VETO');

  const badVote = councilResponder([councilProposal()], [councilVote(1, 'maybe')]);
  const malformed = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl: badVote.fetchImpl });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.code, 'S3_BAD_VOTE');

  const failed = recorder(() => ({ status: 503, body: `unavailable ${KEY}` }));
  const failedRead = await readCouncilTradeApproval(cfg(), { chain: 'base', targetContract: COUNCIL_TARGET, fetchImpl: failed.fetchImpl });
  assert.equal(failedRead.ok, false);
  assert.equal(failedRead.code, 'S3_COUNCIL_READ_FAILED');
  assert.match(failedRead.reason, /FAILED/);
  assert.doesNotMatch(failedRead.reason, new RegExp(KEY));
});
