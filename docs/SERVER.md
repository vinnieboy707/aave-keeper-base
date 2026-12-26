# The dashboard server

`npm run serve` runs a read-only web page over the files the measurement already
writes. It is how you watch the 72-hour window from your own devices without
opening anything to the internet.

It has **no write route**: no file is written, nothing is signed, no chain is
called. Removing the process removes the dashboard and changes nothing about the
measurement.

The page is one self-contained document from `src/dashboard.ts`: no CDN, no
third-party script, no font fetch, no analytics, no camera or microphone API. It
uses a dark-by-default terminal console layout with our own Keeper mark, a
desktop sidebar, a command bar and a mobile bottom bar: **Home** (profit since consolidation, daily spend room, vault account,
market watch, head-start measurement and recent activity), **Activity** (merged
journal and profit trades with kind chips, search and a detail sheet), **Vault**
(public roles, swap routes and profit ledger) and **Limits** (policy limits read
from `policy.json`). Light and dark themes, a refresh banner when a read fails,
auto-refresh every five seconds and an account sheet with sign-out round it out.
All values come from `/api/overview`, `/api/status` and `/api/journal`; missing
records show an honest empty state, never a guessed number. `r` refreshes, `/`
focuses the search and `Esc` closes a sheet. Activity filters, log rows, account and detail sheets and the light theme are still
included. Trading screens are not part of this read-only page: they touch signing
and money rules and need a separate design.

The CSP allows only inline styles
and script from this origin, and `Permissions-Policy` denies camera,
microphone, geolocation, USB, Bluetooth and payment outright — the browser
never even asks.

## Quick start

```bash
# one token per device, 32+ characters each
openssl rand -hex 32            # run once per device; keep the output private

# bind to this machine only
DASH_TOKEN=<token> npm run serve
# → http://127.0.0.1:8787
```

Open the URL on that machine, paste the token once, and the page keeps a session
for 12 hours. For a phone or laptop on the same tailnet:

```bash
DASH_HOST=$(tailscale ip -4) DASH_TOKEN=<token> npm run serve
# → http://<tailscale-ip>:8787 from any signed-in device
```

## Device-only, by construction

| Rule | Where it is enforced | What it stops |
| --- | --- | --- |
| A token is mandatory, ≥ 32 chars, no placeholder | `parseDeviceTokens()`; the process exits otherwise | an accidentally open dashboard |
| One token per device, comma-separated | `DASH_TOKEN`; up to 8 entries | sharing one token forever; revocation without re-enrolling every device |
| Compare as SHA-256 digests with `timingSafeEqual` | `tokenMatches()` | timing leaks and token comparison bugs |
| Only loopback / RFC 1918 / Tailscale / ULA binds | `isPrivateBindHost()`; `0.0.0.0` and public IPs are refused unless `DASH_ALLOW_PUBLIC=true` | a listener on the wrong interface |
| Session cookie is `HttpOnly`, `SameSite=Strict`, `Secure` when behind TLS | `sessionCookie()` | script access to the session; cross-site form posts |
| Five failed logins per address per minute | `AttemptLimiter` | token guessing |
| Cross-origin form posts refused | `sameOrigin()` in the POST handler | CSRF against the login form |
| No token or address is logged | login log lines carry the address only | secrets in logs |

The server does not terminate TLS. Behind Tailscale the transport is already
encrypted end to end; if you put a reverse proxy in front, set
`DASH_ALLOW_PUBLIC=true` only on the private interface and let the proxy add TLS.
The form-post Origin check compares against `Host` and `X-Forwarded-Host`. If the
proxy rewrites `Host` and sends no forwarded host, list the public origin in
`DASH_PUBLIC_ORIGIN` (comma-separated, `http(s)://host[:port]` with no path).

## Running it always-on

The units ship in `deploy/systemd/` and are the only copy of this configuration:
`keeper-headstart.service` runs the measurement through the chunking wrapper, and
`keeper-dashboard.service` runs this server. Install and verification are in
[RUNBOOK.md](RUNBOOK.md); `tests/deploy-units.test.ts` fails if a unit loses its
restart policy, its `EnvironmentFile` or its read-only sandbox.

Both read `/etc/keeper/keeper.env` (mode 600, root-owned): `BASE_RPC_URL`,
`DRY_RUN=true`, the keeper key, and for this server `DASH_TOKEN`, `DASH_HOST` (a
private or tailnet address) and `DASH_PORT`. No token means exit 1, which is the
intended failure: a dashboard that will not start is a missing secret, not a bug.

## Endpoints

| Route | Auth | Returns |
| --- | --- | --- |
| `GET /login`, `POST /login` | token | session cookie |
| `POST /logout` | session | clears the cookie |
| `GET /` | session | the dashboard page |
| `GET /api/status` | session | window, counters, verdicts, clock skew, endpoint host, chunk pid |
| `GET /api/overview` | session | read-only banking snapshot: policy limits, accounts, deployment record, profit summary, policy state, market watch and swap-route allowlist |
| `GET /api/journal?limit=N&kind=liq` | session | tail of the append-only journal (≤ 500 lines) |
| `GET /healthz` | session | `{ ok: true }` for a monitor that already holds a token |

## Rotating a device

1. Remove its token from `DASH_TOKEN` (leave the others), or replace the whole
   list with fresh tokens.
2. Restart the dashboard service. Every session ends, because sessions live in
   memory only.

A lost device therefore costs one restart, not a redeploy.

## What it does not do

- It cannot start, pause or change the measurement; those are `npm run
  headstart:go`, `Ctrl-C` and `--resume`.
- It cannot send or sign anything, and runs with whatever `DRY_RUN` the
  environment says.
- It is not a public status page. Binding a public interface requires the
  explicit override, and the token is then the only protection.
