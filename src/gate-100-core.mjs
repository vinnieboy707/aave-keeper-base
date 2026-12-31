// PURPOSE: Pure rules for the 100/100 gate command.
/**
 * Pure rules for the 100/100 gate command.
 *
 * Kept in plain ESM so `scripts/gate-100.mjs` can load them with plain node
 * and `tests/gate-100.test.ts` can pin each count and refusal without network,
 * filesystem or a key.
 */
import { FINISH_TARGET_ETH, FINISH_TARGET_WEI } from './finish-plan.mjs';

const PROOF_ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const PROOF_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Parse `strict OK` or `N strict-mode violation(s)`; never default a failed read to zero. */
export function parseStrictProblems(output) {
  const text = typeof output === 'string' ? output : '';
  if (/^strict OK:/m.test(text)) {
    return { problems: 0, reason: 'strict OK' };
  }
  const match = /(\d+)\s+strict-mode violation/.exec(text);
  if (match !== null && match[1] !== undefined) {
    const problems = Number(match[1]);
    return { problems, reason: `${problems} strict-mode violation(s)` };
  }
  return { problems: undefined, reason: 'no strict OK line and no strict-mode violation count' };
}

/** Convert a proof count word such as `Eighty-three`, `One hundred one` or `80` to a number. */
export function proofWordToNumber(word) {
  if (typeof word !== 'string') return undefined;
  const lower = word.trim().toLowerCase();
  if (/^\d+$/.test(lower)) return Number(lower);
  if (lower === 'one hundred') return 100;
  if (lower.startsWith('one hundred ')) {
    const rest = proofWordToNumber(lower.slice('one hundred '.length));
    return rest !== undefined && rest >= 1 && rest <= 99 ? 100 + rest : undefined;
  }
  const parts = lower.split('-');
  if (parts.length === 1) {
    const only = parts[0] ?? '';
    const small = PROOF_ONES.indexOf(only);
    if (small >= 0) return small;
    const tens = PROOF_TENS.indexOf(only);
    return tens >= 2 ? tens * 10 : undefined;
  }
  if (parts.length !== 2) return undefined;
  const tens = PROOF_TENS.indexOf(parts[0] ?? '');
  const ones = PROOF_ONES.indexOf(parts[1] ?? '');
  if (tens < 2 || ones < 1 || ones > 9) return undefined;
  return tens * 10 + ones;
}

/**
 * Read the proof header count and the table row count from
 * docs/TEST-RED-PROOFS.md. A missing or unreadable header is not zero: the
 * stated count is undefined and the line fails with the reason.
 */
export function parseProofCounts(proofText) {
  const text = typeof proofText === 'string' ? proofText : '';
  const lines = text.split('\n');
  const headerPattern = /^([A-Za-z0-9]+(?:[- ][A-Za-z0-9]+){0,3}) guard proofs, recorded on /;
  const header = lines.find((line) => headerPattern.test(line));
  const rows = lines.filter(
    (line) => line.startsWith('| ') && !line.startsWith('| Guard |') && !line.startsWith('| ---'),
  ).length;
  if (header === undefined) {
    return { statedWord: undefined, stated: undefined, rows, matches: false, reason: 'proof header line not found' };
  }
  const match = headerPattern.exec(header);
  const statedWord = match?.[1];
  const stated = proofWordToNumber(statedWord);
  if (stated === undefined) {
    return {
      statedWord,
      stated: undefined,
      rows,
      matches: false,
      reason: `proof header count "${statedWord ?? ''}" is not a readable number`,
    };
  }
  const matches = stated === rows;
  return {
    statedWord,
    stated,
    rows,
    matches,
    reason: matches ? 'header count matches proof rows' : `header says ${stated} but the table has ${rows} rows`,
  };
}

/** The webhook pair check: both set, both unset (NOT LOADED), or an incomplete pair failure. */
export function webhookStatus(env) {
  const url = typeof env?.KEEPER_WEBHOOK_URL === 'string' ? env.KEEPER_WEBHOOK_URL.trim() : '';
  const token =
    typeof env?.RELAY_KEEPER_TOKEN === 'string' && env.RELAY_KEEPER_TOKEN.trim() !== ''
      ? env.RELAY_KEEPER_TOKEN.trim()
      : typeof env?.KEEPER_WEBHOOK_TOKEN === 'string'
        ? env.KEEPER_WEBHOOK_TOKEN.trim()
        : '';
  if (url !== '' && token !== '') {
    return {
      ok: true,
      value: 'present (KEEPER_WEBHOOK_URL set: yes, KEEPER_WEBHOOK_TOKEN set: yes; accepted token names: RELAY_KEEPER_TOKEN or KEEPER_WEBHOOK_TOKEN; values not printed)',
    };
  }
  if (url === '' && token === '') {
    return {
      ok: true,
      value: 'NOT LOADED (KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN are unset; accepted token names: RELAY_KEEPER_TOKEN or KEEPER_WEBHOOK_TOKEN)',
    };
  }
  return {
    ok: false,
    value:
      `FAILED — webhook env pair incomplete (KEEPER_WEBHOOK_URL set: ${url === '' ? 'no' : 'yes'}, ` +
      `KEEPER_WEBHOOK_TOKEN set: ${token === '' ? 'no' : 'yes'}; accepted token names: RELAY_KEEPER_TOKEN or KEEPER_WEBHOOK_TOKEN; values not printed)`,
  };
}

/** The signer check from env: compare a public configured address, never read a key. */
export function signerStatus(env, chainOperator) {
  const signer = typeof env?.SIGNER_ADDRESS === 'string' ? env.SIGNER_ADDRESS.trim() : '';
  const operator = typeof env?.OPERATOR_ADDRESS === 'string' ? env.OPERATOR_ADDRESS.trim() : '';
  if (signer !== '' && operator !== '' && signer.toLowerCase() !== operator.toLowerCase()) {
    return {
      ok: false,
      value: `FAILED — SIGNER_ADDRESS ${signer} and OPERATOR_ADDRESS ${operator} disagree`,
    };
  }
  const configured = signer !== '' ? signer : operator;
  if (configured === '') {
    return {
      ok: true,
      value: 'NOT LOADED (SIGNER_ADDRESS and OPERATOR_ADDRESS are unset)',
    };
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(configured)) {
    return { ok: false, value: 'FAILED — configured signer address is not a 20-byte hex address' };
  }
  if (typeof chainOperator !== 'string' || chainOperator === '') {
    return { ok: false, value: 'FAILED — on-chain operator address was not read' };
  }
  if (configured.toLowerCase() === chainOperator.toLowerCase()) {
    return { ok: true, value: `${configured} matches on-chain operator ${chainOperator}` };
  }
  return {
    ok: false,
    value: `FAILED — env signer ${configured} does not match on-chain operator ${chainOperator}`,
  };
}

/** Compare an on-chain role address with the expected address and an optional env address. */
export function addressMatch(actual, expected, envValue) {
  if (typeof actual !== 'string' || actual === '') {
    return { ok: false, value: 'FAILED — on-chain address was not read' };
  }
  if (actual.toLowerCase() !== expected.toLowerCase()) {
    return { ok: false, value: `FAILED — on-chain address ${actual} does not match expected ${expected}` };
  }
  const raw = typeof envValue === 'string' ? envValue.trim() : '';
  if (raw === '') {
    return { ok: true, value: `${actual} matches expected ${expected}` };
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    return { ok: false, value: 'FAILED — env address is not a 20-byte hex address' };
  }
  if (raw.toLowerCase() !== expected.toLowerCase()) {
    return { ok: false, value: `FAILED — env address ${raw} does not match expected ${expected}` };
  }
  return { ok: true, value: `${actual} matches expected ${expected} and env address ${raw}` };
}

/** Operator balance against the exact 0.005 ETH finish target in wei; never rounds and never zeroes a failed read. */
export function operatorBalanceStatus(balanceWei) {
  if (typeof balanceWei !== 'bigint') {
    return { ok: false, value: 'FAILED — operator balance was not read' };
  }
  if (balanceWei >= FINISH_TARGET_WEI) {
    return {
      ok: true,
      value: `${balanceWei} wei is at or above ${FINISH_TARGET_WEI} wei (${FINISH_TARGET_ETH} ETH target); shortfall 0 wei`,
    };
  }
  const shortfall = FINISH_TARGET_WEI - balanceWei;
  return {
    ok: false,
    value: `${balanceWei} wei is below ${FINISH_TARGET_WEI} wei (${FINISH_TARGET_ETH} ETH target); shortfall ${shortfall} wei`,
  };
}

/**
 * The first real error line from a failed `npm run verify` output.
 * Never returns an empty string: an empty output or one with no error line is
 * reported as such, never as a pass.
 */
export function verifyFailureReason(output) {
  const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
  const text = typeof output === 'string' ? output.replace(ansi, '') : '';
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const isBanner = (line) =>
    line.startsWith('>') ||
    line.startsWith('#') ||
    /^TAP version\b/i.test(line) ||
    /^npm (?:notice|warn)\b/i.test(line);
  const isZeroCount = (line) =>
    /\b0 (?:errors?|failures?|failed|violations?|problems?)\b/i.test(line) || /^#\s*fail\s+0\b/i.test(line);
  const looksLikeError = (line) =>
    !isZeroCount(line) &&
    (/^not ok\b/i.test(line) ||
      /^[✖✗]/u.test(line) ||
      /\berror TS\d+:/i.test(line) ||
      /\bError:/.test(line) ||
      /\bFAILED\b/.test(line) ||
      /\bFAIL\b/.test(line) ||
      /\bfailed\b/i.test(line) ||
      /\bviolation/i.test(line) ||
      /AssertionError/.test(line));
  const errorLine = lines.find((line) => !isBanner(line) && looksLikeError(line));
  const fallback = lines.find((line) => !isBanner(line));
  const picked = errorLine ?? fallback;
  if (picked === undefined) {
    return lines.length === 0 ? 'no output from npm run verify' : 'no error line in npm run verify output';
  }
  return picked.length > 300 ? `${picked.slice(0, 297)}...` : picked;
}

/** Count PASS and FAIL gate lines and compute the exit code (non-zero when any line fails). */
export function summarizeGate(lines) {
  const pass = lines.filter((line) => line.status === 'PASS').length;
  const fail = lines.filter((line) => line.status === 'FAIL').length;
  return { pass, fail, total: lines.length, exitCode: fail > 0 ? 1 : 0 };
}
