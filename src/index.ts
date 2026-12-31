import {
  buildFeed,
  normaliseAddress,
  readWatchlistLive,
  UpstreamError,
  type AccountView,
  type FeedSource,
} from "./aave";
import { ConfigError, readConfig, type Config } from "./config";
import type { AppEnv } from "./env";
import {
  formatCalifornia,
  isUtcDay,
  nextUtcMidnightEpochSeconds,
  utcDay,
} from "./format";
import { ApiError, errorResponse, htmlResponse, jsonResponse } from "./http";
import {
  isPlausibleKey,
  issueKey,
  lookupKey,
  revokeKey,
  secretsEqual,
  type Plan,
} from "./keys";
import { meterCall, MeteringError, readDayUsage } from "./metering";
import { readRevenueReport, recordSale, RevenueError } from "./revenue";
import capabilitiesHtml from "./pages/capabilities.html";
import docsHtml from "./pages/docs.html";
import homeHtml from "./pages/home.html";
import pricingHtml from "./pages/pricing.html";
import apisProfile from "../apis.json";
import openapi from "../openapi.json";
import { FEED_SOURCE, WATCHLIST_ADDRESSES, WATCHLIST_BY_ADDRESS } from "./watchlist";

interface Identity {
  readonly keyId: string;
  readonly plan: Plan;
  readonly dailyLimit: number;
  readonly label: string;
}

interface UsageSummary {
  readonly plan: Plan;
  readonly keyId: string;
  readonly callsToday: number;
  readonly dailyLimit: number;
  readonly remaining: number;
  readonly day: string;
  readonly dayTimeZone: "UTC";
  readonly globalCallsToday: number;
  readonly globalDailyCap: number;
  readonly resetsAt: string;
}

function readApiKey(request: Request): string | null {
  const direct = request.headers.get("x-api-key")?.trim();
  if (direct !== undefined && direct !== "") return direct;
  const authorization = request.headers.get("authorization")?.trim();
  if (authorization === undefined) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  const token = match?.[1]?.trim();
  return token !== undefined && token !== "" ? token : null;
}

function readAdminToken(request: Request): string | null {
  const token = request.headers.get("x-admin-token")?.trim();
  return token !== undefined && token !== "" ? token : null;
}

async function requireAdmin(request: Request, env: AppEnv): Promise<void> {
  const expected = env.ADMIN_TOKEN?.trim();
  if (expected === undefined || expected === "") {
    throw new ApiError(
      503,
      "ADMIN_NOT_CONFIGURED",
      "ADMIN_TOKEN is not set on this Worker, so admin routes are closed. Set it with: wrangler secret put ADMIN_TOKEN",
    );
  }
  const provided = readAdminToken(request);
  if (provided === null || !(await secretsEqual(provided, expected))) {
    throw new ApiError(401, "INVALID_ADMIN_TOKEN", "Admin token is missing or wrong.");
  }
}

async function authenticate(request: Request, env: AppEnv, config: Config): Promise<Identity> {
  const raw = readApiKey(request);
  if (raw === null) {
    throw new ApiError(
      401,
      "MISSING_API_KEY",
      "Send your key in the X-API-Key header or as Authorization: Bearer <key>.",
    );
  }
  const marketplaceKey = env.MARKETPLACE_KEY?.trim();
  if (marketplaceKey !== undefined && marketplaceKey !== "" && (await secretsEqual(raw, marketplaceKey))) {
    return {
      keyId: "marketplace",
      plan: "marketplace",
      dailyLimit: config.globalDailyCap,
      label: "API.market gateway",
    };
  }
  if (!isPlausibleKey(raw)) {
    throw new ApiError(401, "INVALID_API_KEY", "The API key is not valid. Check the key and try again.");
  }
  const record = await lookupKey(env.DB, raw);
  if (record === null) {
    throw new ApiError(401, "INVALID_API_KEY", "The API key is not valid. Check the key and try again.");
  }
  if (!record.active) {
    throw new ApiError(401, "KEY_REVOKED", "This API key was revoked.");
  }
  const planCap = record.plan === "free" ? config.freeDailyLimit : config.paidDailyLimit;
  return {
    keyId: record.id,
    plan: record.plan,
    dailyLimit: Math.min(record.dailyLimit, planCap),
    label: record.id,
  };
}

interface MeteredCall {
  readonly usage: UsageSummary;
  readonly headers: Record<string, string>;
}

async function meter(
  env: AppEnv,
  config: Config,
  identity: Identity,
  now: Date,
): Promise<MeteredCall> {
  const day = utcDay(now);
  let result;
  try {
    result = await meterCall(env.DB, day, identity.keyId, identity.dailyLimit, config.globalDailyCap);
  } catch (error) {
    if (error instanceof MeteringError) {
      throw new ApiError(503, "METERING_UNAVAILABLE", error.message);
    }
    throw error;
  }
  const resetEpoch = nextUtcMidnightEpochSeconds(now);
  const resetsAt = new Date(resetEpoch * 1000).toISOString();
  if (!result.allowed) {
    const details = {
      dailyLimit: identity.dailyLimit,
      globalDailyCap: config.globalDailyCap,
      callsToday: result.keyCalls,
      globalCallsToday: result.globalCalls,
      resetsAt,
      resetsAtCalifornia: formatCalifornia(new Date(resetEpoch * 1000)),
      day,
    };
    if (result.reason === "GLOBAL_DAILY_CAP") {
      throw new ApiError(
        503,
        "GLOBAL_DAILY_CAP",
        `The daily edge cap of ${config.globalDailyCap} metered calls for ${day} UTC is reached. The Worker refuses calls until 00:00 UTC rather than allow unbilled use.`,
        details,
      );
    }
    throw new ApiError(
      429,
      "PLAN_DAILY_LIMIT",
      `This key reached its daily limit of ${identity.dailyLimit} calls for ${day} UTC. The limit resets at 00:00 UTC.`,
      details,
    );
  }
  const remaining = Math.max(0, identity.dailyLimit - result.keyCalls);
  return {
    usage: {
      plan: identity.plan,
      keyId: identity.keyId,
      callsToday: result.keyCalls,
      dailyLimit: identity.dailyLimit,
      remaining,
      day,
      dayTimeZone: "UTC",
      globalCallsToday: result.globalCalls,
      globalDailyCap: config.globalDailyCap,
      resetsAt,
    },
    headers: {
      "X-RateLimit-Limit": String(identity.dailyLimit),
      "X-RateLimit-Remaining": String(remaining),
      "X-RateLimit-Reset": String(resetEpoch),
      "X-RateLimit-Day": day,
    },
  };
}

interface CacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

function defaultCache(): CacheLike | null {
  try {
    const store = caches as unknown as { default?: CacheLike };
    return store.default ?? null;
  } catch {
    return null;
  }
}

async function readThroughCache(
  ctx: ExecutionContext,
  config: Config,
  cacheKeyUrl: string,
  load: () => Promise<string>,
): Promise<{ body: string; cache: "HIT" | "MISS" }> {
  const cache = defaultCache();
  const key = new Request(cacheKeyUrl, { method: "GET" });
  if (cache !== null) {
    try {
      const hit = await cache.match(key);
      if (hit !== undefined) return { body: await hit.text(), cache: "HIT" };
    } catch (error) {
      console.error(JSON.stringify({ level: "warn", message: "cache read failed", error: error instanceof Error ? error.message : "unknown" }));
    }
  }
  const body = await load();
  if (cache !== null) {
    const ttl = config.cacheTtlSeconds;
    ctx.waitUntil(
      cache
        .put(
          key,
          new Response(body, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": `max-age=${ttl}`,
            },
          }),
        )
        .catch((error: unknown) => {
          console.error(JSON.stringify({ level: "warn", message: "cache write failed", error: error instanceof Error ? error.message : "unknown" }));
        }),
    );
  }
  return { body, cache: "MISS" };
}

function parseJson(text: string): unknown {
  return JSON.parse(text) as unknown;
}

function upstreamToApiError(error: unknown): never {
  if (error instanceof UpstreamError) {
    throw new ApiError(
      503,
      "UPSTREAM_READ_FAILED",
      `The live Aave read failed, so no numbers are returned. ${error.message}`,
    );
  }
  if (error instanceof Error && error.name === "DecodeError") {
    throw new ApiError(503, "UPSTREAM_DECODE_FAILED", `The live Aave answer could not be decoded, so no numbers are returned. ${error.message}`);
  }
  throw error;
}

async function handleFeed(
  request: Request,
  env: AppEnv,
  ctx: ExecutionContext,
  config: Config,
  now: Date,
): Promise<Response> {
  const identity = await authenticate(request, env, config);
  const metered = await meter(env, config, identity, now);
  const loaded = await readThroughCache(ctx, config, "https://aave-health-api.internal/v1/health", async () => {
    try {
      const live = await readWatchlistLive(config, WATCHLIST_ADDRESSES);
      const feed = buildFeed(FEED_SOURCE, WATCHLIST_ADDRESSES, live, now, formatCalifornia(now));
      return JSON.stringify(feed);
    } catch (error) {
      return upstreamToApiError(error);
    }
  });
  return jsonResponse(
    200,
    { data: parseJson(loaded.body), usage: metered.usage },
    { ...metered.headers, "X-Cache": loaded.cache },
  );
}

async function handleAccount(
  request: Request,
  env: AppEnv,
  ctx: ExecutionContext,
  config: Config,
  now: Date,
  rawAddress: string,
): Promise<Response> {
  const lower = normaliseAddress(decodeURIComponent(rawAddress));
  const address = WATCHLIST_BY_ADDRESS.get(lower);
  if (address === undefined) {
    throw new ApiError(
      404,
      "ACCOUNT_NOT_IN_WATCHLIST",
      "This address is not in the 97-account watchlist. Use GET /v1/health for the full watchlist feed.",
    );
  }
  const identity = await authenticate(request, env, config);
  const metered = await meter(env, config, identity, now);
  const loaded = await readThroughCache(
    ctx,
    config,
    `https://aave-health-api.internal/v1/health/${lower}`,
    async () => {
      try {
        const live = await readWatchlistLive(config, [address]);
        const data = live.results[0];
        if (data === undefined) throw new UpstreamError("single-account read returned no data");
        const base = {
          address,
          block: live.block.toString(),
          rpcHost: live.rpcHost,
          readAt: now.toISOString(),
          readAtCalifornia: formatCalifornia(now),
          source: FEED_SOURCE,
        };
        if (data.totalDebtBase === 0n) {
          return JSON.stringify({ ...base, hasDebt: false, healthFactor: null, healthFactorRaw: null, totalDebtUsd: "0.00000000", totalCollateralUsd: "0.00000000", liquidationThresholdBps: Number(data.currentLiquidationThreshold), liquidationBonusBps: null, bonusUsd: "0.0000000000", belowOne: false, hot: false });
        }
        const feed = buildFeed(FEED_SOURCE, [address], live, now, formatCalifornia(now));
        const view = feed.accounts[0];
        if (view === undefined) throw new UpstreamError("single-account build returned no account");
        const record: AccountView & typeof base & { hasDebt: true } = { ...view, ...base, hasDebt: true };
        return JSON.stringify(record);
      } catch (error) {
        return upstreamToApiError(error);
      }
    },
  );
  return jsonResponse(
    200,
    { data: parseJson(loaded.body), usage: metered.usage },
    { ...metered.headers, "X-Cache": loaded.cache },
  );
}

async function handleUsage(env: AppEnv, config: Config, identity: Identity, now: Date): Promise<Response> {
  const day = utcDay(now);
  let usage;
  try {
    usage = await readDayUsage(env.DB, day);
  } catch (error) {
    if (error instanceof MeteringError) throw new ApiError(503, "METERING_UNAVAILABLE", error.message);
    throw error;
  }
  const callsToday = usage.keyCalls[identity.keyId] ?? 0;
  const resetEpoch = nextUtcMidnightEpochSeconds(now);
  return jsonResponse(200, {
    data: {
      plan: identity.plan,
      keyId: identity.keyId,
      day,
      dayTimeZone: "UTC",
      callsToday,
      dailyLimit: identity.dailyLimit,
      remaining: Math.max(0, identity.dailyLimit - callsToday),
      globalCallsToday: usage.calls,
      globalDailyCap: config.globalDailyCap,
      resetsAt: new Date(resetEpoch * 1000).toISOString(),
      resetsAtCalifornia: formatCalifornia(new Date(resetEpoch * 1000)),
    },
  });
}

async function readJsonBody(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > maxBytes) throw new ApiError(413, "BODY_TOO_LARGE", `Request body is larger than ${maxBytes} bytes.`);
  if (text.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ApiError(400, "INVALID_JSON", "Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

async function handleAdmin(
  request: Request,
  env: AppEnv,
  config: Config,
  now: Date,
  path: string,
  url: URL,
): Promise<Response> {
  await requireAdmin(request, env);
  const method = request.method;
  if (path === "/admin/keys" && method === "POST") {
    const body = await readJsonBody(request, 2048);
    const planRaw = body.plan;
    if (planRaw !== "paid" && planRaw !== "free") {
      throw new ApiError(400, "INVALID_PLAN", 'Body must be {"plan":"paid"} or {"plan":"free"}.');
    }
    const noteRaw = body.note;
    if (noteRaw !== undefined && typeof noteRaw !== "string") {
      throw new ApiError(400, "INVALID_NOTE", '"note" must be a string when present.');
    }
    const limit = planRaw === "paid" ? config.paidDailyLimit : config.freeDailyLimit;
    const issued = await issueKey(env.DB, planRaw, limit, noteRaw ?? "", now);
    return jsonResponse(201, {
      data: {
        id: issued.id,
        key: issued.key,
        plan: issued.plan,
        dailyLimit: issued.dailyLimit,
        note: issued.note,
        createdAt: issued.createdAt,
        warning: "This key is shown once. Save it now. It cannot be read back.",
      },
    });
  }
  const revokeMatch = /^\/admin\/keys\/(key_[0-9a-f]{12})\/revoke$/.exec(path);
  if (revokeMatch !== null && method === "POST") {
    const id = revokeMatch[1];
    if (id === undefined) throw new ApiError(400, "INVALID_KEY_ID", "Key id is missing.");
    const revoked = await revokeKey(env.DB, id, now);
    if (!revoked) throw new ApiError(404, "KEY_NOT_FOUND", "No active key has that id.");
    return jsonResponse(200, { data: { id, revoked: true, revokedAt: now.toISOString() } });
  }
  if (path === "/admin/usage" && method === "GET") {
    const requestedDay = url.searchParams.get("day") ?? utcDay(now);
    if (!isUtcDay(requestedDay)) {
      throw new ApiError(400, "INVALID_DAY", 'Use day=YYYY-MM-DD in UTC, for example day=2026-12-30.');
    }
    let usage;
    try {
      usage = await readDayUsage(env.DB, requestedDay);
    } catch (error) {
      if (error instanceof MeteringError) throw new ApiError(503, "METERING_UNAVAILABLE", error.message);
      throw error;
    }
    const keysResult = await env.DB.prepare(
      "SELECT id, plan, daily_limit, active, note, created_at FROM api_keys ORDER BY created_at DESC LIMIT 500",
    ).all<{ id: string; plan: string; daily_limit: number; active: number; note: string; created_at: string }>();
    const rows = keysResult.results;
    return jsonResponse(200, {
      data: {
        day: requestedDay,
        dayTimeZone: "UTC",
        calls: usage.calls,
        globalDailyCap: config.globalDailyCap,
        keys: rows.map((row) => ({
          id: row.id,
          plan: row.plan,
          dailyLimit: row.daily_limit,
          active: row.active === 1,
          note: row.note,
          createdAt: row.created_at,
          calls: usage.keyCalls[row.id] ?? 0,
        })),
        marketplaceGatewayCalls: usage.keyCalls.marketplace ?? 0,
      },
    });
  }
  if (path === "/admin/revenue" && method === "GET") {
    const today = utcDay(now);
    const dayParam = url.searchParams.get("day");
    const from = url.searchParams.get("from") ?? dayParam ?? today;
    const to = url.searchParams.get("to") ?? dayParam ?? today;
    try {
      const report = await readRevenueReport(env.DB, from, to);
      return jsonResponse(200, { data: report });
    } catch (error) {
      if (error instanceof RevenueError) throw new ApiError(400, "INVALID_REVENUE_QUERY", error.message);
      throw error;
    }
  }
  if (path === "/admin/revenue" && method === "POST") {
    const body = await readJsonBody(request, 2048);
    try {
      const sale = await recordSale(env.DB, body, now);
      return jsonResponse(201, {
        data: sale,
        note: "Sale recorded in the revenue ledger. This does not charge any buyer or change any plan.",
      });
    } catch (error) {
      if (error instanceof RevenueError) throw new ApiError(400, "INVALID_SALE", error.message);
      throw error;
    }
  }
  throw new ApiError(404, "NOT_FOUND", "No admin route matches this path and method.");
}

async function route(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const rawPath = url.pathname;
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : "/";
  const method = request.method;

  if (method === "GET" && path === "/") return htmlResponse(200, homeHtml);
  if (method === "GET" && (path === "/docs" || path === "/docs/")) return htmlResponse(200, docsHtml);
  if (method === "GET" && path === "/capabilities") return htmlResponse(200, capabilitiesHtml);
  if (method === "GET" && path === "/pricing") return htmlResponse(200, pricingHtml);
  if (method === "GET" && path === "/openapi.json") {
    return jsonResponse(200, openapi, { "Cache-Control": "public, max-age=300" });
  }
  if (method === "GET" && path === "/apis.json") {
    return jsonResponse(200, apisProfile, { "Cache-Control": "public, max-age=300" });
  }
  if (method === "GET" && (path === "/health" || path === "/healthz")) {
    return jsonResponse(200, { ok: true, service: "aave-health-api", time: new Date().toISOString() });
  }

  if (!path.startsWith("/v1/") && !path.startsWith("/admin/")) {
    throw new ApiError(404, "NOT_FOUND", "No route matches this path. See /docs for the API reference.");
  }

  let config: Config;
  try {
    config = readConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      throw new ApiError(503, "CONFIG_INVALID", `Worker configuration is invalid, so requests are refused. ${error.message}`);
    }
    throw error;
  }
  const now = new Date();

  if (path === "/v1/health") {
    if (method !== "GET") throw new ApiError(405, "METHOD_NOT_ALLOWED", "Use GET for /v1/health.");
    return handleFeed(request, env, ctx, config, now);
  }
  const accountMatch = /^\/v1\/health\/([^/]+)$/.exec(path);
  if (accountMatch !== null) {
    if (method !== "GET") throw new ApiError(405, "METHOD_NOT_ALLOWED", "Use GET for /v1/health/{address}.");
    const rawAddress = accountMatch[1];
    if (rawAddress === undefined) throw new ApiError(400, "INVALID_ADDRESS", "Address is missing.");
    return handleAccount(request, env, ctx, config, now, rawAddress);
  }
  if (path === "/v1/usage") {
    if (method !== "GET") throw new ApiError(405, "METHOD_NOT_ALLOWED", "Use GET for /v1/usage.");
    const identity = await authenticate(request, env, config);
    return handleUsage(env, config, identity, now);
  }
  if (path === "/v1/keys/free") {
    if (method !== "POST") throw new ApiError(405, "METHOD_NOT_ALLOWED", "Use POST for /v1/keys/free.");
    const issued = await issueKey(env.DB, "free", config.freeDailyLimit, "self-serve free key", now);
    return jsonResponse(
      201,
      {
        data: {
          id: issued.id,
          key: issued.key,
          plan: issued.plan,
          dailyLimit: issued.dailyLimit,
          createdAt: issued.createdAt,
          warning: "This key is shown once. Save it now. It cannot be read back.",
          usageUrl: `${url.origin}/v1/usage`,
          docsUrl: `${url.origin}/docs`,
        },
      },
      { "Cache-Control": "no-store" },
    );
  }
  if (path === "/admin/keys" || path.startsWith("/admin/keys/") || path === "/admin/usage" || path === "/admin/revenue") {
    return handleAdmin(request, env, config, now, path, url);
  }
  throw new ApiError(404, "NOT_FOUND", "No route matches this path. See /docs for the API reference.");
}

export default {
  async fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
    const started = Date.now();
    const url = new URL(request.url);
    let response: Response;
    try {
      response = await route(request, env, ctx);
    } catch (error) {
      response = errorResponse(error);
    }
    console.log(
      JSON.stringify({
        level: response.status >= 500 ? "error" : "info",
        message: "request",
        method: request.method,
        path: url.pathname,
        status: response.status,
        ms: Date.now() - started,
        cache: response.headers.get("x-cache") ?? undefined,
        rateLimitRemaining: response.headers.get("x-ratelimit-remaining") ?? undefined,
      }),
    );
    return response;
  },
} satisfies ExportedHandler<AppEnv>;

export type { FeedSource };
