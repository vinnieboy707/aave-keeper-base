#!/usr/bin/env node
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
 * The module exports the same scanner to scripts/docs-check.mjs. Run it alone
 * with `npm run check:commands`; it exits 1 and prints file:line for each break.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

export const COMMAND_LANGUAGES = new Set(['bash', 'sh', 'shell', 'zsh', 'console']);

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
    });
  }
  return { failures, blocks };
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const root = process.cwd();
  const files = docFiles(root);
  const { failures, blocks } = checkCommandLines(files, root);
  if (failures.length > 0) {
    console.error(`phone command lint failed: ${failures.length} problem(s)\n`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(
    `phone commands OK: ${blocks} command block(s) in ${files.length} document(s); every line is single-line with no heredoc or !`,
  );
}
