// PURPOSE: Types for the relay /rate-limit webhook receiver module.
export declare const RATE_LIMIT_PATH: string;
export declare const RATE_LIMIT_EVENT_KINDS: readonly string[];
export declare const RATE_LIMIT_AGENTS: Readonly<Record<string, string[]>>;
export declare function readGithubHeaderEvent(req: Request, now: number): Record<string, unknown> | null;
export declare function readRateLimitBody(
  body: unknown,
  now: number,
): { event: Record<string, unknown> & { recipients: string[] } } | { error: string; status: number };
export declare function rateLimitWebhook(
  req: Request,
  env: Record<string, unknown>,
  deps?: { now?: () => number; fetch?: typeof fetch },
): Promise<Response>;
