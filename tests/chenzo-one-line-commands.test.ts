// PURPOSE: Test file that checks chenzo one line commands.test for aave-keeper-base.
/**
 * Guard for the 7 single-line commands in
 * docs/audit/open-queue-chenzo-lines-2026-12-23.md (m320).
 *
 * Chenzo pastes each line into Termux. A paste of more than one line garbles
 * on the phone, so every documented line must stay one line, must not use a
 * line continuation or a heredoc marker, and must pass `bash -n` syntax
 * checking. The lines are never run here.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const DOC = 'docs/audit/open-queue-chenzo-lines-2026-12-23.md';
const DOC_URL = new URL('../docs/audit/open-queue-chenzo-lines-2026-12-23.md', import.meta.url);
const COMMAND_COUNT = 7;

interface DocumentedCommand {
  label: string;
  line: string;
  lineNumber: number;
}

function extractCommands(markdown: string): DocumentedCommand[] {
  const lines = markdown.split('\n');
  const commands: DocumentedCommand[] = [];
  let inBash = false;
  let label = '';
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (/^```bash\s*$/.test(line)) {
      inBash = true;
      label = '';
      for (let back = index - 1; back >= 0; back -= 1) {
        const heading = /^###\s+(Line\s+\w+)\b/.exec(lines[back] ?? '');
        if (heading !== null) {
          label = heading[1] ?? '';
          break;
        }
      }
      continue;
    }
    if (/^```\s*$/.test(line) && inBash) {
      inBash = false;
      continue;
    }
    if (!inBash || line.trim() === '') continue;
    commands.push({ label: label === '' ? `block at line ${index + 1}` : label, line, lineNumber: index + 1 });
  }
  return commands;
}

test('the m320 audit doc holds 7 one-line commands with no continuation or heredoc', () => {
  const commands = extractCommands(readFileSync(DOC_URL, 'utf8'));
  assert.equal(
    commands.length,
    COMMAND_COUNT,
    `${DOC} must hold exactly ${COMMAND_COUNT} one-line bash commands; found ${commands.length} (a split line or a new block changes this number)`,
  );
  for (const command of commands) {
    assert.equal(
      command.line.includes('\r'),
      false,
      `${DOC}:${command.lineNumber} (${command.label}) must not contain a carriage return`,
    );
    assert.equal(
      /\\\s*$/.test(command.line),
      false,
      `${DOC}:${command.lineNumber} (${command.label}) ends with a backslash line continuation; paste one line instead`,
    );
    assert.equal(
      command.line.includes('<<'),
      false,
      `${DOC}:${command.lineNumber} (${command.label}) contains a heredoc marker <<; paste one line instead`,
    );
  }
});

test('all 7 documented commands pass bash -n syntax checking', () => {
  const commands = extractCommands(readFileSync(DOC_URL, 'utf8'));
  assert.equal(commands.length, COMMAND_COUNT, `${DOC} must hold exactly ${COMMAND_COUNT} one-line bash commands`);
  const dir = mkdtempSync(join(tmpdir(), 'm320-one-line-'));
  try {
    for (const command of commands) {
      const file = join(dir, `${command.label.replace(/\s+/g, '-')}.sh`);
      writeFileSync(file, `${command.line}\n`);
      const result = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
      assert.equal(
        result.status,
        0,
        `${DOC}:${command.lineNumber} (${command.label}) has a bash syntax error: ${result.stderr ?? result.stdout ?? ''}`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
