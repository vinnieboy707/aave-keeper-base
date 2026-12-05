/**
 * Creates `.env` from `.env.example` when it does not exist yet.
 *
 *   npm run env:init
 *
 * Deliberate limits:
 *   - it never overwrites an existing `.env`, so it cannot destroy a key you
 *     already pasted in;
 *   - it copies the example verbatim, which means every secret stays commented
 *     out. Nothing is generated, guessed or printed;
 *   - `.env` is gitignored, so the file it creates cannot be committed.
 *
 * Secrets belong in Settings -> Project settings -> Secrets, or in this file on
 * your own machine. They never belong in chat, in a command, or in the repo.
 */
import { chmodSync, copyFileSync, existsSync, statSync } from 'node:fs';

const TARGET = '.env';
const EXAMPLE = '.env.example';

if (existsSync(TARGET)) {
  // Repair permissions rather than overwriting: the file may hold the only copy
  // of the key. A group/world-readable secret file is the exposure, not the
  // contents, so tightening the mode is safe to do automatically.
  const mode = statSync(TARGET).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    chmodSync(TARGET, 0o600);
    console.log(`${TARGET} was mode ${mode.toString(8)}; tightened to 600 (another local user could read the key).`);
  }
  console.log(`${TARGET} already exists — left untouched. Set PRIVATE_KEY in it, then run \`npm run ready\`.`);
  console.log('It is gitignored; never commit it or paste its contents into chat.');
  process.exit(0);
}

if (!existsSync(EXAMPLE)) {
  console.error(`${EXAMPLE} is missing, so there is nothing to copy. Restore it from the repo before running this.`);
  process.exit(1);
}

copyFileSync(EXAMPLE, TARGET);
// Created owner-only from the first byte: a key is pasted into this file within
// minutes, and the default 644 would expose it to every local user.
chmodSync(TARGET, 0o600);
console.log(`created ${TARGET} from ${EXAMPLE} (mode 600, no secrets written, DRY_RUN=true)`);
console.log('next: set PRIVATE_KEY in it (or in Settings -> Project settings -> Secrets), then `npm run ready`.');
