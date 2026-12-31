// PURPOSE: One shared severity vocabulary for the error, success, money and decision ladders.
/**
 * One shared severity vocabulary for the error, success, money and decision ladders.
 *
 * Every ladder starts at `info` and ends at `solomon_review`. A ladder entry is a
 * trail of rungs walked in order, with no rung skipped. Every ladder ends in the
 * two shared tables `public.shared_lessons` and `public.known_issues`, so an
 * error or a win leaves a lesson with its source and read time in California
 * (America/Los_Angeles) time.
 *
 * Plain ESM so the Solomon script, the gate script and the tests share one copy.
 */

export const LADDER_END_TABLES = Object.freeze(['shared_lessons', 'known_issues']);

export const LADDER_VOCABULARY = Object.freeze({
  error: Object.freeze({
    name: 'error',
    outcome: 'loss',
    rungs: Object.freeze(['info', 'warn', 'error', 'critical', 'solomon_review']),
  }),
  success: Object.freeze({
    name: 'success',
    outcome: 'win',
    rungs: Object.freeze(['info', 'win', 'notable', 'milestone', 'solomon_review']),
  }),
  money: Object.freeze({
    name: 'money',
    outcome: 'win',
    rungs: Object.freeze(['info', 'expected', 'pending', 'confirmed', 'solomon_review']),
  }),
  decisions: Object.freeze({
    name: 'decisions',
    outcome: 'win',
    rungs: Object.freeze(['info', 'proposed', 'reviewed', 'applied', 'solomon_review']),
  }),
});

export const LADDER_NAMES = Object.freeze(Object.keys(LADDER_VOCABULARY));

export function ladderOf(name) {
  if (!Object.prototype.hasOwnProperty.call(LADDER_VOCABULARY, name)) {
    throw new Error(`ladder "${String(name)}" is not one of ${LADDER_NAMES.join(', ')}`);
  }
  return LADDER_VOCABULARY[name];
}

/** California local time, e.g. `2026-12-22 01:30:00 PST`. */
export function pacificTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error('readAt is not a valid time');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

const CALIFORNIA_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/;

/** The vocabulary itself: four ladders, each info -> ... -> solomon_review. */
export function validateLadderVocabulary(vocabulary = LADDER_VOCABULARY) {
  const errors = [];
  const seen = new Set();
  for (const key of LADDER_NAMES) {
    if (!(key in vocabulary)) {
      errors.push(`ladder ${key} is missing from the shared vocabulary`);
      continue;
    }
    const ladder = vocabulary[key];
    if (!ladder || !Array.isArray(ladder.rungs)) {
      errors.push(`ladder ${key} has no rungs`);
      continue;
    }
    if (seen.has(ladder)) errors.push(`ladder ${key} is defined twice`);
    seen.add(ladder);
    if (ladder.rungs[0] !== 'info') errors.push(`ladder ${key} must start at info, got ${String(ladder.rungs[0])}`);
    if (ladder.rungs.length < 2) errors.push(`ladder ${key} has fewer than two rungs`);
    if (ladder.rungs[ladder.rungs.length - 1] !== 'solomon_review') {
      errors.push(`ladder ${key} must end at solomon_review, got ${String(ladder.rungs[ladder.rungs.length - 1])}`);
    }
    const unique = new Set(ladder.rungs);
    if (unique.size !== ladder.rungs.length) errors.push(`ladder ${key} repeats a rung`);
  }
  for (const table of LADDER_END_TABLES) {
    if (table !== 'shared_lessons' && table !== 'known_issues') {
      errors.push(`ladder end table ${table} is not shared_lessons or known_issues`);
    }
  }
  return errors;
}

/**
 * Checks a trail against its ladder. A trail must start at info, walk every rung
 * in order with no skip, and end at solomon_review.
 */
export function validateTrail(ladderName, trail) {
  const ladder = ladderOf(ladderName);
  const errors = [];
  if (!Array.isArray(trail) || trail.length === 0) return [`ladder ${ladderName}: trail is empty`];
  if (trail[0] !== 'info') {
    errors.push(`ladder ${ladderName}: rung skipped: trail starts at ${String(trail[0])}, not info`);
  }
  let cursor = -1;
  for (const rung of trail) {
    const index = ladder.rungs.indexOf(rung);
    if (index < 0) {
      errors.push(`ladder ${ladderName}: rung ${String(rung)} is not in the ladder (${ladder.rungs.join(' -> ')})`);
      continue;
    }
    if (index === cursor) continue;
    if (index !== cursor + 1) {
      errors.push(
        `ladder ${ladderName}: rung skipped: ${cursor < 0 ? 'start' : ladder.rungs[cursor]} -> ${rung} ` +
          `(expected ${ladder.rungs[cursor + 1] ?? 'no further rung'})`,
      );
    }
    cursor = index;
  }
  if (cursor < ladder.rungs.length - 1) {
    errors.push(
      `ladder ${ladderName}: rung skipped: missing ${ladder.rungs.slice(cursor + 1).join(', ')} before solomon_review`,
    );
  }
  return errors;
}

export function nextRung(ladderName, current) {
  const ladder = ladderOf(ladderName);
  const index = current === undefined ? -1 : ladder.rungs.indexOf(current);
  return ladder.rungs[index + 1];
}

/**
 * Builds the one `public.shared_lessons` row shape for a ladder entry. The row
 * carries the source, the California read time and the two end tables.
 */
export function buildLessonRow(input) {
  const ladder = ladderOf(input.ladder);
  const trail = Array.isArray(input.trail) ? [...input.trail] : [];
  const problems = validateTrail(input.ladder, trail);
  if (problems.length > 0) throw new Error(problems.join('; '));
  for (const [label, value] of [
    ['project', input.project],
    ['cause', input.cause],
    ['lesson', input.lesson],
    ['source', input.source],
    ['readAt', input.readAt],
  ]) {
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`lesson ${label} is required`);
  }
  const outcome = input.outcome ?? ladder.outcome;
  if (outcome !== 'win' && outcome !== 'loss') throw new Error('lesson outcome must be win or loss');
  return {
    project: input.project.trim(),
    outcome,
    cause: input.cause.trim(),
    lesson: input.lesson.trim(),
    payload: {
      ladder: input.ladder,
      trail,
      end_tables: [...LADDER_END_TABLES],
      ref: input.ref ?? null,
      detail: input.detail ?? {},
    },
    source: input.source.trim(),
    read_at_pt: pacificTime(input.readAt),
  };
}

/**
 * Validates a records document for the gate:
 *   { errors: [...], records: [...], lessons: [...], known_issues: [...] }
 * Fails when an error row is dropped, when a closed error has no lesson, or
 * when a ladder rung is skipped.
 */
export function validateRecordDocument(doc) {
  const errors = [];
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return ['records document must be a JSON object'];
  const errorRows = Array.isArray(doc.errors) ? doc.errors : [];
  const records = Array.isArray(doc.records) ? doc.records : [];
  const lessons = Array.isArray(doc.lessons) ? doc.lessons : [];
  const knownIssues = Array.isArray(doc.known_issues) ? doc.known_issues : [];
  for (const key of ['errors', 'records', 'lessons', 'known_issues']) {
    if (doc[key] !== undefined && !Array.isArray(doc[key])) errors.push(`${key} must be an array`);
  }

  const recordByError = new Map();
  for (const record of records) {
    if (record === null || typeof record !== 'object') {
      errors.push('record must be an object');
      continue;
    }
    const id = String(record.error_id ?? record.id ?? '(no id)');
    if (record.status === 'dropped' || record.dropped === true) {
      errors.push(`error row dropped: ${id} has status dropped`);
    }
    if (!Object.prototype.hasOwnProperty.call(LADDER_VOCABULARY, record.ladder)) {
      errors.push(`record ${id} has unknown ladder ${String(record.ladder)}`);
    } else {
      for (const problem of validateTrail(record.ladder, record.trail)) errors.push(`record ${id}: ${problem}`);
      if (record.ladder === 'error' && record.error_id !== undefined) recordByError.set(String(record.error_id), record);
    }
    if (record.status === 'closed') {
      const ref = record.lesson_ref ?? record.id;
      const lesson = lessons.find(
        (row) =>
          row &&
          (row.ref === ref ||
            row.lesson_ref === ref ||
            row.error_id === record.error_id ||
            (record.lesson_ref !== undefined && row.ref === record.lesson_ref)),
      );
      if (lesson === undefined) {
        errors.push(`lesson missing for closed error: ${id} (ref ${String(ref)}) has no shared_lessons row`);
      }
      const signature = record.known_issue_signature ?? record.signature;
      if (signature !== undefined) {
        const issue = knownIssues.find((row) => row && row.signature === signature);
        if (issue === undefined) {
          errors.push(`known issue missing for closed error: ${id} (signature ${String(signature)}) has no known_issues row`);
        }
      }
    }
  }

  for (const row of errorRows) {
    if (row === null || typeof row !== 'object' || row.id === undefined) {
      errors.push('error row has no id');
      continue;
    }
    const record = recordByError.get(String(row.id));
    if (record === undefined) {
      errors.push(`error row dropped: error ${String(row.id)} has no ladder record`);
    }
  }

  for (const lesson of lessons) {
    if (lesson === null || typeof lesson !== 'object') {
      errors.push('lesson must be an object');
      continue;
    }
    for (const field of ['cause', 'lesson', 'source']) {
      if (typeof lesson[field] !== 'string' || lesson[field].trim() === '') {
        errors.push(`lesson ${String(lesson.ref ?? lesson.error_id ?? '?')} has no ${field}`);
      }
    }
    if (typeof lesson.read_at_pt !== 'string' || !CALIFORNIA_TIME.test(lesson.read_at_pt)) {
      errors.push(`lesson ${String(lesson.ref ?? lesson.error_id ?? '?')} read_at_pt is not California time (PST or PDT)`);
    }
    const ends = lesson.payload && Array.isArray(lesson.payload.end_tables) ? lesson.payload.end_tables : [];
    for (const table of LADDER_END_TABLES) {
      if (!ends.includes(table)) {
        errors.push(`lesson ${String(lesson.ref ?? lesson.error_id ?? '?')} does not end in ${table}`);
      }
    }
  }
  return errors;
}
