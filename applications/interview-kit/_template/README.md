# Generic interview kit template

For Vincent Edward Hernandez Jr. (Chenzo). Copy this folder to `applications/interview-kit/<role-slug>/` and fill it for one role.

## What this kit is for
- A notes sheet and a live helper that suggests the right real fact while Chenzo speaks his own answer.
- It is not a stand-in speaker. The AI cannot do the interview for Chenzo.

## Hard rules
1. The AI cannot do the interview for Chenzo. If an AI poses as Chenzo on a call, in a chat, or in a recorded answer, and the employer detects it, he can be rejected and banned from future applications.
2. A take-home, live coding test or whiteboard answer must be Chenzo's own work. The copilot can point him to his own notes and the approved answers here. It does not write a test answer for him to submit as his own.
3. The copilot never invents experience, a degree or an employer. It can only return text from `question-bank.json`, and every answer is tied to a source in his real work.
4. Say it out loud if asked. The kit includes an honest answer for that question.
5. If a question needs a fact that is not in the bank, say so and give the short honest answer instead of guessing.

## How to instantiate a new kit
1. Copy this folder: `cp -r applications/interview-kit/_template applications/interview-kit/<role-slug>`.
2. Fill `company-role-brief.md` and `technical-topics.md`.
3. Fill `question-bank.json`: meta (kit name, links, required_ids), facts, and answers. Keep every answer tied to a real source. Keep the honest gaps.
4. Run `node applications/interview-kit/<role-slug>/copilot.mjs --markdown` to build `question-bank.md`.
5. Run `node scripts/check-interview-kit.mjs applications/interview-kit/<role-slug>` and fix any problem it reports.
6. Add the kit path to `applications/tracker.md` and `applications/README.md`.

## Files
| File | Use |
|---|---|
| `company-role-brief.md` | Company, role, pay, location, requirements, interview process, form fields. |
| `technical-topics.md` | Likely technical topics mapped to job-post lines, with real work and gaps. |
| `question-bank.md` | Questions and answers in Chenzo's voice. Read before the call. Generated. |
| `question-bank.json` | Source data for the copilot and the check. Edit here. |
| `copilot.mjs` | Live copilot. Local lookup only. No network, no model. |
| `../../scripts/check-interview-kit.mjs` | Check that every answer has a source and that the bank does not claim a degree, an invented employer or a year count. |

## Start the copilot on the call
```
node applications/interview-kit/<role-slug>/copilot.mjs --serve
```
Then open http://127.0.0.1:8787. Type the question the interviewer just asked.

One-shot lookup:
```
node applications/interview-kit/<role-slug>/copilot.mjs "how do you handle api versioning"
```

No AI key is set in this environment. The copilot is a local search over approved answers on purpose: it cannot hallucinate a fact about Chenzo.

## Run the check
```
node scripts/check-interview-kit.mjs applications/interview-kit/<role-slug>
```
