// PURPOSE: GitHub reads and workflow dispatch. A missing GITHUB_TOKEN is a loud refusal.
/**
 * GitHub reads and workflow dispatch. A missing GITHUB_TOKEN is a loud refusal.
 */
import { BrainRefusal } from './memory.js';
import { redactText } from './redact.js';
import type { ReadResult } from './types.js';

export const DEFAULT_REPO = 'vinnieboy707/aave-keeper-base';

export function githubRepo(env: { GITHUB_REPO?: string }): string {
  return (env.GITHUB_REPO ?? DEFAULT_REPO).trim() || DEFAULT_REPO;
}

function headers(token: string | undefined): Record<string, string> {
  if (!token || token.trim() === '') {
    throw new BrainRefusal(503, 'GITHUB_TOKEN_MISSING', 'REFUSED: GITHUB_TOKEN is not configured as a Worker secret.');
  }
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'honeycomb-cloud-brain',
  };
}

export async function readRepoFile(
  env: { GITHUB_TOKEN?: string; GITHUB_REPO?: string },
  input: { path: string; ref?: string },
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<ReadResult<{ path: string; ref: string; content: string }>> {
  const readAt = now().toISOString();
  const repo = githubRepo(env);
  const ref = input.ref ?? 'main';
  const source = `github:${redactText(repo, env)}@${redactText(ref, env)}`;
  const path = input.path.replace(/^\/+/, '');
  if (path.includes('..')) throw new BrainRefusal(400, 'PATH_REFUSED', 'REFUSED: path may not contain ..');
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}?ref=${encodeURIComponent(ref)}`, {
      headers: headers(env.GITHUB_TOKEN),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, status: 'FAILED', error: redactText(`FAILED: GitHub contents ${path} returned HTTP ${res.status} ${text.slice(0, 200)}`, env).trim(), source, readAt };
    }
    const json = (await res.json()) as { content?: string; encoding?: string; type?: string };
    if (json.type === 'dir' || typeof json.content !== 'string') {
      return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${path} is not a file`, env), source, readAt };
    }
    const content = json.encoding === 'base64' ? Buffer.from(json.content.replace(/\n/g, ''), 'base64').toString('utf8') : json.content;
    return { ok: true, data: { path, ref, content }, source, readAt };
  } catch (err) {
    return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${err instanceof Error ? err.message : String(err)}`, env), source, readAt };
  }
}

export async function dispatchWorkflow(
  env: { GITHUB_TOKEN?: string; GITHUB_REPO?: string },
  input: { workflow: string; ref?: string; inputs?: Record<string, string> },
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<ReadResult<{ workflow: string; ref: string }>> {
  const readAt = now().toISOString();
  const repo = githubRepo(env);
  const ref = input.ref ?? 'main';
  const source = `github:${redactText(repo, env)}/actions/workflows/${redactText(input.workflow, env)}@${redactText(ref, env)}`;
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(input.workflow)}/dispatches`, {
      method: 'POST',
      headers: headers(env.GITHUB_TOKEN),
      body: JSON.stringify({ ref, inputs: input.inputs ?? {} }),
    });
    if (!res.ok && res.status !== 204) {
      const text = await res.text().catch(() => '');
      return { ok: false, status: 'FAILED', error: redactText(`FAILED: workflow dispatch returned HTTP ${res.status} ${text.slice(0, 200)}`, env).trim(), source, readAt };
    }
    return { ok: true, data: { workflow: input.workflow, ref }, source, readAt };
  } catch (err) {
    return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${err instanceof Error ? err.message : String(err)}`, env), source, readAt };
  }
}
