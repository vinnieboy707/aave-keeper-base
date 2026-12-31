// PURPOSE: Ntfy alerts through the existing topic. A missing topic or a failed POST is.
/**
 * ntfy alerts through the existing topic. A missing topic or a failed POST is
 * REFUSED/FAILED loudly and never reported as sent.
 */

import { redactText, type SecretSource } from './redact.js';

export const DEFAULT_NTFY_URL = 'https://ntfy.sh';
export const DEFAULT_NTFY_TOPIC = 'chenzo-keeper-7f3a91bd';

export interface AlertResult {
  ok: boolean;
  status: 'sent' | 'REFUSED' | 'FAILED';
  url: string;
  message: string;
  at: string;
}

export async function sendNtfy(
  env: { NTFY_TOPIC?: string; NTFY_URL?: string },
  input: { title: string; message: string; priority?: 1 | 2 | 3 | 4 | 5; tags?: string },
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<AlertResult> {
  const at = now().toISOString();
  const redactEnv: SecretSource = env;
  const topic = (env.NTFY_TOPIC ?? DEFAULT_NTFY_TOPIC).trim();
  if (topic === '') {
    return { ok: false, status: 'REFUSED', url: '', message: 'REFUSED: NTFY_TOPIC is empty.', at };
  }
  const base = (env.NTFY_URL ?? DEFAULT_NTFY_URL).replace(/\/+$/, '');
  const url = `${base}/${encodeURIComponent(topic)}`;
  const publicUrl = redactText(url, redactEnv);
  const title = redactText(input.title, redactEnv);
  const message = redactText(input.message, redactEnv);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Title: title,
        Priority: String(input.priority ?? 3),
        ...(input.tags ? { Tags: redactText(input.tags, redactEnv) } : {}),
      },
      body: message,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, status: 'FAILED', url: publicUrl, message: redactText(`FAILED: ntfy returned HTTP ${res.status} ${text.slice(0, 200)}`, redactEnv).trim(), at };
    }
    return { ok: true, status: 'sent', url: publicUrl, message: 'sent', at };
  } catch (err) {
    return { ok: false, status: 'FAILED', url: publicUrl, message: redactText(`FAILED: ${err instanceof Error ? err.message : String(err)}`, redactEnv), at };
  }
}
