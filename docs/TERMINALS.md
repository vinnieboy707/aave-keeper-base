# Terminals: phone and laptop

This repository runs on two machines. Every command in the docs says which
machine it is for: `Machine: PHONE (Termux)`, `Machine: LAPTOP (Ubuntu Terminal)`
or `Machine: BOTH (same command on either)`.

| Machine | App | Shell | Install tool | Paste key | What only works there |
| --- | --- | --- | --- | --- | --- |
| LAPTOP (Ubuntu Terminal) | Ubuntu desktop Terminal: GNOME Terminal on 24.04, Ptyxis on 25.10 and later | bash | `apt`, or the repo's npm scripts | `Ctrl+Shift+V`, or right-click then Paste. `Ctrl+V` is not paste: it types the next key literally. | Read-only checks and npm scripts. It has no `pkg`, no `termux-api` and no `termux-wake-lock`. |
| PHONE (Termux) | Termux on Android | bash | `pkg` (`pkg install -y git nodejs-lts termux-api`) | Long-press, then Paste | `pkg`, `termux-api` and `termux-wake-lock` (keeps the screen and process alive), the boot script, PM2 and the live keeper. Home is `/data/data/com.termux/files/home`. |

Both shells understand `$HOME`, so `cd "$HOME/aave-keeper-base"` works on both
machines.

Tell which machine you are in with this one line:

```bash
[ -n "$TERMUX_VERSION" ] && echo phone-termux || echo linux-terminal
```

`npm run device:report` prints the same answer as `DEVICE: phone-termux` or
`DEVICE: linux-terminal`, plus the host, user, shell, terminal app, node
version, repo path, git branch and short commit, whether `PRIVATE_KEY`,
`KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` are present or missing in
`~/.config/aave-keeper/secrets.env` and the repo `.env`, and whether
`SUPABASE_URL` is present or missing. It prints no value.

A phone-only command refuses on the laptop and prints:
`This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md.`

The live keeper stays on the phone. The laptop only reads and checks.

Sources, read 2026-12-19 19:30 PST:
[GNOME Terminal copy and paste](https://help.gnome.org/gnome-terminal/txt-copy-paste.html)
and [Freebuff CLI documentation](https://docs.freebuff.page/cli/).
