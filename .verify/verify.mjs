#!/usr/bin/env node
// PURPOSE: Strict lint step for the repository: ESLint strict preset plus the.
// Strict lint step for the repository: ESLint strict preset plus the
// no-silent-failure rules, with warnings counted as failures.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = process.cwd();
const ESLINT = join(REPO, "node_modules", ".bin", process.platform === "win32" ? "eslint.cmd" : "eslint");

if (!existsSync(ESLINT)) {
  console.error("[verify] eslint is not installed; run npm ci");
  process.exit(1);
}
const patterns = [".", ".agents", ".eslint", ".eslintrc.cjs", ".verify"].filter((pattern) =>
  existsSync(join(ROOT, pattern))
);
console.log(`[verify] lint: eslint --max-warnings 0 --ext .js,.mjs,.cjs ${patterns.join(" ")}`);
const result = spawnSync(
  ESLINT,
  [
    "--no-eslintrc",
    "-c",
    join(REPO, ".eslintrc.cjs"),
    "--rulesdir",
    join(REPO, ".eslint", "rules"),
    "--max-warnings",
    "0",
    "--ext",
    ".js,.mjs,.cjs",
    ...patterns
  ],
  { cwd: ROOT, stdio: "inherit", env: process.env }
);
if (result.error) {
  console.error(`[verify] lint FAILED: ${result.error.message}`);
  process.exit(1);
}
const code = result.status === null ? 1 : result.status;
console.log(`[verify] lint ${code === 0 ? "PASS" : "FAIL"} (exit ${code})`);
process.exitCode = code;
