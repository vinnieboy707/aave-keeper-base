// PURPOSE: Operator script that runs vocabulary canon check for aave-keeper-base.
/**
 * Vocabulary canon check (m340).
 *
 *   npm run check:vocabulary
 *   tsx scripts/vocabulary-canon-check.ts --root <scratch copy>
 *   tsx scripts/vocabulary-canon-check.ts --write
 *
 * Fails when:
 *   1. a term used by docs/VOCABULARY.md, docs/GLOSSARY.md, the codebase
 *      inventory, code log levels, event names, SQL tables and columns, status
 *      and state values, gate codes, report labels, error kinds or PT time
 *      wording has no definition in docs/canon/vocabulary-2026-12-23.md;
 *   2. a definition in the canon has no occurrence in any scanned file;
 *   3. the occurrence lines, summary or skipped-file table in the canon are out
 *      of date after a file change.
 *
 * Prints the term count and each orphan. Read only unless --write is given.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { VOCABULARY_CANON_PATH, checkVocabularyCanon, parseVocabularyCanon, regenerateVocabularyCanon } from '../src/vocabulary-canon.js';

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

const root = resolve(argValue('--root') ?? process.cwd());

if (process.argv.includes('--write')) {
  const canonFile = join(root, VOCABULARY_CANON_PATH);
  const existing = parseVocabularyCanon(readFileSync(canonFile, 'utf8'));
  if (existing.problems.length > 0) {
    console.error(`vocabulary FAILED: the canon has ${existing.problems.length} structural problem(s)`);
    for (const problem of existing.problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  if (existing.terms.length === 0) {
    console.error(`vocabulary FAILED: ${VOCABULARY_CANON_PATH} has no terms; write the definitions table first`);
    process.exit(1);
  }
  const result = regenerateVocabularyCanon(root);
  console.log(
    `vocabulary canon written: ${result.termCount} terms, ${result.occurrenceCount} occurrence lines, ` +
      `${result.filesScanned} files scanned, ${result.skipped} skipped`,
  );
} else {
  const result = checkVocabularyCanon(root);
  const orphans = result.undefinedTerms.length + result.unusedDefinitions.length + result.staleTerms.length;
  if (result.ok) {
    console.log(
      `vocabulary OK: ${result.termCount} terms, ${result.filesScanned} files scanned, ${result.skipped.length} skipped, ` +
        `${result.occurrenceCount} occurrence lines, 0 orphans`,
    );
    console.log(
      `vocabulary skipped: ${result.skipped.map((item) => `${item.file} (${item.reason})`).join('; ') || 'none'}`,
    );
  } else {
    console.error(
      `vocabulary FAILED: ${result.termCount} terms, ${result.problems.length} problem(s), ${orphans} orphan(s), ` +
        `undefined=${result.undefinedTerms.length} unused=${result.unusedDefinitions.length} out-of-date=${result.staleTerms.length}`,
    );
    for (const problem of result.problems) console.error(`  - ${problem}`);
    console.error(`vocabulary skipped: ${result.skipped.map((item) => `${item.file} (${item.reason})`).join('; ') || 'none'}`);
    process.exit(1);
  }
}
