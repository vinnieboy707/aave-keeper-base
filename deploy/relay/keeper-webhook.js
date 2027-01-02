// PURPOSE: The relay's inbound keeper webhook, as one Cloudflare Worker route, plus the.
/**
 * The relay's inbound keeper webhook, as one Cloudflare Worker route, plus the
 * reference route dispatcher for /keeper, /status and /errors. The handler is
 * plain JavaScript with no third-party import, so the relay worker can use it
 * with two lines:
 *
 *   import { keeperWebhook } from "./keeper-webhook.js";
 *   if (path === "/keeper" && req.method === "POST") return keeperWebhook(req, env);
 *
 * What it does: checks the relay token, reads one JSON event, applies a dedupe
 * key and a flood limit in KV, then pushes one short message to the phone topic.
 * What it must never do: sign, send, broadcast or build a transaction. The sender
 * is the keeper; this route only reports. An event that asks for an action is
 * refused with 400 and nothing is pushed.
 *
 * Failure is never silent: every refusal has a JSON body with a named error, and
 * a failed push answers 502 instead of pretending the phone was told.
 */

import { ERRORS_PATH, errorsRoute } from "./errors-route.js";
import { PRICE_PATH, priceWebhook } from "./price-webhook.js";
import { RATE_LIMIT_PATH, rateLimitWebhook } from "./rate-limit-webhook.js";

/** The route this handler answers. */
export const KEEPER_PATH = "/keeper";

/** A phone line is one glance. The keeper caps at 300; this is the hard ceiling. */
export const MAX_TEXT = 400;

/** One hour of dedupe per key, and one hour of counting for the flood limit. */
export const DEDUPE_MS = 3_600_000;
export const WINDOW_MS = 3_600_000;

/** The most messages this route pushes in one hour, however many callers ask. */
export const MAX_PER_HOUR = 60;

/** Event names the keeper sends. A name outside this set is refused. */
export const EVENT_KINDS = [
  "liquidation_found",
  "optimal_range",
  "health_warning",
  "liquidation_sent",
  "send_refused",
  "revert",
  "gas_problem",
  "balance_problem",
  "health_read_failed",
  "keeper_down",
  "keeper_restart",
];

/** Events loud enough to wake a phone. The rest are informational. */
export const LOUD_KINDS = [
  "optimal_range",
  "health_warning",
  "liquidation_sent",
  "send_refused",
  "revert",
  "gas_problem",
  "balance_problem",
  "health_read_failed",
  "keeper_down",
];

/**
 * Fields that ask the receiver to act. This route reports only, so their
 * presence is a refusal: a caller that meant "move money" must fail loudly here.
 */
const ACTION_FIELDS = [
  "action",
  "send",
  "sign",
  "signed",
  "signer",
  "calldata",
  "tx",
  "transaction",
  "privatekey",
  "mnemonic",
  "secret",
  "allowance",
  "approve",
];

const NTFY_URL = "https://ntfy.sh/";
const RATE_PREFIX = "keeper:rate:";
const DEDUPE_PREFIX = "keeper:dedupe:";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** Compares two strings without an early exit on the first different byte. */
export function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length || x.length === 0) return false;
  let d = 0;
  for (let i = 0; i < x.length; i = i + 1) d = d | (x[i] ^ y[i]);
  return d === 0;
}

/** True when the request carries the relay token as a bearer header. */
export function tokenOk(req, env) {
  const want = env && typeof env.RELAY_KEEPER_TOKEN === "string" ? env.RELAY_KEEPER_TOKEN : "";
  if (want.length === 0) return false;
  const head = req.headers.get("authorization") || "";
  const bearer = head.toLowerCase().startsWith("bearer ") ? head.slice(7).trim() : "";
  return bearer.length > 0 && same(bearer, want);
}

function actionFieldsOf(body) {
  const found = [];
  for (const name of Object.keys(body)) {
    const flat = name.toLowerCase().replace(/[_-]/g, "");
    if (ACTION_FIELDS.indexOf(flat) >= 0) found.push(name);
  }
  return found;
}

/**
 * Reads the body into the one message this route will send.
 * Returns `{ error, status }` for a refusal and `{ event, text, key }` for a
 * valid event.
 */
export function readKeeperBody(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { error: "body must be a JSON object", status: 400 };
  }
  const actions = actionFieldsOf(body);
  if (actions.length > 0) {
    return {
      error: "refused: this webhook reports only, it cannot " + actions.join(", "),
      status: 400,
    };
  }
  const event = typeof body.event === "string" ? body.event.trim().slice(0, 40) : "";
  if (EVENT_KINDS.indexOf(event) < 0) {
    return { error: "event must be one of " + EVENT_KINDS.join(", "), status: 400 };
  }
  const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
  if (text.length === 0) return { error: "text is empty", status: 400 };
  const key = typeof body.key === "string" ? body.key.trim().slice(0, 80) : "";
  return { event: event, text: text, key: key };
}

function topicOf(env) {
  const topic = env && typeof env.NTFY_TOPIC === "string" ? env.NTFY_TOPIC.trim() : "";
  return /^[A-Za-z0-9_-]{4,64}$/.test(topic) ? topic : "";
}

/**
 * Pushes one message to the phone. Returns `{ pushed: "sent" }`, or
 * `{ pushed: "off" }` when no topic is set, or `{ error }` when the topic
 * refused the message. A refusal is reported, never swallowed.
 */
export async function pushPhone(env, text, event, fetchImpl) {
  const topic = topicOf(env);
  if (topic.length === 0) {
    return { pushed: "off", detail: "NTFY_TOPIC is not set, so no phone was told" };
  }
  const loud = LOUD_KINDS.indexOf(event) >= 0;
  let res;
  try {
    res = await fetchImpl(NTFY_URL + encodeURIComponent(topic), {
      method: "POST",
      headers: {
        "content-type": "text/plain; charset=utf-8",
        title: "aave-keeper-base: " + event,
        priority: loud ? "high" : "default",
        tags: loud ? "rotating_light" : "information_source",
      },
      body: text,
    });
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return { error: "the phone topic could not be reached: " + why };
  }
  if (!res.ok) return { error: "the phone topic answered HTTP " + res.status };
  return { pushed: "sent", status: res.status };
}

/**
 * The route. `deps.fetch` and `deps.now` are injected so the test needs no
 * network and no clock.
 */
export async function keeperWebhook(req, env, deps) {
  const now = deps && typeof deps.now === "function" ? deps.now : function () { return Date.now(); };
  const fetchImpl = deps && typeof deps.fetch === "function" ? deps.fetch : fetch;

  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);

  const want = env && typeof env.RELAY_KEEPER_TOKEN === "string" ? env.RELAY_KEEPER_TOKEN : "";
  if (want.length === 0) return json({ ok: false, error: "RELAY_KEEPER_TOKEN is not set on the relay" }, 503);
  if (tokenOk(req, env) !== true) return json({ ok: false, error: "bad or missing token" }, 401);

  let raw;
  try {
    raw = await req.json();
  } catch (error) {
    return json({ ok: false, error: "body must be JSON" }, 400);
  }

  const parsed = readKeeperBody(raw);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status);

  const store = env && env.RELAY ? env.RELAY : null;
  if (!store || typeof store.get !== "function" || typeof store.put !== "function") {
    return json({ ok: false, error: "the RELAY KV binding is missing" }, 503);
  }

  const at = now();
  const hour = Math.floor(at / WINDOW_MS);
  const rateKey = RATE_PREFIX + String(hour);
  const counted = Number((await store.get(rateKey)) || 0);
  if (Number.isFinite(counted) && counted >= MAX_PER_HOUR) {
    return json(
      { ok: false, error: "rate limited: " + MAX_PER_HOUR + " message(s) this hour", pushed: "off" },
      429,
    );
  }

  if (parsed.key.length > 0) {
    const seenKey = DEDUPE_PREFIX + parsed.key;
    const seen = Number((await store.get(seenKey)) || 0);
    if (Number.isFinite(seen) && seen > 0 && at - seen < DEDUPE_MS) {
      return json({ ok: true, deduped: true, pushed: "off", event: parsed.event, ts: at });
    }
  }

  const push = await pushPhone(env, parsed.text, parsed.event, fetchImpl);
  if (push.error) {
    return json({ ok: false, error: push.error, event: parsed.event, ts: at }, 502);
  }

  // The counter and the dedupe mark are written only after the phone answered,
  // so a failed push is not remembered as a delivered event.
  const next = (Number.isFinite(counted) ? counted : 0) + 1;
  await store.put(rateKey, String(next), { expirationTtl: 7200 });
  if (parsed.key.length > 0) {
    await store.put(DEDUPE_PREFIX + parsed.key, String(at), { expirationTtl: 7200 });
  }

  return json({
    ok: true,
    deduped: false,
    pushed: push.pushed,
    event: parsed.event,
    text: parsed.text,
    ts: at,
    count: next,
    limit: MAX_PER_HOUR,
  });
}

/** Read-only health route for the keeper and executor. No token, no write. */
export const STATUS_PATH = "/status";

export function relayStatus(req) {
  if (req.method !== "GET") return json({ ok: false, error: "method not allowed" }, 405);
  return json({ ok: true, service: "keeper-relay", route: STATUS_PATH, readOnly: true, routes: [KEEPER_PATH, STATUS_PATH, ERRORS_PATH, PRICE_PATH, RATE_LIMIT_PATH] });
}

/**
 * Worker entry: routes GET /status to the health answer, POST /keeper to the
 * report handler and /errors to the sibling read-only errors handler. Any
 * other route is a named 404, never a silent empty answer.
 */
export async function relayFetch(req, env, deps) {
  const path = new URL(req.url).pathname;
  if (path === KEEPER_PATH) return keeperWebhook(req, env, deps);
  if (path === STATUS_PATH) return relayStatus(req);
  if (path === ERRORS_PATH) return errorsRoute(req, env ?? {}, deps ?? {});
  if (path === PRICE_PATH) return priceWebhook(req, env ?? {});
  if (path === RATE_LIMIT_PATH) return rateLimitWebhook(req, env ?? {}, deps ?? {});
  return json({ ok: false, error: "not found" }, 404);
}
