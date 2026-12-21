# m228 disk use and cleanup list (2026-12-20)

[← docs map](../INDEX.md)

Read-only disk audit for Chenzo of the cloud workspace and the
`aave-keeper-base` repository. Nothing was deleted. No money path, key, live
Supabase write or network call was used. The dead full-disk chat
`0c233ca8-dd1f-4c6e-a079-c644795814bd` is already archived, so it is not
touched here.

Every size below comes from `du` or `find` run in this workspace. No size is
guessed. `du -sh` shows disk use rounded to one decimal in 1024-based units
(`M` = MiB); the file table uses apparent byte size from `find`, divided by
1048576. All times are California time (`America/Los_Angeles`, PST, UTC-8 on
this date). Read time: 2026-12-20 07:30 to 07:33 PST, source: commands run in
the cloud workspace folder `/workspace/chats/20542283addc5115a412e2dc` at
`HEAD` `005b40154687bed31768b6ea176d9e9f3f2ebad8` on branch
`freebuff/20542283addc5115a412e2dc`.

## 1. Totals and biggest folders

Measured at 2026-12-20 07:33 PST:

```text
$ du -sh .
275M	.
```

Cloud workspace total: **275M** (this chat folder). The repository working tree
measured by tracked files only is **17M** (`git ls-files` total). The current
clone's `.git` is a 4.0K pointer file to the shared git directory
`/workspace/repo.git`, which measured **38M** with `du -sh`; it sits outside
this chat folder and is kept.

Ten biggest top-level folders and files in the cloud workspace (plus the two
next rows from the same command):

```text
$ du -h --max-depth=1 . 2>/dev/null | sort -h | tail -12
600K	./handoff
1.2M	./scripts
1.9M	./src
2.1M	./tests
3.6M	./buffy-workspace
4.0M	./docs
5.0M	./data
6.7M	./honeycomb-mcp-server
42M	./repo
50M	./chronos-console
158M	./node_modules
275M	.
```

| Rank | Path | Measured size |
| --- | --- | --- |
| 1 | `node_modules/` | 158M |
| 2 | `chronos-console/` | 50M |
| 3 | `repo/` | 42M |
| 4 | `honeycomb-mcp-server/` | 6.7M |
| 5 | `data/` | 5.0M |
| 6 | `docs/` | 4.0M |
| 7 | `buffy-workspace/` | 3.6M |
| 8 | `tests/` | 2.1M |
| 9 | `src/` | 1.9M |
| 10 | `scripts/` | 1.2M |

`chronos-console/`, `honeycomb-mcp-server/`, `buffy-workspace/` and `repo/` are
untracked sibling folders inside this chat workspace. Each is its own git
working tree with its own remote. They are not tracked or ignored by the
`aave-keeper-base` tree.

Ten biggest files in the cloud workspace, by apparent byte size:

```text
$ find . -type f -printf '%s\t%p\n' 2>/dev/null | sort -nr | head -10 | awk -F'\t' '{printf "%.1fM\t%s\n", $1/1048576, $2}'
16.4M	./chronos-console/.git/objects/pack/pack-2961ecd10bfe421966a1abfce17d207353fb8648.pack
10.9M	./node_modules/esbuild/bin/esbuild
10.9M	./node_modules/@esbuild/linux-x64/bin/esbuild
9.0M	./node_modules/@electric-sql/pglite/dist/pglite.wasm
8.7M	./node_modules/typescript/lib/typescript.js
8.6M	./node_modules/solc/soljson.js
7.5M	./repo/.git/objects/pack/pack-e31192643bbcfec642bcaec0c7f37db951662eab.pack
6.0M	./node_modules/@electric-sql/pglite/dist/pglite.data
5.9M	./node_modules/typescript/lib/_tsc.js
4.5M	./chronos-console/tooling/chain-history/edge-evidence/csv/swaps.csv
```

Nine files in the whole workspace are over 5 MB (`find . -type f -size +5M`
printed `9` lines). All nine are inside `node_modules/`, `repo/.git/` or
`chronos-console/`; none is tracked by `aave-keeper-base`.

## 2. Ten biggest build output, cache, log, dependency and archived-data items

Measured with `du -sh`, `du -h --max-depth=1 node_modules`, and the special
directories command at 2026-12-20 07:32 to 07:33 PST:

```text
$ du -h --max-depth=1 node_modules 2>/dev/null | sort -h | tail -10
2.1M	node_modules/abitype
2.6M	node_modules/@types
5.2M	node_modules/@noble
8.8M	node_modules/solc
12M	node_modules/esbuild
13M	node_modules/ox
23M	node_modules/typescript
27M	node_modules/@electric-sql
62M	node_modules/viem
158M	node_modules

$ du -sh node_modules repo chronos-console honeycomb-mcp-server buffy-workspace /tmp/m224-scratch /workspace/repo.git
158M	node_modules
42M	repo
50M	chronos-console
6.7M	honeycomb-mcp-server
3.6M	buffy-workspace
17M	/tmp/m224-scratch
38M	/workspace/repo.git
```

Sorted largest first, the ten biggest rebuildable or archived items:

| Rank | Path | Measured size | What it is |
| --- | --- | --- | --- |
| 1 | `node_modules/` | 158M | Dependency install (largest parts: `viem` 62M, `@electric-sql` 27M, `typescript` 23M, `ox` 13M, `esbuild` 12M, `solc` 8.8M, `@noble` 5.2M) |
| 2 | `repo/.git/` | 27M | Git clone history of the untracked `repo/` clone |
| 3 | `chronos-console/.git/` | 21M | Git clone history of the untracked `chronos-console/` clone |
| 4 | `/tmp/m224-scratch/` | 17M | m224 scratch copy from `git archive` plus proof harness; outside the workspace folder, on the same cloud host |
| 5 | `chronos-console/tooling/` | 8.5M | Tracked chain-history evidence and tooling in the `chronos-console` clone; includes `tooling/chain-history/` 7.0M and `swaps.csv` 4.5M |
| 6 | `chronos-console/history/` | 8.4M | Tracked history data in the `chronos-console` clone |
| 7 | `chronos-console/ingest/` | 8.2M | Tracked ingest data in the `chronos-console` clone |
| 8 | `honeycomb-mcp-server/.git/` | 3.9M | Git clone history of the untracked `honeycomb-mcp-server/` clone |
| 9 | `repo/contracts/out/` | 3.7M | Forge build output inside the untracked `repo/` clone, ignored by its `.gitignore` |
| 10 | `data/liquidation-scout/cache-mainnet.json` | 2.3M | Tracked scout cache, written by `scripts/liquidation-scout.mjs:46` |

Smaller items from the same measurements: `buffy-workspace/.git/` 1.5M,
`handoff/log/` 588K (143 tracked files), `repo/contracts/build/` 176K and
`repo/contracts/cache/` 24K (both ignored). `logs/`, `dist/`, `.cache/` and
`contracts/build/` do not exist at the top of the current `aave-keeper-base`
working tree (`du` printed `No such file or directory`), and `contracts/out/`
is not present there.

## 3. Tracked files over 5 MB

Command and real output at 2026-12-20 07:33 PST:

```text
$ git ls-files -z | xargs -0 du -b -- 2>/dev/null | awk -F'\t' '$1 > 5242880 {printf "%d\t%.2f MB\t%s\n", $1, $1/1048576, $2}' | sort -nr
(end over-5MB list)

$ git ls-files -z | xargs -0 du -b -- 2>/dev/null | awk -F'\t' '$1 > 5242880 {print}' | wc -l
0

$ git ls-files -z | xargs -0 du -b -- 2>/dev/null | sort -nr | head -3 | awk -F'\t' '{printf "%d bytes (%.2f MB)\t%s\n", $1, $1/1048576, $2}'
2367437 bytes (2.26 MB)	data/liquidation-scout/cache-mainnet.json
1846787 bytes (1.76 MB)	data/liquidation-scout/mainnet.json
886860 bytes (0.85 MB)	data/api-map.json
```

No tracked file is over 5 MB. Nothing in `aave-keeper-base` bloats a clone at
the 5 MB line. The largest tracked file is
`data/liquidation-scout/cache-mainnet.json` at 2,367,437 bytes (2.26 MB). It is
a cache written by `scripts/liquidation-scout.mjs:46`, and it is tracked.
`data/liquidation-scout/mainnet.json` at 1,846,787 bytes (1.76 MB) is the
scout's full output table, also tracked. Both are under the 5 MB line, so this
audit does not propose ignoring them; changing that would be Chenzo's call and
would need a tracked-file decision, not a cleanup by this task.

## 4. Safe to delete compared with only found here

Each clone was checked for branch state, unpushed commits and ignored or
untracked files. Real output at 2026-12-20 07:33 PST:

```text
$ for d in repo chronos-console honeycomb-mcp-server buffy-workspace; do echo "-- $d"; git -C "$d" remote -v 2>&1 | head -2; git -C "$d" log -1 --format='%h %ci %s' 2>&1; git -C "$d" status --short --branch 2>&1 | head -6; done
-- repo
origin	https://github.com/vinnieboy707/aave-keeper-base.git (fetch)
origin	https://github.com/vinnieboy707/aave-keeper-base.git (push)
a226e0f 2026-12-17 15:55:56 +0000 Match WEBHOOKS auth wording to the keeper and prove the doc guard
## HEAD (no branch)
-- chronos-console
origin	https://github.com/vinnieboy707/chronos-console.git (fetch)
origin	https://github.com/vinnieboy707/chronos-console.git (push)
b63cfc0 2026-12-19 11:07:57 +0000 Audit edge function drift: decisions, ingest, relay-agent stale on live
## main...origin/main
-- honeycomb-mcp-server
origin	https://github.com/vinnieboy707/honeycomb-mcp-server.git (fetch)
origin	https://github.com/vinnieboy707/honeycomb-mcp-server.git (push)
c900a6c 2026-12-18 20:41:43 -0800 Merge pull request #4 from vinnieboy707/claude/kit-1.1.0
## main...origin/main
-- buffy-workspace
origin	https://github.com/vinnieboy707/buffy-workspace.git (fetch)
origin	https://github.com/vinnieboy707/buffy-workspace.git (push)
ee02b9d 2026-12-18 11:55:15 +0000 Add one-minute chat watcher with loud auth failure and half-task restart proofs
## main...origin/main [ahead 1]
```

```text
$ for d in repo chronos-console honeycomb-mcp-server buffy-workspace; do echo "-- $d"; git -C "$d" status --short --ignored 2>&1 | head -30; done
-- repo
!! contracts/build/
!! contracts/cache/
!! contracts/out/
-- chronos-console
-- honeycomb-mcp-server
-- buffy-workspace

$ echo -n 'repo origin/main..HEAD count: '; git -C repo rev-list --count origin/main..HEAD; git -C repo merge-base --is-ancestor HEAD origin/main; echo $?
repo origin/main..HEAD count: 0
0
-- chronos-console
HEAD: b63cfc0bbe00a8b22bf48b92ecfbaf82841c2034
origin/main: b63cfc0bbe00a8b22bf48b92ecfbaf82841c2034
origin/main..HEAD count: 0
-- honeycomb-mcp-server
HEAD: c900a6c2fe95a2ca2c363978dd88b706762b579f
origin/main: c900a6c2fe95a2ca2c363978dd88b706762b579f
origin/main..HEAD count: 0
-- buffy-workspace
HEAD: ee02b9de48ad2aad9aba81a45c425cf4312ec062
origin/main: f2975a0d14d05162b4f715cf6bd04010f605ac3c
origin/main..HEAD count: 1

ignored build paths under repo: git -C repo status --porcelain --ignored 2>/dev/null | awk '$1=="!!"{print $2}' | while read p; do du -sh "repo/$p" 2>/dev/null; done
176K	repo/contracts/build/
24K	repo/contracts/cache/
3.7M	repo/contracts/out/
```

### Safe to delete (rebuild or re-download)

| Exact path | Measured size | Why it is safe |
| --- | --- | --- |
| `node_modules/` | 158M | Dependency install rebuilt by `npm ci` from the tracked `package-lock.json`; no tracked or unique file is inside |
| `chronos-console/` | 50M | Untracked clone at `b63cfc0`; `HEAD` equals `origin/main`, 0 commits ahead, no untracked or ignored files; can be re-cloned from `https://github.com/vinnieboy707/chronos-console.git` |
| `repo/` | 42M | Untracked clone of `aave-keeper-base` at detached `a226e0f`; commit is in `origin/main`, 0 commits ahead; only ignored build files (`contracts/out/` 3.7M, `contracts/build/` 176K, `contracts/cache/` 24K); can be re-cloned from `https://github.com/vinnieboy707/aave-keeper-base.git` |
| `/tmp/m224-scratch/` | 17M | m224 scratch copy made from `git archive` plus the proof harness; outside the chat workspace folder; no repository data lives only there |
| `honeycomb-mcp-server/` | 6.7M | Untracked clone at `c900a6c`; `HEAD` equals `origin/main`, 0 commits ahead, no untracked or ignored files; can be re-cloned from `https://github.com/vinnieboy707/honeycomb-mcp-server.git` |

Build output inside `repo/` is also safe alone: `repo/contracts/out/` 3.7M,
`repo/contracts/build/` 176K, `repo/contracts/cache/` 24K (3.9M together,
already counted in the 42M for `repo/`).

### Holds something only found there (keep)

| Exact path | Measured size | Reason to keep |
| --- | --- | --- |
| `buffy-workspace/` | 3.6M | Branch is ahead of `origin/main` by 1 commit, `ee02b9d` (`Add one-minute chat watcher with loud auth failure and half-task restart proofs`). That commit exists only in this workspace |
| `data/liquidation-scout/` | 4.1M | Tracked snapshots: `cache-mainnet.json` 2.3M, `mainnet.json` 1.8M, `watchlist.json` 28K. The scout writes them, but they are committed files; deleting them changes git state and needs Chenzo's decision |
| `handoff/log/` | 588K | 143 tracked handoff notes in this repository |
| `state/` | 4.0K | Keeper runtime state, ignored by git and listed as needed across restarts in `docs/INDEX.md` |
| `/workspace/repo.git/` | 38M | Shared git directory for this worktree (`.git` is a pointer to it), outside this chat folder; it holds this repository's git history and loose objects; not a cleanup target |
| `repo/` tracked content, `chronos-console/` tracked content, `honeycomb-mcp-server/` tracked content | included above | Also exist at their remotes; only the whole untracked clone folders are safe to remove, not individual tracked files inside them while keeping the folder |

The `aave-keeper-base` tracked working tree measures **17M**
(`git ls-files -z | xargs -0 du -ch | tail -1` printed `17M total`). It is the
source of truth and stays.

## 5. Space a cleanup would free and the safest first deletion

Using only the measured `du -sh` numbers:

- Safe inside the cloud workspace: `node_modules/` 158M + `chronos-console/`
  50M + `repo/` 42M + `honeycomb-mcp-server/` 6.7M = **256.7M** from the
  displayed values.
- Safe outside the workspace folder, same host: `/tmp/m224-scratch/` **17M**.
- Workspace total measured: **275M**. The safe workspace items account for
  about 93% of it (256.7M of 275M). After deleting them, the kept items are
  the tracked working tree (17M tracked-file total), `buffy-workspace/` 3.6M
  and the small repository files. The listed sizes are rounded by `du`, so the
  sum of parts is not expected to equal 275M to the last megabyte.
- Not freeable without Chenzo's decision: `buffy-workspace/` 3.6M (holds the
  unpushed commit), tracked snapshots under `data/liquidation-scout/` 4.1M,
  and the shared `/workspace/repo.git/` 38M.

**Single safest first deletion: `node_modules/` (158M).** It is the biggest
safe item, every byte can be rebuilt with `npm ci` from the tracked
`package-lock.json`, and no tracked or unique file lives inside it. The only
cost is network time to reinstall.

Nothing was deleted for this record.

## 6. Checks

The checks below were run on the final tree with this record, its
`docs/INDEX.md` row and the current `origin/main` (m225, m226, m227) in place,
at 2026-12-20 07:39 PST. Real output:

```text
$ node scripts/docs-check.mjs
docs OK: 77 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree
EXIT_CHECK_DOCS=0

$ node scripts/index-check.mjs
docs index OK: 119 entry(ies) resolve, 41 audit/profit doc(s) listed
EXIT_CHECK_INDEX=0

$ npm run typecheck

> aave-keeper-base@0.3.0 typecheck
> tsc --noEmit -p tsconfig.json && tsc -p tsconfig.scripts.json && tsc --noEmit -p tsconfig.tests.json

EXIT_TYPECHECK=0
```

Exit codes: `npm run check:docs` **0** (run as `node scripts/docs-check.mjs`),
`npm run check:index` **0** (run as `node scripts/index-check.mjs`),
`npm run typecheck` **0**.

## 7. Limits

- Sizes are from this cloud workspace container only. The phone (Termux)
  device and the user's laptop were not measured.
- `du -sh` reports allocated disk blocks rounded to one decimal; the file
  table uses apparent byte sizes. Both sources are named next to each number.
- `find` and `du` run as the workspace user. Permission failures would have
  shown as error text in the captured output; none appeared in the commands
  shown here. The missing top-level `logs/`, `dist/`, `.cache/` and
  `contracts/build/` paths in the current tree were reported by `du` as
  `No such file or directory`, and that is stated in section 2 rather than
  reported as zero.
- The sibling git clones were checked with `git status --ignored` and remote
  ancestry. Their remote servers were not contacted; `origin/main` is the last
  fetched remote ref stored in each clone.
