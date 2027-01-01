// PURPOSE: Vocabulary canon (m340): one list of the terms this repository uses, each.
/**
 * Vocabulary canon (m340): one list of the terms this repository uses, each
 * with its exact definition, its source, and every line where it occurs.
 *
 * The canon lives in `docs/canon/vocabulary-2026-12-23.md` and is checked by
 * `npm run check:vocabulary` (`scripts/vocabulary-canon-check.ts`). This module
 * holds the parser, the scanner and the extractors so the check, the writer and
 * the tests share one copy.
 *
 * Three failures are hard failures:
 *   1. a term used in the vocabulary sources, the code vocabulary, a SQL table
 *      or column, a gate name or a time-zone wording has no definition;
 *   2. a definition in the canon has no occurrence in any scanned file;
 *   3. the occurrence lines recorded in the canon differ from a fresh scan.
 *
 * Read only: loads files and writes nothing (the writer is the CLI `--write`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const VOCABULARY_CANON_PATH = 'docs/canon/vocabulary-2026-12-23.md';

export const VOCABULARY_CATEGORIES = [
  'shared-vocabulary',
  'code-identifier',
  'log-level',
  'event-name',
  'table-name',
  'column-name',
  'status-value',
  'gate-code',
  'report-label',
  'error-kind',
  'pt-time',
] as const;

export type VocabularyCategory = (typeof VOCABULARY_CATEGORIES)[number];

/** Clauses the strict definition of "complete" must carry; enforced by check:vocabulary. */
export const COMPLETE_DEFINITION_CLAUSES: readonly { name: string; pattern: RegExp }[] = [
  { name: 'exit 0', pattern: /\bexited?\s+0\b/i },
  { name: 'every test passed', pattern: /\b(?:every|all)\s+tests?\s+(?:pass(?:ed|es)?|ok|green)\b/i },
  { name: 'strict lint', pattern: /\bstrict\s+lint\b/i },
  { name: 'strict TypeScript', pattern: /\bstrict\s+typescript\b/i },
  { name: 'strict Python', pattern: /\bstrict\s+python\b/i },
];

export interface VocabularyTerm {
  id: string;
  term: string;
  category: string;
  definition: string;
  source: string;
  occurrences: string[];
}

export interface SkippedFile {
  file: string;
  reason: string;
}

export interface CanonHeader {
  terms: number | null;
  filesScanned: number | null;
  filesSkipped: number | null;
  occurrenceLines: number | null;
}

export interface ParsedCanon {
  terms: VocabularyTerm[];
  header: CanonHeader;
  skipped: SkippedFile[];
  problems: string[];
}

export interface ScannedRepo {
  files: { path: string; text: string }[];
  skipped: SkippedFile[];
}

export interface UsedTerm {
  term: string;
  category: string;
  where: string;
}

export interface UsedVocabulary {
  terms: UsedTerm[];
  glossaryLabels: { label: string; where: string }[];
  inventoryRows: { index: number; term: string }[];
  vocabularyRows: number;
}

export interface VocabularyCheckResult {
  ok: boolean;
  termCount: number;
  occurrenceCount: number;
  filesScanned: number;
  skipped: SkippedFile[];
  problems: string[];
  undefinedTerms: string[];
  unusedDefinitions: string[];
  staleTerms: string[];
  headerMatches: boolean;
}

const SKIPPED_REASON_CANON = 'this canon index itself (the generated occurrence list would be self-referential)';

function unescapeCell(text: string): string {
  return text.replaceAll('\\|', '|');
}

function escapeCell(text: string): string {
  return text.replaceAll('|', '/').replace(/\s+/g, ' ').trim();
}

/** Split a Markdown table row into trimmed cells. */
function tableCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;
  const cells: string[] = [];
  let current = '';
  for (let i = 1; i < trimmed.length - 1; i += 1) {
    const ch = trimmed[i] ?? '';
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '\\|';
      i += 1;
    } else if (ch === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells.map(unescapeCell);
}

/** Parse the canon Markdown. Reports every structural problem it sees. */
export function parseVocabularyCanon(markdown: string): ParsedCanon {
  const problems: string[] = [];
  const lines = markdown.split('\n');
  const terms: VocabularyTerm[] = [];
  const header: CanonHeader = { terms: null, filesScanned: null, filesSkipped: null, occurrenceLines: null };
  const skipped: SkippedFile[] = [];
  const occurrences = new Map<string, string[]>();
  const blockTerm = new Map<string, string>();
  const seenIds = new Set<string>();
  const seenTerms = new Set<string>();

  let section = '';
  for (const line of lines) {
    const heading = /^##\s+(.*)$/.exec(line.trim());
    if (heading !== null) {
      section = (heading[1] ?? '').trim().toLowerCase();
      continue;
    }
    if (section === 'summary') {
      const summary = /^-\s+(Terms|Files scanned|Files skipped|Occurrence lines):\s*(\d+)\s*$/.exec(line.trim());
      if (summary !== null) {
        const value = Number(summary[2]);
        const key = summary[1] ?? '';
        if (key === 'Terms') header.terms = value;
        else if (key === 'Files scanned') header.filesScanned = value;
        else if (key === 'Files skipped') header.filesSkipped = value;
        else if (key === 'Occurrence lines') header.occurrenceLines = value;
      }
      continue;
    }
    if (section === 'terms') {
      const cells = tableCells(line);
      if (cells === null || cells.length !== 5) continue;
      if (cells[0] === 'ID' || cells[0]?.startsWith('---')) continue;
      const id = (cells[0] ?? '').replace(/`/g, '').trim();
      const termCell = cells[1] ?? '';
      const match = /^`(.*)`$/.exec(termCell);
      const term = match === null ? termCell.replace(/`/g, '') : (match[1] ?? '');
      const category = (cells[2] ?? '').replace(/`/g, '').trim();
      const definition = cells[3] ?? '';
      const source = cells[4] ?? '';
      if (id === '') problems.push('a terms row has no ID');
      if (term === '') problems.push(`term row ${id || '(no id)'} has no term`);
      if (seenIds.has(id)) problems.push(`duplicate term ID ${id}`);
      if (seenTerms.has(term)) problems.push(`duplicate term "${term}"`);
      seenIds.add(id);
      seenTerms.add(term);
      if (definition === '') problems.push(`term "${term}" has no definition`);
      if (source === '') problems.push(`term "${term}" has no source`);
      if (!(VOCABULARY_CATEGORIES as readonly string[]).includes(category)) {
        problems.push(`term "${term}" has unknown category "${category}"`);
      }
      terms.push({ id, term, category, definition, source, occurrences: [] });
      continue;
    }
    if (section === 'files skipped') {
      const cells = tableCells(line);
      if (cells === null || cells.length !== 2) continue;
      if (cells[0] === 'File' || cells[0]?.startsWith('---')) continue;
      skipped.push({ file: (cells[0] ?? '').replace(/`/g, '').trim(), reason: cells[1] ?? '' });
      continue;
    }
  }

  // Occurrences are parsed by a second walk because each block has its own heading.
  let currentId = '';
  let currentTerm = '';
  let inBlock = false;
  for (const line of lines) {
    if (!inBlock) {
      const block = /^###\s+(V\d+)\s+`([^`]+)`\s*$/.exec(line.trim());
      if (block !== null) {
        currentId = block[1] ?? '';
        currentTerm = block[2] ?? '';
        if (!seenIds.has(currentId)) problems.push(`occurrence block ${currentId} has no terms row`);
        if (blockTerm.has(currentId)) problems.push(`duplicate occurrence block ${currentId}`);
        blockTerm.set(currentId, currentTerm);
        continue;
      }
      if (currentId !== '' && line.trim() === '```text') {
        inBlock = true;
        continue;
      }
      if (/^##\s+/.test(line)) currentId = '';
      continue;
    }
    if (line.trim() === '```') {
      inBlock = false;
      currentId = '';
      continue;
    }
    if (line.trim() !== '') {
      const list = occurrences.get(currentTerm) ?? [];
      list.push(line.trim());
      occurrences.set(currentTerm, list);
    }
  }
  if (inBlock) problems.push(`occurrence block ${currentId} is never closed`);

  for (const term of terms) {
    const list = occurrences.get(term.term);
    if (list === undefined) {
      problems.push(`term "${term.term}" (${term.id}) has no occurrence block`);
      term.occurrences = [];
    } else {
      term.occurrences = list;
    }
  }
  for (const [id, term] of blockTerm) {
    const row = terms.find((entry) => entry.id === id);
    if (row !== undefined && row.term !== term) {
      problems.push(`occurrence block ${id} names "${term}" but the terms row says "${row.term}"`);
    }
  }

  return { terms, header, skipped, problems };
}

/** The boundary regex for one term, used only by the phrase scanner and tests. */
export function termRegex(term: string): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pre = /^[A-Za-z0-9_]/.test(term) ? '(?<![A-Za-z0-9_])' : '';
  const post = /[A-Za-z0-9_]$/.test(term) ? '(?![A-Za-z0-9_])' : '';
  return new RegExp(`${pre}${escaped}${post}`);
}

/** List every tracked repository file when git is available, otherwise walk. */
export function listRepoPaths(root: string): string[] {
  if (existsSync(join(root, '.git'))) {
    try {
      const out = execFileSync('git', ['-C', root, 'ls-files', '-z'], {
        encoding: 'utf8',
        maxBuffer: 128 * 1024 * 1024,
      });
      return out
        .split('\0')
        .filter((path) => path !== '')
        .sort();
  } catch {
      // strict: git ls-files failed (a copy or a damaged index); fall through to the filesystem walk
    }
  }
  const paths: string[] = [];
  const skipDirs = new Set([
    '.git',
    'node_modules',
    'dist',
    'state',
    'logs',
    'out',
    '.tools',
    '.wrangler',
    '.dry-run',
    '.council',
    'coverage',
  ]);
  const walk = (rel: string): void => {
    const full = rel === '' ? root : join(root, rel);
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        if (rel === 'contracts' && ['out', 'cache', 'build'].includes(entry.name)) continue;
        walk(rel === '' ? entry.name : `${rel}/${entry.name}`);
      } else if (entry.isFile()) {
        paths.push(rel === '' ? entry.name : `${rel}/${entry.name}`);
      }
    }
  };
  walk('');
  return paths.sort();
}

/** Read every text file in the repo and list the skipped ones with the reason. */
export function listRepoTextFiles(root: string): ScannedRepo {
  const files: { path: string; text: string }[] = [];
  const skipped: SkippedFile[] = [];
  for (const path of listRepoPaths(root)) {
    if (path === VOCABULARY_CANON_PATH) {
      skipped.push({ file: path, reason: SKIPPED_REASON_CANON });
      continue;
    }
    let buffer: Buffer;
    try {
      buffer = readFileSync(join(root, path));
    } catch {
      skipped.push({ file: path, reason: 'unreadable file' });
      continue;
    }
    if (buffer.includes(0)) {
      skipped.push({ file: path, reason: `binary file (${buffer.length} bytes, NUL byte present)` });
      continue;
    }
    files.push({ path, text: buffer.toString('utf8') });
  }
  return { files, skipped };
}

/**
 * Find every line where each term occurs. Single-token terms are matched by a
 * token scan of every line; terms with spaces or punctuation use the boundary
 * regex, only in files whose text contains the term.
 */
export function scanFilesForTerms(
  files: readonly { path: string; text: string }[],
  terms: readonly string[],
): Map<string, string[]> {
  const simple = new Set<string>();
  const phrases: { term: string; re: RegExp }[] = [];
  for (const term of terms) {
    if (/^[A-Za-z0-9_]+$/.test(term)) simple.add(term);
    else phrases.push({ term, re: termRegex(term) });
  }
  const found = new Map<string, string[]>();
  for (const term of terms) found.set(term, []);
  const token = /[A-Za-z0-9_]+/g;
  for (const file of files) {
    const lines = file.text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? '';
      token.lastIndex = 0;
      let match = token.exec(line);
      while (match !== null) {
        const word = match[0];
        if (simple.has(word)) {
          const list = found.get(word);
          if (list !== undefined) list.push(`${file.path}:${index + 1}`);
        }
        match = token.exec(line);
      }
    }
    for (const phrase of phrases) {
      if (!file.text.includes(phrase.term)) continue;
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? '';
        if (line.includes(phrase.term) && phrase.re.test(line)) {
          const list = found.get(phrase.term);
          if (list !== undefined) list.push(`${file.path}:${index + 1}`);
        }
      }
    }
  }
  return found;
}

function lineOfIndex(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function walkSourceFiles(root: string): string[] {
  const out: string[] = [];
  const dirs = ['src', 'scripts', 'cloud-brain', 'deploy/relay'];
  const walk = (rel: string): void => {
    const full = join(root, rel);
    if (!existsSync(full) || !statSync(full).isDirectory()) return;
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const next = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(next);
      else if (entry.isFile() && /\.(ts|mjs|js)$/.test(entry.name)) out.push(next);
    }
  };
  for (const dir of dirs) walk(dir);
  return out.sort();
}

/** Every term that is used by a machine-readable vocabulary source. */
export function extractUsedVocabulary(root: string, files: readonly { path: string; text: string }[]): UsedVocabulary {
  const byPath = new Map(files.map((file) => [file.path, file.text]));
  const terms: UsedTerm[] = [];
  const glossaryLabels: { label: string; where: string }[] = [];
  const inventoryRows: { index: number; term: string }[] = [];
  let vocabularyRows = 0;

  const vocabText = byPath.get('docs/VOCABULARY.md') ?? '';
  const vocabLines = vocabText.split('\n');
  vocabLines.forEach((line, index) => {
    const cells = tableCells(line);
    if (cells === null || cells.length < 5) return;
    if (!/^\d+$/.test((cells[0] ?? '').trim())) return;
    vocabularyRows += 1;
    const canonical = cells[2] ?? '';
    for (const match of canonical.matchAll(/`([^`]+)`/g)) {
      const token = (match[1] ?? '').trim().split(/\s+/)[0] ?? '';
      if (token !== '') terms.push({ term: token, category: 'shared-vocabulary', where: `docs/VOCABULARY.md:${index + 1}` });
    }
  });

  const glossaryText = byPath.get('docs/GLOSSARY.md') ?? '';
  glossaryText.split('\n').forEach((line, index) => {
    const match = /^\*\*(.+?)\*\*\s*[—-]/.exec(line);
    if (match === null) return;
    const label = (match[1] ?? '').replaceAll('`', '').trim();
    if (label !== '') glossaryLabels.push({ label, where: `docs/GLOSSARY.md:${index + 1}` });
  });

  const inventoryText = byPath.get('data/codebase-inventory-2026-12-21.json') ?? '';
  if (inventoryText !== '') {
    try {
      const parsed: unknown = JSON.parse(inventoryText);
      const vocabulary = (parsed as { vocabulary?: unknown }).vocabulary;
      if (Array.isArray(vocabulary)) {
        vocabulary.forEach((row, index) => {
          const term = typeof row === 'object' && row !== null ? (row as { term?: unknown }).term : undefined;
          if (typeof term === 'string' && term !== '') inventoryRows.push({ index, term });
        });
      }
  } catch {
      // strict: malformed inventory JSON leaves inventoryRows empty; the canon check reports that as a problem
    }
  }

  const sourcePaths = walkSourceFiles(root);
  for (const path of sourcePaths) {
    const text = byPath.get(path) ?? '';
    if (text === '') continue;
    for (const match of text.matchAll(/\b(?:level|severity)\s*:\s*'([a-z_]+)'/g)) {
      const term = match[1] ?? '';
      if (term !== '') terms.push({ term, category: 'log-level', where: `${path}:${lineOfIndex(text, match.index ?? 0)}` });
    }
    for (const match of text.matchAll(/\b(?:status|state|outcome)\s*:\s*'([A-Za-z][A-Za-z0-9_-]*)'/g)) {
      const term = match[1] ?? '';
      if (term !== '') terms.push({ term, category: 'status-value', where: `${path}:${lineOfIndex(text, match.index ?? 0)}` });
    }
    for (const match of text.matchAll(
      /\bconst\s+[A-Z0-9_]*(?:EVENTS|EVENT_KINDS|LOUD_KINDS)[A-Z0-9_]*\s*=\s*(?:new\s+Set\()?\[([^\]]*)\]/g,
    )) {
      const body = match[1] ?? '';
      for (const value of body.matchAll(/['"]([A-Za-z0-9_]+)['"]/g)) {
        const term = value[1] ?? '';
        if (term !== '') terms.push({ term, category: 'event-name', where: `${path}:${lineOfIndex(text, match.index ?? 0)}` });
      }
    }
    for (const match of text.matchAll(/\bclass\s+([A-Z][A-Za-z0-9_]*(?:Error|Failure))\b/g)) {
      const term = match[1] ?? '';
      if (term !== '') terms.push({ term, category: 'error-kind', where: `${path}:${lineOfIndex(text, match.index ?? 0)}` });
    }
    for (const match of text.matchAll(/timeZone\s*:\s*'([^']+)'/g)) {
      const term = match[1] ?? '';
      if (term !== '') terms.push({ term, category: 'pt-time', where: `${path}:${lineOfIndex(text, match.index ?? 0)}` });
    }
  }

  const loopText = byPath.get('src/loop.ts') ?? '';
  const loopUnion = /LoopSeverity\s*=\s*([^;]+);/.exec(loopText);
  if (loopUnion !== null) {
    for (const value of (loopUnion[1] ?? '').matchAll(/'([^']+)'/g)) {
      const term = value[1] ?? '';
      if (term !== '') terms.push({ term, category: 'log-level', where: 'src/loop.ts LoopSeverity' });
    }
  }
  const ladderText = byPath.get('src/ladders.mjs') ?? '';
  for (const match of ladderText.matchAll(/rungs:\s*Object\.freeze\(\[([^\]]*)\]\)/g)) {
    for (const value of (match[1] ?? '').matchAll(/'([^']+)'/g)) {
      const term = value[1] ?? '';
      if (term !== '') terms.push({ term, category: 'status-value', where: 'src/ladders.mjs LADDER_VOCABULARY' });
    }
  }

  for (const file of files) {
    if (!file.path.startsWith('db/') || !file.path.endsWith('.sql')) continue;
    for (const match of file.text.matchAll(
      /create\s+table\s+(?:if\s+not\s+exists\s+)?([A-Za-z0-9_.]+)\s*\(([\s\S]*?)\n\);/gi,
    )) {
      const table = match[1] ?? '';
      const line = lineOfIndex(file.text, match.index ?? 0);
      if (table !== '') terms.push({ term: table, category: 'table-name', where: `${file.path}:${line}` });
      for (const column of (match[2] ?? '').matchAll(
        /^[ \t]{2,}([a-z_][a-z0-9_]*)\s+(?:text|uuid|jsonb|timestamptz|bigint|integer|boolean|numeric|double|real|date|timestamp|smallint|serial|int)\b/gm,
      )) {
        const name = column[1] ?? '';
        if (name !== '') terms.push({ term: name, category: 'column-name', where: `${file.path}:${line}` });
      }
    }
    for (const match of file.text.matchAll(/(?:status|state|outcome|severity)\s+in\s*\(([^)]*)\)/gi)) {
      for (const value of (match[1] ?? '').matchAll(/'([^']+)'/g)) {
        const term = value[1] ?? '';
        if (term !== '') terms.push({ term, category: 'status-value', where: `${file.path}:${lineOfIndex(file.text, match.index ?? 0)}` });
      }
    }
  }

  const definitionsText = byPath.get('docs/standards/DEFINITIONS.md') ?? '';
  if (definitionsText !== '') {
    const lines = definitionsText.split('\n');
    let inReasonCodes = false;
    lines.forEach((line, index) => {
      if (/^##\s+/.test(line)) {
        inReasonCodes = /^##\s+B\./.test(line);
        return;
      }
      if (!inReasonCodes) return;
      for (const match of line.matchAll(/`([A-Z][A-Z0-9_]+)`/g)) {
        const term = match[1] ?? '';
        if (term !== '') terms.push({ term, category: 'gate-code', where: `docs/standards/DEFINITIONS.md:${index + 1}` });
      }
    });
  }

  const packageText = byPath.get('package.json') ?? '';
  if (packageText !== '') {
    try {
      const parsed: unknown = JSON.parse(packageText);
      const scripts = (parsed as { scripts?: Record<string, unknown> }).scripts ?? {};
      for (const name of Object.keys(scripts)) {
        if (/^check:[a-z0-9-]+$/.test(name)) terms.push({ term: name, category: 'gate-code', where: 'package.json scripts' });
      }
  } catch {
      // strict: malformed package.json leaves the gate-code list empty; the canon check reports the missing gate codes
    }
  }

  for (const file of files) {
    const lines = file.text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? '';
      for (const match of line.matchAll(/\b(?:PST|PDT|PT|UTC)\b/g)) {
        const term = match[0];
        terms.push({ term, category: 'pt-time', where: `${file.path}:${index + 1}` });
      }
    }
  }

  return { terms, glossaryLabels, inventoryRows, vocabularyRows };
}

/** Render the canon Markdown from terms plus a fresh scan. */
export function renderVocabularyCanon(
  terms: readonly VocabularyTerm[],
  scan: ScannedRepo,
  occurrences: Map<string, string[]>,
): string {
  let occurrenceLines = 0;
  for (const term of terms) occurrenceLines += occurrences.get(term.term)?.length ?? 0;
  const lines: string[] = [];
  lines.push('# Vocabulary canon — every term, its definition and every place it occurs');
  lines.push('');
  lines.push(
    'm340 vocabulary canon. One list of every vocabulary term this repository uses: its exact definition, the source of ' +
      'that definition, and every line where it occurs in the tracked files. The check `npm run check:vocabulary` fails ' +
      'when a used term has no definition, when a definition never occurs, or when an occurrence line here is out of date.',
  );
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(`- Terms: ${terms.length}`);
  lines.push(`- Files scanned: ${scan.files.length}`);
  lines.push(`- Files skipped: ${scan.skipped.length}`);
  lines.push(`- Occurrence lines: ${occurrenceLines}`);
  lines.push('');
  lines.push('## Terms');
  lines.push('');
  lines.push('| ID | Term | Category | Definition | Source |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const term of terms) {
    lines.push(
      `| ${term.id} | \`${escapeCell(term.term)}\` | ${escapeCell(term.category)} | ${escapeCell(term.definition)} | ${escapeCell(term.source)} |`,
    );
  }
  lines.push('');
  lines.push('## Files skipped');
  lines.push('');
  lines.push('| File | Reason |');
  lines.push('| --- | --- |');
  for (const item of scan.skipped) {
    lines.push(`| \`${escapeCell(item.file)}\` | ${escapeCell(item.reason)} |`);
  }
  lines.push('');
  lines.push('## Occurrences');
  lines.push('');
  for (const term of terms) {
    const list = occurrences.get(term.term) ?? [];
    lines.push(`### ${term.id} \`${term.term}\``);
    lines.push('');
    lines.push('```text');
    for (const place of list) lines.push(place);
    lines.push('```');
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Validate the core vocabulary table in docs/VOCABULARY.md.
 * Every numbered row needs a word, canonical form, non-empty definition and
 * anchor; a path-like anchor or npm script anchor must resolve. A blank
 * definition or a dead anchor is a hard failure, never silence.
 */
export function checkCoreVocabularyDefinitions(root: string): string[] {
  const problems: string[] = [];
  const path = join(root, 'docs/VOCABULARY.md');
  if (!existsSync(path)) return ['docs/VOCABULARY.md is missing'];
  const text = readFileSync(path, 'utf8');
  const seen = new Set<string>();
  let rows = 0;
  let completeDefinition: string | undefined;
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
  const pkgScripts = pkg.scripts ?? {};
  for (const line of text.split('\n')) {
    const cells = tableCells(line);
    if (cells === null || cells.length !== 5) continue;
    const id = (cells[0] ?? '').trim();
    if (!/^\d+$/.test(id)) continue;
    rows += 1;
    const word = (cells[1] ?? '').replace(/`/g, '').trim();
    const canonical = (cells[2] ?? '').replace(/`/g, '').trim();
    const definition = (cells[3] ?? '').trim();
    const anchor = (cells[4] ?? '').replace(/`/g, '').trim();
    if (word === '') problems.push(`ORPHAN core vocabulary row ${id}: word is empty`);
    if (canonical === '') problems.push(`ORPHAN core vocabulary term "${word || `row ${id}`}": canonical form is empty`);
    if (definition === '') problems.push(`ORPHAN core vocabulary term "${word || `row ${id}`}": definition is empty`);
    if (anchor === '') problems.push(`ORPHAN core vocabulary term "${word || `row ${id}`}": anchor is empty`);
    if (word !== '' && seen.has(word)) problems.push(`ORPHAN core vocabulary term "${word}": listed twice`);
    seen.add(word);
    if (word === 'complete') completeDefinition = definition;
    if (anchor.startsWith('npm run ')) {
      const script = anchor.slice('npm run '.length).trim().split(/\s+/)[0] ?? '';
      if (script === '' || pkgScripts[script] === undefined) {
        problems.push(`ORPHAN core vocabulary term "${word || `row ${id}`}": anchor script "${anchor}" is not in package.json`);
      }
      continue;
    }
    const pathPart = anchor.split(/\s+/)[0] ?? '';
    const looksLikePath = /^(?:src|docs|contracts|data|db|scripts|tests|spec|deploy|cloud-brain)\//.test(pathPart) || /\.(?:json|md|ts|sol|js|mjs|py|sql)$/.test(pathPart);
    if (looksLikePath) {
      const clean = pathPart.replace(/:\d+(?:-\d+)?$/, '');
      if (!existsSync(join(root, clean))) {
        problems.push(`ORPHAN core vocabulary term "${word || `row ${id}`}": anchor "${anchor}" does not exist`);
      }
    }
  }
  if (rows === 0) problems.push('docs/VOCABULARY.md lists no numbered core vocabulary rows');
  if (completeDefinition === undefined) {
    problems.push('ORPHAN core vocabulary term "complete": the strict definition is missing');
  } else {
    for (const clause of COMPLETE_DEFINITION_CLAUSES) {
      if (!clause.pattern.test(completeDefinition)) {
        problems.push(`ORPHAN core vocabulary term "complete": definition does not state ${clause.name}`);
      }
    }
  }
  return problems;
}

/** Validate the canon against the repository. Every failure is named. */
export function checkVocabularyCanon(root: string, options?: { skipUsedTerms?: boolean }): VocabularyCheckResult {
  const problems: string[] = [];
  const undefinedTerms: string[] = [];
  const unusedDefinitions: string[] = [];
  const staleTerms: string[] = [];
  const canonPath = join(root, VOCABULARY_CANON_PATH);
  if (!existsSync(canonPath)) {
    return {
      ok: false,
      termCount: 0,
      occurrenceCount: 0,
      filesScanned: 0,
      skipped: [],
      problems: [`${VOCABULARY_CANON_PATH} is missing`],
      undefinedTerms,
      unusedDefinitions,
      staleTerms,
      headerMatches: false,
    };
  }
  const parsed = parseVocabularyCanon(readFileSync(canonPath, 'utf8'));
  for (const problem of parsed.problems) problems.push(problem);
  const terms = parsed.terms;
  const termByName = new Map(terms.map((term) => [term.term, term]));

  const repo = listRepoTextFiles(root);
  const occurrences = scanFilesForTerms(
    repo.files,
    terms.map((term) => term.term),
  );
  let occurrenceCount = 0;
  for (const term of terms) {
    const actual = occurrences.get(term.term) ?? [];
    occurrenceCount += actual.length;
    if (actual.length === 0) {
      unusedDefinitions.push(term.term);
      problems.push(`ORPHAN unused definition "${term.term}" (${term.id}): 0 occurrences in any scanned file`);
    }
    const recorded = term.occurrences;
    const same =
      recorded.length === actual.length && recorded.every((place, index) => place === actual[index]);
    if (!same) {
      staleTerms.push(term.term);
      const recordedSet = new Set(recorded);
      const actualSet = new Set(actual);
      const missing = actual.filter((place) => !recordedSet.has(place));
      const extra = recorded.filter((place) => !actualSet.has(place));
      const sampleMissing = missing.slice(0, 3).join(', ');
      const sampleExtra = extra.slice(0, 3).join(', ');
      problems.push(
        `ORPHAN out-of-date occurrences "${term.term}" (${term.id}): canon has ${recorded.length}, scan has ${actual.length}` +
          (missing.length > 0 ? `; missing ${sampleMissing}${missing.length > 3 ? ` (+${missing.length - 3} more)` : ''}` : '') +
          (extra.length > 0 ? `; extra ${sampleExtra}${extra.length > 3 ? ` (+${extra.length - 3} more)` : ''}` : ''),
      );
    }
  }

  for (const problem of checkCoreVocabularyDefinitions(root)) problems.push(problem);

  if (options?.skipUsedTerms !== true) {
    const used = extractUsedVocabulary(root, repo.files);
    if (used.vocabularyRows === 0) problems.push('docs/VOCABULARY.md lists no numbered vocabulary rows');
    if (used.glossaryLabels.length === 0) problems.push('docs/GLOSSARY.md lists no bold vocabulary entries');
    if (used.inventoryRows.length === 0) problems.push('data/codebase-inventory-2026-12-21.json lists no vocabulary rows');
    for (const entry of used.terms) {
      if (!termByName.has(entry.term)) {
        if (!undefinedTerms.includes(entry.term)) undefinedTerms.push(entry.term);
        problems.push(`ORPHAN undefined term "${entry.term}" used as ${entry.category} at ${entry.where}`);
      }
    }
    for (const label of used.glossaryLabels) {
      if (!terms.some((term) => term.source.includes(label.label))) {
        undefinedTerms.push(`glossary:${label.label}`);
        problems.push(`ORPHAN undefined term "${label.label}" from ${label.where}: no canon definition cites this glossary entry`);
      }
    }
    for (const row of used.inventoryRows) {
      if (!terms.some((term) => term.source.includes(`vocabulary[${row.index}]`))) {
        undefinedTerms.push(`inventory:${row.term}`);
        problems.push(`ORPHAN undefined term "${row.term}" from data/codebase-inventory-2026-12-21.json vocabulary[${row.index}]`);
      }
    }
  }

  const expected = {
    terms: terms.length,
    filesScanned: repo.files.length,
    filesSkipped: repo.skipped.length,
    occurrenceLines: occurrenceCount,
  };
  let headerMatches = true;
  const header = parsed.header;
  if (header.terms !== expected.terms) {
    headerMatches = false;
    problems.push(`canon summary is out of date: Terms says ${String(header.terms)} but there are ${expected.terms}`);
  }
  if (header.filesScanned !== expected.filesScanned) {
    headerMatches = false;
    problems.push(`canon summary is out of date: Files scanned says ${String(header.filesScanned)} but the scan read ${expected.filesScanned}`);
  }
  if (header.filesSkipped !== expected.filesSkipped) {
    headerMatches = false;
    problems.push(`canon summary is out of date: Files skipped says ${String(header.filesSkipped)} but the scan skipped ${expected.filesSkipped}`);
  }
  if (header.occurrenceLines !== expected.occurrenceLines) {
    headerMatches = false;
    problems.push(`canon summary is out of date: Occurrence lines says ${String(header.occurrenceLines)} but the scan found ${expected.occurrenceLines}`);
  }
  const recordedSkipped = parsed.skipped
    .map((item) => `${item.file}\t${item.reason}`)
    .sort()
    .join('\n');
  const actualSkipped = repo.skipped
    .map((item) => `${item.file}\t${item.reason}`)
    .sort()
    .join('\n');
  if (recordedSkipped !== actualSkipped) {
    headerMatches = false;
    problems.push('canon Files skipped table is out of date with the current scan');
  }

  return {
    ok: problems.length === 0,
    termCount: terms.length,
    occurrenceCount,
    filesScanned: repo.files.length,
    skipped: repo.skipped,
    problems,
    undefinedTerms,
    unusedDefinitions,
    staleTerms,
    headerMatches,
  };
}

/** Rebuild only the occurrences, summary and skipped table from the current tree. */
export function regenerateVocabularyCanon(root: string): { termCount: number; occurrenceCount: number; filesScanned: number; skipped: number } {
  const canonPath = join(root, VOCABULARY_CANON_PATH);
  if (!existsSync(canonPath)) throw new Error(`${VOCABULARY_CANON_PATH} is missing; write the terms table first`);
  const parsed = parseVocabularyCanon(readFileSync(canonPath, 'utf8'));
  if (parsed.problems.length > 0) throw new Error(`the canon has structural problems: ${parsed.problems.join('; ')}`);
  const repo = listRepoTextFiles(root);
  const occurrences = scanFilesForTerms(
    repo.files,
    parsed.terms.map((term) => term.term),
  );
  const text = renderVocabularyCanon(parsed.terms, repo, occurrences);
  writeFileSync(canonPath, text);
  let occurrenceCount = 0;
  for (const term of parsed.terms) occurrenceCount += occurrences.get(term.term)?.length ?? 0;
  return {
    termCount: parsed.terms.length,
    occurrenceCount,
    filesScanned: repo.files.length,
    skipped: repo.skipped.length,
  };
}



