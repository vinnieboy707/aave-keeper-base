// PURPOSE: Eslintrc module or file in aave-keeper-base.
"use strict";
// Strict preset for every active .js/.mjs/.cjs file. The package is ESM, so
// .js and .mjs parse as modules; .cjs parses as a classic script and must say
// "use strict". Warnings count as failures through --max-warnings 0.
module.exports = {
  root: true,
  env: { node: true, browser: true, es2022: true },
  parserOptions: { ecmaVersion: 2022, sourceType: "module" },
  extends: ["eslint:recommended"],
  ignorePatterns: [
    "node_modules/",
    "dist/",
    "contracts/build/",
    "contracts/out/",
    "contracts/cache/",
    "instruments/node_modules/",
    "state/",
    "logs/",
    "out/",
    "coverage/"
  ],
  rules: {
    "strict": ["error", "never"],
    "no-undef": "error",
    "no-implicit-globals": "error",
    "no-eval": "error",
    "no-implied-eval": "error",
    "eqeqeq": ["error", "always"],
    "no-unused-vars": ["error", { "args": "after-used", "argsIgnorePattern": "^_", "varsIgnorePattern": "^_", "caughtErrors": "none" }],
    "no-console": "off",
    "no-empty": ["error", { "allowEmptyCatch": false }],
    "no-unreachable": "error",
    "no-dupe-keys": "error",
    "no-dupe-args": "error",
    "no-func-assign": "error",
    "no-unsafe-negation": "error",
    "no-unsafe-optional-chaining": "error",
    "no-fallthrough": "error",
    "no-warning-comments": ["warn", { "terms": ["todo", "fixme", "xxx", "hack"], "location": "start" }],
    "no-empty-catch": "error",
    "no-swallowed-promise": "error",
    "no-floating-promise": "error"
  },
  overrides: [
    {
      files: ["**/*.cjs"],
      parserOptions: { sourceType: "script" },
      rules: { "strict": ["error", "global"] }
    },
    {
      files: [".eslint/rules/*.js"],
      parserOptions: { sourceType: "script" },
      rules: { "strict": ["error", "global"] }
    }
  ]
};
