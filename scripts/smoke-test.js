'use strict';
// Make one real read per live provider and save the result with read time (UTC and California time).

const fs = require('fs');
const path = require('path');
const { ROOT, loadCatalog, readTime } = require('../lib/client');

async function main() {
  const providers = loadCatalog();
  const live = providers.filter((p) => p.status === 'live');
  const results = [];
  let failures = 0;

  for (const p of live) {
    let fn;
    try {
      const mod = require(path.resolve(ROOT, p.caller.file));
      fn = mod[p.caller.fn];
    } catch (err) {
      fn = null;
    }
    if (typeof fn !== 'function') {
      failures++;
      results.push({ provider: p.id, name: p.name, ok: false, code: 'CALLER_MISSING', message: `${p.caller.file}#${p.caller.fn}`, read_time: readTime().iso, read_time_pt: readTime().pt });
      console.log(`FAIL ${p.id}: caller missing`);
      continue;
    }
    const res = await fn();
    results.push({ name: p.name, caller: `${p.caller.file}#${p.caller.fn}`, ...res });
    if (res.ok) {
      console.log(`OK   ${p.id.padEnd(16)} ${res.read_time_pt}  ${res.summary}`);
    } else {
      failures++;
      console.log(`FAIL ${p.id.padEnd(16)} ${res.read_time_pt}  ${res.code}: ${res.message || res.summary}`);
    }
  }

  const now = readTime();
  const out = {
    generated_at: now.iso,
    generated_at_pt: now.pt,
    live_providers: live.length,
    passed: live.length - failures,
    failed: failures,
    results,
  };
  const outDir = path.join(ROOT, 'data');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'smoke-results.json');
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
  console.log(`\nSaved ${outFile}: ${out.passed}/${out.live_providers} live providers passed at ${now.pt}.`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error('Smoke test crashed:', err.message);
  process.exit(1);
});
