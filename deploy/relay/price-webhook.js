// PURPOSE: Report-only inbound price webhook route.
/**
 * Report-only inbound price webhook route.
 *
 *   POST /price
 *   Authorization: Bearer <RELAY_KEEPER_TOKEN>
 *
 * Accepts a validated price event (source, chain, block, UTC read time, a
 * non-empty price list with positive integer raw prices) and returns the
 * accepted event. It refuses action fields and zero prices, never signs,
 * never sends, never writes to KV or Supabase and never moves money. The
 * validator mirrors src/system-one.ts readPriceWebhook so the relay and the
 * scanner agree on one contract.
 *
 * Registered as PRICE_PATH in keeper-webhook.js relayStatus routes and
 * relayFetch. A missing token answers 503, a bad token 401, a bad body 400.
 */
export const PRICE_PATH = "/price";

const SOURCES = ["aave-oracle", "chainlink", "venue-pool", "price-api", "supabase-relay"];
const ACTION_FIELDS = [
  "action",
  "send",
  "sign",
  "signed",
  "signer",
  "calldata",
  "tx",
  "transaction",
  "rawtransaction",
  "privatekey",
  "mnemonic",
  "secret",
  "approve",
  "allowance",
  "broadcast",
];
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;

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

function actionFieldsOf(value, path = "") {
  if (Array.isArray(value)) return value.flatMap((item, index) => actionFieldsOf(item, `${path}[${index}]`));
  if (value === null || typeof value !== "object") return [];
  const found = [];
  for (const [key, child] of Object.entries(value)) {
    const where = path === "" ? key : `${path}.${key}`;
    const flat = key.toLowerCase().replace(/[_-]/g, "");
    if (ACTION_FIELDS.includes(flat) || ACTION_FIELDS.includes(key.toLowerCase())) found.push(where);
    found.push(...actionFieldsOf(child, where));
  }
  return found;
}

/** Validates one price event. Returns `{ event }` or `{ code, error }`. */
export function readPriceBody(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { code: "not_object", error: "the price webhook body is not an object" };
  }
  const actions = actionFieldsOf(raw);
  if (actions.length > 0) {
    return {
      code: "action_refused",
      error: "refused: the price webhook reports prices only and cannot " + actions.join(", "),
    };
  }
  if (typeof raw.source !== "string" || !SOURCES.includes(raw.source)) {
    return { code: "bad_source", error: "source is not one of " + SOURCES.join(", ") };
  }
  if (typeof raw.chain !== "string" || !/^[a-z0-9-]+$/i.test(raw.chain)) {
    return { code: "bad_chain", error: "the price webhook event has no valid chain name" };
  }
  const blockText = typeof raw.block === "number" && Number.isInteger(raw.block) && raw.block >= 0 ? String(raw.block) : raw.block;
  if (typeof blockText !== "string" || !/^\d+$/.test(blockText)) {
    return { code: "bad_block", error: "the price webhook event has no valid block number" };
  }
  if (typeof raw.readAtUtc !== "string" || !UTC_ISO.test(raw.readAtUtc) || !Number.isFinite(Date.parse(raw.readAtUtc))) {
    return { code: "bad_time", error: "the price webhook event has no UTC ISO read time" };
  }
  if (!Array.isArray(raw.prices) || raw.prices.length === 0) {
    return { code: "bad_prices", error: "the price webhook event carries no prices; an empty list is FAILED, not zero" };
  }
  const prices = [];
  for (const entry of raw.prices) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      return { code: "bad_prices", error: "a price row is not an object" };
    }
    const asset = entry.asset;
    if (typeof asset !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(asset)) {
      return { code: "bad_prices", error: "price row asset is not an address" };
    }
    const priceRaw = entry.priceRaw;
    if (typeof priceRaw !== "string" || !/^\d+$/.test(priceRaw)) {
      return { code: "bad_prices", error: "price for " + asset + " is not an integer raw amount" };
    }
    if (BigInt(priceRaw) <= 0n) {
      return { code: "zero_price", error: "price for " + asset + " is zero or below; a failed price is never zero" };
    }
    const decimals = entry.decimals;
    if (decimals !== undefined && (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 36)) {
      return { code: "bad_prices", error: "decimals for " + asset + " must be an integer from 0 to 36" };
    }
    prices.push({
      asset: asset.toLowerCase(),
      priceRaw: BigInt(priceRaw).toString(),
      ...(decimals === undefined ? {} : { decimals }),
    });
  }
  return {
    event: { source: raw.source, chain: raw.chain, block: blockText, readAtUtc: raw.readAtUtc, prices },
  };
}

/** Handle POST /price. Report-only; returns the accepted event or a loud refusal. */
export async function priceWebhook(req, env) {
  if (req.method !== "POST") return json({ ok: false, error: "method must be POST" }, 405);
  const want = env && typeof env.RELAY_KEEPER_TOKEN === "string" ? env.RELAY_KEEPER_TOKEN : "";
  if (want.length === 0) return json({ ok: false, error: "RELAY_KEEPER_TOKEN is not set on the relay" }, 503);
  if (!authorized(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, code: "not_json", error: "body must be JSON" }, 400);
  }
  const parsed = readPriceBody(body);
  if (parsed.error) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  return json({
    ok: true,
    accepted: true,
    written: false,
    route: PRICE_PATH,
    event: parsed.event,
    note: "report-only price receiver: no send, no write, no money",
  });
}
