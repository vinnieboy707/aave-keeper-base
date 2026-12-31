// PURPOSE: 10 preflight.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { runPreflight } from '../src/preflight.js';
import { fakeFetch, jsonResponse } from './helpers.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REQUIRED_FIVE = [
  'CLOUDFLARE_API_TOKEN',
  'BRAIN_TOKEN',
  'GEMINI_API_KEY',
  'GITHUB_TOKEN',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const;
const WATCH_URL = 'https://watch.example.test/snapshot';

function baseEnv(): Record<string, string> {
  return {
    CLOUDFLARE_API_TOKEN: 'cf-token-value-1234',
    BRAIN_TOKEN: 'brain-token-value-1234',
    GEMINI_API_KEY: 'gemini-key-value-1234',
    GITHUB_TOKEN: 'github-token-value-1234',
    SUPABASE_SERVICE_ROLE_KEY: 'supabase-key-value-1234',
    WATCH_SOURCE_URL: WATCH_URL,
  };
}

function assertNoValues(text: string, env: Record<string, string | undefined>): void {
  for (const value of Object.values(env)) {
    if (typeof value === 'string' && value.length >= 4) {
      assert.equal(text.includes(value), false, 'preflight output must never contain an env value');
    }
  }
}

test('preflight reports a missing Supabase table loudly, never as exists', async () => {
  const env = baseEnv();
  const { fetchImpl } = fakeFetch(() =>
    jsonResponse(
      { code: 'PGRST205', message: "Could not find the table 'public.brain_memory' in the schema cache" },
      404,
    ),
  );
  const r = await runPreflight(env, { fetchImpl });
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  assert.equal(r.table.status, 'missing');
  assert.deepEqual(r.missingNames, []);
  const text = r.lines.join('\n');
  assert.match(text, /public\.brain_memory does not exist/);
  assert.match(text, /cloud-brain\/schema\/brain_memory\.sql/);
  assert.equal(text.includes('PREFLIGHT OK'), false);
  assertNoValues(text, env);
});

for (const name of REQUIRED_FIVE) {
  test(`preflight lists ${name} by name only when it is missing`, async () => {
    const env = baseEnv();
    delete (env as Record<string, string | undefined>)[name];
    const { fetchImpl, calls } = fakeFetch(() => jsonResponse([], 200));
    const r = await runPreflight(env, { fetchImpl });
    assert.equal(r.ok, false);
    assert.equal(r.exitCode, 1);
    assert.ok(r.missingNames.includes(name), `missingNames must include ${name}`);
    const text = r.lines.join('\n');
    assert.ok(text.includes(`MISSING: ${name} is not set.`), `output must name ${name}`);
    assertNoValues(text, env);
    if (name === 'SUPABASE_SERVICE_ROLE_KEY') {
      assert.equal(calls.length, 0, 'table check must not run without the key');
      assert.equal(r.table.status, 'FAILED');
      assert.equal(text.includes('does not exist'), false, 'a missing key is not a missing table');
    } else {
      assert.equal(r.table.status, 'exists');
      assert.equal(calls.length, 1);
    }
  });
}

test('preflight lists the watch source by name only when both watch names are missing', async () => {
  const env = baseEnv();
  delete (env as Record<string, string | undefined>).WATCH_SOURCE_URL;
  const { fetchImpl } = fakeFetch(() => jsonResponse([], 200));
  const r = await runPreflight(env, { fetchImpl });
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  assert.equal(r.watchSourceMissing, true);
  assert.deepEqual(r.missingNames, []);
  assert.equal(r.table.status, 'exists');
  const text = r.lines.join('\n');
  assert.ok(text.includes('MISSING: WATCH_SOURCE_URL or WATCH_ACCOUNTS is not set.'));
  assertNoValues(text, env);
});

test('preflight passes when the table exists and every secret name is set', async () => {
  const env = baseEnv();
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse([], 200));
  const r = await runPreflight(env, { fetchImpl });
  assert.equal(r.ok, true);
  assert.equal(r.exitCode, 0);
  assert.equal(r.table.status, 'exists');
  assert.deepEqual(r.missingNames, []);
  assert.equal(r.watchSourceMissing, false);
  const text = r.lines.join('\n');
  assert.match(text, /PREFLIGHT OK/);
  assertNoValues(text, env);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].body, undefined);
  assert.match(calls[0].url, /\/rest\/v1\/brain_memory\?select=id&limit=1$/);
});

test('preflight reports a failed table read as FAILED, never as missing or exists', async () => {
  const env = baseEnv();
  const leaked = `bad key ${env.SUPABASE_SERVICE_ROLE_KEY} rejected`;
  const { fetchImpl } = fakeFetch(() => jsonResponse({ message: leaked }, 500));
  const r = await runPreflight(env, { fetchImpl });
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  assert.equal(r.table.status, 'FAILED');
  const text = r.lines.join('\n');
  assert.match(text, /FAILED: Supabase brain_memory check returned HTTP 500/);
  assert.equal(text.includes('does not exist'), false);
  assertNoValues(text, env);

  const net = fakeFetch(() => {
    throw new Error('socket closed');
  });
  const r2 = await runPreflight(env, { fetchImpl: net.fetchImpl });
  assert.equal(r2.ok, false);
  assert.equal(r2.exitCode, 1);
  assert.equal(r2.table.status, 'FAILED');
  assert.match(r2.lines.join('\n'), /FAILED: Supabase brain_memory check could not be read: socket closed/);
  assertNoValues(r2.lines.join('\n'), env);
});

test('preflight makes one read-only GET and accepts WATCH_ACCOUNTS', async () => {
  const env = baseEnv();
  delete (env as Record<string, string | undefined>).WATCH_SOURCE_URL;
  env.WATCH_ACCOUNTS = '0x00000000000000000000000000000000000000a1';
  const { fetchImpl, calls } = fakeFetch((call) => {
    assert.equal(call.method, 'GET');
    return jsonResponse([{ id: 1 }], 200);
  });
  const r = await runPreflight(env, { fetchImpl });
  assert.equal(r.ok, true);
  assert.equal(r.exitCode, 0);
  assert.equal(r.watchSourceMissing, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].body, undefined);
  assertNoValues(r.lines.join('\n'), env);
});

function runCli(env: Record<string, string>): Promise<{ status: number | null; output: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'cloud-brain/scripts/preflight.ts'], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        NODE_NO_WARNINGS: '1',
        ...env,
      },
    });
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      output += chunk;
    });
    child.once('error', reject);
    child.once('close', (status) => resolvePromise({ status, output }));
  });
}

async function withServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  fn: (url: string) => Promise<void>,
): Promise<void> {
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('test server did not bind a port');
  }
  try {
    await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('preflight CLI exits 1 and lists every missing name without values', async () => {
  const env = {
    CLOUDFLARE_API_TOKEN: 'cf-token-value-1234',
    GITHUB_TOKEN: 'github-token-value-1234',
  };
  const run = await runCli(env);
  assert.equal(run.status, 1);
  assert.match(run.output, /FAILED: cannot check Supabase brain_memory because SUPABASE_SERVICE_ROLE_KEY is not set\./);
  assert.match(run.output, /MISSING: BRAIN_TOKEN is not set\./);
  assert.match(run.output, /MISSING: GEMINI_API_KEY is not set\./);
  assert.match(run.output, /MISSING: SUPABASE_SERVICE_ROLE_KEY is not set\./);
  assert.match(run.output, /MISSING: WATCH_SOURCE_URL or WATCH_ACCOUNTS is not set\./);
  assert.equal(run.output.includes('does not exist'), false);
  assertNoValues(run.output, env);
});

test('preflight CLI exits 0 when the table exists and every secret is set', async () => {
  const env = baseEnv();
  const seen: string[] = [];
  await withServer(
    (req, res) => {
      seen.push(`${req.method ?? ''} ${req.url ?? ''}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
    },
    async (url) => {
      const run = await runCli({ ...env, SUPABASE_URL: url });
      assert.equal(run.status, 0);
      assert.match(run.output, /PREFLIGHT OK/);
      assertNoValues(run.output, env);
      assert.deepEqual(seen, ['GET /rest/v1/brain_memory?select=id&limit=1']);
    },
  );
});

test('preflight CLI exits 1 when Supabase says the table is missing', async () => {
  const env = baseEnv();
  await withServer(
    (_req, res) => {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'PGRST205', message: 'missing table' }));
    },
    async (url) => {
      const run = await runCli({ ...env, SUPABASE_URL: url });
      assert.equal(run.status, 1);
      assert.match(run.output, /public\.brain_memory does not exist/);
      assert.equal(run.output.includes('PREFLIGHT OK'), false);
      assertNoValues(run.output, env);
    },
  );
});
