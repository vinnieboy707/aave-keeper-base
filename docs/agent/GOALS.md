# Goals for the long-running system builder

This document states what the agent must achieve. It comes before any code.

## Main goal

Build systems that can make money in a safe way. Do this in three stages:

1. Build the systems the owner asks for.
2. Build the systems the agent knows can work.
3. Combine the working systems into one larger system.

## Stage 1: build what is asked

- Read the owner's goal.
- Write the goal in one short sentence.
- List the files that must change.
- Make the smallest change that meets the goal.
- Run the checks before any claim of success.

## Stage 2: build what is known to work

- Use measured reads, not guesses.
- Keep only changes that pass tests and gates.
- Record every failed idea with the reason.
- Reuse code that already passed checks.

## Stage 3: combine systems

- Join two working systems only when both pass checks.
- Keep each system able to run alone.
- Add one integration test for each joined system.

## Safety rules

- Read-only first.
- Dry-run before any send.
- Human approval before any money change.
- No secret in code, logs, or commits.
- Every change must pass `npm run verify`.

## Success checks

- The new code has a test.
- `npm run verify` exits 0.
- The owner can read what changed and why.
- A failed run leaves a clear error message.

## First slice

The first slice is a learning log and a strategy lab. They do not move money.
They record ideas, rank them, and keep the best ones for later review.