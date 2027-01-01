#!/usr/bin/env node
// Live copilot for the ClickHouse Console Core API interview kit.
// Local lookup over question-bank.json only. No network, no model, no invented facts.
//
// Usage:
//   node copilot.mjs "how do you handle api versioning"     one-shot lookup
//   node copilot.mjs --serve [port]                         local page (default 8787)
//   node copilot.mjs --markdown                             write question-bank.md from the JSON

import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const bankPath = join(here, "question-bank.json");
const mdPath = join(here, "question-bank.md");

export function loadBank() {
  return JSON.parse(readFileSync(bankPath, "utf8"));
}

const STOP = new Set(
  ("a an the and or of to in on for with about is are was were be been being do does did " +
    "you your yours i me my we our they them their he she it its this that these those what " +
    "how why when where which who whom can could would should will shall may might must have " +
    "has had not no yes so if then than as at by from up out into over under again more most " +
    "some any all each every few many much other such own same too very just don't tell give " +
    "walk through talk describe explain say please kind like").split(/\s+/)
);

function norm(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9+#.\-\s]/g, " ").replace(/\s+/g, " ").trim();
}

function tokens(s) {
  return norm(s).split(" ").filter((t) => t.length > 1 && !STOP.has(t));
}

export function search(bank, question, limit = 3) {
  const q = norm(question);
  if (!q) return [];
  const qt = tokens(question);
  const scored = [];

  for (const a of bank.answers) {
    let score = 0;
    const hits = new Set();

    // Strong: whole keyword phrase appears in the question.
    for (const kw of a.keywords || []) {
      const k = norm(kw);
      if (k.length > 2 && q.includes(k)) {
        score += 6 + Math.min(4, k.split(" ").length * 2);
        for (const t of tokens(kw)) hits.add(t);
      }
    }
    // Also match against the question text of the entry (exact phrase).
    const aq = norm(a.question);
    if (aq && q.length > 8 && (aq.includes(q) || q.includes(aq.split(" / ")[0]))) score += 5;

    // Token overlap with keywords, question and topic.
    const hay = new Set([...tokens((a.keywords || []).join(" ")), ...tokens(a.question), ...tokens(a.topic)]);
    for (const t of qt) {
      if (hay.has(t)) {
        score += 1.5;
        hits.add(t);
      }
      // Light stem match for words of 5+ chars (version/versioning, retry/retries).
      else if (t.length >= 5) {
        for (const h of hay) {
          if (h.length >= 5 && (h.startsWith(t.slice(0, 5)) || t.startsWith(h.slice(0, 5)))) {
            score += 0.75;
            hits.add(t);
            break;
          }
        }
      }
    }
    if (score > 0) scored.push({ a, score, hits: [...hits] });
  }

  scored.sort((x, y) => y.score - x.score || x.a.id.localeCompare(y.a.id));
  return scored.slice(0, limit);
}

function printResults(bank, question, results) {
  if (results.length === 0) {
    console.log("No stored answer matches that question.");
    console.log("Say plainly: \"I do not have that fact in my notes. Here is what I can say honestly:\" and give the closest real fact.");
    console.log("Do not guess or invent an answer.");
    return;
  }
  console.log(`Question: ${question}`);
  console.log("Answers below come only from question-bank.json. Speak them in your own words.\n");
  results.forEach((r, i) => {
    console.log(`--- ${i + 1}. ${r.a.topic} — match ${r.score.toFixed(1)} (${r.a.id}) ---`);
    console.log(`Q: ${r.a.question}`);
    console.log(`A: ${r.a.answer}`);
    console.log(`Source: ${r.a.source}`);
    console.log(`Honesty note: ${r.a.honesty}`);
    console.log("");
  });
}

function markdown(bank) {
  const lines = [];
  lines.push("# Question bank — ClickHouse Console Core API");
  lines.push("");
  lines.push("Generated from `question-bank.json`. Do not edit by hand; run `node copilot.mjs --markdown`.");
  lines.push("");
  lines.push(`Updated: ${bank.meta.updated}. Owner: ${bank.meta.owner}.`);
  lines.push("");
  lines.push("## Rules");
  for (const r of bank.meta.rules) lines.push(`- ${r}`);
  lines.push("");
  lines.push(`## Facts only Chenzo may not change`);
  lines.push("");
  lines.push(`- Legal name: ${bank.facts.legal_name} (goes by ${bank.facts.goes_by})`);
  lines.push(`- Location: ${bank.facts.location}`);
  lines.push(`- Email: ${bank.facts.email} | Phone: ${bank.facts.phone}`);
  lines.push(`- LinkedIn: ${bank.facts.linkedin}`);
  lines.push(`- GitHub: ${bank.facts.github}`);
  lines.push(`- Entity: ${bank.facts.entity}`);
  lines.push(`- Role on resume: ${bank.facts.role_on_resume}`);
  lines.push(`- Education: ${bank.facts.education}`);
  lines.push(`- Work authorization: ${bank.facts.work_authorization}`);
  lines.push(`- Skills: ${bank.facts.skills}`);
  lines.push("");
  lines.push("### Gaps to admit, never hide");
  for (const [k, v] of Object.entries(bank.facts.gaps)) lines.push(`- **${k}**: ${v}`);
  lines.push("");
  lines.push("## Questions and answers");
  lines.push("");
  bank.answers.forEach((a, i) => {
    lines.push(`### ${i + 1}. ${a.topic}: ${a.question}`);
    lines.push("");
    lines.push(a.answer);
    lines.push("");
    lines.push(`- Source: ${a.source}`);
    lines.push(`- Honesty note: ${a.honesty}`);
    lines.push("");
  });
  return lines.join("\n");
}

function pageHtml(bank) {
  const safe = JSON.stringify(bank).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ClickHouse copilot — real answers only</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, -apple-system, Segoe UI, sans-serif; margin: 0; padding: 20px; max-width: 900px; margin-inline: auto; }
  h1 { font-size: 1.2rem; margin: 0 0 4px; }
  .warn { border-left: 4px solid #b45309; padding: 8px 12px; margin: 12px 0; background: rgba(180,83,9,.08); }
  input[type=text] { width: 100%; box-sizing: border-box; font-size: 1.1rem; padding: 10px 12px; border: 1px solid #888; border-radius: 6px; }
  button { font-size: 1rem; padding: 8px 14px; margin-top: 8px; cursor: pointer; }
  .card { border: 1px solid #8884; border-radius: 8px; padding: 12px 14px; margin: 12px 0; }
  .topic { font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; opacity: .7; }
  .answer { font-size: 1.05rem; white-space: pre-wrap; }
  .note { font-size: .85rem; opacity: .8; margin-top: 8px; }
  .q { font-size: .85rem; opacity: .75; margin-bottom: 6px; }
</style></head>
<body>
<h1>ClickHouse Console Core API — live copilot</h1>
<div class="warn"><strong>Rules:</strong> speak every answer yourself. Do not read a script. This tool only finds your own real facts. It does not invent experience, a degree or an employer. Any take-home or live coding must be your own. If asked, say you use notes and an AI helper.</div>
<input id="q" type="text" placeholder="Type the interviewer's question…" autofocus>
<button id="go">Find answer</button>
<div id="out"></div>
<script>
const BANK = ${safe};
const STOP = new Set(${JSON.stringify([...STOP])});
const norm = s => String(s||"").toLowerCase().replace(/[^a-z0-9+#.\\-\\s]/g," ").replace(/\\s+/g," ").trim();
const tok = s => norm(s).split(" ").filter(t => t.length > 1 && !STOP.has(t));
function search(qtext, limit) {
  const q = norm(qtext); if (!q) return [];
  const qt = tok(qtext); const out = [];
  for (const a of BANK.answers) {
    let score = 0;
    for (const kw of a.keywords || []) {
      const k = norm(kw);
      if (k.length > 2 && q.includes(k)) score += 6 + Math.min(4, k.split(" ").length * 2);
    }
    const aq = norm(a.question);
    if (aq && q.length > 8 && (aq.includes(q) || q.includes(aq.split(" / ")[0]))) score += 5;
    const hay = new Set([...tok((a.keywords||[]).join(" ")), ...tok(a.question), ...tok(a.topic)]);
    for (const t of qt) {
      if (hay.has(t)) score += 1.5;
      else if (t.length >= 5) for (const h of hay) { if (h.length >= 5 && (h.startsWith(t.slice(0,5)) || t.startsWith(h.slice(0,5)))) { score += 0.75; break; } }
    }
    if (score > 0) out.push({ a, score });
  }
  out.sort((x,y) => y.score - x.score || x.a.id.localeCompare(y.a.id));
  return out.slice(0, limit);
}
function esc(s){ const d=document.createElement("div"); d.textContent=s; return d.innerHTML; }
function show() {
  const q = document.getElementById("q").value;
  const res = search(q, 3);
  const out = document.getElementById("out");
  if (!res.length) {
    out.innerHTML = '<div class="card"><div class="answer">No stored answer matches. Say: “I do not have that fact in my notes. Here is what I can say honestly:” and give the closest real fact. Do not guess.</div></div>';
    return;
  }
  out.innerHTML = res.map(r => '<div class="card"><div class="topic">' + esc(r.a.topic) + '</div><div class="q">' + esc(r.a.question) + '</div><div class="answer">' + esc(r.a.answer) + '</div><div class="note">Honesty note: ' + esc(r.a.honesty) + '</div></div>').join("");
}
document.getElementById("go").addEventListener("click", show);
document.getElementById("q").addEventListener("keydown", e => { if (e.key === "Enter") show(); });
</script>
</body></html>`;
}

const args = process.argv.slice(2);
if (args.includes("--markdown")) {
  const bank = loadBank();
  writeFileSync(mdPath, markdown(bank) + "\n");
  console.log(`Wrote ${mdPath} (${bank.answers.length} answers).`);
} else if (args.includes("--serve")) {
  const bank = loadBank();
  const portArg = args.find((a) => /^\d+$/.test(a));
  const port = Number(portArg || 8787);
  const html = pageHtml(bank);
  const server = createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/" || req.url.startsWith("/?"))) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (req.method === "GET" && req.url.startsWith("/api/search")) {
      const url = new URL(req.url, "http://127.0.0.1");
      const q = url.searchParams.get("q") || "";
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(search(bank, q, 3)));
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Use / for the page.");
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Copilot ready: http://127.0.0.1:${port}`);
    console.log("Local only. Answers come from question-bank.json, " + bank.answers.length + " entries. No network calls.");
  });
} else {
  const bank = loadBank();
  const question = args.filter((a) => !a.startsWith("--")).join(" ").trim() ||
    "tell me about yourself";
  printResults(bank, question, search(bank, question, 3));
}
