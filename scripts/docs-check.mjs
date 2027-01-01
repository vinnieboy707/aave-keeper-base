#!/usr/bin/env node
// PURPOSE: Operator script that runs docs check for aave-keeper-base.
/**
 * Documentation lint: the parts of a doc that a program can prove.
 *
 * Docs are code here (docs/INDEX.md says so), but the existing gates only check
 * that a document is linked and that generated registers are fresh. They cannot
 * see a dead relative link, a heading that skips a level, an unclosed fence, a
 * fence with no language, an anchor that no longer exists, or a `npm run` line
 * naming a script that was deleted. Those are the failures that make docs rot.
 *
 * Rules, all hard failures:
 *
 *   1. Exactly one H1, and it is the first non-blank line.
 *   2. Heading levels never skip (h1 → h3).
 *   3. Fenced code blocks are closed and every opening fence names a language.
 *   4. Every relative link resolves, and a `file.md#anchor` link's anchor exists
 *      in that file (GitHub-style slug).
 *   5. No `http://` link; https or a relative path only.
 *   6. Every `npm run <script>` reference exists in package.json.
 *   7. LF endings, a final newline, no trailing whitespace outside fences.
 *   8. docs/RUNBOOK.md names the phone persistence files and the repair module.
 *   9. The audit resolution page never lists a closed finding as open.
 *  10. Every deploy step in docs/POLICY.md names its rollback line.
 *  11. Every keeper subcommand is named in docs/RUNBOOK.md and docs/CHANGELOG.md.
 *  12. Every npm script name in package.json is named in docs/RUNBOOK.md.
 *  13. Every fenced command block in the docs is a single-line phone command:
 *      no trailing backslash continuation, no heredoc `<<`, and no `!`.
 *  14. Every command block in the five machine-tagged docs has a Machine tag on
 *      the line above its fence, Termux-only commands appear only under a PHONE
 *      tag, and every deploy/termux script and Termux-only npm script starts
 *      with the Termux-only guard.
 *
 * External URLs are syntax-checked, not fetched: a CI gate must not fail because
 * a third-party site is down. Run a link checker separately for liveness.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { checkCommandLines, checkMachineTags, checkTermuxGuards, checkWakeLockBan, docFiles } from './command-line-check.mjs';

const ROOT = process.cwd();
const DOCS = join(ROOT, 'docs');
const README = join(ROOT, 'README.md');
const INDEX = join(DOCS, 'INDEX.md');
const PACKAGE = join(ROOT, 'package.json');

const AGENTS = join(ROOT, 'AGENTS.md');
const files = [
  README,
  ...(existsSync(AGENTS) ? [AGENTS] : []),
  ...readdirSync(DOCS).filter((name) => name.endsWith('.md')).sort().map((name) => join(DOCS, name)),
];
const scripts = new Set(Object.keys(JSON.parse(readFileSync(PACKAGE, 'utf8')).scripts ?? {}));
const failures = [];

function fail(file, line, message) {
  failures.push(`${posix.relative(ROOT, file)}:${line}: ${message}`);
}

/** GitHub's heading slug, near enough for our own links. */
function slug(heading) {
  return heading
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

const headings = new Map();

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');

  if (text.includes('\r')) fail(file, 1, 'CRLF line endings; this repository is LF only');
  if (!text.endsWith('\n')) fail(file, lines.length, 'no final newline');
  if (text.trim() === '') {
    fail(file, 1, 'document is empty');
    continue;
  }

  const first = lines.findIndex((line) => line.trim() !== '');
  if (first === -1 || !/^# \S/.test(lines[first] ?? '')) {
    fail(file, first + 1 || 1, 'the first non-blank line must be a single H1');
  }

  const seen = new Set();
  let inFence = false;
  let fenceStart = 0;
  let fenceMarker = '';
  let previousLevel = 0;

  lines.forEach((line, index) => {
    const number = index + 1;
    const fence = /^ {0,3}(```|~~~)(.*)$/.exec(line);
    if (fence !== null) {
      const marker = fence[1] ?? '';
      const info = (fence[2] ?? '').trim();
      if (!inFence) {
        inFence = true;
        fenceStart = number;
        fenceMarker = marker;
        if (info === '') fail(file, number, 'opening fence has no language');
      } else {
        // The closing fence must be the same marker with nothing after it.
        if (marker !== fenceMarker) fail(file, number, `closing fence ${marker} does not match opening ${fenceMarker}`);
        if (info !== '') fail(file, number, `closing fence has text after it ("${info}")`);
        inFence = false;
      }
      return;
    }
    if (inFence) return;

    if (/[ \t]+$/.test(line)) fail(file, number, 'trailing whitespace');

    const heading = /^(#{1,6})\s+(\S.*)$/.exec(line);
    if (heading !== null) {
      const level = (heading[1] ?? '').length;
      const title = heading[2] ?? '';
      if (level === 1) {
        if (seen.has('h1')) fail(file, number, 'second H1 in one document');
        seen.add('h1');
        if (number !== first + 1) fail(file, number, 'H1 must be the first line');
      }
      if (previousLevel > 0 && level > previousLevel + 1) {
        fail(file, number, `heading level jumps from h${previousLevel} to h${level}`);
      }
      previousLevel = level;
      const key = slug(title);
      const existing = headings.get(file) ?? new Set();
      if (existing.has(key)) fail(file, number, `duplicate heading slug "#${key}"`);
      existing.add(key);
      headings.set(file, existing);
    }
  });

  if (inFence) fail(file, fenceStart, 'fence opened here is never closed');
}

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  let inFence = false;

  lines.forEach((line, index) => {
    const number = index + 1;
    if (/^ {0,3}(```|~~~)/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;

    for (const match of line.matchAll(/\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[2] ?? '';
      if (target === '' || target.startsWith('#')) {
        const anchor = target.slice(1);
        if (anchor !== '' && !(headings.get(file) ?? new Set()).has(anchor)) {
          fail(file, number, `anchor "#${anchor}" does not exist in this file`);
        }
        continue;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
        if (/^http:\/\//i.test(target) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(target)) {
          fail(file, number, `insecure link "${target}"; use https`);
        }
        continue;
      }

      const hash = target.indexOf('#');
      const pathPart = hash === -1 ? target : target.slice(0, hash);
      const anchor = hash === -1 ? '' : target.slice(hash + 1);
      const resolved = pathPart.startsWith('/')
        ? join(ROOT, pathPart)
        : join(file.slice(0, file.lastIndexOf('/')), pathPart);

      if (!existsSync(resolved)) {
        fail(file, number, `link target "${target}" does not exist (${posix.relative(ROOT, resolved)})`);
        continue;
      }
      if (anchor !== '' && pathPart.endsWith('.md')) {
        if (statSync(resolved).isFile()) {
          const targetSlugs = headings.get(resolved) ?? new Set();
          if (!targetSlugs.has(anchor)) {
            fail(file, number, `anchor "#${anchor}" does not exist in ${posix.relative(ROOT, resolved)}`);
          }
        }
      }
    }

    for (const match of line.matchAll(/npm run ([\w:-]+)/g)) {
      const name = match[1] ?? '';
      if (!scripts.has(name)) fail(file, number, `npm run ${name} is not a script in package.json`);
    }
  });
}

// 9. The audit resolution page lists open findings only. A finding the source
//    audit marks closed must not stay on the page as open work.
const AUDIT_PAGE = join(DOCS, 'AUDIT-RESOLUTION.md');
const AUDIT_SOURCES = [
  join(DOCS, 'AUDIT-CANONICAL-537f581.md'),
  join(DOCS, 'AUDIT-FIVE-PROPERTIES.md'),
];

function closedFindings(file) {
  const closed = new Set();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trimStart().startsWith('|')) continue;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const id = cells[0].replace(/`/g, '').replace(/\*/g, '').trim();
    if (!/^[A-Z][A-Z0-9]*-[A-Z0-9-]+$/.test(id)) continue;
    const status = cells[1].replace(/\*/g, ' ').toLowerCase();
    if (/\bclosed\b/.test(status)) closed.add(id);
  }
  return closed;
}

const closedAudit = new Set();
for (const source of AUDIT_SOURCES) {
  if (!existsSync(source)) continue;
  for (const id of closedFindings(source)) closedAudit.add(id);
}

if (existsSync(AUDIT_PAGE)) {
  const lines = readFileSync(AUDIT_PAGE, 'utf8').split('\n');
  const rows = [];
  const closedInPage = new Set();
  let inClosedSection = false;

  lines.forEach((line, index) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading !== null) {
      inClosedSection = /^closed\b/i.test((heading[1] ?? '').trim());
      return;
    }
    if (!line.trimStart().startsWith('|')) return;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    const id = (cells[0] ?? '').replace(/`/g, '').replace(/\*/g, '').trim();
    if (!/^[A-Z][A-Z0-9]*-[A-Z0-9-]+$/.test(id)) return;
    const status = cells[2] ?? '';
    rows.push({ line: index + 1, id, status, inClosedSection });
    if (inClosedSection) closedInPage.add(id);
  });

  for (const row of rows) {
    if (closedAudit.has(row.id) && !row.inClosedSection) {
      fail(AUDIT_PAGE, row.line, `finding ${row.id} is already closed in its source audit and must not be listed as open`);
    }
    if (closedInPage.has(row.id) && !row.inClosedSection && !/^closed\b/i.test(row.status)) {
      fail(AUDIT_PAGE, row.line, `finding ${row.id} is marked closed and must not be listed as open`);
    }
  }
}

// ---- 10. the runbook names the phone persistence files and the repair module ----
const RUNBOOK = join(DOCS, 'RUNBOOK.md');
const REQUIRED_RUNBOOK_FILES = [
  'deploy/termux/install-autostart.sh',
  'deploy/termux/keeper-supervisor.sh',
  'deploy/termux/install-boot.sh',
  'src/keeper-repair.ts',
];
if (!existsSync(RUNBOOK)) {
  fail(RUNBOOK, 1, 'docs/RUNBOOK.md is missing');
} else {
  const runbook = readFileSync(RUNBOOK, 'utf8');
  for (const required of REQUIRED_RUNBOOK_FILES) {
    if (!runbook.includes(required)) fail(RUNBOOK, 1, `does not name ${required}`);
  }
}

// ---- 11. every deploy step in docs/POLICY.md names a rollback line ----
const POLICY_DOC = join(DOCS, 'POLICY.md');
if (!existsSync(POLICY_DOC)) {
  fail(POLICY_DOC, 1, 'docs/POLICY.md is missing');
} else {
  const policyLines = readFileSync(POLICY_DOC, 'utf8').split('\n');
  let inDeploySection = false;
  let inSteps = false;
  let step = null;
  const steps = [];
  const finishStep = () => {
    if (step !== null) {
      steps.push(step);
      step = null;
    }
  };

  policyLines.forEach((line, index) => {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading !== null) {
      finishStep();
      const level = (heading[1] ?? '').length;
      const title = (heading[2] ?? '').trim();
      if (level === 2) inDeploySection = /^Deploying the flash liquidator$/i.test(title);
      if (inDeploySection && level === 3) inSteps = /^Steps$/i.test(title);
      else if (level <= 3) inSteps = false;
      return;
    }
    if (!inSteps) return;
    const numbered = /^(\d+)\.\s+/.exec(line);
    if (numbered !== null) {
      finishStep();
      step = {
        number: numbered[1] ?? '',
        line: index + 1,
        hasRollback: /Rollback:/i.test(line),
      };
      return;
    }
    if (step === null) return;
    if (line.trim() === '') {
      finishStep();
      return;
    }
    if (/Rollback:/i.test(line)) step.hasRollback = true;
  });
  finishStep();

  if (steps.length === 0) {
    fail(POLICY_DOC, 1, 'no deploy steps found under "### Steps" in the deploy section');
  }
  for (const item of steps) {
    if (!item.hasRollback) fail(POLICY_DOC, item.line, `deploy step ${item.number} has no Rollback: line`);
  }
}

// ---- 11. every keeper subcommand is documented in the runbook and changelog ----
const PHONE_SOURCE = join(ROOT, 'src', 'phone-command.ts');
const CHANGELOG = join(DOCS, 'CHANGELOG.md');
if (existsSync(PHONE_SOURCE)) {
  const source = readFileSync(PHONE_SOURCE, 'utf8');
  const union = /export type KeeperSubcommand =\s*([\s\S]*?);/.exec(source);
  if (union === null) {
    fail(PHONE_SOURCE, 1, 'KeeperSubcommand union is missing');
  } else {
    const commands = [...(union[1] ?? '').matchAll(/'([a-z][a-z0-9-]*)'/g)]
      .map((match) => match[1])
      .filter((command) => command !== 'help');
    if (commands.length === 0) fail(PHONE_SOURCE, 1, 'KeeperSubcommand names no commands');
    for (const file of [RUNBOOK, CHANGELOG]) {
      if (!existsSync(file)) {
        fail(file, 1, 'required documentation file is missing');
        continue;
      }
      const text = readFileSync(file, 'utf8');
      for (const command of commands) {
        if (!new RegExp(`\\bkeeper ${command}\\b`).test(text)) {
          fail(file, 1, `does not document \`keeper ${command}\``);
        }
      }
    }
  }
}

// ---- 12. every npm script name is named in the runbook ----
if (existsSync(RUNBOOK)) {
  const runbookText = readFileSync(RUNBOOK, 'utf8');
  for (const script of [...scripts].sort()) {
    const escaped = script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!new RegExp(`(^|[^A-Za-z0-9:_-])${escaped}([^A-Za-z0-9:_-]|$)`, 'm').test(runbookText)) {
      fail(RUNBOOK, 1, `does not name npm script \`${script}\``);
    }
  }
}

// ---- 13. fenced command blocks are single-line phone commands ----
const phoneCommands = checkCommandLines(docFiles(ROOT), ROOT);
const docFileList = docFiles(ROOT);
for (const failure of phoneCommands.failures) failures.push(failure);

// ---- 14. command blocks name their machine, and Termux-only code is guarded ----
const machineTags = checkMachineTags(docFileList, ROOT);
for (const failure of machineTags.failures) failures.push(failure);
const termuxGuards = checkTermuxGuards(ROOT);
for (const failure of termuxGuards.failures) failures.push(failure);
const wakeLocks = checkWakeLockBan(ROOT);
for (const failure of wakeLocks.failures) failures.push(failure);

if (!existsSync(INDEX)) fail(INDEX, 1, 'docs/INDEX.md is missing');

if (failures.length > 0) {
  console.error(`docs lint failed: ${failures.length} problem(s)\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `docs OK: ${files.length} documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree`,
);
