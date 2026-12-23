# File inventory for the long-running agent

This is the first inventory. It lists every tracked file. It is a starting point,
not a final trim.

## How to use this file

- Keep: files that pass checks and support the main goal.
- Trim: files that duplicate work or add risk.
- Drop: files that are unused and have no test.
- Ask: files that need the owner's decision.

## Tracked files

See `git ls-files` for the full list. The count at the time of this file was 1419.

## First trim targets

- Duplicate docs that say the same thing in different words.
- Scripts with no entry in `package.json`.
- Tests that only check old wording.
- Any file that holds a secret or a hardcoded value.

## Rule

No file is deleted until its test is moved or removed with a reason.