# The dashboard server

`npm run serve` runs a read-only web page over the files the measurement already
writes. It is how you watch the 72-hour window from your own devices without
opening anything to the internet.

It has **no write route**: no file is written, nothing is signed, no chain is
called. Removing the process removes the dashboard and changes nothing about the
measurement.

The page is one self-contained document from `src/dashboard.ts`: no CDN, no
third-party script, no font fetch, no analytics, no camera or microphone API. It
shows the window countdown, verdicts (all versus small), counters, sweep timing
and block age as a chart, and a searchable, filterable journal. `r` refreshes and
`/` focuses the search. The CSP allows only inline styles and script from this
origin, and `Permissions-Policy` denies camera, microphone, geolocation, USB,
Bluetooth and payment outright — the browser never even asks.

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

## Running it always-on

Two units: the measurement and the dashboard. The measurement writes the
checkpoint; the dashboard only reads it, so either can restart alone.

```ini
# /etc/systemd/system/keeper-headstart.service
[Unit]
Description=Aave head-start measurement (read-only, DRY_RUN)
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/opt/aave-keeper-base
EnvironmentFile=/etc/keeper.env
ExecStart=/usr/bin/npm run headstart:go
Restart=always
RestartSec=30
User=keeper

[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/keeper-dashboard.service
[Unit]
Description=Keeper read-only dashboard
After=network-online.target

[Service]
WorkingDirectory=/opt/aave-keeper-base
EnvironmentFile=/etc/keeper-dashboard.env
ExecStart=/usr/bin/npm run serve
Restart=always
RestartSec=10
User=keeper

[Install]
WantedBy=multi-user.target
```

`/etc/keeper.env` holds `BASE_RPC_URL`, `DRY_RUN=true`; `/etc/keeper-dashboard.env`
holds `DASH_TOKEN`, `DASH_HOST` (the tailnet address) and `DASH_PORT`. Both files
`chmod 600` and owned by `keeper`. Enable with
`systemctl enable --now keeper-headstart keeper-dashboard`.

## Endpoints

| Route | Auth | Returns |
| --- | --- | --- |
| `GET /login`, `POST /login` | token | session cookie |
| `POST /logout` | session | clears the cookie |
| `GET /` | session | the dashboard page |
| `GET /api/status` | session | window, counters, verdicts, clock skew, endpoint host, chunk pid |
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
