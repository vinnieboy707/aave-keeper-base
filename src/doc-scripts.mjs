// PURPOSE: Doc script reference rules (m255).
/**
 * Doc script reference rules (m255).
 *
 * Pure: finds every `npm run <name>` or `npm run-script <name>` reference in a
 * documentation string whose script package.json does not define. The caller
 * supplies the file list and the script map; this module reads no file, env or
 * network.
 */
const SCRIPT_NAME = /^[A-Za-z0-9:_-]+$/;

function cleanToken(token) {
  return token.replace(/^[`'"(]+/, '').replace(/[`'"),.;:]+$/, '');
}

/**
 * Returns one `file:line: message` string per reference whose script is not in
 * `scripts`.
 */
export function findMissingScriptRefs(text, scripts, file = '<doc>') {
  const failures = [];
  const known = scripts instanceof Set ? scripts : new Set(Object.keys(scripts ?? {}));
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/npm\s+(?:run-script|run)\b/g)) {
      const rest = line.slice(match.index + match[0].length);
      const tokens = rest.split(/\s+/);
      let candidate = '';
      for (const raw of tokens) {
        if (raw === '') continue;
        const token = cleanToken(raw);
        // A closing backtick or punctuation directly after `npm run` is prose
        // ("`npm run` and ..."), not a reference to a script.
        if (token === '') break;
        if (token === '--') break;
        if (token.startsWith('-')) continue;
        candidate = token;
        break;
      }
      if (candidate === '') continue;
      if (!SCRIPT_NAME.test(candidate)) continue;
      if (!known.has(candidate)) {
        failures.push(`${file}:${index + 1}: npm run ${candidate} is not a script in package.json`);
      }
    }
  });
  return failures;
}
