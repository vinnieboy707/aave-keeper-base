#!/usr/bin/env node
// PURPOSE: Operator script that runs workflows check for aave-keeper-base.
/**
 * Workflow lint: a broken workflow must fail the gate, not fail to start.
 *
 *   npm run check:workflows
 *
 * Every workflow in this repository once sat in `startup_failure` with zero
 * jobs, because one file used a YAML alias (`env: *deploy_env`) where GitHub
 * expects a mapping. GitHub rejected the file at parse time and quietly started
 * nothing, so no check ever ran. A run that never starts is worse than a red one:
 * nothing reports it.
 *
 * Two layers, both read-only and offline:
 *
 *   1. Built in, no dependency. No YAML anchors or aliases, no tab indentation,
 *      every workflow has `on` and `jobs`, every job has `runs-on` and a
 *      `timeout-minutes`, no job hardcodes a runner label, every `uses:` is
 *      pinned to a ref, and every `npm run <script>` names a script that exists
 *      in `package.json`.
 *   2. actionlint, when the binary is present: `ACTIONLINT_BIN`, `./.tools/actionlint`
 *      (installed by the verify workflow), or `actionlint` on PATH. Its findings
 *      fail the gate too. Absent, the gate says so and keeps the built-in layer.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const WORKFLOWS = '.github/workflows';
const failures = [];
const fail = (message) => failures.push(message);

/** The scripts a workflow is allowed to name: the ones package.json declares. */
let scripts = {};
try {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  scripts = pkg.scripts ?? {};
} catch (err) {
  fail(`package.json cannot be read, so no workflow script can be checked: ${err.message}`);
}

const files = readdirSync(WORKFLOWS)
  .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
  .sort();

if (files.length === 0) fail(`${WORKFLOWS} has no workflow files`);

for (const name of files) {
  const path = join(WORKFLOWS, name);
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n');

  // 1. Anchors and aliases. GitHub's workflow parser is not a general YAML
  //    loader: an alias where a mapping is expected is a syntax error, and the
  //    whole file fails to build.
  lines.forEach((line, index) => {
    const anchor = /(^|[\s:])&[A-Za-z_][\w-]*/.exec(line);
    const alias = /(^|[\s:])\*[A-Za-z_][\w-]*\s*$/.exec(line);
    if (anchor !== null) fail(`${path}:${index + 1} declares a YAML anchor; write the mapping out`);
    if (alias !== null) fail(`${path}:${index + 1} uses a YAML alias; write the mapping out`);
  });

  // 2. Tabs are not YAML indentation.
  lines.forEach((line, index) => {
    if (/^\t/.test(line)) fail(`${path}:${index + 1} is indented with a tab`);
  });

  // 3. The shape every workflow needs before a job can start.
  if (!/^on:/m.test(text)) fail(`${path} has no top-level "on:" trigger`);
  if (!/^jobs:/m.test(text)) fail(`${path} has no top-level "jobs:"`);

  // 4. Every job is bounded and has a runner. A job with no timeout can hold a
  //    runner (and the minutes it spends) for hours. Only lines after `jobs:`
  //    are jobs: a trigger such as `push:` is also indented two spaces.
  const jobsIndex = lines.findIndex((line) => /^jobs:/.test(line));
  const jobStarts = [];
  if (jobsIndex >= 0) {
    lines.forEach((line, index) => {
      if (index > jobsIndex && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(line)) {
        jobStarts.push({ name: line.trim().replace(/:$/, ''), index });
      }
    });
  }
  jobStarts.forEach((job, position) => {
    const end = jobStarts[position + 1]?.index ?? lines.length;
    const body = lines.slice(job.index, end).join('\n');
    if (!/^\s+runs-on:/m.test(body)) fail(`${path}: job "${job.name}" has no runs-on`);
    if (!/^\s+timeout-minutes:/m.test(body)) fail(`${path}: job "${job.name}" has no timeout-minutes`);
  });

  // 5. Actions are pinned. A floating `main` can change the build under us.
  lines.forEach((line, index) => {
    const used = /^\s*-?\s*uses:\s*(\S+)/.exec(line);
    if (used === null) return;
    const ref = used[1];
    if (ref.startsWith('./')) return;
    if (!/@/.test(ref)) {
      fail(`${path}:${index + 1} uses ${ref} without a ref`);
      return;
    }
    const version = ref.slice(ref.lastIndexOf('@') + 1);
    if (version === 'main' || version === 'master' || version === 'HEAD') {
      fail(`${path}:${index + 1} uses ${ref}; pin a tag or a commit`);
    }
  });

  // 6. No job hardcodes a runner label. The account may be given no hosted runner
  //    at all, so every job names its runner through `vars.CI_RUNNER`, with the
  //    hosted label as the default. A hardcoded label is a workflow that can run
  //    in exactly one place, which is how this repository had CI that never ran.
  lines.forEach((line, index) => {
    const runner = /^(\s+)runs-on:\s*(.*?)\s*$/.exec(line);
    if (runner === null) return;
    const value = runner[2];
    // A YAML list (`runs-on:` then `- self-hosted`) is a hardcoded label too, and
    // it used to slip past a rule that read only the scalar form.
    if (value === '') {
      fail(`${path}:${index + 1} writes runs-on as a list; write it as vars.CI_RUNNER with a hosted default`);
      return;
    }
    if (value.startsWith('[')) {
      fail(`${path}:${index + 1} writes runs-on as a flow list "${value}"; write it as vars.CI_RUNNER with a hosted default`);
      return;
    }
    if (!/\$\{\{\s*vars\./.test(value)) {
      fail(`${path}:${index + 1} hardcodes runs-on "${value}"; name it through vars.CI_RUNNER so a self-hosted box can take the job`);
    }
  });

  // 7. Every npm script a workflow names exists. A workflow that runs a script
  //    nobody wrote spends the runner, the checkout and the install before it
  //    fails, and the YAML is perfectly valid, so nothing above noticed. This is
  //    the rule that would have caught two report scripts that never existed.
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/npm run ([\w:@./-]+)/g)) {
      const name = match[1];
      if (!Object.hasOwn(scripts, name)) {
        fail(`${path}:${index + 1} runs "npm run ${name}", which is not a script in package.json`);
      }
    }
  });
}

// 8. actionlint, when it is installed. CI installs the pinned binary before the
//    gate, so the full rule set runs there; a phone without it still gets the
//    checks above.
const candidates = [
  process.env.ACTIONLINT_BIN,
  join('.tools', 'actionlint'),
  'actionlint',
].filter((entry) => typeof entry === 'string' && entry !== '');

let actionlint = undefined;
for (const candidate of candidates) {
  const found = candidate.includes('/') ? existsSync(candidate) : spawnSync('sh', ['-c', `command -v ${candidate}`]).status === 0;
  if (found) {
    actionlint = candidate;
    break;
  }
}

let mode = 'built-in rules only (actionlint not installed)';
if (actionlint !== undefined) {
  const run = spawnSync(actionlint, files.map((name) => join(WORKFLOWS, name)), { encoding: 'utf8' });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
  if (run.status !== 0) {
    fail(`actionlint ${actionlint} reported:\n${output}`);
  } else {
    mode = `actionlint ${actionlint}`;
    if (output !== '') console.log(output);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} workflow violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  console.log(`workflows OK: ${files.length} files, ${mode}`);
}
