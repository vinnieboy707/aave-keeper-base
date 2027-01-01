# Resend — Backend Engineer, Trust and Safety — draft application

Status: SUBMISSION FAILED on 2026-12-31 around 15:50 PST. The Ashby form was filled and Submit clicked twice. Both attempts returned: "We couldn't submit your application. Your application submission was flagged as possible spam." No confirmation was received. Resume uploaded: applications/resume/Vincent_Edward_Hernandez_Jr_Resume_2026-12-31.pdf. Apply at https://jobs.ashbyhq.com/resend/7da26fc5-1958-43f2-97dd-7df9a8256119 (Americas posting). Posted 30 Dec 2026. Pay USD 165,000–220,000. Remote, Americas or European time zones. On-call rotation.

Fit: 3/5. Better fit than the other two on the written case answer, still weak on the stated bar: 8+ years software engineering with substantial production backend operations. The resume shows one role since 2024. Do not claim years Chenzo cannot show.

## Form fields (filled on 2026-12-31)
- Name: Vincent Edward Hernandez (Chenzo)
- Email: vinnieboy707@gmail.com
- Resume upload: applications/resume/Vincent_Edward_Hernandez_Jr_Resume_2026-12-31.pdf (placeholders filled with the facts Chenzo gave; the 2024–Present role kept as in the May 2026 resume)
- Are you in an Americas time zone? Yes (Ukiah, California, Pacific Time)
- What country are you based in? United States
- LinkedIn (required): https://www.linkedin.com/in/vincent-hernandez-200870459
- GitHub: https://github.com/vinnieboy707
- Twitter/X: left blank
- Other (portfolio/personal site): https://aave-health-api.chronos707.workers.dev/
- How did you hear about us? Resend careers page (Ashby job board).

## Required written answer 1 — Why do you want to join Resend?
I build systems that decide what to send and what to hold. I run an Aave liquidation keeper and an arbitrage engine where nothing is sent until it passes fail-closed gates (profit floor, gas ceiling, price-impact cap), and every send is checked against the receipt afterward. Trust and safety at an email platform is the same shape of problem at a much larger scale: the hard part is not blocking bad mail, it is not blocking good mail while you do it.

Resend is interesting to me because deliverability is the product. A false positive on a legitimate sender is a real outage for them, so the tolerance for a sloppy rule is zero. I want to work on the queues and data models behind those decisions, with people who treat false positives as bugs. I write plainly, I keep receipts, and I am happy to be on call.

## Required written answer 2 — Anti-abuse metrics case question
"Say you own anti-abuse for an email sending platform. How would you know it's working?"

I would split it into three questions: are attackers stopped, are good senders unharmed, and how fast do we learn when either answer is wrong.

1. Behind the scenes, not just the inbox
- Complaint rate per 1,000 delivered (postmaster and feedback loops), overall and by tenant, stream and dedicated IP.
- Bounce rate split into hard, soft and blocked, with suppression-list health.
- Spam-trap hits and blocklist listings for shared and dedicated IPs and for the sending domains.
- Content signals that precede complaints: link domains, attachment types, header anomalies, authentication results (SPF, DKIM, DMARC alignment).

2. Are good senders unharmed (false positives)
- False-positive rate: good mail blocked, quarantined or delayed, measured per enforcement rule and per tenant segment.
- Appeal volume and the share overturned, plus median time to restore a wrongly blocked sender.
- Throttle and rate-limit impact on transactional mail (password resets, receipts): how many legitimate messages were delayed, and by how long.
- New-tenant friction: share of new domains that reach first successful delivery without a manual review.

3. Speed and coverage of enforcement
- Time from first abusive signal to block, and abuse-wave lifetime before and after a rule ships.
- Share of abuse caught before the first complaint, not after.
- Rule coverage: which abuse classes (phishing, spam runs, list bombing, snowshoe, compromised accounts) have a detector, and which do not.

4. Possible gaps and blind spots
- Complaint lag: complaints arrive hours or days after the abuse, so complaint rate is a rear-view metric. Trap and signup signals are faster but noisier.
- Shared infrastructure: on shared IPs, one bad sender hurts many good ones, so per-IP reputation can punish innocent tenants. Measure at tenant and domain level too.
- Appeal bias: only senders who notice and appeal show up. Silent false positives (a small sender who just leaves) are undercounted; sample delivery logs to find them.
- Label noise: "good" and "bad" labels come from past rules and appeals, so detectors can inherit old mistakes. Audit a random sample by hand each period.
- Attackers adapt: a rule that works this month may be gamed next month. Watch rule hit rates over time, not only the abuse total.
- Small tenants: per-tenant rates are noisy at low volume. Use pooled baselines and confidence bounds so a small sender is not blocked on one complaint.
- Cost of review: every manual review and every delay has a cost. Track queue age and review time so the system does not stay safe by becoming slow.

If I had to pick one number for the dashboard, it is "good mail blocked per million sent, with median time to restore". A system that blocks every bad sender by also blocking good ones is not working; it is just quiet.

## Before submit — Chenzo must decide
1. LinkedIn URL (required on the form).
2. Finish the resume with real dates and no placeholders; real years of backend work.
3. Confirm the Americas time zone answer (Pacific: yes).
4. Approve the two written answers.
