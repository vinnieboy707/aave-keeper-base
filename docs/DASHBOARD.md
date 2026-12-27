# Universal terminal dashboard

`scripts/dashboard.sh` gives the same screen and the same plain-word menu on
PHONE (Termux) and LAPTOP (Ubuntu bash, vdizzle). Type `dash` (or run
`npm run dash`) to open the screen and menu. The script is bash, needs no build,
never signs, never sends a transaction, and never prints a key or token.

## What the screen shows

- Title bar, current time in California (America/Los_Angeles), and the machine
  name detected from `TERMUX_VERSION` or the Termux `PREFIX`.
- Repository path, branch and last commit. A slow or offline git read has a
  2-second timeout; a failed read prints `FAILED` and exits 1, never a zero.
- Keeper state from `state/keeper.lock`, `state/keeper-mode` and, when
  installed, `pm2`. Missing pm2 is labelled `pm2 not installed (laptop ok)`.
- Cached wallet summary from `state/dashboard-wallet.txt`, filled by the
  **wallets** action. Startup never waits for a network balance read; when no
  cache exists the screen says so instead of showing zero.
- Clickable links: keeper site, read-only dashboard, Chronos, Tailscale admin,
  shared folder, this document, and the remote helper address. Termux uses
  `termux-open-url`; laptops use `xdg-open` or `open`.

Every failed read says `FAILED` with the reason. Missing tools are named, not
treated as zero.

## Menu actions

The menu accepts plain words or numbers:

| Word | Number | Action |
| --- | --- | --- |
| `status` | 1 | Keeper status (`npm run status`, secrets redacted) |
| `start` | 2 | Start the keeper with `keeper`, else pm2, else a clean refusal |
| `stop` | 3 | Stop with `keeper`, else pm2, else a clean refusal |
| `scan` | 4 | Scan now: read-only `npm run arb:scan -- --executable --chain all --size-usd 100` |
| `watchers` | 5 | List keeper watcher processes; a failed `pgrep` is `FAILED` |
| `logs` | 6 | Last 60 lines of `logs/keeper.log`, or a plain no-log message |
| `wallets` | 7 | Read-only balance check, redacted and cached; failure never becomes zero |
| `reports` | 8 | List `reports/*.md` with dates; a missing folder is handled plainly |
| `site` | 9 | Open the keeper site |
| `chronos` | 10 | Open Chronos (env, built file, or local URL) |
| `run-scan` | 11 | Submenu for the arbitrage scan, eyes scan and heartbeat |
| `files` | 12 | File browser over the workspace root |
| `shared` | 13 | Shared folder: send a file, list both machines |
| `remote` | 14 | Remote helper: state, open remote folders, open a shell |
| `refresh` | 15 | Redraw the screen |
| `help` | 16 | Menu help |
| `quit` | 17 | Leave the menu |

All actions are read-only except keeper start/stop and the guarded file writes.
Keeper start/stop only calls the existing keeper or pm2 command; it never signs
or sends by itself.

## File browser

The browser starts at `DASH_WORKSPACES_ROOT` (default `$HOME`) and lists every
folder and file. Choose a number to enter a folder or view a file in one key.
File views are read-only. Append, move and delete each ask `YES` first and
change nothing on any other answer. Refused and failed operations say `FAILED`
and leave the file alone.

## Shared files

The shared folder is `DASH_SHARED_DIR` (default `$HOME/.aave-keeper-shared`).
It is a private folder outside the repo; never put keys or secrets in it.

Send a file locally and to the other machine over SSH:

Machine: BOTH (same command on either)
```bash
bash scripts/dashboard.sh --send-file /path/to/file
```

List the shared folder here and on the other machine:

Machine: BOTH (same command on either)
```bash
bash scripts/dashboard.sh --shared-list
```

Before any copy, the name and content are checked. Names such as `.env`,
anything with `secret` or `key`, `*.pem`, `id_rsa` and credential files are
refused. Content with `PRIVATE_KEY=`, another key assignment, a private key
block, or a 64-hex key is refused. The refusal names the reason and copies
nothing. `scp` sends to the other machine's shared folder; a failed remote send
or list prints `FAILED` and exits 1.

## Remote access from anywhere

Both machines join one Tailscale tailnet. The laptop runs Ubuntu
`openssh-server` on port 22; the phone runs Termux `sshd` on port 8022. Tailscale
carries the connection, so no router port is opened. The official Tailscale
Android app provides the phone's tailnet node; Tailscale's own SSH server
feature does not run on Android, so the phone uses Termux `sshd` over Tailscale.
The dashboard defaults are phone -> `laptop:22` and laptop -> `phone:8022`
(account `$USER`). Override with `DASH_REMOTE_USER`, `DASH_REMOTE_HOST` and
`DASH_REMOTE_PORT` if the Tailscale MagicDNS name or account differs.

Facts read from the official pages on 2026-12-27 01:04 PM PST:
[Tailscale Linux install](https://tailscale.com/docs/install/linux) gives
`curl -fsSL https://tailscale.com/install.sh | sh` and `sudo tailscale up`;
[Tailscale Android download](https://tailscale.com/download/android) points to
the Google Play app and [setup](https://tailscale.com/docs/install/android)
signs in with Google or another SSO provider; the
[Tailscale SSH page](https://tailscale.com/docs/features/tailscale-ssh) lists
Linux and macOS as server platforms, not Android. The
[Tailscale admin](https://login.tailscale.com/admin/machines) page lists the
machines and their Tailscale IPs.

### PHONE (Termux)

Run this once in Termux. The Android Tailscale app must then be opened, signed
in with Chenzo's account, and connected (VPN prompt accepted).

Machine: PHONE (Termux)
```bash
pkg install -y openssh && sshd && termux-open-url https://tailscale.com/download/android && bash "$HOME/aave-keeper-base/scripts/dashboard.sh" --install-shell
```

If the repo is not at `$HOME/aave-keeper-base`, change the path in the last
part. `sshd` starts the Termux SSH server on port 8022; keep it running after a
phone restart, or run `sshd` again. Set a Termux password with `passwd` if SSH
asks for one.

### LAPTOP (vdizzle terminal, Ubuntu)

Run this once in the laptop terminal. `sudo` asks for the laptop password and
`sudo tailscale up` prints a login link to approve.

Machine: LAPTOP (Ubuntu Terminal)
```bash
curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up && sudo apt-get update && sudo apt-get install -y openssh-server && sudo systemctl enable --now ssh && bash "$HOME/aave-keeper-base/scripts/dashboard.sh" --install-shell
```

If the repo is not at `$HOME/aave-keeper-base`, change the path in the last
part. Already have Tailscale and SSH? Run only
`bash "$HOME/aave-keeper-base/scripts/dashboard.sh" --install-shell`.

### Use it

Open the menu and choose `remote` to see Tailscale and SSH state, open the other
machine's folders with `sftp`, or open a shell with `ssh` in one key. From a
plain shell the helper is `ssh -p 8022 phone` from the laptop and `ssh laptop`
from the phone (use the Tailscale names or addresses shown in the dashboard).

## Shell startup and offline safety

`--install-shell` adds one marked block to `~/.bashrc` (or `DASH_BASHRC`). The
block defines `dash` and `dashboard`, prints the screen at interactive shell
start when `DASH_STARTUP_SCREEN` is not `0`, and is idempotent: running it again
keeps one block. Startup reads git with a 2-second timeout and never calls the
network wallet check, so an offline shell does not hang. Set
`DASH_STARTUP_SCREEN=0` to skip the screen while keeping the `dash` command.

## Settings

Every name is optional. Values are never printed.

| Name | Default | Use |
| --- | --- | --- |
| `DASH_REPO_ROOT` | script parent | Repository root |
| `DASH_HOME` | `$HOME` | Home used for the shared folder default |
| `DASH_SHARED_DIR` | `$HOME/.aave-keeper-shared` | Shared folder |
| `DASH_WORKSPACES_ROOT` | `$HOME` | File browser start folder |
| `DASH_HOST`, `DASH_PORT` | `127.0.0.1`, `8787` | Read-only dashboard link |
| `DASH_KEEPER_SITE_URL` | `http://127.0.0.1:3002` | Keeper site link |
| `DASH_CHRONOS_URL` | built file else `http://127.0.0.1:3002/chronos/` | Chronos link |
| `DASH_PM2_NAME` | `aave-keeper-supervisor` | pm2 process name |
| `DASH_REMOTE_USER` | `$USER` | SSH account on the other machine |
| `DASH_REMOTE_HOST` | `laptop` on phone, `phone` on laptop | Tailscale host name |
| `DASH_REMOTE_PORT` | `22` on phone, `8022` on laptop | SSH port on the other machine |
| `DASH_REMOTE_SHARED_DIR` | remote `~/.aave-keeper-shared` | Remote shared folder |
| `DASH_BASHRC` | `$HOME/.bashrc` | File changed by `--install-shell` |
| `DASH_STARTUP_SCREEN` | `1` | `0` skips the screen at shell start |

## Tests and evidence

`tests/terminal-dashboard.test.ts` has 26 tests covering the screen, phone detection,
failed and slow git reads, keeper state/status/start/stop, scan now, watchers,
logs, wallets and redaction, reports, links, the scan submenu, every file-browser
action and confirmation, shared secret refusal, local/remote send and list,
install-shell idempotency, menu dispatch, and remote state, sftp/ssh and ls.
Each of the 26 has a red-then-green proof in
[TEST-RED-PROOFS.md](TEST-RED-PROOFS.md) and a ledger row in
[KNOWN-ERRORS.md](KNOWN-ERRORS.md): break one guard, exit 1; restore
byte-identical, exit 0.

## What still needs Chenzo

- Run the two one-line installers on the real phone and laptop; the cloud VM
  here cannot install the Android app, sign in to Tailscale or open ports.
- Sign in to Tailscale on both machines with Chenzo's account and approve the
  login link on the laptop.
- Set a Termux SSH password (or add an SSH key) and keep `sshd` running on port
  8022; accept the Android VPN prompt.
- Set `DASH_REMOTE_HOST`, `DASH_REMOTE_USER` or `DASH_REMOTE_PORT` if the
  Tailscale names or account differ from the defaults.
- Confirm the repo path on each machine if it is not `$HOME/aave-keeper-base`.
