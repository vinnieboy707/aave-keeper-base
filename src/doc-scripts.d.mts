/** Types for src/doc-scripts.mjs: doc script reference rules (m255). */
export function findMissingScriptRefs(
  text: string,
  scripts: ReadonlySet<string> | Record<string, string>,
  file?: string,
): string[];
