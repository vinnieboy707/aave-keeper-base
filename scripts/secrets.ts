/**
 * Two commands, one resolver.
 *
 *   npm run env:init                       the project .env and the user-level file
 *   npm run secrets:import -- <path>       merge an exported file into the user file
 *
 * Both print paths, modes and key names. Neither prints a value: the import
 * report is built from names the merge already returns, and the bootstrap only
 * copies commented templates, so there is nothing secret in its output to leak.
 */
import { initializeSecrets, importSecrets, SECRET_FILE_MODE, userSecretsPath } from '../src/secrets.js';

const MODE = SECRET_FILE_MODE.toString(8);

function init(): void {
  const result = initializeSecrets();
  console.log(
    `project .env         ${result.projectFile} — ${
      result.projectCreated ? 'created from .env.example, every secret still commented out' : 'already exists, left untouched'
    }`,
  );
  console.log(
    `user secrets file    ${result.userFile} — ${
      result.userCreated ? 'created from .env.example, every value commented out' : 'already exists, left untouched'
    }`,
  );
  console.log(`                     mode ${MODE}, ${result.documentedKeys} keys documented`);
  console.log(`precedence           environment > user file > .env > .env.example`);
  console.log('');
  console.log('Fill the user file once. Every clone on this machine reads it automatically,');
  console.log('and it lives outside every checkout, so git never asks for it and cannot commit it.');
  console.log(`next: set PRIVATE_KEY or KEYSTORE_FILE in ${userSecretsPath()}, then \`npm run status\`.`);
}

function importFrom(source: string | undefined): void {
  if (source === undefined || source.trim() === '') {
    console.error('usage: npm run secrets:import -- <path-to-env-file>');
    process.exitCode = 1;
    return;
  }
  const summary = importSecrets({ source });
  const touched = summary.added.length + summary.changed.length;
  console.log(`merged ${touched} key(s) into ${summary.target} (mode ${MODE}); values were not printed.`);
  if (summary.added.length > 0) console.log(`  added:     ${summary.added.join(', ')}`);
  if (summary.changed.length > 0) console.log(`  changed:   ${summary.changed.join(', ')}`);
  if (summary.unchanged > 0) console.log(`  unchanged: ${summary.unchanged}`);
  if (summary.backupFile !== undefined) {
    console.log(`  backup:    ${summary.backupFile} (mode ${MODE})`);
  }
}

const [command, ...args] = process.argv.slice(2);

try {
  if (command === 'init') init();
  else if (command === 'import') importFrom(args[0]);
  else {
    console.error('usage: npm run env:init  |  npm run secrets:import -- <path-to-env-file>');
    process.exitCode = 1;
  }
} catch (err) {
  // strict: the reason names the file or the key, never the value.
  console.error(`secrets: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
