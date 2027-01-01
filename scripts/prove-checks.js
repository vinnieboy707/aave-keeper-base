'use strict';
// Prove the catalog gate goes red on a bad catalog and green on the real one.
// Runs the real check script as a child process and records exit codes.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CHECK = path.join(ROOT, 'scripts', 'check-catalog.js');
const REAL = path.join(ROOT, 'catalog', 'providers.json');

function runCheck(catalogFile) {
  const r = spawnSync(process.execPath, [CHECK, catalogFile], { encoding: 'utf8' });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

const base = JSON.parse(fs.readFileSync(REAL, 'utf8'));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-prove-'));
let bad = 0;

// Red case 1: remove the documented rate limit on one provider.
const noLimit = JSON.parse(JSON.stringify(base));
noLimit.providers[0].rate_limit = '';
const noLimitFile = path.join(tmpDir, 'no-limit.json');
fs.writeFileSync(noLimitFile, JSON.stringify(noLimit));
const r1 = runCheck(noLimitFile);
const red1 = r1.status === 1 && /rate_limit/.test(r1.out);
console.log(`RED 1 (missing rate limit): exit=${r1.status} expected=1 -> ${red1 ? 'OK' : 'BAD'}`);
if (!red1) { bad++; console.log(r1.out); }

// Red case 2: point a provider at a caller file that does not exist.
const noCaller = JSON.parse(JSON.stringify(base));
noCaller.providers[1].caller.file = 'callers/does-not-exist.js';
const noCallerFile = path.join(tmpDir, 'no-caller.json');
fs.writeFileSync(noCallerFile, JSON.stringify(noCaller));
const r2 = runCheck(noCallerFile);
const red2 = r2.status === 1 && /missing caller location/.test(r2.out);
console.log(`RED 2 (missing caller location): exit=${r2.status} expected=1 -> ${red2 ? 'OK' : 'BAD'}`);
if (!red2) { bad++; console.log(r2.out); }

// Red case 3: UNKNOWN limit with no reason and no source URL.
const unknownLimit = JSON.parse(JSON.stringify(base));
unknownLimit.providers[2].rate_limit = 'UNKNOWN';
unknownLimit.providers[2].rate_limit_source = '';
const unknownFile = path.join(tmpDir, 'unknown-limit.json');
fs.writeFileSync(unknownFile, JSON.stringify(unknownLimit));
const r3 = runCheck(unknownFile);
const red3 = r3.status === 1 && /UNKNOWN/.test(r3.out) && /rate_limit_source/.test(r3.out);
console.log(`RED 3 (undocumented UNKNOWN limit): exit=${r3.status} expected=1 -> ${red3 ? 'OK' : 'BAD'}`);
if (!red3) { bad++; console.log(r3.out); }

// Red case 4: a key-missing resale-allowed provider has no recorded key time.
const noKeySpeed = JSON.parse(JSON.stringify(base));
const missingKeyRow = noKeySpeed.providers.find((p) => p.status === 'key_missing' && p.resale === 'ALLOWED');
missingKeyRow.key_speed = '';
missingKeyRow.key_speed_source = '';
missingKeyRow.key_speed_read_time = '';
const noKeySpeedFile = path.join(tmpDir, 'no-key-speed.json');
fs.writeFileSync(noKeySpeedFile, JSON.stringify(noKeySpeed));
const r4 = runCheck(noKeySpeedFile);
const red4 = r4.status === 1 && /key_speed/.test(r4.out);
console.log(`RED 4 (missing key speed): exit=${r4.status} expected=1 -> ${red4 ? 'OK' : 'BAD'}`);
if (!red4) { bad++; console.log(r4.out); }

// Green: the real catalog must pass.
const g = runCheck(REAL);
const green = g.status === 0;
console.log(`GREEN (real catalog): exit=${g.status} expected=0 -> ${green ? 'OK' : 'BAD'}`);
if (!green) { bad++; console.log(g.out); }

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log(bad ? `PROOF FAILED: ${bad} case(s) wrong.` : 'PROOF PASSED: red on each bad catalog, green on the real catalog.');
process.exit(bad ? 1 : 0);
