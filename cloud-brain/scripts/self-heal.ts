// PURPOSE: Self-healing fixer CLI: clone a repo, reproduce the failing check, draft a.
/**
 * Self-healing fixer CLI: clone a repo, reproduce the failing check, draft a
 * patch with the fallback model, prove the check red then green, commit to a
 * branch and report the hash.
 *
 * Usage:
 *   node --import tsx cloud-brain/scripts/self-heal.ts \
 *     --repo <url-or-path> --check "npm test" --prompt "..." --files src/x.ts \
 *     --branch brain/fix-1 [--out report.json]
 *
 * Never pass credentials in the --repo URL; use a git credential helper or an
 * SSH agent. All error, clone and report output is redacted before printing or
 * writing.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { linkSecrets, redactText, redactValue, secretValues, urlSecrets } from '../src/redact.js';
import { runSelfHeal } from '../src/self-heal.js';

function arg(name: string, fallback = ''): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}

/** True when a --repo URL embeds a username/password (credentialed URL). */
export function hasCredentialedRepoUrl(raw: string): boolean {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return false;
  try {
    const u = new URL(raw);
    return u.username !== '' || u.password !== '';
  } catch {
    return false;
  }
}

/** Redact CLI output with env secrets and any secrets carried in the --repo URL. */
export function redactCliOutput(
  text: string,
  env: Record<string, string | undefined> = process.env,
  repoArg = '',
): string {
  return redactText(text, [...secretValues(env), ...linkSecrets(env), ...urlSecrets(repoArg)]);
}

function run(cmd: string, args: string[], cwd: string): { exitCode: number; output: string } {
  try {
    const out = execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 240_000 });
    return { exitCode: 0, output: out };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
    return { exitCode: e.status ?? 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}${e.message ?? ''}` };
  }
}

let activeRepoArg = '';

async function main(): Promise<void> {
  const repoArg = arg('repo');
  const check = arg('check', 'npm test');
  const prompt = arg('prompt');
  const branch = arg('branch', `brain/fix-${Date.now()}`);
  const outPath = arg('out');
  const files = arg('files').split(',').map((s) => s.trim()).filter(Boolean);
  activeRepoArg = repoArg;

  if (!repoArg || !prompt) {
    console.error('REFUSED: --repo and --prompt are required.');
    process.exit(2);
  }

  if (hasCredentialedRepoUrl(repoArg)) {
    console.error('REFUSED: --repo URL must not contain credentials; use a git credential helper or an SSH agent.');
    process.exit(2);
  }

  const workDir = mkdtempSync(join(tmpdir(), 'brain-self-heal-'));
  let repoDir: string;
  if (/^https?:\/\//.test(repoArg) || repoArg.startsWith('git@')) {
    const clone = run('git', ['clone', '--depth', '50', repoArg, join(workDir, 'repo')], workDir);
    if (clone.exitCode !== 0) {
      console.error(`FAILED: git clone failed: ${redactCliOutput(clone.output, process.env, repoArg)}`);
      process.exit(1);
    }
    repoDir = join(workDir, 'repo');
  } else {
    repoDir = resolve(repoArg);
  }

  // Never commit as an unknown identity.
  run('git', ['config', 'user.email', 'brain@honeycomb.local'], repoDir);
  run('git', ['config', 'user.name', 'Honeycomb Cloud Brain'], repoDir);

  const report = await runSelfHeal(
    {
      readFile: async (path) => {
        const full = join(repoDir, path);
        if (!existsSync(full)) throw new Error(`FAILED: file not found: ${path}`);
        return readFileSync(full, 'utf8');
      },
      writeFile: async (path, content) => {
        writeFileSync(join(repoDir, path), content);
      },
      runCheck: async () => {
        const result = run('sh', ['-c', check], repoDir);
        return { exitCode: result.exitCode, output: redactCliOutput(result.output, process.env, repoArg) };
      },
      runGit: async (args) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      env: {
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
        GEMINI_MODEL: process.env.GEMINI_MODEL,
      },
    },
    { repo: repoArg, check, prompt, branch, files },
  );

  const safeReport = redactValue(report, [...secretValues(process.env), ...linkSecrets(process.env), ...urlSecrets(repoArg)]);
  const json = JSON.stringify(safeReport, null, 2);
  if (outPath) writeFileSync(outPath, json);
  console.log(json);
  process.exit(safeReport.ok ? 0 : 1);
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && process.argv[1] !== ''
    ? import.meta.url === pathToFileURL(resolve(process.argv[1])).href
    : false;

if (isEntrypoint) {
  main().catch((err) => {
    console.error(redactCliOutput(err instanceof Error ? err.message : String(err), process.env, activeRepoArg));
    process.exit(1);
  });
}
