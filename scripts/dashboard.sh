#!/usr/bin/env bash
# PURPOSE: Operator script that runs dashboard for aave-keeper-base.
# Universal terminal dashboard for Chenzo, on PHONE (Termux) and LAPTOP (Ubuntu bash).
#
# One screen, one menu, real read-only actions, a file browser, a shared folder
# and remote access over Tailscale SSH. This script never signs, never sends a
# transaction and never prints a key. A failed read says FAILED; it is never zero.
#
#   bash scripts/dashboard.sh                 # screen + interactive menu
#   bash scripts/dashboard.sh --screen        # screen only (used at shell start)
#   bash scripts/dashboard.sh --action logs   # one action
#   bash scripts/dashboard.sh --send-file /path/to/file
#   bash scripts/dashboard.sh --shared-list
#   bash scripts/dashboard.sh --install-shell
#
# Setup, links and the two one-line machine installers are in docs/DASHBOARD.md.
set -u

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
REPO_ROOT="${DASH_REPO_ROOT:-$(cd -- "$SCRIPT_DIR/.." >/dev/null 2>&1 && pwd)}"
DASH_HOME_DIR="${DASH_HOME:-${HOME:-}}"
STATE_DIR="$REPO_ROOT/state"
SHARED_DIR="${DASH_SHARED_DIR:-$DASH_HOME_DIR/.aave-keeper-shared}"
WORKSPACES_ROOT="${DASH_WORKSPACES_ROOT:-$DASH_HOME_DIR}"
PM2_NAME="${DASH_PM2_NAME:-aave-keeper-supervisor}"
DASH_PORT_VALUE="${DASH_PORT:-8787}"
DASH_HOST_VALUE="${DASH_HOST:-127.0.0.1}"
KEEPER_SITE_URL="${DASH_KEEPER_SITE_URL:-http://127.0.0.1:3002}"
TAILSCALE_ADMIN_URL="https://login.tailscale.com/admin/machines"
if [ -n "${DASH_CHRONOS_URL:-}" ]; then
  CHRONOS_URL="$DASH_CHRONOS_URL"
elif [ -f "$REPO_ROOT/docs-site/dist/chronos/index.html" ]; then
  CHRONOS_URL="file://$REPO_ROOT/docs-site/dist/chronos/index.html"
else
  CHRONOS_URL="http://127.0.0.1:3002/chronos/"
fi

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[2m'
  C_RED=$'\033[31m'
  C_GREEN=$'\033[32m'
  C_CYAN=$'\033[36m'
  C_RESET=$'\033[0m'
else
  C_BOLD=""
  C_DIM=""
  C_RED=""
  C_GREEN=""
  C_CYAN=""
  C_RESET=""
fi

have() {
  command -v "$1" >/dev/null 2>&1
}

run_limited() {
  local secs="$1"
  shift
  if have timeout; then
    timeout "$secs" "$@"
  else
    "$@"
  fi
}

now_pt() {
  TZ=America/Los_Angeles date '+%Y-%m-%d %I:%M:%S %p %Z' 2>/dev/null || printf 'FAILED date read'
}

machine_kind() {
  if [ -n "${TERMUX_VERSION:-}" ]; then
    printf 'phone'
  else
    case "${PREFIX:-}" in
      *com.termux*) printf 'phone' ;;
      *) printf 'laptop' ;;
    esac
  fi
}

machine_host() {
  local name
  if name="$(run_limited 2 hostname 2>/dev/null)" && [ -n "$name" ]; then
    printf '%s' "$name"
  else
    printf 'unknown'
  fi
}

machine_label() {
  if [ "$(machine_kind)" = "phone" ]; then
    printf 'PHONE (Termux)'
  else
    printf 'LAPTOP (Ubuntu bash)'
  fi
}

redact_text() {
  sed -E \
    -e 's#((https?|wss?)://)[^[:space:]]+#\1<rpc-redacted>#g' \
    -e 's#0x[0-9a-fA-F]{64}#<redacted-key>#g' \
    -e 's#[0-9a-fA-F]{64}#<redacted-key>#g' \
    -e 's#(Bearer[[:space:]]+)[A-Za-z0-9._~+/=-]+#\1<redacted>#g'
}

print_link() {
  local label="$1"
  local url="$2"
  if [ -t 1 ]; then
    printf '  %-22s %s\033]8;;%s\033\\%s\033]8;;\033\\%s\n' "$label" "$C_CYAN" "$url" "$url" "$C_RESET"
  else
    printf '  %-22s %s\n' "$label" "$url"
  fi
}

path_url() {
  printf 'file://%s' "$1"
}

git_branch_and_commit() {
  local branch commit
  if ! have git; then
    printf 'FAILED git not installed'
    return 1
  fi
  if ! branch="$(run_limited 2 git -C "$REPO_ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null)"; then
    printf 'FAILED git branch read at %s' "$REPO_ROOT"
    return 1
  fi
  if ! commit="$(run_limited 2 git -C "$REPO_ROOT" log -1 --format='%h %s' 2>/dev/null)"; then
    printf 'FAILED git last commit read at %s' "$REPO_ROOT"
    return 1
  fi
  printf '%s · last commit %s' "$branch" "$commit"
}

keeper_mode() {
  local mode="none"
  if [ -f "$STATE_DIR/keeper-mode" ]; then
    if mode="$(head -n 1 "$STATE_DIR/keeper-mode" 2>/dev/null)" && [ -n "$mode" ]; then
      printf '%s' "$mode"
      return 0
    fi
    printf 'FAILED'
    return 1
  fi
  printf 'none'
}

keeper_state_text() {
  local lock="$STATE_DIR/keeper.lock" pid="" mode="" pm2_pid="" fmode=""
  if mode="$(keeper_mode)"; then
    :
  else
    fmode="FAILED"
  fi
  [ -n "$fmode" ] || fmode="$mode"
  if [ -f "$lock" ]; then
    if pid="$(tr -d '[:space:]' < "$lock" 2>/dev/null)" && [[ "$pid" =~ ^[0-9]+$ ]]; then
      if kill -0 "$pid" 2>/dev/null; then
        printf 'running (lock pid %s, mode %s)' "$pid" "$fmode"
        return 0
      fi
      if have pm2; then
        if pm2_pid="$(run_limited 2 pm2 pid "$PM2_NAME" 2>/dev/null)" && [[ "$pm2_pid" =~ ^[0-9]+$ ]] && [ "$pm2_pid" -gt 0 ]; then
          printf 'running (pm2 %s pid %s, mode %s; stale lock pid %s)' "$PM2_NAME" "$pm2_pid" "$fmode" "$pid"
          return 0
        fi
      fi
      printf 'stopped (stale lock pid %s, mode %s)' "$pid" "$fmode"
      return 0
    fi
    printf 'FAILED lock file unreadable at %s (mode %s)' "$lock" "$fmode"
    return 1
  fi
  if have pm2; then
    if pm2_pid="$(run_limited 2 pm2 pid "$PM2_NAME" 2>/dev/null)" && [[ "$pm2_pid" =~ ^[0-9]+$ ]] && [ "$pm2_pid" -gt 0 ]; then
      printf 'running (pm2 %s pid %s, mode %s)' "$PM2_NAME" "$pm2_pid" "$fmode"
      return 0
    fi
  fi
  printf 'stopped (mode %s)' "$fmode"
}

pm2_note() {
  if have pm2; then
    printf 'pm2 installed'
  else
    printf 'pm2 not installed (laptop ok)'
  fi
}

wallet_cache_line() {
  local cache="$STATE_DIR/dashboard-wallet.txt"
  if [ ! -f "$cache" ]; then
    printf 'not read on startup (press 7 for a live read; startup stays fast)'
    return 0
  fi
  local first=""
  if first="$(grep -m 1 -E '[^[:space:]]' "$cache" 2>/dev/null)"; then
    printf '%s' "$first"
    return 0
  fi
  if [ -r "$cache" ]; then
    printf 'cached file is empty (run 7 for a live read)'
    return 0
  fi
  printf 'FAILED cached wallet file unreadable at %s' "$cache"
  return 1
}

show_screen() {
  local rc=0 line="" label host
  label="$(machine_label)"
  host="$(machine_host)"
  printf '\n%s%s============================================================%s\n' "$C_BOLD" "$C_CYAN" "$C_RESET"
  printf '%s  CHENZO UNIVERSAL TERMINAL DASHBOARD%s\n' "$C_BOLD" "$C_RESET"
  printf '%s%s============================================================%s\n' "$C_BOLD" "$C_CYAN" "$C_RESET"
  printf '  %-22s %s\n' "Time (California)" "$(now_pt)"
  printf '  %-22s %s · host %s\n' "Machine" "$label" "$host"
  if line="$(git_branch_and_commit)"; then
    printf '  %-22s %s\n' "Repo" "$REPO_ROOT"
    printf '  %-22s %s\n' "Branch" "$line"
  else
    printf '  %-22s %s\n' "Repo" "$REPO_ROOT"
    printf '  %-22s %s\n' "Branch" "$line"
    rc=1
  fi
  if line="$(keeper_state_text)"; then
    printf '  %-22s %s · %s\n' "Keeper" "$line" "$(pm2_note)"
  else
    printf '  %-22s %s · %s\n' "Keeper" "$line" "$(pm2_note)"
    rc=1
  fi
  if line="$(wallet_cache_line)"; then
    printf '  %-22s %s\n' "Wallet" "$line"
  else
    printf '  %-22s %s\n' "Wallet" "$line"
    rc=1
  fi
  printf '\n  %sLinks (clickable in most terminals):%s\n' "$C_BOLD" "$C_RESET"
  print_link "Keeper site" "$KEEPER_SITE_URL"
  print_link "Read-only dashboard" "http://$DASH_HOST_VALUE:$DASH_PORT_VALUE"
  print_link "Chronos" "$CHRONOS_URL"
  print_link "Tailscale admin" "$TAILSCALE_ADMIN_URL"
  print_link "Shared folder" "$(path_url "$SHARED_DIR")"
  print_link "Dashboard docs" "$(path_url "$REPO_ROOT/docs/DASHBOARD.md")"
  print_link "Remote helper" "ssh://$(remote_target_user)@$(remote_target_host):$(remote_target_port)"
  printf '\n  Type %sdash%s to open the menu. The menu has every action in plain words.\n' "$C_BOLD" "$C_RESET"
  return "$rc"
}

read_yes() {
  local prompt="$1" answer=""
  printf '%s Type YES to continue: ' "$prompt"
  if ! IFS= read -r answer; then
    printf '\n'
    return 1
  fi
  [ "$answer" = "YES" ]
}

view_file() {
  local path="${1:-}" resolved dir base
  if [ -z "$path" ]; then
    printf 'FAILED no file path given\n' >&2
    return 1
  fi
  if [ ! -e "$path" ]; then
    printf 'FAILED file not found: %s\n' "$path"
    return 1
  fi
  if [ -d "$path" ]; then
    file_browser "$path"
    return $?
  fi
  if [ ! -f "$path" ]; then
    printf 'FAILED not a regular file: %s\n' "$path"
    return 1
  fi
  dir="$(cd -- "$(dirname -- "$path")" >/dev/null 2>&1 && pwd)" || dir="$(dirname -- "$path")"
  base="$(basename -- "$path")"
  resolved="$dir/$base"
  printf '%s--- %s ---%s\n' "$C_BOLD" "$resolved" "$C_RESET"
  if [ ! -s "$resolved" ]; then
    printf '(empty file)\n'
    return 0
  fi
  if ! LC_ALL=C grep -Iq . "$resolved" 2>/dev/null; then
    printf '(binary file not shown; size %s bytes)\n' "$(wc -c < "$resolved" | tr -d '[:space:]')"
    return 0
  fi
  if [ -t 0 ] && [ -t 1 ] && have less; then
    less -R "$resolved"
    return $?
  fi
  if sed -n '1,240p' "$resolved"; then
    return 0
  fi
  printf 'FAILED could not read %s\n' "$resolved"
  return 1
}

file_secret_reason() {
  local path="$1" base lower
  base="$(basename -- "$path")"
  lower="$(printf '%s' "$base" | tr '[:upper:]' '[:lower:]')"
  case "$lower" in
    .env|.env.*|*secret*|*private*|*credential*|*token*|*.pem|*.key|*.p12|*.keystore|id_rsa|id_ed25519|id_ecdsa)
      printf 'secret-looking name %s' "$base"
      return 0
      ;;
  esac
  if [ -f "$path" ] && LC_ALL=C grep -Iq . "$path" 2>/dev/null; then
    if LC_ALL=C grep -EIq '(PRIVATE_KEY|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY|KEEPER_WEBHOOK_TOKEN|GITHUB_TOKEN|DASH_TOKEN|SECRET_KEY|API_KEY)[[:space:]]*=' "$path" 2>/dev/null; then
      printf 'secret assignment pattern in %s' "$base"
      return 0
    fi
    if LC_ALL=C grep -EIq 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' "$path" 2>/dev/null; then
      printf 'private key block in %s' "$base"
      return 0
    fi
    if LC_ALL=C grep -EIq '0x[0-9a-fA-F]{64}' "$path" 2>/dev/null; then
      printf '64-hex key pattern in %s' "$base"
      return 0
    fi
  fi
  return 1
}

guarded_delete() {
  local path="${1:-}"
  if [ -z "$path" ]; then printf 'FAILED no path given\n' >&2; return 1; fi
  if [ ! -e "$path" ]; then printf 'FAILED path not found: %s\n' "$path"; return 1; fi
  if ! read_yes "Delete $path ?"; then
    printf 'cancelled (no change)\n'
    return 0
  fi
  if rm -rf -- "$path"; then
    printf 'deleted %s\n' "$path"
    return 0
  fi
  printf 'FAILED delete failed: %s\n' "$path"
  return 1
}

guarded_move() {
  local src="${1:-}" dest="${2:-}"
  if [ -z "$src" ] || [ -z "$dest" ]; then printf 'FAILED move needs source and destination\n' >&2; return 1; fi
  if [ ! -e "$src" ]; then printf 'FAILED source not found: %s\n' "$src"; return 1; fi
  if ! read_yes "Move $src to $dest ?"; then
    printf 'cancelled (no change)\n'
    return 0
  fi
  if mv -- "$src" "$dest"; then
    printf 'moved %s to %s\n' "$src" "$dest"
    return 0
  fi
  printf 'FAILED move failed: %s -> %s\n' "$src" "$dest"
  return 1
}

guarded_append() {
  local path="${1:-}" text=""
  if [ -z "$path" ]; then printf 'FAILED no path given\n' >&2; return 1; fi
  if [ -d "$path" ]; then printf 'FAILED path is a directory: %s\n' "$path"; return 1; fi
  if ! read_yes "Append a line to $path ?"; then
    printf 'cancelled (no change)\n'
    return 0
  fi
  printf 'Text to append: '
  if ! IFS= read -r text; then
    printf '\nFAILED no text read\n'
    return 1
  fi
  if printf '%s\n' "$text" >> "$path"; then
    printf 'appended to %s\n' "$path"
    return 0
  fi
  printf 'FAILED append failed: %s\n' "$path"
  return 1
}

file_browser() {
  local dir="${1:-$WORKSPACES_ROOT}" entries=() item answer cmd arg1 arg2 path idx
  if [ ! -d "$dir" ]; then
    printf 'FAILED directory not found: %s\n' "$dir"
    return 1
  fi
  dir="$(cd -- "$dir" >/dev/null 2>&1 && pwd)" || { printf 'FAILED cannot enter %s\n' "$dir"; return 1; }
  while true; do
    printf '\n%sFile browser: %s%s\n' "$C_BOLD" "$dir" "$C_RESET"
    printf 'Read-only by default. Every write, move or delete asks for YES first.\n'
    entries=()
    while IFS= read -r item; do
      entries+=("$item")
    done < <(ls -1A -- "$dir" 2>/dev/null | sort)
    if [ "${#entries[@]}" -eq 0 ]; then
      printf '  (empty folder)\n'
    else
      idx=1
      for item in "${entries[@]}"; do
        if [ -d "$dir/$item" ]; then
          printf '  %2d) [DIR]  %s\n' "$idx" "$item"
        else
          printf '  %2d) [FILE] %s\n' "$idx" "$item"
        fi
        idx=$((idx + 1))
      done
    fi
    printf 'Type a number to open or view in one step.\n'
    printf 'Commands: <number> | u=up | g <path>=go | h=home | r=repo | c=chats | w <n>=append | m <n> <dest>=move | d <n>=delete | q=back\n'
    printf 'files> '
    if ! IFS= read -r answer; then
      printf '\n'
      return 0
    fi
    cmd="$answer"
    arg1=""
    arg2=""
    case "$answer" in
      *" "*) cmd="${answer%% *}"; arg1="${answer#* }"; arg1="${arg1%% *}"; case "$answer" in *" "*" "* ) arg2="${answer#* * }" ;; esac ;;
    esac
    case "$cmd" in
      q|quit|0|back) return 0 ;;
      u|..)
        dir="$(cd -- "$dir/.." >/dev/null 2>&1 && pwd)" || printf 'FAILED cannot go up from %s\n' "$dir"
        ;;
      h) dir="$DASH_HOME_DIR" ;;
      r) dir="$REPO_ROOT" ;;
      c)
        if [ -d /workspace/chats ]; then dir="/workspace/chats"; else printf 'No /workspace/chats on this machine\n'; fi
        ;;
      g)
        if [ -z "$arg1" ]; then
          printf 'Go to path: '
          if ! IFS= read -r arg1; then printf '\n'; continue; fi
        fi
        if [ -d "$arg1" ]; then
          dir="$(cd -- "$arg1" >/dev/null 2>&1 && pwd)" || printf 'FAILED cannot enter %s\n' "$arg1"
        elif [ -f "$arg1" ]; then
          view_file "$arg1" || true
        else
          printf 'FAILED path not found: %s\n' "$arg1"
        fi
        ;;
      w)
        if ! [[ "$arg1" =~ ^[0-9]+$ ]] || [ "$arg1" -lt 1 ] || [ "$arg1" -gt "${#entries[@]}" ]; then
          printf 'FAILED pick a listed file number\n'
          continue
        fi
        path="$dir/${entries[$((arg1 - 1))]}"
        guarded_append "$path" || true
        ;;
      m)
        if ! [[ "$arg1" =~ ^[0-9]+$ ]] || [ "$arg1" -lt 1 ] || [ "$arg1" -gt "${#entries[@]}" ] || [ -z "$arg2" ]; then
          printf 'FAILED use: m <number> <destination>\n'
          continue
        fi
        path="$dir/${entries[$((arg1 - 1))]}"
        guarded_move "$path" "$arg2" || true
        ;;
      d)
        if ! [[ "$arg1" =~ ^[0-9]+$ ]] || [ "$arg1" -lt 1 ] || [ "$arg1" -gt "${#entries[@]}" ]; then
          printf 'FAILED pick a listed file number\n'
          continue
        fi
        path="$dir/${entries[$((arg1 - 1))]}"
        guarded_delete "$path" || true
        ;;
      *)
        if [[ "$cmd" =~ ^[0-9]+$ ]] && [ "$cmd" -ge 1 ] && [ "$cmd" -le "${#entries[@]}" ]; then
          path="$dir/${entries[$((cmd - 1))]}"
          if [ -d "$path" ]; then
            dir="$(cd -- "$path" >/dev/null 2>&1 && pwd)" || printf 'FAILED cannot enter %s\n' "$path"
          else
            view_file "$path" || true
          fi
        else
          printf 'Unknown choice: %s\n' "$answer"
        fi
        ;;
    esac
  done
}

remote_target_host() {
  if [ -n "${DASH_REMOTE_HOST:-}" ]; then
    printf '%s' "$DASH_REMOTE_HOST"
  elif [ "$(machine_kind)" = "phone" ]; then
    printf 'laptop'
  else
    printf 'phone'
  fi
}

remote_target_port() {
  if [ -n "${DASH_REMOTE_PORT:-}" ]; then
    printf '%s' "$DASH_REMOTE_PORT"
  elif [ "$(machine_kind)" = "phone" ]; then
    printf '22'
  else
    printf '8022'
  fi
}

remote_target_user() {
  if [ -n "${DASH_REMOTE_USER:-}" ]; then
    printf '%s' "$DASH_REMOTE_USER"
  else
    whoami 2>/dev/null || printf 'user'
  fi
}

remote_target() {
  printf '%s@%s' "$(remote_target_user)" "$(remote_target_host)"
}

remote_shared_dir() {
  if [ -n "${DASH_REMOTE_SHARED_DIR:-}" ]; then
    printf '%s' "$DASH_REMOTE_SHARED_DIR"
  else
    printf '%s' "$SHARED_DIR"
  fi
}

remote_ssh_checked() {
  local timeout_secs="$1"
  shift
  if ! have ssh; then
    printf 'FAILED ssh not installed; install openssh or openssh-server\n' >&2
    return 1
  fi
  if ! have timeout; then
    ssh -p "$(remote_target_port)" -o ConnectTimeout=3 -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$@" "$(remote_target)"
    return $?
  fi
  timeout "$timeout_secs" ssh -p "$(remote_target_port)" -o ConnectTimeout=3 -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$@" "$(remote_target)"
}

remote_ls() {
  local path="${1:-~}" output="" rc=0
  if ! output="$(remote_ssh_checked 6 "if [ -d \"$path\" ]; then ls -1A \"$path\"; elif [ -f \"$path\" ]; then echo __FILE__; else echo __MISSING__; fi" 2>&1)"; then
    rc=$?
    printf 'FAILED remote list on %s:%s (exit %s)\n' "$(remote_target_host)" "$path" "$rc"
    printf '%s\n' "$output" | redact_text
    return 1
  fi
  if [ "$output" = "__MISSING__" ]; then
    printf 'Remote path not found: %s:%s\n' "$(remote_target_host)" "$path"
    return 0
  fi
  if [ "$output" = "__FILE__" ]; then
    printf 'Remote path is a file: %s:%s\n' "$(remote_target_host)" "$path"
    return 0
  fi
  printf '%s\n' "$output"
}

copy_file_to_remote() {
  local file="$1" dest_dir
  dest_dir="$(remote_shared_dir)"
  if ! have ssh || ! have scp; then
    printf 'FAILED remote copy: ssh/scp not installed; file is in the local shared folder only\n'
    return 1
  fi
  if ! have timeout; then
    scp -P "$(remote_target_port)" -o ConnectTimeout=3 -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$file" "$(remote_target):$dest_dir/$(basename -- "$file")"
    return $?
  fi
  timeout 20 scp -P "$(remote_target_port)" -o ConnectTimeout=3 -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$file" "$(remote_target):$dest_dir/$(basename -- "$file")"
}

send_file() {
  local path="${1:-}" base reason dest
  if [ -z "$path" ]; then printf 'FAILED no file path given\n' >&2; return 1; fi
  if [ ! -f "$path" ]; then printf 'FAILED file not found: %s\n' "$path"; return 1; fi
  if reason="$(file_secret_reason "$path")"; then
    printf 'REFUSED: %s looks like a secret (%s); not copied to the shared folder\n' "$path" "$reason"
    return 1
  fi
  if ! mkdir -p "$SHARED_DIR"; then
    printf 'FAILED cannot create shared folder %s\n' "$SHARED_DIR"
    return 1
  fi
  dest="$SHARED_DIR/$(basename -- "$path")"
  if [ "$path" != "$dest" ]; then
    if ! cp -- "$path" "$dest"; then
      printf 'FAILED copy to shared folder: %s\n' "$dest"
      return 1
    fi
  fi
  printf 'Local shared copy: %s\n' "$dest"
  if copy_file_to_remote "$dest" 2>&1 | redact_text; then
    printf 'Sent to %s on port %s at %s\n' "$(remote_target_host)" "$(remote_target_port)" "$(remote_shared_dir)"
    return 0
  fi
  printf 'FAILED remote copy to %s on port %s; local shared copy was kept\n' "$(remote_target_host)" "$(remote_target_port)"
  return 1
}

list_shared() {
  local rc=0 item remote_out
  printf 'Shared folder on this machine (%s): %s\n' "$(machine_label)" "$SHARED_DIR"
  if [ ! -d "$SHARED_DIR" ]; then
    printf '  (shared folder not created yet; run --send-file to create it)\n'
  else
    local found=0
    while IFS= read -r item; do
      found=1
      printf '  %s\n' "$item"
      if file_secret_reason "$SHARED_DIR/$item" >/dev/null 2>&1; then
        printf '  WARNING: this file looks like a secret; remove it from the shared folder\n'
      fi
    done < <(ls -1At -- "$SHARED_DIR" 2>/dev/null)
    if [ "$found" -eq 0 ]; then printf '  (empty)\n'; fi
  fi
  printf 'Shared folder on the other machine (%s:%s):\n' "$(remote_target_host)" "$(remote_shared_dir)"
  if remote_out="$(remote_ssh_checked 6 "if [ -d \"$(remote_shared_dir)\" ]; then ls -1At \"$(remote_shared_dir)\"; else echo __NO_DIR__; fi" 2>&1)"; then
    if [ "$remote_out" = "__NO_DIR__" ]; then
      printf '  (shared folder not created yet on the other machine)\n'
    else
      while IFS= read -r item; do
        if [ -n "$item" ]; then printf '  %s\n' "$item"; fi
      done <<< "$remote_out"
    fi
  else
    rc=1
    printf 'FAILED remote shared list from %s on port %s\n' "$(remote_target_host)" "$(remote_target_port)"
    printf '%s\n' "$remote_out" | redact_text
  fi
  return "$rc"
}

remote_files() {
  if ! have sftp; then
    printf 'FAILED sftp not installed; install openssh-client (laptop) or openssh (phone)\n'
    return 1
  fi
  printf 'Opening remote folders on %s:%s\n' "$(remote_target_host)" "$(remote_target_port)"
  sftp -P "$(remote_target_port)" -o ConnectTimeout=5 -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$(remote_target)"
}

remote_shell() {
  if ! have ssh; then
    printf 'FAILED ssh not installed; install openssh-client (laptop) or openssh (phone)\n'
    return 1
  fi
  printf 'Opening a shell on %s:%s\n' "$(remote_target_host)" "$(remote_target_port)"
  ssh -t -p "$(remote_target_port)" -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new "$(remote_target)"
}

tailscale_line() {
  local ip=""
  if ! have tailscale; then
    printf 'Tailscale: not installed (run the one-line install in docs/DASHBOARD.md)'
    return 0
  fi
  if ip="$(run_limited 3 tailscale ip -4 2>/dev/null)" && [ -n "$ip" ]; then
    printf 'Tailscale IP: %s' "$ip"
    return 0
  fi
  printf 'Tailscale IP: FAILED read (is tailscale up?)'
  return 1
}

sshd_line() {
  local state=""
  if [ "$(machine_kind)" = "phone" ]; then
    if ! have sshd; then
      printf 'SSH server: not installed (Termux sshd on port 8022)'
      return 0
    fi
    if ! have pgrep; then
      printf 'SSH server: FAILED read (pgrep not installed)'
      return 1
    fi
    if state="$(run_limited 2 pgrep -x sshd 2>/dev/null)" && [ -n "$state" ]; then
      printf 'SSH server: running on port 8022 (pid %s)' "$(printf '%s' "$state" | head -n 1)"
    else
      printf 'SSH server: installed but not running (run sshd; port 8022)'
    fi
    return 0
  fi
  if have systemctl; then
    if state="$(run_limited 2 systemctl is-active ssh 2>/dev/null)"; then
      printf 'SSH server: %s (port 22)' "$state"
      return 0
    fi
    printf 'SSH server: not active (port 22; run sudo systemctl enable --now ssh)'
    return 0
  fi
  if ! have pgrep; then
    printf 'SSH server: FAILED read (systemctl and pgrep not installed)'
    return 1
  fi
  if state="$(run_limited 2 pgrep -x sshd 2>/dev/null)" && [ -n "$state" ]; then
    printf 'SSH server: running (pid %s, port 22)' "$(printf '%s' "$state" | head -n 1)"
  else
    printf 'SSH server: not running (port 22)'
  fi
}

open_url() {
  local url="$1"
  if [ "$(machine_kind)" = "phone" ] && have termux-open-url; then
    if run_limited 5 termux-open-url "$url" >/dev/null 2>&1; then return 0; fi
    printf 'FAILED open URL on phone: %s\n' "$url"
    return 1
  fi
  if have xdg-open; then
    if run_limited 5 xdg-open "$url" >/dev/null 2>&1; then return 0; fi
    printf 'FAILED open URL with xdg-open: %s\n' "$url"
    return 1
  fi
  if have open; then
    if run_limited 5 open "$url" >/dev/null 2>&1; then return 0; fi
    printf 'FAILED open URL with open: %s\n' "$url"
    return 1
  fi
  printf 'Open this URL in a browser: %s\n' "$url"
  return 0
}

npm_silent() {
  local secs="$1"
  shift
  if ! have npm; then
    printf 'FAILED npm not installed on PATH\n'
    return 1
  fi
  (cd -- "$REPO_ROOT" && run_limited "$secs" npm run --silent "$@")
}

action_keeper_status() {
  local state rc=0
  if state="$(keeper_state_text)"; then
    printf 'Keeper: %s · %s\n' "$state" "$(pm2_note)"
  else
    printf 'Keeper: %s · %s\n' "$state" "$(pm2_note)"
    rc=1
  fi
  if [ -n "${DASH_REPO_ROOT:-}" ] && [ ! -f "$REPO_ROOT/package.json" ]; then
    printf 'FAILED package.json not found at %s\n' "$REPO_ROOT"
    return 1
  fi
  if ! have npm; then
    printf 'FAILED npm not installed on PATH\n'
    return 1
  fi
  if (cd -- "$REPO_ROOT" && run_limited 10 npm run --silent status 2>&1 | redact_text); then
    return "$rc"
  fi
  printf 'FAILED keeper status read (npm run status)\n'
  return 1
}

action_keeper_start() {
  if have keeper; then
    if run_limited 30 keeper start; then return 0; fi
    printf 'FAILED keeper start failed\n'
    return 1
  fi
  if have pm2; then
    if run_limited 30 pm2 start npm --name "$PM2_NAME" -- run keeper; then return 0; fi
    printf 'FAILED pm2 keeper start failed\n'
    return 1
  fi
  printf 'FAILED no keeper or pm2 command on PATH; start keeper from the repo or install pm2\n'
  return 1
}

action_keeper_stop() {
  if have keeper; then
    if run_limited 30 keeper stop; then return 0; fi
    printf 'FAILED keeper stop failed\n'
    return 1
  fi
  if have pm2; then
    if run_limited 30 pm2 stop "$PM2_NAME"; then return 0; fi
    printf 'FAILED pm2 keeper stop failed\n'
    return 1
  fi
  printf 'FAILED no keeper or pm2 command on PATH\n'
  return 1
}

action_scan_now() {
  printf 'Scan now: read-only executable arbitrage scan on all chains at $100\n'
  npm_silent 90 arb:scan -- --executable --chain all --size-usd 100
}

action_watchers() {
  local out="" rc=0
  printf 'Active watcher processes:\n'
  if ! have pgrep; then
    printf 'FAILED watcher read: pgrep not installed\n'
    return 1
  fi
  if out="$(run_limited 2 pgrep -af 'liquidation-watch|watch-near|watch-dive|gap-watch|crossing-watch' 2>/dev/null)"; then
    if [ -n "$out" ]; then printf '%s\n' "$out"; else printf '  none running (pgrep returned no match)\n'; fi
    return 0
  else
    rc=$?
  fi
  if [ "$rc" -eq 1 ]; then
    printf '  none running (pgrep returned no match)\n'
    return 0
  fi
  printf 'FAILED watcher read (pgrep exit %s)\n' "$rc"
  return 1
}

action_logs() {
  local log=""
  for candidate in "$REPO_ROOT/logs/keeper-live.log" "$REPO_ROOT/logs/keeper-dry.log" "$REPO_ROOT/logs/keeper.log"; do
    if [ -f "$candidate" ]; then log="$candidate"; break; fi
  done
  if [ -z "$log" ]; then
    printf 'No keeper log found at %s/logs (not zero activity; no log yet)\n' "$REPO_ROOT"
    return 0
  fi
  printf '%s--- last 60 lines of %s ---%s\n' "$C_BOLD" "$log" "$C_RESET"
  if tail -n 60 "$log"; then return 0; fi
  printf 'FAILED log read: %s\n' "$log"
  return 1
}

action_wallets() {
  local out="" cleaned="" rc=0 cache="$STATE_DIR/dashboard-wallet.txt"
  if ! have npm; then
    printf 'FAILED wallet read: npm not installed on PATH\n'
    return 1
  fi
  printf 'Wallet read (read-only; secrets redacted):\n'
  if out="$(cd -- "$REPO_ROOT" && run_limited 10 npm run --silent balance 2>&1)"; then
    rc=0
  else
    rc=$?
  fi
  cleaned="$(printf '%s\n' "$out" | redact_text)"
  printf '%s\n' "$cleaned"
  if [ "$rc" -ne 0 ]; then
    printf 'FAILED wallet read (exit %s); no balance reported as zero\n' "$rc"
    return 1
  fi
  if printf '%s\n' "$cleaned" | grep -Eq 'balance check failed|^FAILED|[[:space:]]FAILED([[:space:]]|$)'; then
    printf 'FAILED wallet read (failed read reported in output); no balance reported as zero\n'
    return 1
  fi
  if [ -z "$(printf '%s\n' "$cleaned" | tr -d '[:space:]')" ]; then
    printf 'FAILED wallet read returned no output; no balance reported as zero\n'
    return 1
  fi
  if mkdir -p "$STATE_DIR" 2>/dev/null && printf '%s\n' "$cleaned" > "$cache" 2>/dev/null; then
    printf 'Cached wallet summary for the dashboard screen: %s\n' "$cache"
    return 0
  fi
  printf 'FAILED could not write wallet cache at %s\n' "$cache"
  return 1
}

action_reports() {
  local files=() file found=0
  printf 'Latest reports:\n'
  if [ ! -d "$REPO_ROOT/reports" ]; then
    printf 'No reports folder at %s (not zero reports; folder missing)\n' "$REPO_ROOT/reports"
    return 0
  fi
  while IFS= read -r file; do
    files+=("$file")
  done < <(find "$REPO_ROOT/reports" -maxdepth 2 -type f -name '*.md' 2>/dev/null | sort | tail -n 20)
  for file in "${files[@]}"; do
    found=1
    printf '  %s\n' "$(path_url "$file")"
  done
  if [ "$found" -eq 0 ]; then
    printf '  no report .md files found in %s (not zero activity)\n' "$REPO_ROOT/reports"
  fi
  return 0
}

action_site() {
  open_url "$KEEPER_SITE_URL"
}

action_chronos() {
  open_url "$CHRONOS_URL"
}

action_scan() {
  local choice=""
  printf 'Choose a read-only scan:\n'
  printf '  1) Arbitrage executable scan (all chains, $100)\n'
  printf '  2) Cross-chain eyes scan (all chains)\n'
  printf '  3) Opportunity radar scan\n'
  printf '  4) Solana scan\n'
  printf '  5) Keeper status read\n'
  printf 'scan> '
  if ! IFS= read -r choice; then
    printf '\n'
    return 0
  fi
  case "$choice" in
    1|arb|arbitrage) npm_silent 120 arb:scan -- --executable --chain all --size-usd 100 ;;
    2|eyes) npm_silent 120 eyes:scan -- --chain all ;;
    3|radar) npm_silent 120 radar:scan ;;
    4|sol|solana) npm_silent 120 sol:scan ;;
    5|status) npm_silent 30 status ;;
    *) printf 'Unknown scan choice: %s\n' "$choice"; return 2 ;;
  esac
}

action_shared() {
  local choice="" path=""
  printf 'Shared files: %s\n' "$SHARED_DIR"
  printf '  1) List shared files on both machines\n'
  printf '  2) Send a file to the other machine\n'
  printf '  0) Back\n'
  printf 'shared> '
  if ! IFS= read -r choice; then printf '\n'; return 0; fi
  case "$choice" in
    1|list) list_shared ;;
    2|send)
      printf 'File to send: '
      if ! IFS= read -r path; then printf '\n'; return 1; fi
      send_file "$path"
      ;;
    0|back|q) return 0 ;;
    *) printf 'Unknown shared choice: %s\n' "$choice"; return 2 ;;
  esac
}

action_remote() {
  local choice="" ts_line="" ssh_line="" ts_rc=0 ssh_rc=0 rc=0
  if ts_line="$(tailscale_line)"; then :; else ts_rc=1; fi
  if ssh_line="$(sshd_line)"; then :; else ssh_rc=1; fi
  printf 'Remote access:\n'
  printf '  %s\n' "$ts_line"
  printf '  %s\n' "$ssh_line"
  printf '  Other machine: %s port %s (set DASH_REMOTE_HOST, DASH_REMOTE_USER, DASH_REMOTE_PORT to change)\n' "$(remote_target_host)" "$(remote_target_port)"
  printf '  Tailscale admin: %s\n' "$TAILSCALE_ADMIN_URL"
  printf '  1) Open the other machine folders (sftp)\n'
  printf '  2) Open a shell on the other machine (ssh)\n'
  printf '  0) Back\n'
  printf 'remote> '
  if ! IFS= read -r choice; then printf '\n'; return 0; fi
  case "$choice" in
    1|files|folders) remote_files ;;
    2|shell|ssh) remote_shell ;;
    0|back|q) return 0 ;;
    *) printf 'Unknown remote choice: %s\n' "$choice"; return 2 ;;
  esac
  rc=$?
  if [ "$rc" -ne 0 ]; then return "$rc"; fi
  if [ "$ts_rc" -ne 0 ] || [ "$ssh_rc" -ne 0 ]; then return 0; fi
  return 0
}

action_files() {
  file_browser "${1:-$WORKSPACES_ROOT}"
}

run_action() {
  local action="${1:-}" arg="${2:-}"
  case "$action" in
    1|status|keeper-status) action_keeper_status ;;
    2|start|keeper-start) action_keeper_start ;;
    3|stop|keeper-stop) action_keeper_stop ;;
    4|scan-now|scannow) action_scan_now ;;
    5|watchers|watch) action_watchers ;;
    6|logs|log) action_logs ;;
    7|wallets|wallet|balances) action_wallets ;;
    8|reports|report) action_reports ;;
    9|site|keeper-site) action_site ;;
    10|chronos) action_chronos ;;
    11|scan|run-scan) action_scan ;;
    12|files|file-browser|file) action_files "$arg" ;;
    13|shared|shared-files) action_shared ;;
    14|remote|remote-access) action_remote ;;
    15|refresh|screen) show_screen ;;
    *) printf 'Unknown action: %s\n' "$action"; return 2 ;;
  esac
}

menu_loop() {
  local choice=""
  while true; do
    printf '\n%sWhat do you want to do?%s\n' "$C_BOLD" "$C_RESET"
    printf '  %2d) Keeper status\n' 1
    printf '  %2d) Start keeper\n' 2
    printf '  %2d) Stop keeper\n' 3
    printf '  %2d) Scan now (read-only arbitrage scan)\n' 4
    printf '  %2d) Watchers\n' 5
    printf '  %2d) Logs\n' 6
    printf '  %2d) Wallets\n' 7
    printf '  %2d) Reports\n' 8
    printf '  %2d) Open keeper site\n' 9
    printf ' %2d) Open Chronos\n' 10
    printf ' %2d) Run a scan\n' 11
    printf ' %2d) File browser\n' 12
    printf ' %2d) Shared files\n' 13
    printf ' %2d) Remote access (phone and laptop)\n' 14
    printf '  %2d) Refresh screen\n' 15
    printf '   q) Quit\n'
    printf 'Type a number or a plain word (status, start, stop, logs, wallets, files, shared, remote): '
    if ! IFS= read -r choice; then
      printf '\n'
      return 0
    fi
    case "$choice" in
      ""|0|refresh|screen) show_screen || true ;;
      q|quit|exit|bye) printf 'Bye.\n'; return 0 ;;
      *) run_action "$choice" || true ;;
    esac
  done
}

install_shell() {
  local rc="${DASH_BASHRC:-$DASH_HOME_DIR/.bashrc}" script="$SCRIPT_DIR/dashboard.sh"
  local tmp="${rc}.dash.tmp.$$" backup=""
  local start_marker="# >>> aave-keeper universal dashboard >>>"
  local end_marker="# <<< aave-keeper universal dashboard <<<"
  if [ -z "$DASH_HOME_DIR" ]; then
    printf 'FAILED HOME is not set; cannot find shell startup file\n' >&2
    return 1
  fi
  if ! mkdir -p "$(dirname -- "$rc")"; then
    printf 'FAILED cannot create folder for %s\n' "$rc"
    return 1
  fi
  if [ -f "$rc" ]; then
    backup="${rc}.bak.$(date '+%Y%m%d%H%M%S' 2>/dev/null || printf 'old')"
    if ! cp -- "$rc" "$backup"; then
      printf 'FAILED could not back up %s\n' "$rc"
      return 1
    fi
    if ! awk -v start="$start_marker" -v end="$end_marker" '
      $0 == start { skip = 1; next }
      $0 == end { skip = 0; next }
      skip != 1 { print }
    ' "$rc" > "$tmp"; then
      printf 'FAILED could not read %s\n' "$rc"
      rm -f -- "$tmp"
      return 1
    fi
  else
    if ! : > "$tmp"; then
      printf 'FAILED cannot write %s\n' "$tmp"
      return 1
    fi
  fi
  {
    printf '\n%s\n' "$start_marker"
    printf '# Installed by scripts/dashboard.sh --install-shell. Set DASH_STARTUP_SCREEN=0 to skip the screen at shell start.\n'
    printf 'if [[ $- == *i* ]] && [ -f "%s" ]; then\n' "$script"
    printf '  dash() { bash "%s" "$@"; }\n' "$script"
    printf '  dashboard() { dash "$@"; }\n'
    printf '  if [ "${DASH_STARTUP_SCREEN:-1}" != "0" ]; then\n'
    printf '    bash "%s" --screen\n' "$script"
    printf '  fi\n'
    printf 'fi\n'
    printf '%s\n' "$end_marker"
  } >> "$tmp" || {
    printf 'FAILED could not write %s\n' "$tmp"
    rm -f -- "$tmp"
    return 1
  }
  if ! mv -- "$tmp" "$rc"; then
    printf 'FAILED could not replace %s\n' "$rc"
    rm -f -- "$tmp"
    return 1
  fi
  printf 'Installed dashboard into %s\n' "$rc"
  if [ -n "$backup" ]; then printf 'Backup: %s\n' "$backup"; fi
  printf 'Open a new terminal, or type: source "%s"\n' "$rc"
  if [ "$(machine_kind)" = "phone" ]; then
    printf 'Next: start sshd on port 8022 and sign in to Tailscale on the phone.\n'
  elif [ "$(machine_kind)" = "phone" ]; then
    printf 'Next: sign in to the Tailscale Android app, keep sshd running on port 8022, then type dash.\n'
  else
    printf 'Next: sudo systemctl enable --now ssh and sign in to Tailscale on the laptop, then type dash.\n'
  fi
  return 0
}

usage() {
  cat <<'EOF'
Universal terminal dashboard.
  bash scripts/dashboard.sh                  screen and interactive menu
  bash scripts/dashboard.sh --screen         screen only
  bash scripts/dashboard.sh --menu           screen and menu
  bash scripts/dashboard.sh --action NAME    run one action by number or word
  bash scripts/dashboard.sh --send-file PATH send one file to the shared folder and other machine
  bash scripts/dashboard.sh --shared-list    list shared files on both machines
  bash scripts/dashboard.sh --files [DIR]    file browser
  bash scripts/dashboard.sh --file-view PATH view one file
  bash scripts/dashboard.sh --file-delete PATH | --file-move SRC DEST | --file-append PATH
  bash scripts/dashboard.sh --install-shell  add the dashboard to ~/.bashrc
  bash scripts/dashboard.sh --help           this text
This script never signs, never sends a transaction and never prints a key.
EOF
}

case "${1:-}" in
  --screen) show_screen; exit $? ;;
  --menu) show_screen || true; menu_loop; exit $? ;;
  --action) shift; run_action "${1:-}" "${2:-}"; exit $? ;;
  --send-file) shift; send_file "${1:-}"; exit $? ;;
  --shared-list) list_shared; exit $? ;;
  --files) shift; file_browser "${1:-$WORKSPACES_ROOT}"; exit $? ;;
  --file-view) shift; view_file "${1:-}"; exit $? ;;
  --file-delete) shift; guarded_delete "${1:-}"; exit $? ;;
  --file-move) shift; guarded_move "${1:-}" "${2:-}"; exit $? ;;
  --file-append) shift; guarded_append "${1:-}"; exit $? ;;
  --remote-ls) shift; remote_ls "${1:-~}"; exit $? ;;
  --remote-files) remote_files; exit $? ;;
  --remote-shell) remote_shell; exit $? ;;
  --install-shell) install_shell; exit $? ;;
  --help|-h) usage; exit 0 ;;
  "") show_screen; screen_rc=$?; if [ "$screen_rc" -ne 0 ]; then exit "$screen_rc"; fi; menu_loop; exit $? ;;
  *) printf 'Unknown option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
esac
