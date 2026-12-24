/**
 * Rate-limit fallback writer.
 *
 * When Freebuff refuses for the free-model limit, this module still drafts a
 * patch with a fallback model. OpenRouter is first when OPENROUTER_API_KEY is
 * set: that key is live-tested working (2026-12-23 2:23 PM PT) and the Google
 * key was refused. Gemini stays as the second provider when its key is set. A
 * missing key is a loud refusal, never a silent empty draft.
 */
import { OPENROUTER_DEFAULT_MODEL, OPENROUTER_ENDPOINT } from '../../src/api-routes.js';
import { BrainRefusal } from './memory.js';
import { redactText } from './redact.js';

export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
export const GEMINI_DEFAULT_MODEL = 'gemini-2.0-flash';
export { OPENROUTER_DEFAULT_MODEL, OPENROUTER_ENDPOINT };

export interface DraftRequest {
  prompt: string;
  logs?: string;
  files?: Record<string, string>;
  model?: string;
  maxChars?: number;
}

export interface DraftResult {
  ok: true;
  provider: 'gemini' | 'openrouter';
  model: string;
  text: string;
  source: string;
  readAt: string;
}

export interface FallbackEnv {
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GEMINI_MODEL?: string;
}

export function fallbackProviders(env: FallbackEnv): Array<'gemini' | 'openrouter'> {
  const out: Array<'gemini' | 'openrouter'> = [];
  if (env.OPENROUTER_API_KEY?.trim()) out.push('openrouter');
  if (env.GEMINI_API_KEY?.trim()) out.push('gemini');
  return out;
}

function buildUserText(req: DraftRequest): string {
  const parts: string[] = [req.prompt];
  if (req.logs) parts.push(`\n\nFAILING OUTPUT:\n${req.logs.slice(0, 12000)}`);
  if (req.files) {
    for (const [path, content] of Object.entries(req.files)) {
      parts.push(`\n\nFILE ${path}:\n${content.slice(0, 16000)}`);
    }
  }
  parts.push(
    '\n\nReturn only the complete replacement file contents for each changed file, in this exact format:\n' +
      '<<<FILE path>>>\n<full file content>\n<<<END FILE>>>\n',
  );
  return parts.join('');
}

export async function draftPatch(
  env: FallbackEnv,
  req: DraftRequest,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<DraftResult> {
  const providers = fallbackProviders(env);
  if (providers.length === 0) {
    throw new BrainRefusal(
      503,
      'GEMINI_API_KEY_MISSING',
      'REFUSED: no fallback model key is set. Add OPENROUTER_API_KEY (or GEMINI_API_KEY) as a Worker secret (Settings -> Secrets, or wrangler secret put OPENROUTER_API_KEY).',
    );
  }

  const errors: string[] = [];
  for (const provider of providers) {
    try {
      if (provider === 'gemini') {
        const key = env.GEMINI_API_KEY!.trim();
        const model = req.model ?? env.GEMINI_MODEL ?? GEMINI_DEFAULT_MODEL;
        const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: buildUserText(req) }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: Math.min(req.maxChars ?? 8192, 8192) },
          }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new BrainRefusal(502, 'GEMINI_FAILED', `Gemini HTTP ${res.status}: ${redactText(body.slice(0, 300), env)}`);
        }
        const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        if (text.trim() === '') {
          throw new BrainRefusal(502, 'GEMINI_EMPTY', 'Gemini returned an empty draft.');
        }
        return { ok: true, provider, model, text, source: `gemini:${redactText(model, env)}`, readAt: now().toISOString() };
      }

      const key = env.OPENROUTER_API_KEY!.trim();
      const model = req.model ?? OPENROUTER_DEFAULT_MODEL;
      const res = await fetchImpl(OPENROUTER_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: 'You are a careful code fixer. Return full file contents in the requested markers.' },
            { role: 'user', content: buildUserText(req) },
          ],
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new BrainRefusal(502, 'OPENROUTER_FAILED', `OpenRouter HTTP ${res.status}: ${redactText(body.slice(0, 300), env)}`);
      }
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = json.choices?.[0]?.message?.content ?? '';
      if (text.trim() === '') throw new BrainRefusal(502, 'OPENROUTER_EMPTY', 'OpenRouter returned an empty draft.');
      return { ok: true, provider, model, text, source: `openrouter:${redactText(model, env)}`, readAt: now().toISOString() };
    } catch (err) {
      errors.push(redactText(err instanceof Error ? err.message : String(err), env));
    }
  }
  throw new BrainRefusal(502, 'FALLBACK_MODELS_FAILED', `REFUSED: every fallback model failed. ${redactText(errors.join(' | '), env)}`);
}

/** Parse <<<FILE path>>> ... <<<END FILE>>> blocks from a model draft. */
export function parseDraftFiles(text: string): Record<string, string> {
  const files: Record<string, string> = {};
  const re = /<<<FILE ([^\n>]+)>>>\r?\n([\s\S]*?)<<<END FILE>>>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const path = match[1].trim();
    if (path === '' || path.includes('..') || path.startsWith('/')) {
      throw new BrainRefusal(422, 'PATCH_PATH_REFUSED', `REFUSED: model proposed unsafe path "${path}".`);
    }
    files[path] = match[2];
  }
  return files;
}

/** Refuse any draft that touches money/custody paths. */
export const PROTECTED_PATHS = [
  'contracts/',
  'src/abi.ts',
  'src/chain.ts',
  'src/execute.ts',
  'src/prepared.ts',
  'src/payout.ts',
  'src/signer.ts',
  'src/policy.ts',
  'src/config.ts',
  'src/gas-bid.ts',
  'src/liquidation-math.ts',
  'src/sweep.ts',
  'policy.json',
  'controls.json',
  'criticality.json',
  'contracts/FlashLiquidator.sol',
];

export function assertPatchAllowed(files: Record<string, string>): void {
  for (const path of Object.keys(files)) {
    if (PROTECTED_PATHS.some((p) => path === p || path.startsWith(p))) {
      throw new BrainRefusal(403, 'MONEY_PATH_REFUSED', `REFUSED: patch touches protected money path ${path}; it needs Chenzo or a passed vote.`);
    }
  }
  if (Object.keys(files).length === 0) {
    throw new BrainRefusal(422, 'EMPTY_PATCH', 'REFUSED: model draft contained no <<<FILE>>> blocks.');
  }
}
