// PURPOSE: Bearer token auth for /mcp. Refuses loudly: a missing Worker secret is a.
/**
 * Bearer token auth for /mcp. Refuses loudly: a missing Worker secret is a
 * 503 with BRAIN_TOKEN_MISSING, a missing or wrong token is a 401.
 */

export interface AuthRefusal {
  ok: false;
  status: number;
  code: string;
  body: string;
}

export interface AuthOk {
  ok: true;
}

export function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function authorize(request: Request, expected: string | undefined): AuthOk | AuthRefusal {
  if (!expected || expected.trim() === '') {
    return {
      ok: false,
      status: 503,
      code: 'BRAIN_TOKEN_MISSING',
      body: 'REFUSED: BRAIN_TOKEN is not configured as a Worker secret. Add it in Cloudflare before calling this Worker route.',
    };
  }
  const header = request.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      body: 'REFUSED: missing Authorization: Bearer <BRAIN_TOKEN> header.',
    };
  }
  const supplied = header.slice('Bearer '.length).trim();
  if (!constantTimeEqual(supplied, expected)) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_INVALID',
      body: 'REFUSED: bearer token does not match BRAIN_TOKEN.',
    };
  }
  return { ok: true };
}
