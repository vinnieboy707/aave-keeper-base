# ClickHouse interview kit — Sr. Software Engineer, Console Core API

For Vincent Edward Hernandez Jr. (Chenzo). Updated 2027-01-01 (California time).

## Status: no interview yet, and the application is not sent

- **No invitation found.** Gmail has no message from `clickhouse.com` or `ashbyhq.com` (checked 2027-01-01). The application was never submitted, so there is nothing for ClickHouse to invite yet.
- **Application still blocked.** The live Ashby form (checked 2027-01-01) marks three fields as required with `*`: **Your Location**, **sponsorship Yes/No**, and **AI consent Yes/No**. The form does not accept an application without these answers. A URL field (LinkedIn, website or GitHub) is optional.
- Nothing was sent on 2027-01-01.

## Read this first — what the AI may and may not do

1. **The AI cannot do the interview for Chenzo.** If an AI poses as Chenzo on a call, in a chat, or in a recorded answer, and ClickHouse detects it, he can be rejected and banned from future applications. Several employers also cancel offers after a hire for this.
2. **A take-home, live coding test or whiteboard answer must be Chenzo's own work.** The copilot can point him to his own notes and the approved answers here. It does not write a test answer for him to submit as his own.
3. **The copilot never invents experience, a degree or an employer.** It can only return text from `question-bank.json`, and every answer is tied to a source in his real work.
4. **Say it out loud if asked.** The job post asks for honest use of AI tools. The kit includes an honest answer for that question.
5. **What the kit is for:** a notes sheet and a live helper that suggests the right real fact while Chenzo speaks his own answer. That is allowed and useful. It is not a stand-in speaker.

## What is in the kit

| File | Use |
|---|---|
| `company-role-brief.md` | What ClickHouse does, what the role owns, the posted bar, pay, location, and the official interview process. |
| `technical-topics.md` | Likely technical topics, each tied to a line in the job post, with what Chenzo can really say and where the gap is. |
| `question-bank.md` | 28 questions with answers in Chenzo's voice, drawn only from his real work. Read this before the call. |
| `question-bank.json` | The same answers as data. Source for the copilot and the check. |
| `copilot.mjs` | Live copilot. A local lookup tool: type or paste the interviewer's question, get the 2–3 best answers from the bank in his voice. No network, no model, so it cannot make up a fact. |
| `../../scripts/check-interview-kit.mjs` | Check that every answer has a source and that the bank does not claim a degree, an invented employer or a year count. |

## Start the copilot on the call

```
node applications/interview-kit/clickhouse-console-api/copilot.mjs --serve
```

Then open http://127.0.0.1:8787 in a browser. Type the question the interviewer just asked. The page shows the best matching answers with the source line and the honesty note. Copy nothing into a script; answer in your own words.

One-shot lookup from the terminal:

```
node applications/interview-kit/clickhouse-console-api/copilot.mjs "how do you handle api versioning"
```

No AI key is set in this environment. The copilot is a local search over approved answers on purpose: it cannot hallucinate a fact about Chenzo.

## Run the check

```
node scripts/check-interview-kit.mjs
```
