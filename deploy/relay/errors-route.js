// PURPOSE: Relay route for new errors since a timestamp.
/**
 * Relay route for new errors since a timestamp.
 *
 *   GET /errors?since=<ISO timestamp>
 *   Authorization: Bearer <RELAY_TOKEN>
 *
 * The route is read-only. It returns the rows newer than `since`, newest first,
 * from `public.error_log`, and falls back to the shared `public.cell_log` table
 * when error_log does not exist. It never signs, sends or writes a row. The live
 * relay Worker uses RELAY_TOKEN, the same token as its core routes.
 *
 * It is self-contained plain JavaScript, like keeper-webhook.js, so the relay
 * Worker can import it with one line:
 *
 *   import { errorsRoute } from "./errors-route.js";
 *   if (path === "/errors") return errorsRoute(req, env);
 */
export const ERRORS_PATH = "/errors";
const MAX_ROWS = 500;
const KEY_NAMES = ["SUPABASE_SECRET_KEY", "SERVICE_ROLE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY", "SUPABASE_KEY"];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length || x.length === 0) return false;
  let d = 0;
  for (let i = 0; i < x.length; i += 1) d |= x[i] ^ y[i];
  return d === 0;
}

function authorized(req, env) {
  const want = env && typeof env.RELAY_TOKEN === "string" ? env.RELAY_TOKEN : "";
  if (want.length === 0) return false;
  const head = req.headers.get("authorization") || "";
  const bearer = head.toLowerCase().startsWith("bearer ") ? head.slice(7).trim() : "";
  return bearer.length > 0 && same(bearer, want);
}

function keyOf(env) {
  for (const name of KEY_NAMES) {
    const value = env && typeof env[name] === "string" ? env[name].trim() : "";
    if (value !== "") return value;
  }
  return "";
}

function safe(text, key) {
  return String(text).split(key).join("[redacted]").slice(0, 240);
}

async function readTable(url, table, since, key, fetchImpl) {
  const step = `read ${table} failed`;
  const query = `?select=*&order=ts.desc&ts=gt.${encodeURIComponent(since)}&limit=${MAX_ROWS}`;
  let res;
  try {
    res = await fetchImpl(`${url}/rest/v1/${table}${query}`, {
      method: "GET",
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: "application/json" },
    });
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return { ok: false, status: 0, missing: false, error: `${step}: unreachable: ${safe(why, key)}` };
  }
  let body;
  try {
    body = await res.text();
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return { ok: false, status: 0, missing: false, error: `${step}: response body unreadable: ${safe(why, key)}` };
  }
  if (res.status < 200 || res.status >= 300) {
    const missing = res.status === 404 || /PGRST205|does not exist|Could not find the table/i.test(body);
    return { ok: false, status: res.status, missing, error: `${step}: http ${res.status}: ${safe(body, key)}` };
  }
  if (body.trim() === "") {
    return { ok: false, status: res.status, missing: false, error: `${step}: response is empty` };
  }
  let rows;
  try {
    rows = JSON.parse(body);
  } catch {
    return { ok: false, status: res.status, missing: false, error: `${step}: response is not JSON` };
  }
  if (!Array.isArray(rows)) {
    return { ok: false, status: res.status, missing: false, error: `${step}: response is not an array` };
  }
  return { ok: true, table, rows };
}

/** Reads new error rows since an ISO time from error_log, else cell_log. */
export async function errorsSince(options, fetchImpl = fetch) {
  const { url, key, since } = options;
  const first = await readTable(url, "error_log", since, key, fetchImpl);
  if (first.ok) return { ok: true, table: "error_log", rows: first.rows };
  if (!first.missing) return first;
  const second = await readTable(url, "cell_log", since, key, fetchImpl);
  if (second.ok) return { ok: true, table: "cell_log", rows: second.rows };
  return second;
}

export async function errorsRoute(req, env, options = {}) {
  const fetchImpl = options.fetch || fetch;
  if (req.method !== "GET") return json({ ok: false, error: "method must be GET" }, 405);
  if (!authorized(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
  const rawSince = new URL(req.url).searchParams.get("since") || "";
  const when = new Date(rawSince);
  if (rawSince === "" || Number.isNaN(when.getTime())) {
    return json({ ok: false, error: "since must be an ISO timestamp" }, 400);
  }
  const url = env && typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim().replace(/\/$/, "") : "";
  if (!/^https:\/\//.test(url)) return json({ ok: false, error: "SUPABASE_URL is not set or is not https" }, 500);
  const key = keyOf(env);
  if (key === "") return json({ ok: false, error: "no Supabase key in the relay env" }, 500);
  const since = when.toISOString();
  let result;
  try {
    result = await errorsSince({ url, key, since }, fetchImpl);
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return json({ ok: false, error: `read errors failed: ${safe(why, key)}` }, 502);
  }
  if (!result.ok) return json({ ok: false, error: result.error || "read errors failed: no result" }, 502);
  return json({ ok: true, since, table: result.table, count: result.rows.length, errors: result.rows });
}
