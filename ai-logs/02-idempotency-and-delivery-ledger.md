# AI Session Log — Idempotency Layering & Delivery Ledger
**Tool:** Claude Code (claude-sonnet-4-6)  
**Date:** April 2026  
**Session:** Idempotency design — pressure testing the crash scenario

> Lightly edited for clarity. This log captures the failure-mode analysis behind the delivery ledger and DB-level idempotency choices.

---

## Context

After the initial data model was settled, the focus shifted to the idempotency question: what happens in the window after a provider ACKs a send but before the DB is updated? This is the classic "crash between ACK and commit" problem. The discussion below shows why provider retries, queue retries, and application checks are not enough on their own.

---

## Exchange — Crash Window Analysis

**Me:**
> Walk me through the idempotency failure modes. Inngest says it retries jobs — why isn't that sufficient?

**Claude:**
> Inngest's built-in deduplication is keyed on event ID and has a 24-hour window. That handles the most common case: a job is queued twice for the same event. But it doesn't cover the specific failure window you should worry about.

> Here's the scenario:
> 1. Inngest job picks up `payment.created` event (event_id = `abc123`)
> 2. Worker calls Resend → Resend returns 200 OK (email is in Resend's queue)
> 3. Worker crashes before it can write `message_deliveries` row
> 4. Inngest retries the job — event_id `abc123` is now inside the 24h window
> 5. But: Inngest's dedup key is for *event submission*, not *job completion*. If the job failed, Inngest retries it. The dedup prevents the job from running *twice concurrently*, not from running *again after failure*.
> 6. Worker calls Resend again → creator gets duplicate payment email.

**Me:**
> Right. So Inngest alone isn't enough. What's the minimum correct layering?

**Claude:**
> Minimum is two layers: idempotency at the message level and at the delivery level. I would use three, because each addresses a different failure window:
>
> 1. **`communication_events.idempotency_key UNIQUE`** — prevents duplicate event ingestion from creating multiple downstream work items.
> 2. **Unique message per source event** — if the outbox worker runs twice, the second message insert is a no-op. The creator-visible message is created once.
> 3. **`message_deliveries` unique key per channel/idempotency key** — if the delivery worker replays a job, the second attempt hits the unique constraint and skips duplicate delivery work.

**Me:**
> That covers the crash-after-send. What about the crash-after-DB-write-but-before-Resend?

**Claude:**
> That's the other direction. If the `message_deliveries` row is written with `status = 'pending'` before the send attempt, and the worker crashes, the reconciliation sweep picks up rows stuck in `pending` for more than 5 minutes and retries them. The key is: set status to `sending` before the provider call, `sent` after ACK. The sweep only retries `pending` rows that are stale — it skips `sending` rows that are recent, to avoid hammering providers during transient slowdowns.

**Outcome:** Three-layer enforcement in the design: event dedup → message creation idempotency → delivery channel unique constraint. The reconciliation sweep is the fourth safety net.

---

## Architectural Disagreement: Separate Tables Per Channel

During this discussion, Claude suggested organizing delivery records into per-channel tables for query simplicity:

**Claude (initial suggestion):**
> You could use `email_deliveries`, `push_deliveries`, `sms_deliveries` as separate tables. Simpler queries per channel, no need for a `channel` discriminator column.

**Me:**
> Where does the idempotency key live in that model?

**Claude:**
> Each table would need its own `UNIQUE(message_id)` or `UNIQUE(idempotency_key)` constraint.

**Me:**
> So to check whether a message has already been sent across any channel, I'm checking three tables. And the reconciliation sweep queries three tables. And adding a new channel means a new table and new migration. Single table with `UNIQUE(channel, idempotency_key)` is simpler, more observable, and doesn't punish you when WhatsApp gets added.

**Claude (updated analysis):**
> Correct. Single `message_deliveries` table with `channel` enum is the better call. The per-table approach optimizes for a read pattern you don't have and complicates the idempotency guarantee you do need.

**Outcome:** Single `message_deliveries` table in the final design.

---

*These logs are lightly edited excerpts from the Claude Code session that produced this submission.*
