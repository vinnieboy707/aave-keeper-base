// PURPOSE: Keeper webhook.d module or file in aave-keeper-base.
export declare const KEEPER_PATH: string;
export declare const STATUS_PATH: string;
export declare const MAX_TEXT: number;
export declare const DEDUPE_MS: number;
export declare const WINDOW_MS: number;
export declare const MAX_PER_HOUR: number;
export declare const EVENT_KINDS: readonly string[];
export declare function keeperWebhook(
  req: Request,
  env: Record<string, unknown>,
  deps?: { fetch?: typeof fetch; kv?: unknown },
): Promise<Response>;
export declare function relayStatus(req: Request): Response;
export declare function relayFetch(
  req: Request,
  env: Record<string, unknown>,
  deps?: { fetch?: typeof fetch; kv?: unknown },
): Promise<Response>;
