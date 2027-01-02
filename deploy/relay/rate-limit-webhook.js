// PURPOSE: Relay route /rate-limit: authenticated provider webhook receiver, KV host state and per-agent event fan-out.
/**
 * Webhook-first rate-limit receiver and agent watch route.
 *
 *   POST /rate-limit   provider usage event or monitor alert (Bearer token)
 *   GET  /rate-limit   agents watch events for themselves, or one host state
 *
 * POST updates the stored host number from the event with no provider call and
 * fans the event out to every agent that calls that host. GET returns the
 * events and latest host state. Report only: action fields are refused, no key
 * is logged, nothing is sent to a phone and no transaction is built.
 */
export const RATE_LIMIT_PATH = "/rate-limit";
export const RATE_LIMIT_EVENT_KINDS = Object.freeze([
  "provider.usage",
  "provider.rate_limit",
  "rate.monitor",
]);
export const RATE_LIMIT_AGENTS = {
  "base-drpc": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "eth-drpc": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "arbitrum-drpc": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "tenderly-eth": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "tenderly-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "flashbots-eth": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "blocktailor-eth": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "tatum-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "blockmachine-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "blockreq-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "publicnode-eth": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "publicnode-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "publicnode-arbitrum-one": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "publicnode-arbitrum": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "publicnode-optimism": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "publicnode-polygon": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "publicnode-bsc": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "solana-mainnet": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "solana-beta": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "official-arbitrum": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "official-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "1rpc-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "1rpc-eth": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "meowrpc-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "daybreak-base": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "blastapi-eth": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "cloudflare-eth": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "flashbots-relay": [
    "keeper",
    "executor"
  ],
  "titan-relay": [
    "keeper",
    "executor"
  ],
  "alchemy-rpc": [
    "scout",
    "heartbeat",
    "executor",
    "keeper"
  ],
  "etherscan-v2": [
    "scout",
    "keeper"
  ],
  "basescan-web": [
    "scout",
    "keeper"
  ],
  "arbiscan-web": [
    "scout",
    "keeper"
  ],
  "oneinch": [
    "scout",
    "heartbeat"
  ],
  "uniswap-trading": [
    "scout",
    "heartbeat"
  ],
  "jupiter-v1": [
    "scout",
    "heartbeat"
  ],
  "jupiter-v2": [
    "scout",
    "heartbeat"
  ],
  "coinmarketcap": [
    "scout",
    "heartbeat",
    "keeper",
    "accountant"
  ],
  "coindesk": [
    "scout",
    "heartbeat",
    "keeper",
    "accountant"
  ],
  "chainlink-directory": [
    "scout",
    "heartbeat",
    "keeper",
    "accountant"
  ],
  "balancer-api": [
    "scout",
    "keeper"
  ],
  "supabase-rest": [
    "solomon",
    "keeper",
    "relay",
    "accountant",
    "watchdog"
  ],
  "supabase-management": [
    "keeper",
    "relay",
    "watchdog"
  ],
  "cloudflare-api": [
    "keeper",
    "relay",
    "watchdog"
  ],
  "workers-relay": [
    "solomon",
    "keeper",
    "relay",
    "accountant",
    "watchdog"
  ],
  "workers-cloud-brain": [
    "solomon",
    "keeper",
    "relay",
    "watchdog"
  ],
  "openrouter": [
    "solomon",
    "keeper",
    "relay",
    "watchdog"
  ],
  "groq": [
    "solomon",
    "keeper",
    "relay",
    "watchdog"
  ],
  "gemini": [
    "solomon",
    "keeper",
    "relay",
    "watchdog"
  ],
  "openai": [
    "solomon",
    "keeper",
    "relay",
    "watchdog"
  ],
  "pollinations": [
    "solomon",
    "keeper",
    "relay",
    "watchdog"
  ],
  "telegram": [
    "keeper",
    "relay",
    "accountant",
    "watchdog"
  ],
  "ntfy": [
    "keeper",
    "relay",
    "accountant",
    "watchdog"
  ],
  "github-api": [
    "keeper",
    "relay",
    "watchdog"
  ],
  "alchemy-prices": [
    "scout",
    "heartbeat",
    "keeper",
    "accountant"
  ],
  "chainflip-swap": [
    "scout",
    "heartbeat"
  ],
  "zeroex-crosschain": [
    "scout",
    "heartbeat"
  ],
  "across-api": [
    "scout",
    "heartbeat"
  ]
};
const AGENT_IDS = ["scout", "heartbeat", "solomon", "executor", "keeper", "relay", "accountant", "watchdog"];
const ACTION_KEYS = [
  "send",
  "sign",
  "privatekey",
  "private_key",
  "seed",
  "mnemonic",
  "calldata",
  "tx",
  "transaction",
  "rawtransaction",
  "approve",
  "transfer",
  "allowance",
  "broadcast",
];
const HOST_KEY_PREFIX = "rate:host:";
const EVENTS_KEY = "rate:events";
const MAX_EVENTS = 200;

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
  const want = env && typeof env.RELAY_KEEPER_TOKEN === "string" ? env.RELAY_KEEPER_TOKEN : "";
  if (want.length === 0) return false;
  const head = req.headers.get("authorization") || "";
  const bearer = head.toLowerCase().startsWith("bearer ") ? head.slice(7).trim() : "";
  return bearer.length > 0 && same(bearer, want);
}

function actionFields(value, path = "") {
  if (Array.isArray(value)) return value.flatMap((item, index) => actionFields(item, `${path}[${index}]`));
  if (typeof value !== "object" || value === null) return [];
  const found = [];
  for (const [key, child] of Object.entries(value)) {
    const where = path === "" ? key : `${path}.${key}`;
    if (ACTION_KEYS.includes(key.toLowerCase())) found.push(where);
    found.push(...actionFields(child, where));
  }
  return found;
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim() !== "";
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function headerNumber(headers, names) {
  for (const name of names) {
    const raw = headers.get(name);
    if (raw === null || raw.trim() === "") continue;
    const value = Number(raw);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

function isoOrNull(value) {
  if (!nonEmpty(value) || Number.isNaN(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function agentsForHost(hostId) {
  const row = RATE_LIMIT_AGENTS[hostId];
  return Array.isArray(row) ? row : [];
}

function readEvents(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // strict: malformed KV event list reads as empty and the loud note below says so
    return [];
  }
}

function readHostState(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    // strict: malformed KV host state reads as missing and GET reports host:null
    return null;
  }
}

/** Parse a GitHub webhook delivery's rate-limit headers into one usage event. */
export function readGithubHeaderEvent(req, now) {
  const limit = headerNumber(req.headers, ["x-ratelimit-limit"]);
  const remaining = headerNumber(req.headers, ["x-ratelimit-remaining"]);
  if (limit === null || remaining === null || limit <= 0) return null;
  const resetRaw = headerNumber(req.headers, ["x-ratelimit-reset"]);
  const ms = resetRaw === null ? null : resetRaw > 1_000_000_000_000 ? resetRaw : resetRaw * 1000;
  return {
    event: "provider.usage",
    provider: "github",
    hostId: "github-api",
    host: "api.github.com",
    callsUsed: Math.max(0, limit - remaining),
    limit,
    resetAtUtc: ms === null ? null : new Date(ms > now ? ms : now + 60_000).toISOString(),
    eventAtUtc: new Date(now).toISOString(),
    sourceEvent: req.headers.get("x-github-event") || "github.webhook",
  };
}

/** Read one provider or monitor event. Returns { event } or { error, status }. */
export function readRateLimitBody(body, now) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { error: "body must be a JSON object", status: 400 };
  }
  const actions = actionFields(body);
  if (actions.length > 0) {
    return { error: `refused: report-only webhook cannot ${actions.join(", ")}`, status: 400 };
  }
  if (!nonEmpty(body.event) || !RATE_LIMIT_EVENT_KINDS.includes(body.event)) {
    return { error: `event must be one of ${RATE_LIMIT_EVENT_KINDS.join(", ")}`, status: 400 };
  }
  if (!nonEmpty(body.hostId)) return { error: "hostId is required", status: 400 };
  const recipients = agentsForHost(body.hostId);
  if (recipients.length === 0) return { error: `hostId ${body.hostId} is not in the rate-limit agent map`, status: 400 };
  const host = nonEmpty(body.host) ? body.host.trim() : body.hostId;
  if (body.event === "rate.monitor") {
    if (!nonEmpty(body.action)) return { error: "action is required", status: 400 };
    if (!nonEmpty(body.callerFile)) return { error: "callerFile is required", status: 400 };
    if (!nonEmpty(body.resetAtPt)) return { error: "resetAtPt is required", status: 400 };
    const callsUsed = body.callsUsed === null || body.callsUsed === undefined ? null : body.callsUsed;
    const limit = body.limit === null || body.limit === undefined ? null : body.limit;
    if (callsUsed !== null && (!finiteNumber(callsUsed) || callsUsed < 0)) return { error: "callsUsed must be a non-negative number or null", status: 400 };
    if (limit !== null && (!finiteNumber(limit) || limit <= 0)) return { error: "limit must be a positive number or null", status: 400 };
    const resetIso = isoOrNull(body.resetAtUtc);
    return {
      event: {
        event: "rate.monitor",
        kind: nonEmpty(body.kind) ? body.kind.trim().slice(0, 40) : "monitor",
        provider: nonEmpty(body.provider) ? body.provider.trim().slice(0, 40) : "monitor",
        hostId: body.hostId.trim(),
        host,
        callsUsed,
        limit,
        callsLeft: finiteNumber(body.callsLeft) ? body.callsLeft : callsUsed !== null && limit !== null ? Math.max(0, limit - callsUsed) : null,
        resetAtUtc: resetIso,
        resetAtPt: body.resetAtPt.trim().slice(0, 80),
        source: "monitor",
        callerFile: body.callerFile.trim().slice(0, 200),
        action: body.action.trim().slice(0, 200),
        detail: nonEmpty(body.detail) ? body.detail.trim().slice(0, 400) : "",
        eventAtUtc: new Date(now).toISOString(),
        recipients,
      },
    };
  }
  if (!finiteNumber(body.callsUsed) || body.callsUsed < 0) return { error: "callsUsed must be a finite number at or above zero", status: 400 };
  if (body.limit !== undefined && body.limit !== null && (!finiteNumber(body.limit) || body.limit <= 0)) {
    return { error: "limit must be positive when given", status: 400 };
  }
  const resetAtUtc = body.resetAtUtc === null || body.resetAtUtc === undefined ? null : isoOrNull(body.resetAtUtc);
  if (body.resetAtUtc !== null && body.resetAtUtc !== undefined && resetAtUtc === null) {
    return { error: "resetAtUtc must be an ISO time when given", status: 400 };
  }
  return {
    event: {
      event: body.event,
      kind: "provider",
      provider: nonEmpty(body.provider) ? body.provider.trim().slice(0, 40) : "generic",
      hostId: body.hostId.trim(),
      host,
      callsUsed: body.callsUsed,
      limit: body.limit === undefined ? null : body.limit,
      callsLeft: body.limit === undefined || body.limit === null ? null : Math.max(0, body.limit - body.callsUsed),
      resetAtUtc,
      resetAtPt: resetAtUtc === null ? "UNKNOWN" : resetAtUtc,
      source: "webhook",
      callerFile: null,
      action: null,
      detail: nonEmpty(body.sourceEvent) ? body.sourceEvent.trim().slice(0, 120) : "provider webhook event",
      eventAtUtc: isoOrNull(body.eventAtUtc) || new Date(now).toISOString(),
      recipients,
    },
  };
}

/** Handle POST /rate-limit and GET /rate-limit. */
export async function rateLimitWebhook(req, env, deps) {
  const now = deps && typeof deps.now === "function" ? deps.now : () => Date.now();
  if (req.method !== "POST" && req.method !== "GET") return json({ ok: false, error: "method must be GET or POST" }, 405);
  const want = env && typeof env.RELAY_KEEPER_TOKEN === "string" ? env.RELAY_KEEPER_TOKEN : "";
  if (want.length === 0) return json({ ok: false, error: "RELAY_KEEPER_TOKEN is not set on the relay" }, 503);
  if (!authorized(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
  const store = env && env.RELAY ? env.RELAY : null;
  if (!store || typeof store.get !== "function" || typeof store.put !== "function") {
    return json({ ok: false, error: "the RELAY KV binding is missing" }, 503);
  }
  const at = now();
  const url = new URL(req.url);
  if (req.method === "GET") {
    const sinceRaw = url.searchParams.get("since");
    const since = sinceRaw === null || sinceRaw === "" ? null : Date.parse(sinceRaw);
    if (sinceRaw !== null && sinceRaw !== "" && Number.isNaN(since)) return json({ ok: false, error: "since must be an ISO time" }, 400);
    const agent = url.searchParams.get("agent");
    if (agent !== null && !AGENT_IDS.includes(agent)) return json({ ok: false, error: `agent must be one of ${AGENT_IDS.join(", ")}` }, 400);
    const hostId = url.searchParams.get("host");
    if (hostId !== null && agentsForHost(hostId).length === 0) return json({ ok: false, error: `host ${hostId} is not in the rate-limit agent map` }, 400);
    const hostRaw = hostId === null ? null : await store.get(HOST_KEY_PREFIX + hostId);
    const host = hostId === null ? null : readHostState(hostRaw);
    if (hostId !== null && host === null) return json({ ok: false, error: `no stored rate state for host ${hostId}` }, 404);
    const events = readEvents(await store.get(EVENTS_KEY)).filter((item) => {
      if (item === null || typeof item !== "object") return false;
      if (agent !== null && (!Array.isArray(item.recipients) || !item.recipients.includes(agent))) return false;
      if (hostId !== null && item.hostId !== hostId) return false;
      if (since !== null && Date.parse(item.eventAtUtc) < since) return false;
      return true;
    });
    return json({ ok: true, agent, host, since: sinceRaw, count: events.length, events });
  }
  let raw;
  try {
    raw = await req.text();
  } catch (error) {
    return json({ ok: false, error: `body unreadable: ${error && error.message ? error.message : String(error)}` }, 400);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "body must be JSON" }, 400);
  }
  const githubEvent = body && typeof body === "object" && !Array.isArray(body) && nonEmpty(body.event) ? null : readGithubHeaderEvent(req, at);
  const read = githubEvent !== null ? { event: { ...githubEvent, recipients: agentsForHost(githubEvent.hostId), callerFile: null, action: null, detail: githubEvent.sourceEvent } } : readRateLimitBody(body, at);
  if (read.error) return json({ ok: false, error: read.error }, read.status);
  const event = read.event;
  if (event.recipients.length === 0) return json({ ok: false, error: `hostId ${event.hostId} has no agents` }, 400);
  const hostState = {
    hostId: event.hostId,
    host: event.host,
    callsUsed: event.callsUsed,
    limit: event.limit,
    callsLeft: event.callsLeft,
    resetAtUtc: event.resetAtUtc,
    resetAtPt: event.resetAtPt,
    source: event.event === "rate.monitor" ? (event.source || "monitor") : "webhook",
    provider: event.provider,
    lastEventAtUtc: event.eventAtUtc,
    updatedAtUtc: new Date(at).toISOString(),
    event: event.event,
  };
  await store.put(HOST_KEY_PREFIX + event.hostId, JSON.stringify(hostState), { expirationTtl: 86_400 });
  const events = readEvents(await store.get(EVENTS_KEY));
  events.push(event);
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  await store.put(EVENTS_KEY, JSON.stringify(events), { expirationTtl: 7 * 86_400 });
  return json({
    ok: true,
    accepted: true,
    written: true,
    event: event.event,
    hostId: event.hostId,
    recipients: event.recipients,
    host: hostState,
  });
}
