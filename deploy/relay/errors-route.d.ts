// PURPOSE: Errors route.d module or file in aave-keeper-base.
export declare const ERRORS_PATH: string;
export interface ErrorsRouteEnv {
  RELAY_TOKEN?: string;
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SERVICE_ROLE_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_SERVICE_KEY?: string;
  SUPABASE_KEY?: string;
}
export declare function errorsSince(
  options: { url: string; key: string; since: string },
  fetchImpl?: (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>,
): Promise<{ ok: true; table: string; rows: Array<Record<string, unknown>> } | { ok: false; error: string; status?: number; missing?: boolean }>;
export declare function errorsRoute(
  req: Request,
  env: ErrorsRouteEnv,
  options?: { fetch?: (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>> },
): Promise<Response>;
