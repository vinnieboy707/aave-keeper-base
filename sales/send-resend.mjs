// Send approved outreach drafts with Resend.
// Default is a dry run. Use --send only after Chenzo approves the exact text.
// Secrets come from the environment only: RESEND_API_KEY and FROM_EMAIL.
// FROM_EMAIL must be on a domain verified in Resend (checked before any send).

import { readFile } from 'node:fs/promises';

const args = new Set(process.argv.slice(2));
const doSend = args.has('--send');
const drafts = JSON.parse(await readFile(new URL('./emails.json', import.meta.url), 'utf8'));
const emails = drafts.emails ?? [];

if (!emails.length) {
  console.error('No emails in sales/emails.json');
  process.exit(1);
}

const key = process.env.RESEND_API_KEY;
const from = process.env.FROM_EMAIL;

function domainOf(address) {
  const m = address.match(/<([^>]+)>/);
  const a = (m ? m[1] : address).trim();
  const at = a.lastIndexOf('@');
  return at >= 0 ? a.slice(at + 1).toLowerCase() : '';
}

if (!doSend) {
  console.log(`DRY RUN: ${emails.length} drafts. Nothing sent.`);
  for (const e of emails) console.log(`- ${e.id}: to ${e.to} | ${e.subject}`);
  console.log('To send after approval: set RESEND_API_KEY and FROM_EMAIL, then run: node sales/send-resend.mjs --send');
  process.exit(0);
}

if (!key) {
  console.error('RESEND_API_KEY is not set. Export it in your shell; do not save it in a file. Nothing sent.');
  process.exit(1);
}
if (!from) {
  console.error('FROM_EMAIL is not set. Example: "Chenzo <hello@your-verified-domain>". Nothing sent.');
  process.exit(1);
}

const fromDomain = domainOf(from);
if (!fromDomain) {
  console.error('FROM_EMAIL has no domain. Nothing sent.');
  process.exit(1);
}

async function resend(path, init = {}) {
  const res = await fetch(`https://api.resend.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { ok: res.ok, status: res.status, json, text };
}

// Verify the sending domain before any send.
const domains = await resend('/domains');
if (!domains.ok) {
  console.error(`Could not list Resend domains (HTTP ${domains.status}). Nothing sent.`);
  process.exit(1);
}
const list = domains.json?.data ?? [];
const match = list.find((d) => String(d.name).toLowerCase() === fromDomain && String(d.status).toLowerCase() === 'verified');
if (!match) {
  const seen = list.map((d) => `${d.name} (${d.status})`).join(', ') || 'none';
  console.error(`Sending domain ${fromDomain} is not verified in Resend. Domains on this account: ${seen}. Nothing sent.`);
  process.exit(1);
}

let sent = 0;
let failed = 0;
for (const e of emails) {
  const r = await resend('/emails', {
    method: 'POST',
    body: JSON.stringify({ from, to: [e.to], subject: e.subject, text: e.body }),
  });
  if (r.ok) {
    sent += 1;
    console.log(`SENT ${e.id} -> ${e.to} (id ${r.json?.id ?? 'unknown'})`);
  } else {
    failed += 1;
    console.error(`FAILED ${e.id} -> ${e.to} (HTTP ${r.status}) ${r.json?.message ?? ''}`.trim());
  }
  await new Promise((resolve) => setTimeout(resolve, 600));
}
console.log(`Done. sent=${sent} failed=${failed}`);
process.exit(failed ? 1 : 0);
