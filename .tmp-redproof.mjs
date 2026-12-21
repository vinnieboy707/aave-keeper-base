import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const [file, find, replace, pattern] = process.argv.slice(2);
const orig = readFileSync(file);
const text = orig.toString('utf8');
if (!text.includes(find)) { console.log('MUTATION TARGET NOT FOUND'); process.exit(2); }
writeFileSync(file, text.replace(find, replace));
const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-name-pattern', pattern, 'tests/floor-fee-sources.test.ts'], { encoding: 'utf8' });
writeFileSync(file, orig);
console.log('RED EXIT', r.status);
console.log((r.stdout + r.stderr).split('\n').filter(l => /✖|AssertionError|fail |pass |expected|actual/.test(l)).slice(0, 8).join('\n'));
