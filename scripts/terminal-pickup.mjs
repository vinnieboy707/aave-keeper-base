#!/usr/bin/env node
// PURPOSE: Operator script that runs terminal pickup for aave-keeper-base.
/**
 * Terminal pickup box for the laptop and the phone.
 *
 *   npm run terminal:pickup
 *
 * The script runs in Chenzo's terminal, watches public.terminal_commands in the
 * Supabase project, claims one queued command for this device, runs it with
 * bash -c in the repo folder, writes the output to public.terminal_output, marks
 * the command done, timeout, failed or refused, and sends a heartbeat row every
 * 60 seconds. Dangerous commands and private keys are refused before they run.
 * The service key lives in ~/.config/freebuff-terminal/env (mode 600) and is
 * never printed.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
export const DEFAULT_SUPABASE_URL = 'https://cgahfflzotplqsanetbb.supabase.co';
export const COMMAND_TIMEOUT_MS = 120000;
const HEAD_CHARS = 4000;
const TAIL_CHARS = 8000;
const CLAIM_WAIT_MS = 3000;
const ERROR_WAIT_MS = 10000;
const HEARTBEAT_MS = 60000;

function shortCommand(command) {
  return command.length > 120 ? command.slice(0, 120) : command;
}

/** Every line this script prints starts with pickup: and names device, id, exit code and command. */
export function formatLine(fields, message) {
  const device = typeof fields.device === 'string' && fields.device !== '' ? fields.device : 'unknown';
  const id = fields.id === undefined || fields.id === null ? '-' : String(fields.id);
  const exit = fields.exitCode === undefined || fields.exitCode === null ? 'null' : String(fields.exitCode);
  const command = typeof fields.command === 'string' ? fields.command : '(none)';
  const shown = shortCommand(command).replace(/\r/g, ' ').replace(/\n/g, ' ');
  return `pickup: device=${device} id=${id} exit=${exit} command=${shown} ${message}`;
}

export function isTermux(env = process.env) {
  const version = (env.TERMUX_VERSION ?? '').trim();
  const prefix = env.PREFIX ?? '';
  return version !== '' || prefix.includes('com.termux');
}

export function resolveDevice(env = process.env, override) {
  if (typeof override === 'string' && override !== '') return override;
  return isTermux(env) ? 'phone-termux' : 'laptop';
}

export function parseArgs(argv) {
  const result = { dry: false, resetKeys: false, device: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry') result.dry = true;
    else if (arg === '--reset-keys') result.resetKeys = true;
    else if (arg === '--device') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new Error('--device needs a device name');
      result.device = value;
      index += 1;
    } else {
      throw new Error(`unknown argument ${JSON.stringify(arg)}`);
    }
  }
  return result;
}

const PEM_BEGIN = new RegExp(['-----', 'BEGIN [A-Z0-9 ]*', 'PRIVATE KEY', '-----'].join(''));
const PEM_LOOSE = new RegExp(['BEGIN [A-Z0-9 ]*', 'PRIVATE KEY'].join(' '));
const REFUSAL_RULES = [
  {
    reason: 'rm -rf on /, /* or $HOME',
    pattern: /\brm\s+(?=[^;&|\n]*-[a-z]*r)(?=[^;&|\n]*-[a-z]*f)[^;&|\n]*\s(?:--no-preserve-root\s+)?["']?(?:\/\*|\/|\$HOME|\$\{HOME\}|~)["']?(?=\s|$|[;&|])/i,
  },
  { reason: 'mkfs', pattern: /\bmkfs(?:\.[a-z0-9]+)?\b/i },
  { reason: 'dd writing to /dev/', pattern: /\bdd\b[^;&|\n]*\bof=\/dev\//i },
  {
    reason: 'shutdown, reboot, poweroff or halt',
    pattern: /(?:^|[;&|(\s])(?:sudo\s+)?(?:shutdown|reboot|poweroff|halt)(?=\s|$|[;&|)])/i,
  },
  { reason: 'curl or wget piped to sh or bash', pattern: /\b(?:curl|wget)\b[^;\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i },
  { reason: 'fork bomb :(){', pattern: /:\s*\(\s*\)\s*\{/ },
  { reason: 'a private key', pattern: PEM_BEGIN },
  { reason: 'a private key', pattern: PEM_LOOSE },
  { reason: 'a private key', pattern: /\b(?:PRIVATE_KEY|DEPLOY_KEY)\s*=/ },
  { reason: 'a private key', pattern: /\b0x[0-9a-fA-F]{64}\b/ },
];

/** Returns the refusal reason for a dangerous command, or null when it may run. */
export function refusalReason(command) {
  for (const rule of REFUSAL_RULES) {
    if (rule.pattern.test(command)) return rule.reason;
  }
  return null;
}

/** Keeps the first 4000 and last 8000 characters and marks the dropped middle. */
export function truncateOutput(output, head = HEAD_CHARS, tail = TAIL_CHARS) {
  const text = typeof output === 'string' ? output : String(output ?? '');
  if (text.length <= head + tail) return { output: text, truncated: false };
  const dropped = text.length - head - tail;
  return {
    output: `${text.slice(0, head)}...[truncated ${dropped} characters]...${text.slice(text.length - tail)}`,
    truncated: true,
  };
}

function configDir(home) {
  return join(home, '.config', 'freebuff-terminal');
}

export function configPath(home) {
  return join(configDir(home), 'env');
}

function parseEnvText(text) {
  const values = {};
  for (const line of text.split('\n')) {
    const match = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (match === null) continue;
    const name = match[1];
    let value = (match[2] ?? '').trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1).trim();
    }
    if (name !== undefined) values[name] = value;
  }
  return values;
}

function validateSupabaseUrl(raw) {
  const value = raw.trim().replace(/\/$/, '');
  let parsed;
  try {
    parsed = new URL(value);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`SUPABASE_URL is not a URL (${reason})`);
  }
  if (parsed.protocol === 'https:') return value;
  if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) return value;
  throw new Error('SUPABASE_URL must be https (http is allowed only for localhost)');
}

function writeConfigFile(home, config) {
  const dir = configDir(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const file = configPath(home);
  const text = `SUPABASE_URL=${config.url}\nSUPABASE_SECRET_KEY=${config.key}\n`;
  writeFileSync(file, text, { mode: 0o600 });
  chmodSync(file, 0o600);
  return file;
}

function loadStoredConfig(home) {
  const file = configPath(home);
  if (!existsSync(file)) return null;
  const values = parseEnvText(readFileSync(file, 'utf8'));
  const url = (values.SUPABASE_URL ?? '').trim();
  const key = (values.SUPABASE_SECRET_KEY ?? values.SERVICE_ROLE_KEY ?? values.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (url === '' || key === '') return null;
  return { url: validateSupabaseUrl(url), key };
}

/** Reads one line with terminal echo off. Refuses a pipe or file, which has no raw mode. */
export function readHiddenLine(label, options = {}) {
  const stdin = options.stdin ?? process.stdin;
  const stderr = options.stderr ?? process.stderr;
  if (stdin.isTTY !== true || typeof stdin.setRawMode !== 'function') {
    return Promise.reject(
      new Error('no terminal for a hidden prompt: run terminal:pickup in the laptop terminal or Termux, not a pipe'),
    );
  }
  stderr.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  let value = '';
  let state = 'normal';
  const feed = (chunk) => {
    let done = false;
    let cancelled = false;
    for (const char of chunk) {
      if (done || cancelled) break;
      const code = char.codePointAt(0) ?? 0;
      if (state === 'escape') {
        if (char === '[') state = 'csi';
        else if (char === ']') state = 'osc';
        else state = 'normal';
        continue;
      }
      if (state === 'csi') {
        if (code >= 0x40 && code <= 0x7e) state = 'normal';
        continue;
      }
      if (state === 'osc') {
        if (code === 0x07) state = 'normal';
        else if (code === 0x1b) state = 'oscEscape';
        continue;
      }
      if (state === 'oscEscape') {
        state = char === '\\' ? 'normal' : 'osc';
        continue;
      }
      if (char === '\x1b') {
        state = 'escape';
        continue;
      }
      if (char === '\r' || char === '\n') {
        done = true;
        continue;
      }
      if (char === '\x03') {
        cancelled = true;
        continue;
      }
      if (char === '\x7f' || char === '\b') {
        value = value.slice(0, -1);
        continue;
      }
      if (code < 0x20) continue;
      value += char;
    }
    return { done, cancelled };
  };
  return new Promise((resolve, reject) => {
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stderr.write('\n');
    };
    const onData = (chunk) => {
      const result = feed(chunk);
      if (result.cancelled) {
        finish();
        reject(new Error('cancelled at the hidden prompt'));
        return;
      }
      if (result.done) {
        finish();
        resolve(value);
      }
    };
    stdin.on('data', onData);
  });
}

/** Reads the saved config or asks once for the URL and service key with echo off. */
export async function ensureConfig(options) {
  const home = options.home;
  const device = options.device ?? 'laptop';
  const resetKeys = options.resetKeys === true;
  if (!resetKeys) {
    const stored = loadStoredConfig(home);
    if (stored !== null) return { ...stored, path: configPath(home) };
  }
  const stdin = options.stdin ?? process.stdin;
  const stderr = options.stderr ?? process.stderr;
  const context = { device, command: '(config)', exitCode: null };
  const urlLabel = formatLine(context, `Supabase URL [default ${DEFAULT_SUPABASE_URL}]: `);
  const urlInput = (await readHiddenLine(urlLabel, { stdin, stderr })).trim();
  const url = urlInput === '' ? DEFAULT_SUPABASE_URL : validateSupabaseUrl(urlInput);
  const keyLabel = formatLine(context, 'Supabase service role key (hidden): ');
  const key = (await readHiddenLine(keyLabel, { stdin, stderr })).trim();
  if (key === '') throw new Error('the service role key is empty; nothing was written');
  const file = writeConfigFile(home, { url, key });
  stderr.write(`${formatLine(context, `wrote ${file} mode 600`)}\n`);
  return { url, key, path: file };
}

function defaultFetch(url, init) {
  return fetch(url, init);
}

function summarise(status, body, key) {
  const clipped = body.length > 300 ? `${body.slice(0, 300)}...` : body;
  const safe = key === '' ? clipped : clipped.split(key).join('[redacted]');
  return safe.trim() || `http ${status}`;
}

function headers(config, prefer) {
  const result = {
    apikey: config.key,
    authorization: `Bearer ${config.key}`,
    'content-type': 'application/json',
    'content-profile': 'public',
  };
  if (prefer !== undefined) result.prefer = prefer;
  return result;
}

async function request(config, path, method, body, fetchImpl, prefer) {
  const url = `${config.url}/rest/v1/${path}`;
  let response;
  let text = '';
  try {
    response = await fetchImpl(url, {
      method,
      headers: headers(config, prefer),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (typeof response.text === 'function') text = await response.text();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const safe = reason.split(config.key).join('[redacted]');
    throw new Error(`${method} ${path} failed: ${safe}`);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`${method} ${path} failed: http ${response.status}: ${summarise(response.status, text, config.key)}`);
  }
  return text;
}

async function claimNext(config, device, fetchImpl) {
  const text = await request(config, 'rpc/terminal_claim', 'POST', { p_device: device }, fetchImpl);
  if (text.trim() === '') return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`terminal_claim response is not JSON: ${reason}`);
  }
  if (Array.isArray(parsed)) return parsed.length > 0 ? parsed[0] : null;
  if (parsed !== null && typeof parsed === 'object') return parsed;
  throw new Error('terminal_claim response was not a command row');
}

async function insertOutput(config, row, fetchImpl) {
  await request(config, 'terminal_output', 'POST', row, fetchImpl, 'return=minimal');
}

async function updateCommand(config, id, patch, fetchImpl) {
  const path = `terminal_commands?id=eq.${encodeURIComponent(String(id))}`;
  await request(config, path, 'PATCH', patch, fetchImpl, 'return=minimal');
}

/** Writes one terminal_heartbeats row. A failure prints FAILED and returns false. */
export async function writeHeartbeat(options) {
  const config = options.config;
  const device = options.device;
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const log = options.log ?? ((line) => console.error(line));
  const context = { device, command: '(heartbeat)', exitCode: null };
  try {
    await request(
      config,
      'terminal_heartbeats',
      'POST',
      {
        device,
        at: new Date().toISOString(),
        device_block: options.deviceBlock,
        picked_total: options.pickedTotal,
      },
      fetchImpl,
      'return=minimal',
    );
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const safe = reason.split(config.key).join('[redacted]');
    log(formatLine(context, `FAILED heartbeat write failed: ${safe}`));
    return false;
  }
}

function logRefusal(home, command) {
  const dir = configDir(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const file = join(dir, 'refusals.log');
  appendFileSync(file, `${new Date().toISOString()} ${command.slice(0, 200)}\n`, { mode: 0o600 });
}

/** Runs one shell command in its own process group, with a timeout that kills the group. */
export function executeShellCommand(command, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : COMMAND_TIMEOUT_MS;
  return new Promise((resolve) => {
    const child = spawn('bash', ['-c', command], {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let output = '';
    let timedOut = false;
    let spawnError = '';
    let killError = '';
    let settled = false;
    let timer;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      let finalOutput = output;
      if (finalOutput === '' && spawnError !== '') finalOutput = `command failed: ${spawnError}\n`;
      resolve({
        output: finalOutput,
        exitCode: timedOut ? null : typeof code === 'number' ? code : null,
        timedOut,
        error: spawnError === '' ? undefined : spawnError,
        killError: killError === '' ? undefined : killError,
      });
    };
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });
    timer = setTimeout(() => {
      timedOut = true;
      const pid = child.pid;
      if (pid === undefined) {
        finish(null);
        return;
      }
      try {
        process.kill(-pid, 'SIGKILL');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const detail = { error: message };
        killError = detail.error;
        child.kill('SIGKILL');
      }
    }, timeoutMs);
    child.on('error', (error) => {
      spawnError = error.message;
      finish(null);
    });
    child.on('close', (code) => {
      finish(code);
    });
  });
}

/**
 * Claims one queued command for the device. When a command is claimed it checks
 * the deny list and the dry-run flag first, then runs the command, records the
 * output row and updates the command row.
 */
export async function runClaimedOnce(options) {
  const config = options.config;
  const device = options.device;
  const deviceBlock = options.deviceBlock;
  const home = options.home;
  const repoRoot = options.repoRoot ?? ROOT;
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const dryRun = options.dryRun === true;
  const timeoutMs = options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
  const runner = options.runner ?? executeShellCommand;
  const log = options.log ?? ((line) => console.log(line));
  const now = options.now ?? (() => new Date());

  const row = await claimNext(config, device, fetchImpl);
  if (row === null) return { claimed: false };
  const id = row.id;
  const command = typeof row.command === 'string' ? row.command : '';
  const started = now();
  const startedAt = started.toISOString();
  const reason = dryRun ? 'dry run' : refusalReason(command);

  if (reason !== null) {
    const finished = now();
    const outputText = `Refused: ${reason}; nothing was run.`;
    log(formatLine({ device, id, command, exitCode: null }, `refused: ${reason}; nothing was run.`));
    logRefusal(home, command);
    await insertOutput(
      config,
      {
        command_id: id,
        device,
        exit_code: null,
        output: outputText,
        truncated: false,
        device_block: deviceBlock,
        started_at: startedAt,
        finished_at: finished.toISOString(),
        duration_ms: Math.max(0, finished.getTime() - started.getTime()),
      },
      fetchImpl,
    );
    await updateCommand(config, id, { status: 'refused', exit_code: null, finished_at: finished.toISOString() }, fetchImpl);
    return { claimed: true, status: 'refused', exitCode: null, output: outputText, truncated: false };
  }

  const result = await runner(command, { cwd: repoRoot, timeoutMs });
  const finished = now();
  const timedOut = result.timedOut === true;
  const exitCode = timedOut
    ? null
    : typeof result.exitCode === 'number' && Number.isFinite(result.exitCode)
      ? result.exitCode
      : null;
  const status = timedOut ? 'timeout' : exitCode === 0 ? 'done' : 'failed';
  const rawOutput = typeof result.output === 'string' ? result.output : '';
  const kept = truncateOutput(rawOutput);
  const message = timedOut
    ? 'timed out; command group killed.'
    : status === 'done'
      ? 'done.'
      : `failed with exit code ${exitCode === null ? 'null' : exitCode}.`;
  log(formatLine({ device, id, command, exitCode }, message));
  await insertOutput(
    config,
    {
      command_id: id,
      device,
      exit_code: exitCode,
      output: kept.output,
      truncated: kept.truncated,
      device_block: deviceBlock,
      started_at: startedAt,
      finished_at: finished.toISOString(),
      duration_ms: Math.max(0, finished.getTime() - started.getTime()),
    },
    fetchImpl,
  );
  await updateCommand(config, id, { status, exit_code: exitCode, finished_at: finished.toISOString() }, fetchImpl);
  return { claimed: true, status, exitCode, output: kept.output, truncated: kept.truncated };
}

function deviceBlockText(repoRoot) {
  const script = join(repoRoot, 'scripts', 'device-report.mjs');
  const run = spawnSync(process.execPath, [script], { cwd: repoRoot, encoding: 'utf8', env: process.env });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
  if (run.status !== 0) {
    const failed = `FAILED: device:report exited ${String(run.status)}`;
    return output === '' ? failed : `${output}\n${failed}`;
  }
  return output === '' ? 'device:report produced no output' : output;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const device = resolveDevice(process.env, args.device);
  const home = (process.env.HOME ?? '').trim() !== '' ? process.env.HOME : homedir();
  const config = await ensureConfig({ home, resetKeys: args.resetKeys, device });
  const deviceBlock = deviceBlockText(ROOT);
  let pickedTotal = 0;
  let stopping = false;
  const heartbeatContext = { device, id: null, exitCode: null, command: '(heartbeat)' };
  const heartbeatTick = () => {
    writeHeartbeat({
      config,
      device,
      deviceBlock,
      pickedTotal,
      fetchImpl: defaultFetch,
      log: (line) => console.error(line),
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(formatLine(heartbeatContext, `FAILED heartbeat write failed: ${reason}`));
    });
  };
  heartbeatTick();
  const heartbeatTimer = setInterval(heartbeatTick, HEARTBEAT_MS);
  process.on('SIGINT', () => {
    stopping = true;
    console.log(formatLine({ device, id: null, exitCode: null, command: '(stop)' }, 'SIGINT received; stopping after the current command.'));
  });
  console.log(formatLine({ device, id: null, exitCode: null, command: '(start)' }, `pickup started; repo ${ROOT}; dry=${args.dry}`));
  while (!stopping) {
    try {
      const result = await runClaimedOnce({
        config,
        device,
        deviceBlock,
        home,
        repoRoot: ROOT,
        fetchImpl: defaultFetch,
        dryRun: args.dry,
        log: (line) => console.log(line),
      });
      if (result.claimed) {
        pickedTotal += 1;
        continue;
      }
      await sleep(CLAIM_WAIT_MS);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const safe = reason.split(config.key).join('[redacted]');
      console.error(formatLine({ device, id: null, exitCode: null, command: '(loop)' }, `FAILED ${safe}; retrying in 10 seconds.`));
      await sleep(ERROR_WAIT_MS);
    }
  }
  clearInterval(heartbeatTimer);
  console.log(formatLine({ device, id: null, exitCode: null, command: '(stop)' }, 'stopped cleanly.'));
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error) => {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(formatLine({ device: 'startup', id: null, exitCode: null, command: '(startup)' }, `FAILED ${reason}`));
    process.exitCode = 1;
  });
}
