#!/usr/bin/env node
// PURPOSE: Operator script that runs runbook lock check for aave-keeper-base.
/**
 * Runbook v1.0 lock check. Fails when a section is missing, a locked count or
 * token drifts from code/config/inventory, a passed gate is removed, or a
 * recorded fact loses its proof and date.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REQUIRED_GATES = ['typecheck', 'docs', 'index', 'money-policies', 'proof-register'];
const REQUIRED_SECTIONS = ['inventory', 'money-journey', 'user-journey', 'policies', 'vocabulary', 'logs', 'connections', 'chains-venues-pairs', 'api-capabilities'];

export function checkRunbookLock(cwd = process.cwd()) {
  const errors = [];
  const fail = (msg) => errors.push(msg);
  const lockPath = join(cwd, 'docs/runbook/lock.json');
  if (!existsSync(lockPath)) return ['missing docs/runbook/lock.json'];
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  if (lock.version !== 'v1.0') fail(`version must be v1.0, got ${lock.version}`);
  const inv = JSON.parse(readFileSync(join(cwd, 'data/codebase-inventory-2026-12-21.json'), 'utf8'));
  const policy = JSON.parse(readFileSync(join(cwd, 'policy.json'), 'utf8'));
  const actualCounts = {
    components: inv.components.length, vocabulary: inv.vocabulary.length, gaps: inv.gaps.length,
    apiCapabilities: inv.apiCapabilities.length, connections: inv.connections.length, chains: inv.chains.length,
    venues: inv.venues.length, pairs: inv.pairs.length, keeperTokens: inv.keeperTokens.length,
  };
  for (const [key, value] of Object.entries(lock.inventoryCounts ?? {})) {
    if (actualCounts[key] !== value) fail(`inventory count drift: ${key} is ${actualCounts[key]}, runbook locks ${value}`);
  }
  for (const [key, value] of Object.entries(actualCounts)) {
    if (!(key in (lock.inventoryCounts ?? {}))) fail(`runbook lock lost recorded count ${key}=${value}`);
  }
  const policyCount = Object.keys(policy).filter((key) => key !== 'version').length;
  if (policyCount !== lock.policyParameters) fail(`policy parameter drift: policy.json has ${policyCount}, runbook locks ${lock.policyParameters}`);
  if (inv.vocabulary.length !== lock.vocabularyTerms) fail(`vocabulary drift: ${inv.vocabulary.length} terms vs runbook ${lock.vocabularyTerms}`);

  const sectionIds = new Set((lock.sections ?? []).map((section) => section.id));
  for (const id of REQUIRED_SECTIONS) if (!sectionIds.has(id)) fail(`missing runbook section: ${id}`);
  for (const section of lock.sections ?? []) {
    const path = join(cwd, 'docs/runbook', section.file);
    if (!existsSync(path)) { fail(`missing runbook file: docs/runbook/${section.file}`); continue; }
    const text = readFileSync(path, 'utf8');
    for (const token of lock.requiredTokens?.[section.file] ?? []) {
      if (!text.includes(token)) fail(`runbook token drift: docs/runbook/${section.file} no longer contains "${token}"`);
    }
  }
  const money = readFileSync(join(cwd, 'docs/policies/MONEY-POLICIES.md'), 'utf8');
  for (const id of lock.policies ?? []) if (!money.includes(`| ${id} |`)) fail(`runbook lost money policy ${id}`);
  if ((lock.policies ?? []).length < 10) fail('runbook lost a money policy row');

  const gates = new Map((lock.gateHistory ?? []).map((entry) => [entry.gate, entry]));
  for (const gate of REQUIRED_GATES) {
    const entry = gates.get(gate);
    if (entry === undefined) fail(`passed gate removed from runbook: ${gate}`);
    else if (!entry.passedAt || !entry.proof) fail(`gate ${gate} has no proof or date`);
  }
  for (const fact of lock.lockedFacts ?? []) {
    if (!fact.id || !fact.value || !fact.proof || !fact.date) fail(`locked fact ${fact.id ?? '?'} needs value, proof and date`);
  }
  for (const fact of ['posture-peak-10-10', 'money-policies-tests', 'proof-register-rows', 'stage-counts']) {
    if (!(lock.lockedFacts ?? []).some((row) => row.id === fact)) fail(`recorded fact removed from runbook: ${fact}`);
  }
  // Tables named in the runbook LOGS section must exist in SQL or code.
  const logsPath = join(cwd, 'docs/runbook/LOGS.md');
  const logs = existsSync(logsPath) ? readFileSync(logsPath, 'utf8') : '';
  if (logs === '') return errors;
  const sql = [...readdirSync(join(cwd, 'db')).filter((name) => name.endsWith('.sql')).map((name) => readFileSync(join(cwd, 'db', name), 'utf8')), ...readdirSync(join(cwd, 'cloud-brain/schema')).filter((name) => name.endsWith('.sql')).map((name) => readFileSync(join(cwd, 'cloud-brain/schema', name), 'utf8'))].join('\n');
  const src = readdirSync(join(cwd, 'src')).filter((name) => name.endsWith('.ts')).map((name) => readFileSync(join(cwd, 'src', name), 'utf8')).join('\n');
  const tables = [...logs.matchAll(/`((?:public|keeper)\.[a-z_]+)`/g)].map((match) => match[1]);
  const knownExtra = new Set(['public.project_events', 'public.project_instructions', 'public.queue_rows', 'public.shared_runbook']);
  for (const table of new Set(tables)) {
    const short = table.split('.')[1];
    if (!knownExtra.has(table) && !sql.includes(table) && !sql.includes(short) && !src.includes(short)) fail(`runbook table not found in SQL or code: ${table}`);
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const errors = checkRunbookLock(resolve(process.cwd()));
  if (errors.length > 0) {
    console.error(`RUNBOOK LOCK FAILED: ${errors.length}`);
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  console.log('runbook lock OK: v1.0, 9 sections, counts and gates match');
}
