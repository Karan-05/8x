# 8x

System design submission for the Founding Engineer role at [8x](https://8x.social).

## Contents

| File / Dir | Description |
|---|---|
| `8x_karan_allagh_submission.pdf` | Full system design — 15 sections |
| `8x_karan_allagh_submission.md` | Source markdown (regenerate PDF with `npx md-to-pdf`) |
| `demo/` | Working Next.js 15 reference implementation |
| `ai-logs/` | Three AI session transcripts referenced in §13 |
| `submission_style.css` | PDF stylesheet |

## Running the demo

```bash
cd demo
npm install
npm run dev
# open http://localhost:3000
```

No env vars. No Docker. SQLite DB is created on first run.

## Design summary

The submission designs a creator communication platform as 8x's orchestration primitive — not just a notification system. Every payment, approval, rejection, job offer, and support question flows through one durable substrate:

- **Transactional outbox** — events cannot be lost even if Inngest is down during a deploy
- **Materialized `inbox_items`** — creator-facing read model, not a query-time UNION
- **DB-level idempotency** — duplicate events rejected at the constraint layer, not application logic
- **Creator lifecycle state machine** — source → onboarding → active → top_performer / at_risk → released
- **Conservative AI support bot** — answers with cited sources, escalates financial and judgment calls

The five orchestration states (`source → brief → evaluate → pay → release`) are domain-agnostic. The same substrate scales from UGC to any vertical where humans need to be coordinated at scale.

---

*Karan Allagh — May 2026*
