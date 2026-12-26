## 2026-12-26T17:10:31Z · agent: freebuff · device: freebuff-cloud · item: fix-phone-and-laptop-cron-install-lines-in-daily · branch: freebuff/cd9fd79c715c9f699b43b82a

- did: Separated phone and laptop cron install lines in docs/DAILY-OPS.md: Termux PATH uses HOME/../usr/bin, laptop PATH uses HOME/.local/bin and /usr/local/bin. check:docs and check:layout pass.
- next: Chenzo runs the cron line on the phone and laptop if local scheduling is wanted.
- done: docs fix complete
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
