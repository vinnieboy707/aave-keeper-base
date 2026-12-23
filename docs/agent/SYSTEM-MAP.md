# System map for the long-running agent

This map shows how the parts connect. It is a plan, not running code yet.

```mermaid
flowchart TD
  Goal[Owner goal] --> Plan[Plan]
  Plan --> Build[Build smallest change]
  Build --> Check[Run checks]
  Check -->|pass| Learn[Learning log]
  Check -->|fail| Fix[Fix cause]
  Fix --> Check
  Learn --> Lab[Strategy lab]
  Lab --> Rank[Rank ideas]
  Rank --> Combine[Combine working systems]
  Combine --> Check
```

## Parts

- `Goal`: the owner's request in one sentence.
- `Plan`: files to change and tests to add.
- `Build`: the smallest code change.
- `Check`: lint, tests, verify.
- `Learn`: a log of what worked and what failed.
- `Lab`: a dry-run place to try ideas.
- `Rank`: sort ideas by measured value.
- `Combine`: join two working systems.

## Rules

- No part may skip `Check`.
- `Lab` never sends money.
- `Combine` needs one integration test.