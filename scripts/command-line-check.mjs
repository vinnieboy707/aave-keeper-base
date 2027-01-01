#!/usr/bin/env node
// PURPOSE: Operator script that runs command line check for aave-keeper-base.
/**
 * Phone command-line lint: every fenced command block in the docs is one line
 * that Chenzo can paste into Termux.
 *
 * Termux collapses a multi-line paste, and bash history expansion turns a `!`
 * into a command from the history. So each line inside a fenced shell block
 * must have:
 *
 *   1. no trailing backslash line continuation;
 *   2. no heredoc `<<`;
 *   3. no `!` anywhere.
 *
 * Command fence languages are bash, sh, shell, zsh and console. Output blocks
 * such as text, json or ts are not commands and are not checked.
 *
 * The same gate also enforces the machine rule:
 *
 *   4. every command block in docs/START-HERE.md, docs/PHONE-COMPLETE-STEPS.md,
 *      docs/FREEBUFF-CLI.md, docs/REBUILD.md and docs/TERMUX.md has one
 *      Machine tag on the line above it: PHONE (Termux), LAPTOP (Ubuntu
 *      Terminal) or BOTH (same command on either);
 *   5. pkg install or termux-api appears only under a PHONE tag;
 *   6. every script under deploy/termux/ and every npm script that uses pkg or
 *      termux-api starts with the Termux-only guard that prints the exact
 *      phone-only message and exits non-zero;
 *   7. no command block in the docs, no file under deploy/, scripts/, src/ or
 *      .github/workflows/, and no npm script calls or installs a wake lock:
 *      the Termux wake lock was removed as worthless and must not come back.
 *
 * The module exports the scanners to scripts/docs-check.mjs. Run it alone with
 * `npm run check:commands`; it exits 1 and prints file:line for each break.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

export const COMMAND_LANGUAGES = new Set(['bash', 'sh', 'shell', 'zsh', 'console']);

export const TERMUX_ONLY_MESSAGE =
  'This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md.';

export const MACHINE_TAGS = [
  'Machine: PHONE (Termux)',
  'Machine: LAPTOP (Ubuntu Terminal)',
  'Machine: BOTH (same command on either)',
];

export const MACHINE_TAGGED_DOCS = [
  'docs/START-HERE.md',
  'docs/PHONE-COMPLETE-STEPS.md',
  'docs/FREEBUFF-CLI.md',
  'docs/REBUILD.md',
  'docs/TERMUX.md',
];

/** A wake lock call, install or schedule is forbidden everywhere in code. */
const WAKE_LOCK_COMMAND = /\btermux-wake-(?:un)?lock\b|\bwake[-_ ]?lock\b/i;
const WAKE_LOCK_SCAN_DIRS = ['deploy', 'scripts', 'src', '.github/workflows', 'cloud-brain'];
const WAKE_LOCK_SCAN_EXTENSIONS = /\.(?:sh|bash|ts|mjs|cjs|js|json|ya?ml)$/i;
const WAKE_LOCK_SCAN_SKIP = new Set(['scripts/command-line-check.mjs']);

/** Every markdown document that can hold a command: README, AGENTS and docs/. */
export function docFiles(root) {
  const files = [];
  for (const name of ['README.md', 'AGENTS.md']) {
    if (existsSync(join(root, name))) files.push(join(root, name));
  }
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) files.push(full);
    }
  };
  walk(join(root, 'docs'));
  return files;
}

/**
 * Check fenced command blocks in the given markdown files.
 * Returns every break as `path:line: message` plus the count of command blocks.
 */
export function checkCommandLines(files, root = process.cwd()) {
  const failures = [];
  let blocks = 0;
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n');
    let inFence = false;
    let marker = '';
    let commandBlock = false;
    lines.forEach((line, index) => {
      const fence = /^ {0,3}(```+|~~~+)(.*)$/.exec(line);
      if (fence !== null) {
        const found = (fence[1] ?? '').charAt(0);
        if (!inFence) {
          inFence = true;
          marker = found;
          const language = ((fence[2] ?? '').trim().split(/\s+/)[0] ?? '').toLowerCase();
          commandBlock = COMMAND_LANGUAGES.has(language);
          if (commandBlock) blocks += 1;
        } else if (found === marker) {
          inFence = false;
        }
        return;
      }
      if (!inFence || !commandBlock) return;
      const where = `${posix.relative(root, file)}:${index + 1}`;
      if (/\\\s*$/.test(line)) {
        failures.push(`${where}: line ends with a backslash continuation; paste the command on one line`);
      }
      if (line.includes('<<')) {
        failures.push(`${where}: heredoc \`<<\` in a phone command; paste one line instead`);
      }
      if (line.includes('!')) {
        failures.push(`${where}: \`!\` in a phone command; Termux history expansion breaks it`);
      }
      const wakeLock = WAKE_LOCK_COMMAND.exec(line);
      if (wakeLock !== null) {
        failures.push(
          `${where}: wake lock command "${wakeLock[0]}" is forbidden; the wake lock was removed as worthless`,
        );
      }
    });
  }
  return { failures, blocks };
}

/** Termux-only tools that may never sit under a LAPTOP or BOTH tag. */
const TERMUX_ONLY_COMMAND = /\bpkg install\b|\btermux-api\b/;

/**
 * Rule 4 and 5: every command block in the five machine-tagged docs has one
 * Machine tag on the line above its opening fence, and Termux-only commands
 * appear only under the PHONE tag.
 */
export function checkMachineTags(files, root = process.cwd()) {
  const failures = [];
  let blocks = 0;
  for (const file of files) {
    const rel = posix.relative(root, file).split('\\').join('/');
    if (!MACHINE_TAGGED_DOCS.includes(rel)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    let inFence = false;
    let marker = '';
    let commandBlock = false;
    let tag = '';
    let tagLine = 0;
    let tagReported = false;
    lines.forEach((line, index) => {
      const fence = /^ {0,3}(```+|~~~+)(.*)$/.exec(line);
      if (fence !== null) {
        const found = (fence[1] ?? '').charAt(0);
        if (!inFence) {
          inFence = true;
          marker = found;
          const language = ((fence[2] ?? '').trim().split(/\s+/)[0] ?? '').toLowerCase();
          commandBlock = COMMAND_LANGUAGES.has(language);
          if (commandBlock) {
            blocks += 1;
            const above = (lines[index - 1] ?? '').trim();
            tag = MACHINE_TAGS.includes(above) ? above : '';
            // The tag line sits directly above the fence; its 1-based line
            // number equals the fence's 0-based index.
            tagLine = index;
            tagReported = false;
            if (tag === '') {
              failures.push(
                `${rel}:${index + 1}: command block has no Machine tag on the line above; use one of: ${MACHINE_TAGS.join(', ')}`,
              );
            }
          }
        } else if (found === marker) {
          inFence = false;
          commandBlock = false;
        }
        return;
      }
      if (!inFence || !commandBlock) return;
      if (tag !== '' && tag !== MACHINE_TAGS[0] && !tagReported) {
        const match = TERMUX_ONLY_COMMAND.exec(line);
        if (match !== null) {
          tagReported = true;
          failures.push(
            `${rel}:${index + 1}: command block tagged "${tag}" (line ${tagLine}) uses Termux-only "${match[0]}"; use "Machine: PHONE (Termux)"`,
          );
        }
      }
    });
  }
  return { failures, blocks };
}

/**
 * Rule 6: every script under deploy/termux/ starts with the Termux-only guard,
 * and every npm script that uses pkg or termux-api starts with the same guard.
 */
export function checkTermuxGuards(root = process.cwd()) {
  const failures = [];
  let scripts = 0;
  const dir = join(root, 'deploy', 'termux');
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.sh')).sort()) {
      scripts += 1;
      const rel = `deploy/termux/${name}`;
      const text = readFileSync(join(dir, name), 'utf8');
      const lines = text.split('\n');
      const firstCode = lines.findIndex((line) => {
        const trimmed = line.trim();
        return trimmed !== '' && !trimmed.startsWith('#') && !/^set\s/.test(trimmed);
      });
      const guardLine = lines.findIndex((line) => line.includes('TERMUX_VERSION'));
      const firstCodeText = firstCode === -1 ? '' : (lines[firstCode] ?? '').trim();
      const guardIsFirst = guardLine !== -1 && firstCode !== -1 && guardLine === firstCode && firstCodeText.startsWith('if ');
      const hasGuard =
        guardIsFirst &&
        text.includes(TERMUX_ONLY_MESSAGE) &&
        text.includes('TERMUX_VERSION') &&
        text.includes('com.termux') &&
        text.includes('exit 1');
      if (!hasGuard) {
        failures.push(
          `${rel}: missing the first Termux-only guard; it must start with the TERMUX_VERSION or com.termux check that prints "${TERMUX_ONLY_MESSAGE}" and exits non-zero`,
        );
      }
    }
  }

  const pkgPath = join(root, 'package.json');
  if (existsSync(pkgPath)) {
    let scriptsMap = {};
    try {
      const parsed = JSON.parse(readFileSync(pkgPath, 'utf8'));
      scriptsMap = parsed !== null && typeof parsed === 'object' && parsed.scripts !== null && typeof parsed.scripts === 'object'
        ? parsed.scripts
        : {};
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`package.json: cannot read scripts: ${message}`);
      console.error(`package.json: cannot read scripts: ${message}`);
    }
    const termuxNpm = /(?:^|[;&|(\s])pkg\s+(?:install|update)\b|\btermux-api\b/;
    for (const [name, value] of Object.entries(scriptsMap)) {
      if (typeof value !== 'string') continue;
      const useIndex = value.search(termuxNpm);
      if (useIndex === -1) continue;
      const guardIndex = value.indexOf('TERMUX_VERSION');
      const guarded =
        guardIndex !== -1 &&
        guardIndex < useIndex &&
        value.includes('com.termux') &&
        value.includes(TERMUX_ONLY_MESSAGE) &&
        value.includes('exit 1');
      if (!guarded) {
        failures.push(
          `package.json scripts.${name}: uses a Termux-only command first and needs the same Termux-only guard that prints "${TERMUX_ONLY_MESSAGE}" and exits non-zero`,
        );
      }
    }
  }
  return { failures, scripts };
}

function walkScriptFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkScriptFiles(full, out);
    else out.push(full);
  }
  return out;
}

/**
 * Rule 7: no script, source file or npm script may call, install or schedule a
 * wake lock. The Termux wake lock is removed as worthless.
 */
export function checkWakeLockBan(root = process.cwd()) {
  const failures = [];
  let files = 0;
  for (const dir of WAKE_LOCK_SCAN_DIRS) {
    for (const file of walkScriptFiles(join(root, ...dir.split('/')))) {
      const rel = posix.relative(root, file).split('\\').join('/');
      if (WAKE_LOCK_SCAN_SKIP.has(rel) || !WAKE_LOCK_SCAN_EXTENSIONS.test(rel)) continue;
      files += 1;
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, index) => {
        const match = WAKE_LOCK_COMMAND.exec(line);
        if (match === null) return;
        failures.push(
          `${rel}:${index + 1}: wake lock "${match[0]}" is forbidden; the wake lock was removed as worthless`,
        );
      });
    }
  }
  const pkgPath = join(root, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(readFileSync(pkgPath, 'utf8'));
      const scriptsMap = parsed !== null && typeof parsed === 'object' && parsed.scripts !== null && typeof parsed.scripts === 'object'
        ? parsed.scripts
        : {};
      for (const [name, value] of Object.entries(scriptsMap)) {
        if (typeof value !== 'string') continue;
        const match = WAKE_LOCK_COMMAND.exec(value);
        if (match === null) continue;
        failures.push(
          `package.json scripts.${name}: wake lock "${match[0]}" is forbidden; the wake lock was removed as worthless`,
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`package.json: cannot read scripts: ${message}`);
    }
  }
  return { failures, files };
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const root = process.cwd();
  const files = docFiles(root);
  const commands = checkCommandLines(files, root);
  const tags = checkMachineTags(files, root);
  const guards = checkTermuxGuards(root);
  const wakeLocks = checkWakeLockBan(root);
  const failures = [...commands.failures, ...tags.failures, ...guards.failures, ...wakeLocks.failures];
  if (failures.length > 0) {
    console.error(`phone command lint failed: ${failures.length} problem(s)\n`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(
    `phone commands OK: ${commands.blocks} command block(s) in ${files.length} document(s); every line is single-line with no heredoc or !; ${tags.blocks} machine-tagged block(s) valid; ${guards.scripts} Termux-guarded script(s); ${wakeLocks.files} script file(s) free of a wake lock`,
  );
}
