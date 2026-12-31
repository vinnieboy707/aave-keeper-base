// PURPOSE: One place that decides which Postgres a tool talks to.
/**
 * One place that decides which Postgres a tool talks to.
 *
 * Shared by `db:migrate`, `db:sync`, `ops:monitor` and `ops:apply` so a typo in
 * one tool cannot point at a different database than the others. The password
 * is never printed: `databaseTarget` returns host, port and database only.
 */

/** The connection string, or a refusal naming the setting that is missing. */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.DATABASE_URL?.trim();
  if (value === undefined || value === '') {
    throw new Error('DATABASE_URL is not set; see .env.example (Records mirror) or Settings -> Project settings -> Secrets');
  }
  const parsed = new URL(value);
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must be a postgres:// or postgresql:// connection string');
  }
  return value;
}

/** Host, port and database — everything but the credentials. */
export function databaseTarget(url: string): string {
  const parsed = new URL(url);
  return `${parsed.hostname}${parsed.port === '' ? '' : `:${parsed.port}`}${parsed.pathname}`;
}

/** verify (default) checks the certificate; no-verify and disable are local-only. */
export function databaseSsl(env: NodeJS.ProcessEnv = process.env): false | { rejectUnauthorized: boolean } {
  const mode = (env.DATABASE_SSL ?? 'verify').trim().toLowerCase();
  if (mode === 'disable') return false;
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  if (mode === 'verify') return { rejectUnauthorized: true };
  throw new Error(`DATABASE_SSL must be verify, no-verify or disable, got "${mode}"`);
}

/** Per-statement ceiling, so a hung connection fails the job instead of holding it. */
export function statementTimeout(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.DATABASE_STATEMENT_TIMEOUT_MS ?? 30_000);
  if (!Number.isFinite(raw) || raw < 1_000 || raw > 600_000) {
    throw new Error('DATABASE_STATEMENT_TIMEOUT_MS must be between 1000 and 600000');
  }
  return Math.floor(raw);
}
