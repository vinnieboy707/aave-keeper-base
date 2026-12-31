// PURPOSE: Report-only agent webhook receiver.
/**
 * Report-only agent webhook receiver.
 *
 *   POST /agent
 *   Authorization: Bearer <RELAY_KEEPER_TOKEN>
 *
 * The route accepts a validated agent.message envelope, refuses action fields,
 * and returns the recipients. It logs nothing, sends nothing, signs nothing and
 * never moves money. A local host worker reads the accepted event into the
 * shared agent queue; this reference module is the route contract the relay
 * Worker imports.
 */
export const AGENT_WEBHOOK_PATH = "/agent";
export const AGENT_WEBHOOK_EVENTS = Object.freeze([
  "agent.message",
  "block.heartbeat",
  "arb.opportunity",
  "arb.failure",
  "queue.unread",
  "error.recorded",
]);
const ACTION_KEYS = [
  "action",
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
const AGENT_IDS = ["scout", "heartbeat", "solomon", "executor", "keeper", "relay", "accountant", "watchdog"];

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

function validBody(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "body must be a JSON object";
  const actions = actionFields(body);
  if (actions.length > 0) return `refused: report-only webhook cannot ${actions.join(", ")}`;
  if (!nonEmpty(body.event) || !AGENT_WEBHOOK_EVENTS.includes(body.event)) return "event is not a known agent webhook event";
  if (body.event === "agent.message") {
    for (const field of ["messageId", "queue", "from", "kind", "text", "at", "key"]) {
      if (!nonEmpty(body[field])) return `${field} is required`;
    }
    if (!AGENT_IDS.includes(body.from)) return "from is not a known agent";
    if (!Array.isArray(body.to) || body.to.length === 0 || !body.to.every((item) => AGENT_IDS.includes(item))) {
      return "to must name known agents";
    }
  }
  return null;
}

/** Handle POST /agent. Returns accepted recipients or a loud 400/401/405. */
export async function agentWebhookRoute(req, env) {
  if (req.method !== "POST") return json({ ok: false, error: "method must be POST" }, 405);
  if (!authorized(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
  let raw;
  try {
    raw = await req.text();
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return json({ ok: false, error: `body unreadable: ${why}` }, 400);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "body must be JSON" }, 400);
  }
  const problem = validBody(body);
  if (problem !== null) return json({ ok: false, error: problem }, 400);
  return json({
    ok: true,
    accepted: true,
    written: false,
    event: body.event,
    recipients: body.to || AGENT_IDS,
    messageId: body.messageId || null,
    note: "report-only receiver: the local queue writer logs the accepted event",
  });
}
