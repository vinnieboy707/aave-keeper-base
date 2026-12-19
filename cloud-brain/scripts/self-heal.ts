/**
 * Self-healing fixer CLI: clone a repo, reproduce the failing check, draft a
 * patch with the fallback model, prove the check red then green, commit to a
 * branch and report the hash.
 *
 * Usage:
 *   node --import tsx cloud-brain/scripts/self-heal.ts \
 *     --repo <url-or-path> --check "npm test" --prompt "..." --files src/x.ts \
 *     --branch brain/fix-1 [--out report.json]
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runSelfHeal } from '../src/self-heal.js';

function arg(name: string, fallback = ''): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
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

async function main(): Promise<void> {
  const repoArg = arg('repo');
  const check = arg('check', 'npm test');
  const prompt = arg('prompt');
  const branch = arg('branch', `brain/fix-${Date.now()}`);
  const outPath = arg('out');
  const files = arg('files').split(',').map((s) => s.trim()).filter(Boolean);

  if (!repoArg || !prompt) {
    console.error('REFUSED: --repo and --prompt are required.');
    process.exit(2);
  }

  const workDir = mkdtempSync(join(tmpdir(), 'brain-self-heal-'));
  let repoDir: string;
  if (/^https?:\/\//.test(repoArg) || repoArg.startsWith('git@')) {
    const clone = run('git', ['clone', '--depth', '50', repoArg, join(workDir, 'repo')], workDir);
    if (clone.exitCode !== 0) {
      console.error(`FAILED: git clone failed: ${clone.output}`);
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
      runCheck: async () => run('sh', ['-c', check], repoDir),
      runGit: async (args) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      env: {
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
        GEMINI_MODEL: process.env.GEMINI_MODEL,
      },
    },
    { repo: repoArg, check, prompt, branch, files },
  );

  const json = JSON.stringify(report, null, 2);
  if (outPath) writeFileSync(outPath, json);
  console.log(json);
  process.exit(report.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
