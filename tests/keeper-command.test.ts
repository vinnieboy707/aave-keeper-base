// PURPOSE: Test file that checks keeper command.test for aave-keeper-base.
/**
 * The phone keeper command's rules, one refusal or field per test.
 *
 * The settings are pinned to the measured mainnet values, live is allowed only
 * on readiness PASS 40/40 with a funded operator, the hidden prompt removes
 * Termux paste markers, and the owner keystore is encrypted, mode 600 and never
 * replaces a file by accident. The installer is exercised for real in a
 * temporary HOME and PREFIX.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import { HiddenInputFilter, readHiddenLine, sanitizeHiddenInput } from '../src/hidden-input.js';
import {
  MAINNET_KEEPER_ENV,
  MIN_OWNER_PASSWORD_LENGTH,
  OWNER_KEYSTORE_NAME,
  ROTATION_OPERATOR,
  formatOperatorStatus,
  isKeeperCommandLine,
  keeperStartEnv,
  lastLines,
  liveRefusal,
  ownerConfigDir,
  ownerCredentialPlan,
  ownerKeystorePath,
  ownerStepDryRun,
  parseKeeperCommand,
  parseLockPid,
  parseReadiness,
  readinessRefusal,
  runStartWithReadiness,
  saveOwnerKeystore,
  signerFloorWei,
} from '../src/phone-command.js';
import { decryptKeystore, encryptKeystore } from '../src/signer.js';

const OWNER_KEY = `0x${'11'.repeat(32)}` as const;
const OTHER_KEY = `0x${'22'.repeat(32)}` as const;
const OWNER_ADDRESS = privateKeyToAccount(OWNER_KEY).address;
const OTHER_ADDRESS = privateKeyToAccount(OTHER_KEY).address;
const EIGHT_ETH_CHAR_PASSWORD = 'test-password-1';

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

describe('the baked mainnet settings', () => {
  it('pins every measured value and the rotation target', () => {
    assert.deepEqual(MAINNET_KEEPER_ENV, {
      CHAIN_ID: '1',
      RPC_URL: 'https://eth.drpc.org,https://rpc.flashbots.net',
      WS_RPC_URL: 'wss://eth.drpc.org',
      POLL_MS: '12000',
      ORACLE_POLL_MS: '12000',
      SWEEP_MS: '60000',
      OWNER_ADDRESS: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
      OPERATOR_ADDRESS: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    });
    assert.equal(ROTATION_OPERATOR, '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f');
    // R-SEC-5: the ntfy channel is the host's own setting, never baked (tests/alert-topic-env.test.ts).
    assert.equal('ALERT_NTFY_TOPIC' in MAINNET_KEEPER_ENV, false);
    assert.equal('ALERT_NTFY_URL' in MAINNET_KEEPER_ENV, false);
  });

  it('bakes the on-chain operator, not the old operator, and matches the public record', () => {
    const onChainOperator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
    assert.equal(MAINNET_KEEPER_ENV.OPERATOR_ADDRESS, onChainOperator, 'baked operator must equal the on-chain operator');
    assert.equal(MAINNET_KEEPER_ENV.OPERATOR_ADDRESS, ROTATION_OPERATOR, 'baked operator must equal the rotation target');
    const accounts = JSON.parse(readFileSync('data/accounts.json', 'utf8')) as { operator?: string };
    assert.equal(
      accounts.operator?.toLowerCase(),
      MAINNET_KEEPER_ENV.OPERATOR_ADDRESS.toLowerCase(),
      'data/accounts.json operator must match the baked operator',
    );
  });

  it('start is always dry, live is false only in live mode, and baked values win', () => {
    const base: NodeJS.ProcessEnv = {
      RPC_URL: 'https://base.example',
      DRY_RUN: 'false',
      POLL_MS: '100',
      OWNER_ADDRESS: '0x0000000000000000000000000000000000000001',
      SOMETHING_ELSE: 'kept',
    };
    const dry = keeperStartEnv(base, 'dry');
    assert.equal(dry.DRY_RUN, 'true', 'keeper start must stay DRY_RUN=true');
    assert.equal(dry.RPC_URL, MAINNET_KEEPER_ENV.RPC_URL);
    assert.equal(dry.POLL_MS, MAINNET_KEEPER_ENV.POLL_MS);
    assert.equal(dry.OWNER_ADDRESS, MAINNET_KEEPER_ENV.OWNER_ADDRESS);
    assert.equal(dry.SOMETHING_ELSE, 'kept');
    const live = keeperStartEnv(base, 'live');
    assert.equal(live.DRY_RUN, 'false');
    assert.equal(live.CHAIN_ID, '1');
  });

  it('puts the fastest healthy mainnet hosts first, in measured order', () => {
    const hosts = MAINNET_KEEPER_ENV.RPC_URL.split(',');
    assert.equal(hosts[0], 'https://eth.drpc.org', 'the fastest measured healthy host (47.6 ms on 23 Dec 2026) must be first');
    assert.equal(hosts[1], 'https://rpc.flashbots.net', 'the second measured host (71.3 ms) must be second');
    assert.equal(hosts.length, 2, 'two healthy mainnet read hosts carry the phone path for failover');
  });

  it('the deploy workflow default chain and RPC agree with the phone mainnet deploy path', () => {
    const workflow = readFileSync('.github/workflows/deploy.yml', 'utf8');
    const chainDefaults = [...workflow.matchAll(/CHAIN_ID:\s*\$\{\{\s*vars\.CHAIN_ID\s*\|\|\s*'(\d+)'\s*\}\}/g)].map(
      (match) => match[1] ?? '',
    );
    assert.ok(chainDefaults.length >= 2, 'every deploy step must set a default CHAIN_ID');
    for (const chainId of chainDefaults) {
      assert.equal(
        chainId,
        MAINNET_KEEPER_ENV.CHAIN_ID,
        'the deploy workflow default chain must equal the phone mainnet chain',
      );
    }
    const rpcDefaults = [
      ...workflow.matchAll(/RPC_URL:\s*\$\{\{\s*secrets\.RPC_URL\s*\|\|\s*'([^']+)'\s*\}\}/g),
    ].map((match) => match[1] ?? '');
    assert.ok(rpcDefaults.length >= 2, 'every deploy step must set a default RPC_URL');
    const phoneHosts = MAINNET_KEEPER_ENV.RPC_URL.split(',').map((url) => url.trim());
    assert.equal(
      rpcDefaults[0],
      phoneHosts[0],
      'the deploy workflow default RPC must be the first phone mainnet host',
    );
    for (const url of rpcDefaults) {
      assert.ok(phoneHosts.includes(url), 'the deploy workflow default RPC must be on the phone mainnet list');
    }
    const environment = /^ {4}environment:\s*(\S+)\s*$/m.exec(workflow)?.[1] ?? '';
    const concurrency = /^ {2}group:\s*(\S+)\s*$/m.exec(workflow)?.[1] ?? '';
    assert.match(environment, /ethereum-mainnet/, 'the deploy environment must name Ethereum mainnet');
    assert.match(concurrency, /ethereum-mainnet/, 'the deploy concurrency group must name Ethereum mainnet');
    assert.equal(/base/i.test(`${environment} ${concurrency}`), false, 'no deploy lock may name the Base chain');
    assert.equal(workflow.includes('base-rpc.publicnode.com'), false, 'the deploy workflow must not default to a Base RPC');
  });

  it('does not accept the old operator in the mainnet start config', () => {
    const oldOperator = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0';
    const newOperator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
    const live = keeperStartEnv({ OPERATOR_ADDRESS: oldOperator }, 'live');
    assert.notEqual(live.OPERATOR_ADDRESS, oldOperator, 'the mainnet start must not accept the old operator');
    assert.equal(live.OPERATOR_ADDRESS, newOperator, 'the mainnet start must use the live operator');
  });

  it('reads the signer floor and refuses a malformed value', () => {
    assert.equal(signerFloorWei(undefined), 5_000_000_000_000_000n);
    assert.equal(signerFloorWei(''), 5_000_000_000_000_000n);
    assert.equal(signerFloorWei('0.01'), 10_000_000_000_000_000n);
    assert.throws(() => signerFloorWei('five'), /MIN_SIGNER_ETH must be a decimal ETH amount/);
  });
});

describe('keeper command parsing', () => {
  it('accepts the documented subcommands', () => {
    assert.equal(parseKeeperCommand([]).command, 'help');
    assert.equal(parseKeeperCommand(['--help']).command, 'help');
    assert.equal(parseKeeperCommand(['guide']).command, 'guide');
    assert.equal(parseKeeperCommand(['status']).command, 'status');
    assert.equal(parseKeeperCommand(['start']).command, 'start');
    assert.equal(parseKeeperCommand(['stop']).command, 'stop');
    assert.equal(parseKeeperCommand(['live']).command, 'live');
    assert.equal(parseKeeperCommand(['rotate-operator']).command, 'rotate-operator');
    assert.equal(parseKeeperCommand(['rotate-operator']).dryRun, true, 'rotate-operator must default to dry');
    assert.equal(parseKeeperCommand(['rotate-operator', '--dry-run']).dryRun, true);
    assert.equal(parseKeeperCommand(['rotate-operator', '--confirm']).dryRun, false, 'only --confirm allows a send');
    assert.equal(parseKeeperCommand(['allow-paths']).dryRun, true, 'allow-paths must default to dry');
    assert.equal(parseKeeperCommand(['allow-paths', '--confirm']).dryRun, false, 'only --confirm allows a send');
    assert.equal(parseKeeperCommand(['allow-paths', '--dry-run']).dryRun, true);
    assert.equal(parseKeeperCommand(['save-owner-keystore']).replace, false);
    assert.equal(parseKeeperCommand(['save-owner-keystore', '--replace']).replace, true);
    assert.equal(parseKeeperCommand(['logs']).log, undefined);
    assert.equal(parseKeeperCommand(['logs', 'dry']).log, 'dry');
    assert.equal(parseKeeperCommand(['logs', 'live']).log, 'live');
  });

  it('keeper owner steps send only with --confirm and honour DRY_RUN=true (F10, F12)', () => {
    assert.equal(ownerStepDryRun({ confirm: false, env: {} }), true, 'no --confirm is dry');
    assert.equal(ownerStepDryRun({ confirm: true, env: {} }), false, '--confirm sends when DRY_RUN is unset');
    assert.equal(ownerStepDryRun({ confirm: true, env: { DRY_RUN: 'true' } }), true, 'DRY_RUN=true wins over --confirm');
    assert.equal(ownerStepDryRun({ confirm: true, env: { DRY_RUN: 'false' } }), false);
    assert.equal(ownerStepDryRun({ confirm: true, forcedDryRun: true, env: {} }), true);
    const source = readFileSync('scripts/keeper-command.ts', 'utf8');
    assert.match(source, /ownerStepDryRun\(/, 'keeper-command must use the shared owner-step dry rule');
    assert.match(source, /\.\.\.\(dry \? \['--dry-run'\] : \['--confirm'\]\)/, 'the owner step must pass --confirm only when confirmed');
  });

  it('refuses unknown arguments and commands instead of ignoring them', () => {
    assert.throws(() => parseKeeperCommand(['start', '--live']), /start takes no arguments/);
    assert.throws(() => parseKeeperCommand(['live', '--force']), /live takes no arguments/);
    assert.throws(() => parseKeeperCommand(['rotate-operator', '--key']), /Only --dry-run or --confirm/);
    assert.throws(
      () => parseKeeperCommand(['rotate-operator', '--dry-run', '--confirm']),
      /cannot be used together/,
      '--dry-run and --confirm together are refused, not guessed',
    );
    assert.throws(() => parseKeeperCommand(['save-owner-keystore', '--all']), /Only --replace/);
    assert.throws(() => parseKeeperCommand(['logs', 'both']), /use "dry", "live"/);
    assert.throws(() => parseKeeperCommand(['logs', 'dry', 'live']), /at most one/);
    assert.throws(() => parseKeeperCommand(['dance']), /unknown keeper command "dance"/);
    assert.throws(() => parseKeeperCommand(['help', 'me']), /takes no arguments/);
    assert.throws(() => parseKeeperCommand(['guide', 'now']), /takes no arguments/);
  });
});

describe('hidden input survives a Termux paste', () => {
  it('drops bracketed-paste markers and keeps only the key, even split across chunks', () => {
    const filter = new HiddenInputFilter();
    assert.deepEqual(filter.push('\x1b[200~'), { value: '', done: false, cancelled: false });
    const feed = filter.push(`0x${'ab'.repeat(32)}\x1b[201~\r`);
    assert.equal(feed.value, `0x${'ab'.repeat(32)}`);
    assert.equal(feed.done, true);
    assert.equal(feed.value.includes('\x1b'), false, 'no escape marker may remain in the value');

    const split = new HiddenInputFilter();
    split.push('\x1b[20');
    split.push('0~S3cr3t\x1b[20');
    const done = split.push('1~\n');
    assert.equal(done.value, 'S3cr3t');
    assert.equal(done.done, true);
  });

  it('ignores control characters, applies backspace, drops OSC sequences and cancels on Ctrl+C', () => {
    assert.equal(sanitizeHiddenInput('abc\tdef\x07g'), 'abcdefg');
    assert.equal(sanitizeHiddenInput('abc\x7fd'), 'abd');
    assert.equal(sanitizeHiddenInput('a\x1b]0;title\x07b'), 'ab');
    const cancelled = new HiddenInputFilter().push('part\x03');
    assert.equal(cancelled.cancelled, true);
    const early = new HiddenInputFilter().push('one\ntwo');
    assert.equal(early.done, true);
    assert.equal(early.value, 'one');
  });

  it('refuses a hidden prompt with no terminal and never reads a pipe or a file', async () => {
    if (process.stdin.isTTY !== true) {
      await assert.rejects(() => readHiddenLine('test: '), /no terminal for a hidden prompt/);
    }
    const child = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        "import { readHiddenLine } from './src/hidden-input.ts'; await readHiddenLine('test: ');",
      ],
      { cwd: process.cwd(), encoding: 'utf8', timeout: 30_000 },
    );
    assert.notEqual(child.status, 0, 'the prompt must refuse instead of reading a piped line');
    assert.match(`${child.stdout}${child.stderr}`, /no terminal for a hidden prompt/);
  });
});

describe('the owner keystore', () => {
  it('encrypts a v3 keystore that decrypts to the same address, and never to the plain key', () => {
    const body = encryptKeystore(OWNER_KEY, 'pw', { n: 1024 });
    const parsed = JSON.parse(body) as {
      version: number;
      address: string;
      crypto: { cipher: string; kdf: string; kdfparams: { n: number }; ciphertext: string };
    };
    assert.equal(parsed.version, 3);
    assert.equal(parsed.address, OWNER_ADDRESS.slice(2).toLowerCase());
    assert.equal(parsed.crypto.cipher, 'aes-128-ctr');
    assert.equal(parsed.crypto.kdf, 'scrypt');
    assert.equal(parsed.crypto.kdfparams.n, 1024);
    assert.equal(parsed.crypto.ciphertext.includes(OWNER_KEY.slice(2)), false);
    assert.equal(body.includes(OWNER_KEY.slice(2)), false);
    const opened = decryptKeystore(body, 'pw');
    assert.equal(opened.privateKey, OWNER_KEY);
    assert.equal(opened.address, OWNER_ADDRESS);
    assert.throws(() => decryptKeystore(body, 'wrong'), /MAC mismatch/);
    assert.throws(() => encryptKeystore(OWNER_KEY, ''), /password is empty/);
    assert.throws(() => encryptKeystore(OWNER_KEY, 'pw', { n: 3 }), /power of two/);
  });

  it('saves to a mode 700 directory and mode 600 file under the owner-only path', () => {
    const dir = tempDir('keeper-owner-keystore-');
    try {
      const file = join(dir, 'nested', OWNER_KEYSTORE_NAME);
      const saved = saveOwnerKeystore({
        file,
        privateKey: OWNER_KEY,
        password: EIGHT_ETH_CHAR_PASSWORD,
        expectedOwner: OWNER_ADDRESS,
      });
      assert.equal(saved.file, file);
      assert.equal(saved.address, OWNER_ADDRESS);
      assert.equal(saved.mode, 0o600);
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.equal(statSync(join(dir, 'nested')).mode & 0o777, 0o700);
      const body = readFileSync(file, 'utf8');
      assert.equal(body.includes(OWNER_KEY.slice(2)), false, 'the plain key is never in the file');
      assert.equal(body.includes(EIGHT_ETH_CHAR_PASSWORD), false, 'the password is never stored');
      assert.equal(decryptKeystore(body, EIGHT_ETH_CHAR_PASSWORD).address, OWNER_ADDRESS);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a key that is not the configured owner, and writes nothing', () => {
    const dir = tempDir('keeper-owner-refuse-');
    try {
      const file = join(dir, 'owner-keystore.json');
      assert.throws(
        () =>
          saveOwnerKeystore({
            file,
            privateKey: OTHER_KEY,
            password: EIGHT_ETH_CHAR_PASSWORD,
            expectedOwner: OWNER_ADDRESS,
          }),
        /not OWNER_ADDRESS/,
      );
      assert.equal(existsSync(file), false, 'a wrong key must not create a file');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a short password, an existing file without --replace, and a symlink', () => {
    const dir = tempDir('keeper-owner-existing-');
    try {
      const file = join(dir, 'owner-keystore.json');
      assert.throws(
        () =>
          saveOwnerKeystore({
            file,
            privateKey: OWNER_KEY,
            password: 'short',
            expectedOwner: OWNER_ADDRESS,
          }),
        new RegExp(`at least ${MIN_OWNER_PASSWORD_LENGTH} characters`),
      );
      assert.equal(existsSync(file), false);

      saveOwnerKeystore({
        file,
        privateKey: OWNER_KEY,
        password: EIGHT_ETH_CHAR_PASSWORD,
        expectedOwner: OWNER_ADDRESS,
      });
      assert.throws(
        () =>
          saveOwnerKeystore({
            file,
            privateKey: OWNER_KEY,
            password: 'another-password',
            expectedOwner: OWNER_ADDRESS,
          }),
        /already exists/,
      );
      const replaced = saveOwnerKeystore({
        file,
        privateKey: OTHER_KEY,
        password: 'another-password',
        expectedOwner: OTHER_ADDRESS,
        replace: true,
      });
      assert.equal(replaced.address, OTHER_ADDRESS);
      assert.equal(decryptKeystore(readFileSync(file, 'utf8'), 'another-password').address, OTHER_ADDRESS);

      const link = join(dir, 'link.json');
      symlinkSync(file, link);
      assert.throws(
        () =>
          saveOwnerKeystore({
            file: link,
            privateKey: OWNER_KEY,
            password: EIGHT_ETH_CHAR_PASSWORD,
            expectedOwner: OWNER_ADDRESS,
            replace: true,
          }),
        /symlink/,
     );
      assert.equal(lstatSync(link).isSymbolicLink(), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses to store a keystore behind a symlinked directory', () => {
    const dir = tempDir('keeper-owner-dir-');
    try {
      const real = join(dir, 'real');
      const link = join(dir, 'link');
      writeFileSync(join(dir, 'marker'), '');
      chmodSync(join(dir, 'marker'), 0o600);
      spawnSync('mkdir', ['-p', real]);
      symlinkSync(real, link);
      assert.throws(
        () =>
          saveOwnerKeystore({
            file: join(link, 'owner-keystore.json'),
            privateKey: OWNER_KEY,
            password: EIGHT_ETH_CHAR_PASSWORD,
            expectedOwner: OWNER_ADDRESS,
          }),
        /symlink/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('owner key input planning', () => {
  const defaultKeystore = '/home/phone/.config/aave-keeper/owner-keystore.json';

  it('prefers the saved keystore and asks only for its password', () => {
    const plan = ownerCredentialPlan({
      env: {},
      defaultKeystore,
      fileExists: (file) => file === defaultKeystore,
    });
    assert.deepEqual(plan, { kind: 'keystore', file: defaultKeystore, promptPassword: true });
  });

  it('does not prompt when the keystore password is already in the environment', () => {
    const plan = ownerCredentialPlan({
      env: { OWNER_KEYSTORE_PASSWORD: 'pw' },
      defaultKeystore,
      fileExists: (file) => file === defaultKeystore,
    });
    assert.deepEqual(plan, { kind: 'keystore', file: defaultKeystore, promptPassword: false });
    const filePlan = ownerCredentialPlan({
      env: { OWNER_KEYSTORE_PASSWORD_FILE: '/secure/pw.txt' },
      defaultKeystore,
      fileExists: (file) => file === defaultKeystore,
    });
    assert.deepEqual(filePlan, { kind: 'keystore', file: defaultKeystore, promptPassword: false });
  });

  it('uses OWNER_KEYSTORE_FILE when it is set and exists, and refuses a missing one', () => {
    const named = '/tmp/named-keystore.json';
    assert.deepEqual(
      ownerCredentialPlan({
        env: { OWNER_KEYSTORE_FILE: named },
        defaultKeystore,
        fileExists: (file) => file === named,
      }),
      { kind: 'keystore', file: named, promptPassword: true },
    );
    assert.throws(
      () =>
        ownerCredentialPlan({
          env: { OWNER_KEYSTORE_FILE: named },
          defaultKeystore,
          fileExists: () => false,
        }),
      /does not exist/,
    );
  });

  it('asks for the hidden key when no keystore and no env key exist', () => {
    assert.deepEqual(
      ownerCredentialPlan({ env: {}, defaultKeystore, fileExists: () => false }),
      { kind: 'prompt-key' },
    );
    assert.deepEqual(
      ownerCredentialPlan({ env: { OWNER_KEY }, defaultKeystore, fileExists: () => false }),
      { kind: 'raw-env' },
    );
  });

  it('refuses two owner sources or two password sources', () => {
    assert.throws(
      () =>
        ownerCredentialPlan({
          env: { OWNER_KEY, OWNER_KEYSTORE_FILE: defaultKeystore },
          defaultKeystore,
          fileExists: () => true,
        }),
      /two owner key sources is ambiguous/,
    );
    assert.throws(
      () =>
        ownerCredentialPlan({
          env: { OWNER_KEYSTORE_PASSWORD: 'a', OWNER_KEYSTORE_PASSWORD_FILE: '/p' },
          defaultKeystore,
          fileExists: () => true,
        }),
      /keep one/,
    );
  });

  it('points the keystore at ~/.config/aave-keeper/owner-keystore.json', () => {
    assert.equal(ownerConfigDir({ home: '/home/test', xdgConfigHome: '' }), '/home/test/.config/aave-keeper');
    assert.equal(ownerConfigDir({ xdgConfigHome: '/xdg' }), '/xdg/aave-keeper');
    assert.equal(
      ownerKeystorePath({ home: '/home/test', xdgConfigHome: '' }),
      '/home/test/.config/aave-keeper/owner-keystore.json',
    );
    assert.equal(ownerKeystorePath({ xdgConfigHome: '/xdg' }), '/xdg/aave-keeper/owner-keystore.json');
  });
});

describe('readiness and the live gate', () => {
  const passed40 = [
    'PASS  keeper funded  0.006 ETH on ethereum (floor 0.005 ETH)',
    'READINESS: PASS 40/40 (policy bf60b124c92f)',
  ].join('\n');

  it('parses the last READINESS line, the skip count and every FAIL row', () => {
    const output = [
      'PASS  policy loads  digest bf60b124c92f, 23 rules',
      'FAIL  keeper funded  0.000357 ETH at 0xB2B3…, short 0.004642 ETH of the 0.005 ETH floor',
      'READINESS: FAIL 39/40 (policy bf60b124c92f)',
    ].join('\n');
    const result = parseReadiness(output);
    assert.equal(result.state, 'FAIL');
    assert.equal(result.passed, 39);
    assert.equal(result.total, 40);
    assert.equal(result.skipped, 0);
    assert.equal(result.line, 'READINESS: FAIL 39/40 (policy bf60b124c92f)');
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0]?.name, 'keeper funded');
    assert.match(result.failed[0]?.detail ?? '', /short 0\.004642 ETH/);

    const skipped = parseReadiness('READINESS: FAIL 22/29 (9 skipped)');
    assert.equal(skipped.skipped, 9);
    assert.equal(skipped.state, 'FAIL');
    const unknown = parseReadiness('contract artifact FAIL\nnot ready');
    assert.equal(unknown.state, 'UNKNOWN');
    assert.equal(unknown.line, undefined);
  });

  it('simulates a start: the readiness 40-check recheck runs and refuses below 40/40', async () => {
    let preflightRuns = 0;
    let launches = 0;
    const failed = await runStartWithReadiness({
      runPreflight: () => {
        preflightRuns += 1;
        return [
          'FAIL  keeper funded  0.000357 ETH at 0x7e0E…, short 0.004642 ETH of the 0.005 ETH floor',
          'READINESS: FAIL 39/40 (policy bf60b124c92f)',
        ].join('\n');
      },
      launch: async () => {
        launches += 1;
      },
    });
    assert.equal(preflightRuns, 1, 'the readiness recheck must run on every start');
    assert.match(readinessRefusal(parseReadiness('READINESS: FAIL 39/40')) ?? '', /FAIL 39\/40/);
    assert.match(
      readinessRefusal(parseReadiness('READINESS: PASS 40/40')) ?? '',
      /missing the required policy suffix/,
      'a bare PASS line without its policy suffix must be refused',
    );
    assert.match(
      readinessRefusal(parseReadiness('FAIL  keeper funded  short\nREADINESS: PASS 40/40 (policy bf60b124c92f)')) ?? '',
      /FAIL row\(s\) appear in the output/,
      'a FAIL row beside a PASS line must be refused',
    );
    assert.equal(launches, 0, 'a start below 40/40 must not launch the keeper');
    assert.equal(failed.launched, false);
    assert.match(failed.refusal ?? '', /readiness is FAIL 39\/40/);
    assert.match(failed.refusal ?? '', /keeper funded/);

    const passed = await runStartWithReadiness({
      runPreflight: () => 'READINESS: PASS 40/40 (policy bf60b124c92f)',
      launch: async () => {
        launches += 1;
      },
    });
    assert.equal(passed.launched, true);
    assert.equal(passed.refusal, undefined);
    assert.equal(launches, 1);
  });

  it('rechecks readiness on every start and refuses a later start below 40/40', async () => {
    let preflightRuns = 0;
    let launches = 0;
    const start = async (output: string) =>
      runStartWithReadiness({
        runPreflight: () => {
          preflightRuns += 1;
          return output;
        },
        launch: async () => {
          launches += 1;
        },
      });

    const first = await start('READINESS: PASS 40/40 (policy bf60b124c92f)');
    assert.equal(first.launched, true);
    assert.equal(preflightRuns, 1);

    const second = await start('FAIL  keeper funded  short\nREADINESS: FAIL 39/40 (policy bf60b124c92f)');
    assert.equal(preflightRuns, 2, 'the readiness recheck must run on every start, not only the first');
    assert.equal(second.launched, false, 'a later start below 40/40 must not launch the keeper');
    assert.match(second.refusal ?? '', /FAIL 39\/40/);
    assert.equal(launches, 1);
  });

  it('refuses live unless readiness is PASS 40/40 and the operator is funded', () => {
    const ready = parseReadiness(passed40);
    assert.equal(
      liveRefusal({
        readiness: ready,
        operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
        operatorBalanceWei: 6_000_000_000_000_000n,
        floorWei: 5_000_000_000_000_000n,
      }),
      undefined,
    );

    const failed = parseReadiness('FAIL  keeper funded  short\nREADINESS: FAIL 39/40');
    const readinessRefusal = liveRefusal({
      readiness: failed,
      operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      operatorBalanceWei: 6_000_000_000_000_000n,
      floorWei: 5_000_000_000_000_000n,
    });
    assert.match(readinessRefusal ?? '', /readiness is FAIL 39\/40/);
    assert.match(readinessRefusal ?? '', /keeper funded/);

    const shortGate = liveRefusal({
      readiness: ready,
      operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      operatorBalanceWei: 1_000_000_000_000_000n,
      floorWei: 5_000_000_000_000_000n,
    });
    assert.match(shortGate ?? '', /below the 0\.005 ETH floor/);
    assert.match(shortGate ?? '', /short 0\.004 ETH/);

    const skipped = parseReadiness('READINESS: PASS 39/39 (1 skipped)');
    assert.match(
      liveRefusal({
        readiness: skipped,
        operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
        operatorBalanceWei: 6_000_000_000_000_000n,
        floorWei: 5_000_000_000_000_000n,
      }) ?? '',
      /readiness is PASS 39\/39/,
    );
    assert.match(
      liveRefusal({
        readiness: ready,
        operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
        operatorBalanceWei: undefined,
        floorWei: 5_000_000_000_000_000n,
        balanceError: 'rpc down',
      }) ?? '',
      /operator balance could not be read: rpc down/,
    );
    assert.match(
      liveRefusal({
        readiness: parseReadiness('no line'),
        operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
        operatorBalanceWei: undefined,
        floorWei: undefined,
      }) ?? '',
      /UNKNOWN/,
    );
  });

  it('refuses a live start below the 0.005 ETH operator floor before any keeper can send', () => {
    const ready = parseReadiness(passed40);
    const floor = signerFloorWei(undefined);
    assert.equal(floor, 5_000_000_000_000_000n, 'the default floor is 0.005 ETH');
    for (const balanceWei of [0n, floor - 1n, 1_000_000_000_000_000n]) {
      const refusal = liveRefusal({
        readiness: ready,
        operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
        operatorBalanceWei: balanceWei,
        floorWei: floor,
      });
      assert.match(refusal ?? '', /below the 0\.005 ETH floor/, `${balanceWei} wei must refuse live`);
      assert.equal(refusal === undefined, false, `live must not launch at ${balanceWei} wei`);
    }
    assert.equal(
      liveRefusal({
        readiness: ready,
        operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
        operatorBalanceWei: floor,
        floorWei: floor,
      }),
      undefined,
      'the floor itself is funded',
    );
    const source = readFileSync('scripts/keeper-command.ts', 'utf8');
    assert.match(
      source,
      /if \(refusal !== undefined\) \{\s*throw new Error\(`live refused:[\s\S]*?await launchKeeper\('live'\)/,
      'keeper live must throw on the refusal before it can launch a sending keeper',
    );
  });

  it('shows operator now, the rotation target and the start env operator in plain words', () => {
    const oldOperator = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0';
    const diverged = formatOperatorStatus({
      onChain: oldOperator,
      configured: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      rotationTarget: ROTATION_OPERATOR,
    });
    assert.match(diverged.join('\n'), /operator now\s+: 0xB2B3.* \(on chain\)/);
    assert.match(diverged.join('\n'), /operator expected : 0x7e0E.* NOT the operator yet/);
    assert.match(diverged.join('\n'), /start env operator: 0x7e0E.* — MISMATCH/);

    const after = formatOperatorStatus({
      onChain: ROTATION_OPERATOR,
      configured: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      rotationTarget: ROTATION_OPERATOR,
    });
    assert.match(after.join('\n'), /operator now\s+: 0x7e0E.* \(on chain\)/);
    assert.match(after.join('\n'), /rotation is done/);
    assert.match(after.join('\n'), /start env operator: 0x7e0E.* — MATCH/);

    const failedChain = formatOperatorStatus({
      onChain: undefined,
      onChainError: 'rpc down',
      configured: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      rotationTarget: ROTATION_OPERATOR,
    });
    assert.match(failedChain.join('\n'), /operator now\s+: FAILED — rpc down/);
  });

  it('marks the rotation state unknown when the operator() read FAILED, not NOT the operator yet', () => {
    const failedChain = formatOperatorStatus({
      onChain: undefined,
      onChainError: 'rpc down',
      configured: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      rotationTarget: ROTATION_OPERATOR,
    });
    const text = failedChain.join('\n');
    assert.match(text, /operator now\s+: FAILED — rpc down/);
    assert.match(text, /operator expected : 0x7e0E.*rotation state unknown — operator\(\) read FAILED/);
    assert.doesNotMatch(text, /NOT the operator yet/);
    assert.doesNotMatch(text, /rotation is done/);
  });
});

describe('lock, logs and keeper command lines', () => {
  it('parses a lock pid and refuses junk', () => {
    assert.equal(parseLockPid('30395\n'), 30395);
    assert.equal(parseLockPid(' 42 extra'), 42);
    assert.equal(parseLockPid(''), undefined);
    assert.equal(parseLockPid('not-a-pid'), undefined);
    assert.equal(parseLockPid('0'), undefined);
  });

  it('recognises only the keeper process command line', () => {
    assert.equal(isKeeperCommandLine('/usr/bin/node --import tsx src/index.ts'), true);
    assert.equal(isKeeperCommandLine('node\0dist/index.js'), true);
    assert.equal(isKeeperCommandLine('/usr/bin/node scripts/keeper-command.ts status'), false);
    assert.equal(isKeeperCommandLine('sleep 100'), false);
  });

  it('returns the last 30 lines without a trailing blank line', () => {
    const text = Array.from({ length: 35 }, (_, index) => `line ${index + 1}`).join('\n') + '\n';
    const tail = lastLines(text, 30);
    assert.equal(tail.length, 30);
    assert.equal(tail[0], 'line 6');
    assert.equal(tail[29], 'line 35');
    assert.deepEqual(lastLines('', 30), []);
    assert.deepEqual(lastLines('one\ntwo\n', 30), ['one', 'two']);
  });
});

describe('the installed keeper command', () => {
  it('installs a mode 700 shim on PATH, is idempotent, and runs keeper help', () => {
    const home = tempDir('keeper-install-home-');
    const prefix = tempDir('keeper-install-prefix-');
    try {
      const installer = resolve('deploy/termux/install.sh');
      const env = { ...process.env, HOME: home, PREFIX: prefix, TERMUX_VERSION: '1' };
      const first = spawnSync('bash', [installer], { env, encoding: 'utf8' });
      assert.equal(first.status, 0, `${first.stdout ?? ''}${first.stderr ?? ''}`);
      const shim = join(prefix, 'bin', 'keeper');
      assert.equal(existsSync(shim), true);
      assert.equal(statSync(shim).mode & 0o777, 0o700);
      const body = readFileSync(shim, 'utf8');
      assert.match(body, /deploy\/termux\/keeper-cli\.sh/);
      assert.match(body, /^#!/);

      const second = spawnSync('bash', [installer], { env, encoding: 'utf8' });
      assert.equal(second.status, 0, `${second.stdout ?? ''}${second.stderr ?? ''}`);
      assert.equal(readFileSync(shim, 'utf8'), body, 'a second install leaves the same shim');

      const help = spawnSync(shim, ['help'], {
        env: { ...process.env, HOME: home, PREFIX: prefix, TERMUX_VERSION: '1' },
        encoding: 'utf8',
      });
      assert.equal(help.status, 0, `${help.stdout ?? ''}${help.stderr ?? ''}`);
      for (const command of [
        'status',
        'start',
        'stop',
        'live',
        'rotate-operator',
        'allow-paths',
        'save-owner-keystore',
        'logs',
        'guide',
      ]) {
        assert.ok(help.stdout.includes(command), `keeper help must list ${command}`);
      }
      assert.equal(help.stdout.includes('\u001b['), false, 'piped help output has no ANSI color');
      const guide = spawnSync(shim, ['guide'], {
        env: { ...process.env, HOME: home, PREFIX: prefix, TERMUX_VERSION: '1' },
        encoding: 'utf8',
      });
      assert.equal(guide.status, 0, `${guide.stdout ?? ''}${guide.stderr ?? ''}`);
      assert.ok(guide.stdout.includes('Check the keeper now'), 'piped keeper guide prints the choices');
      assert.ok(guide.stdout.includes('keeper status'), 'piped keeper guide names the next commands');
      assert.equal(guide.stdout.includes('\u001b['), false, 'piped guide output has no ANSI color');
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(prefix, { recursive: true, force: true });
    }
  });

  it('the command wires each subcommand to its rule, and never puts a secret in the argv', () => {
    const source = readFileSync('scripts/keeper-command.ts', 'utf8');
    assert.match(source, /keeperStartEnv\(process\.env, 'dry'\)/, 'start and the readiness gate use the baked env');
    assert.match(source, /case 'start':\s*\n\s*await startCommand\(\);/, 'keeper start goes through the readiness recheck');
    assert.match(source, /runStartWithReadiness\(/, 'start runs the readiness 40-check recheck');
    assert.match(source, /launch: \(\) => launchKeeper\('dry'\)/, 'start launches dry only after readiness passes');
    assert.equal(/await launchKeeper\('dry'\)/.test(source), false, 'keeper start must not launch without the readiness recheck');
    assert.match(source, /await launchKeeper\('live'\)/, 'keeper live launches live mode');
    assert.match(source, /liveRefusal\(/, 'keeper live asks the shared live gate');
    assert.match(source, /'--address',\s*ROTATION_OPERATOR/, 'rotate-operator passes the rotation target');
    assert.match(source, /'scripts\/allow-paths\.ts'/, 'allow-paths runs the existing step');
    assert.match(source, /readHiddenLine\(/, 'owner key input uses the paste-safe hidden prompt');
    assert.match(source, /saveOwnerKeystore\(/, 'save-owner-keystore uses the checked writer');
    assert.match(source, /lastLines\(readFileSync\(chosen\.file, 'utf8'\), 30\)/, 'keeper logs shows 30 lines');
    assert.match(source, /formatLogLine\(line, COLOR, redactSecrets\)/, 'keeper logs styles stored lines and redacts secrets');
    assert.match(source, /renderHelp\(COLOR\)/, 'keeper help uses the shared guide');
    assert.match(source, /await guideCommand\(\)/, 'keeper guide is wired to the interactive menu');
    assert.match(source, /hintLine\(\s*statusHint\(/, 'keeper status ends with a situation hint');
    for (const line of source.split('\n')) {
      if (!line.includes('console.log')) continue;
      assert.equal(/\$\{\s*(?:privateKey|password|typed|again)\b/.test(line), false, `a log line prints a secret: ${line.trim()}`);
    }
    const wrapper = readFileSync('deploy/termux/keeper-cli.sh', 'utf8');
    assert.match(wrapper, /exec node --import tsx scripts\/keeper-command\.ts "\$@"/);
    assert.equal(wrapper.includes('PRIVATE_KEY'), false);
    assert.equal(wrapper.includes('OWNER_KEY'), false);
  });

  it('the owner scripts use the safe hidden prompt instead of their own raw reader', () => {
    for (const file of ['scripts/set-operator.ts', 'scripts/allow-paths.ts']) {
      const source = readFileSync(file, 'utf8');
      assert.match(source, /import \{ readHiddenLine \} from '\.\.\/src\/hidden-input\.js'/, `${file} imports the safe prompt`);
      assert.match(source, /readHiddenLine\(/, `${file} calls readHiddenLine`);
      assert.equal(source.includes('setRawMode'), false, `${file} no longer reads raw characters itself`);
      assert.equal(source.includes('promptHidden'), false, `${file} has no duplicate prompt`);
    }
  });

  it('the docs carry the one installer line and the subcommand list', () => {
    const termux = readFileSync('docs/TERMUX.md', 'utf8');
    assert.match(termux, /deploy\/termux\/install\.sh/);
    for (const command of ['keeper help', 'keeper guide', 'keeper status', 'keeper start', 'keeper stop', 'keeper live', 'keeper rotate-operator', 'keeper allow-paths', 'keeper save-owner-keystore', 'keeper logs']) {
      assert.ok(termux.includes(command), `docs/TERMUX.md must document ${command}`);
    }
    for (const line of termux.split('\n')) {
      if (!line.trim().startsWith('bash "')) continue;
      assert.equal(line.trim().endsWith('\\'), false, 'the installer line must be one line');
      assert.equal(/(?<![=!])!(?!=)/.test(line), false, 'the installer line must not contain !');
    }
  });

  it('the Termux:Boot writer exists and passes a shell syntax check', () => {
    const file = 'deploy/termux/install-boot.sh';
    assert.equal(existsSync(file), true, `${file} is missing`);
    const check = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
    assert.equal(check.status, 0, `${file} has a syntax error: ${check.stderr ?? ''}`);
    const body = readFileSync(file, 'utf8');
    assert.match(body, /\.termux\/boot\/start-keeper\.sh/);
  });

  it('the Termux:Boot script does not call a wake lock', () => {
    const home = tempDir('keeper-wake-home-');
    try {
      const installer = resolve('deploy/termux/install-boot.sh');
      const result = spawnSync('bash', [installer], {
        env: { ...process.env, HOME: home, TERMUX_VERSION: '1' },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, `${result.stdout ?? ''}${result.stderr ?? ''}`);
      const boot = readFileSync(join(home, '.termux', 'boot', 'start-keeper.sh'), 'utf8');
      assert.doesNotMatch(boot, /wake[-_ ]?lock/i, 'the boot script must not call a wake lock');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('the keeper supervisor exists, passes a shell syntax check, and is started by the boot script', () => {
    const file = 'deploy/termux/keeper-supervisor.sh';
    assert.equal(existsSync(file), true, `${file} is missing`);
    const check = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
    assert.equal(check.status, 0, `${file} has a syntax error: ${check.stderr ?? ''}`);
    const supervisor = readFileSync(file, 'utf8');
    assert.match(supervisor, /while true/);
    const home = tempDir('keeper-supervisor-boot-home-');
    try {
      const result = spawnSync('bash', [resolve('deploy/termux/install-boot.sh')], {
        env: { ...process.env, HOME: home, TERMUX_VERSION: '1' },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, `${result.stdout ?? ''}${result.stderr ?? ''}`);
      const boot = readFileSync(join(home, '.termux', 'boot', 'start-keeper.sh'), 'utf8');
      assert.match(boot, /nohup bash .*keeper-supervisor\.sh/);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('the boot script starts the supervisor, which restarts a live marker with keeper live', async () => {
    const home = tempDir('keeper-boot-live-home-');
    try {
      const root = join(home, 'aave-keeper-base');
      const bin = join(home, 'bin');
      const marker = join(home, 'restart-command.txt');
      mkdirSync(join(root, 'deploy', 'termux'), { recursive: true });
      mkdirSync(join(root, 'state'), { recursive: true });
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, 'node'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
      writeFileSync(join(root, 'state', 'keeper-mode'), 'live\n');
      writeFileSync(
        join(root, 'deploy', 'termux', 'keeper-cli.sh'),
        `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${marker}"\nexit 0\n`,
        { mode: 0o755 },
      );
      copyFileSync(resolve('deploy/termux/keeper-supervisor.sh'), join(root, 'deploy', 'termux', 'keeper-supervisor.sh'));
      const install = spawnSync('bash', [resolve('deploy/termux/install-boot.sh')], {
        env: { ...process.env, HOME: home, TERMUX_VERSION: '1' },
        encoding: 'utf8',
      });
      assert.equal(install.status, 0, `${install.stdout ?? ''}${install.stderr ?? ''}`);
      const bootScript = join(home, '.termux', 'boot', 'start-keeper.sh');
      const boot = spawnSync('bash', [bootScript], {
        env: {
          ...process.env,
          HOME: home,
          TERMUX_VERSION: '1',
          KEEPER_SUPERVISOR_ONCE: '1',
          PATH: `${bin}:/usr/bin:/bin`,
        },
        encoding: 'utf8',
      });
      assert.equal(boot.status, 0, `${boot.stdout ?? ''}${boot.stderr ?? ''}`);
      const deadline = Date.now() + 5_000;
      while (!existsSync(marker) && Date.now() < deadline) {
        await new Promise((resolveWait) => setTimeout(resolveWait, 50));
      }
      assert.equal(existsSync(marker), true, 'autostart must start the supervisor and restart the keeper');
      assert.equal(readFileSync(marker, 'utf8').trim(), 'live', 'autostart must use keeper live for a live marker');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('the supervisor starts the keeper when the locked process is absent', () => {
    const root = tempDir('keeper-supervisor-root-');
    try {
      const marker = join(root, 'started.txt');
      const bin = join(root, 'bin');
      mkdirSync(join(root, 'state'), { recursive: true });
      mkdirSync(join(root, 'deploy', 'termux'), { recursive: true });
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, 'node'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
      let absent = 2_000_000;
      while (existsSync(`/proc/${absent}`)) absent -= 1;
      writeFileSync(join(root, 'state', 'keeper.lock'), `${absent}\n`);
      writeFileSync(
        join(root, 'deploy', 'termux', 'keeper-cli.sh'),
        `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${marker}"\nexit 0\n`,
        { mode: 0o755 },
      );
      const result = spawnSync('bash', [resolve('deploy/termux/keeper-supervisor.sh')], {
        env: {
          ...process.env,
          KEEPER_ROOT: root,
          TERMUX_VERSION: '1',
          KEEPER_SUPERVISOR_ONCE: '1',
          PATH: `${bin}:${process.env.PATH ?? ''}`,
        },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, `${result.stdout ?? ''}${result.stderr ?? ''}`);
      assert.match(result.stdout, /keeper is down; starting it/);
      assert.equal(existsSync(marker), true, 'the restart path must run keeper start');
      assert.equal(readFileSync(marker, 'utf8').trim(), 'start');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the supervisor restarts a live keeper with keeper live, not keeper start', () => {
    const root = tempDir('keeper-supervisor-live-root-');
    try {
      const marker = join(root, 'started.txt');
      const bin = join(root, 'bin');
      mkdirSync(join(root, 'state'), { recursive: true });
      mkdirSync(join(root, 'deploy', 'termux'), { recursive: true });
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, 'node'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
      writeFileSync(join(root, 'state', 'keeper-mode'), 'live\n');
      let absent = 2_000_000;
      while (existsSync(`/proc/${absent}`)) absent -= 1;
      writeFileSync(join(root, 'state', 'keeper.lock'), `${absent}\n`);
      writeFileSync(
        join(root, 'deploy', 'termux', 'keeper-cli.sh'),
        `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${marker}"\nexit 0\n`,
        { mode: 0o755 },
      );
      const result = spawnSync('bash', [resolve('deploy/termux/keeper-supervisor.sh')], {
        env: {
          ...process.env,
          KEEPER_ROOT: root,
          TERMUX_VERSION: '1',
          KEEPER_SUPERVISOR_ONCE: '1',
          PATH: `${bin}:${process.env.PATH ?? ''}`,
        },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, `${result.stdout ?? ''}${result.stderr ?? ''}`);
      assert.equal(existsSync(marker), true, 'the restart path must run a keeper command');
      assert.equal(readFileSync(marker, 'utf8').trim(), 'live', 'a live keeper must restart with keeper live');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the supervisor restarts a dead keeper and sends an alert', async () => {
    const root = tempDir('keeper-supervisor-alert-');
    const received: { method?: string; url?: string; body: string }[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer | string) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        received.push({ method: req.method, url: req.url, body });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"id":"test"}');
      });
    });
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    try {
      const address = server.address();
      assert.ok(address !== null && typeof address !== 'string', 'the test alert server must have a port');
      const marker = join(root, 'started.txt');
      mkdirSync(join(root, 'state'), { recursive: true });
      mkdirSync(join(root, 'deploy', 'termux'), { recursive: true });
      let absent = 2_000_000;
      while (existsSync(`/proc/${absent}`)) absent -= 1;
      writeFileSync(join(root, 'state', 'keeper.lock'), `${absent}\n`);
      writeFileSync(
        join(root, 'deploy', 'termux', 'keeper-cli.sh'),
        `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${marker}"\nexit 0\n`,
        { mode: 0o755 },
      );
      const result = await new Promise<{ status: number | null; stdout: string; stderr: string }>((resolveRun) => {
        const child = spawn('bash', [resolve('deploy/termux/keeper-supervisor.sh')], {
          env: {
            ...process.env,
            KEEPER_ROOT: root,
            TERMUX_VERSION: '1',
            KEEPER_SUPERVISOR_ONCE: '1',
            ALERT_NTFY_URL: `http://127.0.0.1:${address.port}`,
            ALERT_NTFY_TOPIC: 'watchdog-test-topic',
            ALERT_WEBHOOK_URL: '',
            TELEGRAM_BOT_TOKEN: '',
            TELEGRAM_CHAT_ID: '',
          },
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer | string) => {
          stdout += chunk.toString();
        });
        child.stderr.on('data', (chunk: Buffer | string) => {
          stderr += chunk.toString();
        });
        child.on('close', (status) => resolveRun({ status, stdout, stderr }));
      });
      assert.equal(result.status, 0, `${result.stdout ?? ''}${result.stderr ?? ''}`);
      assert.equal(existsSync(marker), true, 'the watchdog must run keeper start');
      assert.equal(readFileSync(marker, 'utf8').trim(), 'start');
      assert.equal(received.length, 1, 'the watchdog must send one alert after a restart');
      assert.equal(received[0]?.method, 'POST');
      const alert = JSON.parse(received[0]?.body ?? '{}') as { topic?: string; message?: string };
      assert.equal(alert.topic, 'watchdog-test-topic');
      assert.match(alert.message ?? '', /keeper supervisor: keeper was down; restarted keeper/);
    } finally {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the docs carry one safe PM2 autostart installer line', () => {
    const termux = readFileSync('docs/TERMUX.md', 'utf8');
    const lines = termux.split('\n').filter((line) => line.includes('install-autostart.sh'));
    assert.equal(lines.length, 1, 'docs/TERMUX.md must carry exactly one installer line');
    const line = lines[0] ?? '';
    assert.equal(line.includes('<<'), false, 'the installer line must not use a heredoc');
    assert.equal(line.trim().endsWith('\\'), false, 'the installer line must not continue');
    assert.equal(/(?<![=!])!(?!=)/.test(line), false, 'the installer line must not contain !');
    assert.match(line, /aave-keeper-base/);
    assert.match(line, /akb-main/);

    const script = 'deploy/termux/install-autostart.sh';
    assert.equal(existsSync(script), true, `${script} is missing`);
    const check = spawnSync('bash', ['-n', script], { encoding: 'utf8' });
    assert.equal(check.status, 0, `${script} has a syntax error: ${check.stderr ?? ''}`);
    const body = readFileSync(script, 'utf8');
    assert.match(body, /install-boot\.sh/);
    assert.doesNotMatch(body, /wake[-_ ]?lock/i, 'the autostart installer must not install or call a wake lock');
    assert.match(body, /keeper-supervisor\.sh/);
    assert.match(body, /pm2 save/);
    const boot = readFileSync('deploy/termux/install-boot.sh', 'utf8');
    assert.match(boot, /pm2 resurrect/);
  });

  it('keeps --restart-delay and --cwd as PM2 options on the oracle line', () => {
    const script = 'deploy/termux/install-autostart.sh';
    const body = readFileSync(script, 'utf8');
    const line = body.split('\n').find((row) => row.includes('ORACLE_NAME') && row.includes('pm2 start'));
    assert.ok(line !== undefined, 'the oracle PM2 start line must exist');
    const parts = line.split(' -- ');
    const pm2Part = parts[0] ?? '';
    assert.match(pm2Part, /--restart-delay\s+10000/, '--restart-delay must be a PM2 option before --');
    assert.match(pm2Part, /--cwd\s+"\$ROOT"/, '--cwd must be a PM2 option before --');
    const scriptPart = parts.slice(1).join(' -- ');
    assert.doesNotMatch(scriptPart, /--restart-delay/, '--restart-delay must not be passed to the oracle script');
    assert.doesNotMatch(scriptPart, /--cwd/, '--cwd must not be passed to the oracle script');
    assert.match(scriptPart, /--loop/, 'the oracle loop flag must still be passed to the script');
  });
});
