# Terminal pickup box

The pickup box lets Buffy send one command to Chenzo's own terminal and read
the result. Buffy runs in the cloud and has no computer attached. A small script
runs in the laptop terminal or the phone Termux, watches a Supabase table, runs
only the commands for that machine, and writes the output back to Supabase.

## Start it

Run this line on the laptop. Keep the terminal open. The script waits for a
command and prints nothing until one arrives.

Machine: LAPTOP (Ubuntu Terminal)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && npm run terminal:pickup
```

Run the same line on the phone.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && npm run terminal:pickup
```

The script picks the device name itself:

- `phone-termux` when `TERMUX_VERSION` is set or `PREFIX` contains `com.termux`.
- `laptop` on any other machine.

Use `--device <name>` to override the name. The script claims only commands
whose `device` matches its own name.

Stop it with Ctrl+C. It finishes the current command, writes the result, and
then stops cleanly.

## The config file

The first run asks once for the Supabase URL and the service role key. The URL
default is `https://cgahfflzotplqsanetbb.supabase.co`. Both answers use a hidden
prompt with echo off. The script writes them to
`~/.config/freebuff-terminal/env` with mode 600 and never prints the key.

The file holds two lines:

```text
SUPABASE_URL=https://cgahfflzotplqsanetbb.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service role key>
```

Run `npm run terminal:pickup -- --reset-keys` to ask for both values again.
The script also accepts `--dry`. A dry run claims the next command, prints it,
records it as refused with the reason `dry run`, and runs nothing.

## The three tables and the view

The migration is named `terminal_pickup_v1` and is tracked in
`db/terminal_pickup_v1.sql` in Supabase project `cgahfflzotplqsanetbb`.

| Object | What it holds |
| --- | --- |
| `public.terminal_commands` | One row per command Buffy queues. `device` defaults to `laptop`. `status` is `queued`, `running`, `done`, `refused`, `timeout` or `failed`. It records `created_at`, `picked_at`, `finished_at` and `exit_code`. |
| `public.terminal_output` | One row per run or refusal with `command_id`, `device`, `exit_code`, `output`, `truncated`, `device_block`, `started_at`, `finished_at` and `duration_ms`. |
| `public.terminal_heartbeats` | One row on start and one every 60 seconds with `device`, `at`, `device_block` and `picked_total`. |
| `public.terminal_latest` | The view: every command joined to its newest output row, newest first. |

Row level security is on for all three tables. There are no public policies.
Only the service role reads or writes these objects.

## How Buffy queues a command

Insert one row for the machine that should run it.

```sql
insert into public.terminal_commands (device, command, note) values ('laptop', '...', '...');
```

Use `laptop` or `phone-termux` in `device`. Put a short note in `note` so Chenzo
can see why the command exists. Every pushed command names its device.

## How to read the result

Read the newest rows from the view.

```sql
select * from public.terminal_latest where device = 'laptop' order by id desc limit 5;
```

Use `phone-termux` in the filter for the phone. `exit_code` is `0` for a
successful command, non-zero for a failed command, and null for a refused
command or a timeout. The `output` column keeps the first 4000 and last 8000
characters when the text is longer, with `...[truncated N characters]...` in the
middle and `truncated` set to true.

A failed command with no output still writes an output row, the exit code and
the `failed` status.

## Safety refusals

The script checks the command before it runs anything. A matching command is
recorded with status `refused`, `exit_code` null, and one output row that says
why. Nothing runs. Each refusal is also logged to
`~/.config/freebuff-terminal/refusals.log` with the time and the first 200
characters of the command.

The deny list refuses:

- `rm -rf /`, `rm -rf /*` and `rm -rf $HOME`.
- `mkfs`.
- `dd` with `of=/dev/`.
- `shutdown`, `reboot`, `poweroff` and `halt`.
- `curl` or `wget` piped to `sh` or `bash`.
- A fork bomb that contains `:(){`.
- A private key or text that looks like `BEGIN ... PRIVATE KEY`.

A secret never goes in a command row, a note, or any table. The pickup box runs
commands only. Put a secret in its own secret store, never in the queue.

## Timeout, heartbeat and errors

Each command runs with `bash -c` in the repo folder. The timeout is 120
seconds. On timeout the script kills the whole child process group and marks
the command `timeout`.

A heartbeat row is written on start and every 60 seconds. If a heartbeat write
fails, the script prints a line that starts with `pickup: ` and says `FAILED`
with the reason.

Any network or Supabase error prints `FAILED` with the reason and retries
every 10 seconds. It never exits 0 in silence.

Every line the script prints starts with `pickup: `, names the device, the
command id, the command text (first 120 characters) and the exit code. The
service key is never printed.
