# Freebuff CLI in this repository

This page says how the Freebuff command-line client loads this repository, the
one-line commands to run it, and which integrations are live or still need a URL
or a secret from Chenzo.

## Sources and read times

| Source | Read at |
| --- | --- |
| [Freebuff CLI documentation](https://docs.freebuff.page/cli/) | 2026-12-19 17:20 PST |
| [Freebuff MCP servers documentation](https://docs.freebuff.page/mcp-servers/) | 2026-12-19 17:24 PST |
| [Freebuff project instructions and rules](https://docs.freebuff.page/project-rules/) | 2026-12-19 17:24 PST |
| Repository files named below | 2026-12-19 17:20 to 17:28 PST |
| Read-only HTTP checks in this page | 2026-12-19 17:28:07 PST |

All times are America/Los_Angeles (PST, UTC-8). A failed read is named as failed,
never as zero.

## What the CLI is

The Freebuff CLI is the same agent in a terminal. It is the client to use over
SSH, in a tmux session, or on a machine without the desktop app. The published
package is `freebuff`, installed globally and started from inside the project
you want to work on. The docs list Node 16 or newer, macOS, Linux and Windows,
x64 or arm64. The agent works on the folder where you start it. The client is
interactive: it does not take an initial prompt as an argument and has no
scriptable JSON mode. Source:
[Freebuff CLI documentation](https://docs.freebuff.page/cli/), read
2026-12-19 17:20 PST.

The docs give these flags:

| Flag | What it does |
| --- | --- |
| `freebuff login` | Signs in and stores the session for later runs. |
| `--continue [conversation-id]` | Resumes the previous conversation, or the one you name. |
| `--cwd <directory>` | Sets the working directory instead of using the current one. |
| `--trust-agents` | Loads the repository `.agents` config and `mcp.json` without asking whether to trust them. |
| `-v`, `--version` | Prints the version. |
| `-h`, `--help` | Prints usage. |

The docs do not document a `freebuff doctor` command. For a health check, run
`freebuff --version` to prove which version is installed, `freebuff --help` for
the flags, and the `/diagnostics` slash command inside the client for local
resource use and the processes started by terminal tools. Source: the same page,
read 2026-12-19 17:20 PST.

## How the CLI loads project config

The pages read say this:

- **Instruction file.** The root `AGENTS.md` is the instruction file. `CLAUDE.md`
  is used only if `AGENTS.md` is empty. Content past 64,000 characters is cut
  without a warning. Source:
  [Freebuff project instructions and rules](https://docs.freebuff.page/project-rules/),
  read 2026-12-19 17:24 PST.
- **MCP servers.** The CLI reads `.agents/mcp.json` in the current directory,
  then its parent, then `~/.agents/mcp.json`. Later files win when two define a
  server with the same name, so a home entry overrides the repository entry. A
  file that does not parse, or that names an environment variable which is not
  set, is skipped as a whole; verbose output names the reason. Source:
  [Freebuff CLI documentation](https://docs.freebuff.page/cli/) (read
  2026-12-19 17:20 PST) and
  [Freebuff MCP servers documentation](https://docs.freebuff.page/mcp-servers/)
  (read 2026-12-19 17:24 PST).
- **Trust.** MCP servers and agent config from a project `.agents` directory or a
  parent directory need trust. The CLI asks before it loads one; declining skips
  both directories for the run. A non-interactive run skips an untrusted
  directory. `--trust-agents` loads it for that invocation without asking. Trust
  is remembered per absolute path in `<configDir>/trusted-agent-dirs.json`. Home
  `~/.agents` is trusted and never prompts. Source: the two Freebuff pages
  above, read 2026-12-19 17:20 and 17:24 PST.
- **Config folder.** The client keeps config in `~/.config/manicode`, or in
  `FREEBUFF_CONFIG_DIR` when set to an absolute path. A relative path is refused.
  Conversation history is under `projects/<project-folder-name>/chats/<id>/`; the
  history command scans the 500 most recent chats. Source:
  [Freebuff CLI documentation](https://docs.freebuff.page/cli/), read
  2026-12-19 17:20 PST.
- **Skills.** The CLI page lists `/skill:<name>` as a slash command that appears
  when a skill adds its own command. The pages read do not document a project
  skills folder or how the CLI discovers one. This repository keeps its policy
  files in `docs/skills/` as Markdown for people and agents; they are not a
  documented CLI skill folder and no `.agents/skills` folder was created.

What this repository has, read 2026-12-19 17:20 to 17:28 PST:

| File | State |
| --- | --- |
| `AGENTS.md` | The one instruction file. It is 21,864 characters, under the 64,000 character cap. There is no root `CLAUDE.md` and no `.claude/CLAUDE.md`. |
| `.agents/config.json` | The test command is `npm test` and the gates list 10 commands. Every `npm run` gate names a real `package.json` script, the three typecheck gates name the three `tsconfig` files used by `npm run typecheck`, and every `finalPass` tool and test names a real npm script. No drift was found against `package.json` on 2026-12-19 17:28 PST. |
| `.agents/mcp.json` | One remote HTTP server, `honeycomb-cloud-brain`. See below. |

`docs/skills/*.md` and `.claude/settings.json` are not loaded by the CLI from
what the docs read say. The `.claude/settings.json` hook is for Claude Code; the
Freebuff docs say file-change hooks are not supported in the SDK environment.

## The MCP file: `.agents/mcp.json`

The CLI docs name `.agents/mcp.json` as the project file, not a root `mcp.json`.
The committed file is:

```json
{
  "mcpServers": {
    "honeycomb-cloud-brain": {
      "type": "http",
      "url": "https://honeycomb-cloud-brain.chronos707.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer $BRAIN_TOKEN"
      }
    }
  }
}
```

| Server | URL | Auth | State on 2026-12-19 17:28:07 PST |
| --- | --- | --- | --- |
| `honeycomb-cloud-brain` | `https://honeycomb-cloud-brain.chronos707.workers.dev/mcp` | `Authorization: Bearer $BRAIN_TOKEN` from the shell | Not deployed. A read-only GET to `/api/status` returned HTTP 404 and a GET to `/mcp` returned HTTP 404. |

The URL is recorded in the repository: `cloud-brain/DEPLOY.md:48-49` and
`cloud-brain/README.md:11,22,25` document the `honeycomb-cloud-brain` Worker,
`POST /mcp` with `Authorization: Bearer <BRAIN_TOKEN>`, and the
`https://honeycomb-cloud-brain.chronos707.workers.dev` host. The source of the
route is `cloud-brain/src/mcp.ts`. `cloud-brain/wrangler.toml:4` names the
Worker.

`$BRAIN_TOKEN` is resolved from the shell where you start `freebuff`, never from
the file. The CLI page says a file that names an unset variable is skipped as a
whole, and the MCP page says the server is skipped and the log names the
variable. Either way, export `BRAIN_TOKEN` in that shell before you run the CLI.
Never paste a token into `.agents/mcp.json`, a chat or a commit.

### What is not in `.agents/mcp.json`, and why

| Integration | In the file? | Why | One step that supplies it |
| --- | --- | --- | --- |
| Honeycomb mindstate MCP | No | Its server runs on vdizzle, port 8080, but its public tunnel URL is not recorded in this repository. `docs/skills/CLOUD-RESOURCES.md:42-45` says the tunnel URL is kept in the assistant folder and must not be copied into a file. | Chenzo adds it to his private home file `~/.agents/mcp.json` (trusted, outside this repository) as a server with `"type": "http"` and the tunnel URL from the assistant folder. Until then the CLI does not see it. |
| Honeycomb relay | No | `https://honeycomb-relay.chronos707.workers.dev/keeper` is a keeper webhook route (`docs/WEBHOOKS.md:14`), not an MCP JSON-RPC server. It is already wired in the keeper through `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` (`docs/WEBHOOKS.md:31-46`). | Set the webhook token pair in the keeper secret file (`docs/TERMUX.md`). No CLI entry is needed. |
| ntfy | No | `https://ntfy.sh` with topic `chenzo-keeper-7f3a91bd` (`cloud-brain/wrangler.toml:13-14`, `docs/WEBHOOKS.md:20`) is a push notification service, not an MCP server. The keeper, relay and Cloud Brain already send alerts there. | Nothing. It needs no key. |

If you want mindstate reachable from the CLI, the private home file can look
like this. Put the real tunnel URL in place of the description; do not commit
this file to the repository.

```json
{
  "mcpServers": {
    "honeycomb-mindstate": {
      "type": "http",
      "url": "<public tunnel URL from the assistant folder>"
    }
  }
}
```

## One-line commands for Chenzo

Run one line at a time. Each line is one copy-paste line with no line break. The
phone folder is `$HOME/aave-keeper-base`; if your Linux clone is in another
folder, change the `cd` path.

Install or update to the latest published package. The docs give one install
command and no separate update command; run it again to update.

```bash
npm install -g freebuff
```

Show the installed version:

```bash
freebuff --version
```

Show the flags:

```bash
freebuff --help
```

Sign in and store the session:

```bash
freebuff login
```

Start the CLI in this repository and trust its `.agents` config and MCP file
without the prompt:

```bash
cd "$HOME/aave-keeper-base" && freebuff --trust-agents
```

The CLI docs list no `doctor` command. Inside the client, type `/diagnostics`
for local resource use and the processes started by terminal tools. Type `/help`
for the key hints and command list.

## What is live and what is missing

| Item | Live on 2026-12-19 17:28 PST? | Needs from Chenzo |
| --- | --- | --- |
| Freebuff CLI config: `.agents/config.json` gates, root `AGENTS.md`, `docs/` and `package.json` scripts | Yes, in the repository. Loaded automatically after the trust prompt or with `--trust-agents`. | Nothing. |
| Cloud Brain MCP (`honeycomb-cloud-brain`) | No. GET `/api/status` and GET `/mcp` returned HTTP 404 at 17:28:07 PST. | Run `cloud-brain/schema/brain_memory.sql` once in Supabase project `cgahfflzotplqsanetbb`; save `CLOUDFLARE_TOKEN`, `BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and a watch source (`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`) in the block recovery project secrets; run `npm run brain:preflight`, then `npm run brain:deploy`, then export `BRAIN_TOKEN` in the shell before `freebuff --trust-agents`. Exact steps: `cloud-brain/DEPLOY.md`. |
| Honeycomb mindstate MCP | Server on vdizzle port 8080, per `docs/skills/CLOUD-RESOURCES.md:42-45`. Its public tunnel URL is not recorded in this repository. | Put the public tunnel URL from the assistant folder into the private home file `~/.agents/mcp.json` as shown above. That one step supplies the missing URL. The value is not committed. |
| Honeycomb relay webhook | Yes. GET `/keeper` without a token returned HTTP 401 at 17:28:07 PST, which is the documented refusal. | For keeper alerts, set `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN`; the token value is the relay `KEEPER_TOKEN` secret, held in Cloudflare, never in a file or chat. Not an MCP server. |
| ntfy alerts | Service reachable at `https://ntfy.sh`; no key is used. The topic is `chenzo-keeper-7f3a91bd`. | Nothing for the CLI. Phone alerts arrive when the keeper or Cloud Brain sends them to that topic. |

## The guard test

`tests/freebuff-cli.test.ts` checks the wiring offline:

- every `url` in `.agents/mcp.json` appears verbatim in a tracked repository
  doc (root Markdown, `docs/`, or `cloud-brain/`); the same checker is proved to
  reject an invented URL in a fixture;
- every config gate and `finalPass` command in `.agents/config.json` names a
  real `package.json` script or an existing tsconfig, and `test` matches
  `npm test`;
- `AGENTS.md` is present, is the one instruction file, has no `CLAUDE.md`
  fallback, and is under 64,000 characters;
- `docs/INDEX.md` links this page.

Run it with `node --import tsx --test tests/freebuff-cli.test.ts`.
