// PURPOSE: Pure parser for docs/ROLLBACK.md.
/**
 * Pure parser for docs/ROLLBACK.md.
 *
 * Every deploy path in the repository needs one row in docs/ROLLBACK.md with
 * one exact rollback command in backticks. Kept in plain ESM so
 * `tests/rollback-lines.test.ts` can prove both a missing row and an empty
 * command fail, and that the shipped page covers every deploy path.
 */

/**
 * Parse the rollback table rows. A row's first cell is a backticked path, the
 * second cell says what the path deploys, and the third cell holds the exact
 * rollback command in backticks.
 */
export function parseRollbackRows(docText) {
  const rows = new Map();
  const lines = typeof docText === 'string' ? docText.split(/\r?\n/) : [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const first = cells[0] ?? '';
    const pathMatch = /^`([^`]+)`$/.exec(first);
    if (pathMatch === null) continue;
    const path = pathMatch[1];
    const rollbackCell = cells[2] ?? '';
    const commandMatch = /`([^`]+)`/.exec(rollbackCell);
    rows.set(path, {
      path,
      what: cells[1] ?? '',
      rollback: rollbackCell,
      command: commandMatch === null ? undefined : commandMatch[1],
    });
  }
  return rows;
}

/**
 * Check that every given deploy path has a row with a non-empty exact rollback
 * command in backticks. A missing row or a row with no command is a problem.
 */
export function validateRollbackDoc(docText, paths) {
  const rows = parseRollbackRows(docText);
  const problems = [];
  for (const path of paths) {
    const row = rows.get(path);
    if (row === undefined) {
      problems.push(`deploy path ${path} has no rollback row in docs/ROLLBACK.md`);
      continue;
    }
    if (row.command === undefined || row.command.trim() === '') {
      problems.push(`deploy path ${path} has no exact rollback command in backticks`);
    }
  }
  return { ok: problems.length === 0, problems, rows };
}
