---
pdf_options:
  format: A4
  margin: 2cm 2.5cm 2cm 2.5cm
  printBackground: true
  displayHeaderFooter: true
  headerTemplate: >-
    <div style="font-size:7.5pt; color:#9CA3AF; width:100%; padding:0 2.5cm;
    display:flex; justify-content:space-between; align-items:center;">
      <span style="font-weight:600; color:#1A2B5E;">8x Creator Communication Platform</span>
      <span>Karan Allagh · Founding Engineer</span>
    </div>
  footerTemplate: >-
    <div style="font-size:7.5pt; color:#9CA3AF; width:100%; text-align:center; padding:0 2.5cm;">
      <span class="pageNumber"></span> / <span class="totalPages"></span>
    </div>
highlight_style: atom-one-dark
---

<div class="title-page">
  <div class="tp-logo">8x Social</div>
  <div class="tp-product">Creator Communication Platform</div>
  <div class="tp-designation">System Design — Founding Engineer</div>
  <span class="tp-rule"></span>
  <table>
    <tr><td>Candidate</td><td>Karan Allagh</td></tr>
    <tr><td>Role</td><td>Founding Engineer</td></tr>
    <tr><td>Stack</td><td>Next.js 15 · Supabase · Vercel · Claude API · Inngest</td></tr>
    <tr><td>Date</td><td>May 2026</td></tr>
  </table>
  <div class="tp-tagline">
    "Turn creator communication from scattered ops work into infrastructure:
    durable events, reliable payouts, scoped realtime, and conservative AI support."
  </div>
</div>

## 0. Executive Summary

<div class="summary-box">

8x has hit $1.4M ARR in five months with 50,000+ creators across 30+ countries. The next step will not be blocked by demand. It will be blocked by operational infrastructure: matching creators to brands, reviewing content, coaching or releasing underperforming cohorts, explaining decisions, and paying creators without support chaos. The communication layer is the highest-leverage place to fix this because every payment, rejection, drop, job offer, and support question flows through it.

**The correct move is not to build a better email system, a better chatbot, or a better Supabase chat table in isolation.** The correct move is to build one communication substrate that all four surfaces write into.

**My design:** product events, AI support replies, human chat messages, campaign automation, and system notifications all write into one durable platform. Delivery channels — in-app, email, push, SMS, WhatsApp — are side effects. The creator-facing inbox is a materialized read model optimized for fast app load, realtime updates, read state, quiet hours, and deep links.

**Key choices:**
- Durable event ingestion via transactional outbox — events cannot be lost even if Inngest is down during a deploy.
- Materialized `inbox_items` table, not a query-time UNION — one index, one place for read state, one Realtime filter.
- DB-enforced idempotency for effectively exactly-once creator-visible payment communication.
- Queue-driven fanout with concurrency limits, provider rate limits, retries, and DLQ.
- Guarded AI support bot with source-grounded answers and conservative escalation.
- RLS-scoped Supabase Realtime — prevents metadata exposure from unfiltered table subscriptions, a common pattern at this scale.

This gets 8x to a shippable V1 in one week while preserving a clean path to 5M creators.

</div>

## 0.1 Why This Is the Right 8x Problem

I am treating this assignment as a founding-engineer problem, not a narrow notification-design problem. 8x is not a conventional influencer marketplace. The public role page describes the company as infrastructure for performance-driven creator marketing: creator discovery, campaign evaluation, payouts, internal dashboards, and AI automation. That changes the design target.

The system should therefore do more than deliver messages. It should become the operational control plane for creator decisions:

| 8x operating motion | Communication implication |
|---|---|
| Creator matching at scale | Every job offer needs deterministic targeting, expiry, reminders, and auditability. |
| AI content evaluation | Every approval/rejection needs a sourced explanation and a low-friction escalation path. |
| Campaign automation | Batch events must be fanout-safe, rate-limited, and replayable. |
| Creator payouts | Financial communication must be idempotent and reconciled against source payment records. |
| Lean founding team | The support bot should remove repeated questions but escalate before it creates trust damage. |
| Global creator network | Timezones, quiet hours, localization hooks, and channel preferences must be first-class from V1. |

That is why the architecture below is intentionally boring at the infrastructure layer and strict at the semantics layer. 8x needs speed, but the speed has to compound into systems rather than more manual ops.

## 0.5 The Orchestration Layer — What This Platform Actually Is

The design document frames this as a creator communication platform. That framing is too narrow.

I read 8x's deeper thesis as infrastructure for human orchestration, with UGC as the first wedge. The creator network is the MVP that proves the coordination primitive works. The communication substrate built here is not UGC-specific. It is the orchestration layer that scales to every domain where humans need to be sourced, briefed, evaluated, paid, and released.

The five orchestration states map cleanly onto communication events:

| Orchestration state | UGC-specific event (now) | Vertical-agnostic primitive (next) |
|---|---|---|
| Source | `creator.invited`, `creator.welcomed` | `human.sourced` |
| Brief | `job.offered`, `campaign.brief_sent` | `human.briefed` |
| Evaluate | `post.approved`, `post.rejected` | `human.evaluated` |
| Pay | `payment.sent` | `human.rewarded` |
| Release | `creator.dropped` | `human.released` |

The event registry, outbox, message history, inbox, and delivery ledger built in §4 are domain-agnostic by construction. Switching from UGC to sales reps, data labelers, or moderators changes the event policies and templates — not the infrastructure. This is the compounding value of building infrastructure boring: the substrate ships once; every new vertical is a new event registry entry.

## 0.6 Creator Lifecycle State Machine — Finding the 2% Faster

The event-driven pipeline in §4 reacts to business facts. The missing layer is a state machine that tracks where each creator sits in their lifecycle and proactively drives communication based on that state.

8x's operating model: source enough creators, and 2% will drive 79% of views. The platform needs to identify those 2% faster, coach creators who can recover, and release underperforming cohorts without manual follow-up. Communication is how the state machine talks to creators.

```text
                    ┌─────────────┐
                    │   sourced   │  → welcome sequence
                    └──────┬──────┘
                           │ brief accepted
                    ┌──────▼──────┐
                    │ onboarding  │  → first brief delivery, checklist nudges
                    └──────┬──────┘
                           │ first post approved
           ┌───────────────▼───────────────┐
           │            active             │
           │  posting regularly, views     │
           │  within expected range        │
           └───┬───────────────────────┬───┘
               │ views > threshold      │ no posts for 7 days
               ▼                        ▼
     ┌──────────────────┐    ┌──────────────────┐
     │  top_performer   │    │     at_risk       │  → coaching message
     │ celebration +    │    └────────┬─────────┘
     │ amplification    │             │ no recovery in 48h
     │ brief            │    ┌────────▼─────────┐
     └──────────────────┘    │    released       │  → creator.dropped event
                             └──────────────────┘
```

Each state transition emits a `communication_event` with a deterministic idempotency key. The same outbox → inbox → delivery pipeline handles all of them — no new infrastructure, only new event policies.

**New event policies for lifecycle transitions:**

```typescript
const LIFECYCLE_POLICIES = {
  "creator.welcomed":      { channels: ["in_app", "email"], priority: "high" },
  "creator.first_brief":   { channels: ["in_app", "email", "sms"], priority: "urgent" },
  "creator.at_risk":       { channels: ["in_app", "email"], priority: "high", toneReviewRequired: true },
  "creator.top_performer": { channels: ["in_app"], priority: "normal" },
  "creator.dropped":       { channels: ["in_app", "email"], priority: "high", toneReviewRequired: true },
} as const;
```

**The performance threshold trigger** (Inngest cron, runs every hour):

```typescript
inngest.createFunction(
  { id: "creator-lifecycle-check", cron: "0 * * * *" },
  async ({ step }) => {
    await step.run("flag-at-risk", async () => {
      const stale = await db.query(`
        SELECT creator_id FROM creator_stats
        WHERE last_post_at < now() - interval '7 days'
          AND lifecycle_state = 'active'
      `);
      for (const { creator_id } of stale) {
        await db.transaction(async (tx) => {
          await tx.query(
            `UPDATE creators SET lifecycle_state = 'at_risk' WHERE id = $1`,
            [creator_id]
          );
          await comms.emit({
            tx,
            eventType:      "creator.at_risk",
            creatorId:      creator_id,
            // currentWeek() ensures at most one warning per 7-day window
            // even if the cron fires multiple times or events are replayed.
            idempotencyKey: `creator.at_risk:${creator_id}:${currentWeek()}`,
            payload:        { reason: "no_posts_7_days" },
          });
        });
      }
    });
  }
);
```

**Why the idempotency key includes `currentWeek()`:** the cron may fire multiple times (retry after a deploy, manual re-run). The DB constraint ensures the creator receives at most one "at risk" nudge per week, regardless of how many times the job runs. The lifecycle update and outbox write run in the same transaction, so the creator state cannot advance without a durable communication event.

**Week 1 addition:** add `lifecycle_state` column to `creators` table; emit `creator.welcomed` and `creator.first_brief` events when a creator is onboarded. The cron and `creator.top_performer` trigger follow in Week 2. This gives 8x the foundation to automate the "find the 2%, coach or release the rest" operating motion without manual oversight.

## 1. Requirements and Design Principles

| Requirement | Design implication |
|---|---|
| 50k creators today → 5M by end of year | Avoid global subscriptions, synchronous fanout, and expensive query-time merges. |
| 10k creator events in under 1 minute | Fanout must be queue-driven with backpressure and provider rate limits. |
| `payment.sent` must never double-send or silently drop | DB-level idempotency and reconciliation are mandatory. |
| Bot p50 < 5s, p99 < 10s | Fetch bounded context in parallel, use structured prompts, escalate quickly when uncertain. |
| Bot cost < $0.01 per answered message | Classify before large models; cache common KB answers; use Haiku for simple factual lookups. |
| Human chat needs realtime / read receipts / attachments / typing | Keep durable state in Postgres; use Realtime only for scoped deltas and presence. |
| One unified inbox | Materialize inbox as a product read model, not a cross-table UNION. |

**Design principles:**

1. **Communication is a product subsystem, not scattered side effects.** Product code emits `payment.sent`; it does not call `sendEmail()` directly.
2. **Durable state first, external side effects second.** Write to the outbox in the same transaction as the business event. Deliver asynchronously.
3. **Idempotency lives in the database, not in developer discipline.** Unique constraints prevent duplicates even under retries and deploys.
4. **Realtime is not a queue.** Supabase Realtime is for scoped client deltas and presence — not durable job execution, retries, or fanout.
5. **The bot must be conservative.** A wrong financial or support answer is worse than a human escalation.

## 2. Architecture Overview

```text
Product Systems
  Payments / Campaigns / Creator Matching / AI Evaluation / Warmup / Job Offers
        │
        │ emit domain event (in same DB transaction)
        ▼
Communication Event API / SDK
        │
        │ transactionally writes
        ▼
Postgres
  communication_events  ← durable event log with idempotency key
  event_outbox          ← drain signal for queue worker
        │
        │ queue worker drains outbox
        ▼
Message Orchestrator (Inngest)
  event registry / routing
  template renderer
  creator preferences / quiet hours
  idempotency checks
        │
        ├──▶ messages           (durable conversation history)
        ├──▶ inbox_items        (creator-facing read model)
        ├──▶ message_deliveries (per-channel delivery ledger)
        └──▶ Resend / Twilio / Push / WhatsApp

Creator App
  reads inbox_items through Inbox API (paginated, creator-scoped)
  subscribes to creator-scoped inbox_items Realtime delta
  opens conversation threads backed by messages table

Support Bot
  triggered by support conversation messages
  fetches KB + creator + campaign + payment/post context (parallel)
  answers or escalates into staff queue

Staff / Brand App
  participates in authorized conversations
  can take over bot-handled threads with full history visible
```

**Where each piece runs:**

| Component | Runs on | Why |
|---|---|---|
| Event API / SDK | Next.js route handler or server-side package | Small integration layer — product systems call `comms.emit()` |
| Durable state | Supabase Postgres | Strong consistency; idempotency enforced by DB constraints |
| Outbox drain / fanout / delivery | Inngest workers | Retries, concurrency control, exponential backoff, DLQ |
| Template rendering | Worker / shared TS package | Versioned, tested, not scattered across product code |
| Inbox API | Next.js App Router route handler | Fast paginated reads, creator-scoped RLS |
| Realtime deltas | Supabase Realtime (scoped) | V1 path; creator-specific subscriptions, not global table scans |
| Bot router / context builder | Inngest worker or Vercel Fluid Compute route | Bounded context fetch + Claude call within 300s timeout |
| Attachments | Supabase Storage (S3-compatible) | Signed uploads, controlled access, 7-day URL refresh |

**Shared infrastructure by surface:**

| Surface | Producer | Durable write | Async work | Creator-visible result |
|---|---|---|---|---|
| Automated event | Product domain system | `communication_events`, `event_outbox` | Route → render → deliver | `messages`, `inbox_items`, external channels |
| AI evaluation result | Content evaluation system | `communication_events` + source evaluation ID | Explain, deep-link, escalate | Approval/rejection card with traceable reason |
| AI support bot | Support conversation | `messages` | Context fetch, Claude call, escalation | Bot reply or staff queue item |
| Human chat | Creator / brand / staff apps | `messages` | Realtime delta, inbox preview update | Conversation thread + inbox item |
| Unified inbox | Message orchestrator | `inbox_items` | Rollups, read state, quiet hours | Single creator feed |

**Boundary:** product systems own business facts. The communication platform owns message rendering, inbox state, delivery attempts, retries, bot routing, read state, quiet hours, digests, and realtime deltas.

## 3. Core Data Model

### Key distinction: `messages` is durable history; `inbox_items` is the creator-facing read model.

These are deliberately separate. Collapsing them into one table breaks when a 100-message chat thread creates 100 inbox rows, or when a high-volume event floods the feed. The inbox is a projection optimized for UX; the message log is the source of truth.

```sql
-- Durable event log: every communication event the platform receives
CREATE TABLE communication_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type      text NOT NULL,
  aggregate_type  text NOT NULL,
  aggregate_id    text NOT NULL,
  creator_id      uuid,
  campaign_id     uuid,
  payload         jsonb NOT NULL,
  source          text NOT NULL,
  occurred_at     timestamptz NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now(),
  idempotency_key text NOT NULL UNIQUE  -- prevents duplicate events at ingestion
);

-- Transactional outbox: written in the same transaction as the business event
CREATE TABLE event_outbox (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  communication_event_id uuid NOT NULL REFERENCES communication_events(id),
  status                 text NOT NULL DEFAULT 'pending',
  available_at           timestamptz NOT NULL DEFAULT now(),
  leased_until           timestamptz,
  attempts               int NOT NULL DEFAULT 0,
  last_error             text,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_outbox_pending ON event_outbox (available_at)
  WHERE status = 'pending';
```

```sql
-- Conversations: the threading model for chat and support
CREATE TABLE conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type             text NOT NULL CHECK (type IN ('creator_brand', 'creator_support', 'system_thread')),
  creator_id       uuid NOT NULL,
  brand_id         uuid,
  campaign_id      uuid,
  status           text NOT NULL DEFAULT 'open',
  bot_mode         text NOT NULL DEFAULT 'allowed', -- 'allowed' | 'paused'
  assigned_staff_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Messages: durable conversation history for ALL message types
CREATE TABLE messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid REFERENCES conversations(id),
  creator_id       uuid NOT NULL,
  sender_type      text NOT NULL CHECK (sender_type IN ('creator','brand_user','staff_user','bot','system')),
  sender_id        uuid,
  message_kind     text NOT NULL,
  body             text,
  structured_payload jsonb NOT NULL DEFAULT '{}',
  source_event_id  uuid REFERENCES communication_events(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);

-- DB-enforced idempotency: one message per (event, creator, kind)
CREATE UNIQUE INDEX unique_message_per_source_event
  ON messages(source_event_id, creator_id, message_kind)
  WHERE source_event_id IS NOT NULL;
```

```sql
-- Inbox items: the creator-facing read model (materialized projection)
CREATE TABLE inbox_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id        uuid NOT NULL,
  conversation_id   uuid REFERENCES conversations(id),
  latest_message_id uuid REFERENCES messages(id),
  item_type         text NOT NULL,
  title             text NOT NULL,
  preview           text,
  deep_link         text,
  priority          text NOT NULL DEFAULT 'normal',
  unread_count      int NOT NULL DEFAULT 0,
  last_activity_at  timestamptz NOT NULL,
  read_at           timestamptz,
  campaign_id       uuid,
  brand_id          uuid,
  muted_until       timestamptz,
  archived_at       timestamptz,
  metadata          jsonb NOT NULL DEFAULT '{}'
);

CREATE INDEX idx_inbox_creator_activity
  ON inbox_items (creator_id, last_activity_at DESC)
  WHERE archived_at IS NULL;
```

```sql
-- Delivery ledger: one row per (message, channel) — tracks every delivery attempt
CREATE TABLE message_deliveries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id        uuid NOT NULL REFERENCES messages(id),
  creator_id        uuid NOT NULL,
  channel           text NOT NULL CHECK (channel IN ('in_app','email','push','sms','whatsapp')),
  provider          text,
  provider_message_id text,
  idempotency_key   text NOT NULL,
  status            text NOT NULL DEFAULT 'pending',
  attempts          int NOT NULL DEFAULT 0,
  next_attempt_at   timestamptz,
  last_error        text,
  sent_at           timestamptz,
  delivered_at      timestamptz,
  failed_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, idempotency_key)
);
```

**Why `message_deliveries` instead of a simple `notification_log`:** a per-channel delivery ledger tracks individual attempts, retries, sent timestamps, delivered timestamps, and failure reasons. This makes delivery failures observable and replayable. The `UNIQUE(channel, idempotency_key)` constraint is the last line of defense against duplicate sends at the provider boundary.

**Why materialized `inbox_items` instead of a query-time UNION:** a UNION across four tables cannot use a single index across branches, read state requires a complex cross-table join, and Supabase Realtime cannot server-filter a UNION. One table with `(creator_id, last_activity_at DESC)` paginates in O(log n), stores read state in a single column, and supports a single creator-scoped Realtime subscription. The tradeoff is write amplification and projection repair jobs — acceptable because app load and read state are product-critical.

## 4. Automated Event Pipeline

### Event emission

Product code calls the SDK in a single transaction. The SDK writes the `communication_event` and `event_outbox` row atomically with the business state change:

```typescript
await comms.emit({
  eventType:      "payment.sent",
  aggregateType:  "payment",
  aggregateId:    payment.id,
  creatorId:      payment.creatorId,
  campaignId:     payment.campaignId,
  occurredAt:     payment.sentAt,
  idempotencyKey: `payment.sent:${payment.id}:${payment.creatorId}`,
  payload: {
    paymentId:    payment.id,
    amountCents:  payment.amountCents,
    videoCount:   payment.videoCount,
    currency:     "USD",
  },
});
```

### End-to-end flow

1. Product transaction completes business state change.
2. `communication_events` row inserted with a unique idempotency key.
3. `event_outbox` row created in the **same transaction** — event cannot be lost even if Inngest is down.
4. Queue worker leases pending outbox rows (polling + `pg_notify` for urgent events).
5. Worker loads event policy from the registry: channels, template, priority, quiet-hours rules.
6. Worker creates or reuses a deterministic `messages` row (idempotent via `unique_message_per_source_event`).
7. Worker upserts `inbox_items` row.
8. Worker creates `message_deliveries` rows with unique delivery keys per channel.
9. Delivery workers call Resend / Twilio / push / WhatsApp with retries and rate limits.
10. Provider webhooks + reconciliation jobs update delivery status.

### Event registry

```typescript
const EVENT_POLICIES = {
  "payment.sent": {
    channels:          ["in_app", "email"],
    template:          "payment_sent_v1",
    priority:          "high",
    digestible:        false,
    bypassQuietHours:  true,
    idempotency:       "strict",
  },
  "creator.dropped": {
    channels:              ["in_app", "email"],
    template:              "creator_dropped_v1",
    priority:              "high",
    digestible:            false,
    toneReviewRequired:    true,
    fanout:                "campaign_batch",
  },
  "post.rejected": {
    channels:          ["in_app", "email"],
    template:          "post_rejected_v1",
    priority:          "high",
    digestible:        false,
    requiresSourceId:  true, // evaluation_id or reviewer_id for auditability
  },
  "post.approved": {
    channels:   ["in_app"],
    template:   "post_approved_v1",
    priority:   "normal",
    digestible: true,
  },
  "job.offered": {
    channels:          ["in_app", "email", "sms"],
    template:          "job_offered_v1",
    priority:          "urgent",
    digestible:        false,
    expiresInMinutes:  60,
  },
} as const;
```

### Idempotency — "effectively exactly-once" creator-visible behavior

True exactly-once delivery across Postgres, a queue, workers, and third-party providers is not achievable. What this design guarantees is **effectively exactly-once creator-visible behavior** via three layers:

| Layer | Mechanism | Guarantee |
|---|---|---|
| Event ingestion | `communication_events.idempotency_key UNIQUE` | Duplicate events rejected at DB level |
| Message creation | `UNIQUE(source_event_id, creator_id, message_kind)` | One message row per event per creator |
| Channel delivery | `UNIQUE(channel, idempotency_key)` on `message_deliveries` | One delivery attempt row per channel; skipped on replay |
| Provider boundary | Provider idempotency keys where available; webhook reconciliation | Best-effort; duplicate send window exists if worker crashes after send but before DB update — mitigated by reconciliation |

Delivery key format: `payment.sent:{payment_id}:{creator_id}:{channel}:{template_version}`

### Fanout: 10,000 `creator.dropped` events in under 1 minute

**Naive approach (wrong):** emit 10,000 individual Inngest events in one minute → saturates Resend's rate limit, creates a thundering herd on the DB.

**Correct two-stage approach:**

```typescript
// Stage 1: one campaign.ended event triggers the fanout job
inngest.createFunction(
  { id: "campaign-ended-fanout", concurrency: { limit: 5 } },
  { event: "campaign/ended" },
  async ({ event, step }) => {
    // Fetch in batches of 500 creators
    const creatorIds = await step.run("fetch-creators", () =>
      db.query("SELECT creator_id FROM campaign_creators WHERE campaign_id = $1",
        [event.data.campaignId])
    );

    // Fan out: each chunk is independently retryable
    const chunks = chunk(creatorIds, 500);
    await Promise.all(
      chunks.map((batch, i) =>
        step.sendEvent(`drop-batch-${i}`, {
          name: "creator/dropped-batch",
          data: { campaignId: event.data.campaignId, creatorIds: batch },
        })
      )
    );
  }
);

// Stage 2: child function processes each batch with concurrency control
inngest.createFunction(
  { id: "creator-dropped-batch", concurrency: { limit: 20 } },
  { event: "creator/dropped-batch" },
  async ({ event, step }) => {
    // 20 concurrent workers × 500 creators × Resend batch API
    await step.run("deliver-emails", () =>
      deliverBatch(event.data.creatorIds, "creator_dropped_v1")
    );
  }
);
```

**Throughput math:** 10,000 creators / 500 per batch = 20 child jobs. With 20 concurrent workers, all batches can be prepared in parallel. Actual provider send speed should be governed by a token-bucket limiter configured from the provider account's real quota. If the account allows 250-500 recipients/sec, the campaign completes in ~20-40 seconds with headroom for retries; if the quota is lower, the queue drains safely instead of stampeding the provider or Postgres. The important property is controlled backpressure, not hard-coding a guessed rate limit.

### Template system

Templates are TypeScript functions returning `{ subject, html, text }` — no Handlebars or Liquid, just typed code. This makes templates type-safe, testable, and diff-friendly in Git. Per-event channel config lives in a central registry (a TS `const`, not DB rows) — the central registry the current system lacks. Localization via `next-intl`. Template preview: `/admin/templates/:event_type` renders any template with mock fixture data in a browser iframe.

## 5. FAQ / Support Bot

The bot is a **guarded support workflow**, not an open-ended chatbot. It answers common factual questions and escalates anything risky, ambiguous, or emotional.

### Trigger conditions

- Creator sends a message in a `creator_support` conversation.
- Conversation has `bot_mode = 'allowed'`.
- No staff member has claimed the conversation (`assigned_staff_id IS NULL`).
- Message is text-based (not attachment-only).

The bot stops responding when staff claims the thread, the creator asks for a human, or a previous bot answer was marked unhelpful.

### Context injection (parallel fetch before LLM call)

```typescript
type SupportContext = {
  creator:         { id: string; timezone: string; bankConnectionState: string };
  activeCampaigns: CampaignSummary[];
  recentPosts:     PostSummary[];    // includes rejection reasons
  recentPayments:  PaymentSummary[];
  warmupState?:    WarmupState;
  relevantKbChunks: KbChunk[];
  recentMessages:  MessageSummary[]; // last 20 messages for context
};

const [profile, payments, posts, jobs, warmup, kbChunks] = await Promise.all([
  db.getCreatorProfile(creatorId),
  db.getRecentPayments(creatorId, { limit: 5 }),
  db.getRecentPosts(creatorId, { limit: 5 }),    // includes post.rejected reasons
  db.getActiveJobs(creatorId),                    // campaign briefs, quotas
  db.getWarmupStatus(creatorId),
  kb.search(message.body, { limit: 5 }),
]);
```

Do not dump full records into the prompt. Pass only fields needed for the detected intent.

### Model output contract

```json
{
  "action":           "answer",
  "intent":           "payment_schedule",
  "confidence":       0.91,
  "answer":           "Your next payment is scheduled for Friday, 2 May...",
  "used_sources":     ["payment.pay_abc123", "kb.payment_schedule.v2"],
  "escalation_reason": null
}
```

### Escalation decision table

| Trigger | Action | Example |
|---|---|---|
| `confidence ≥ 0.85` + sources cited | Bot replies directly | "When do I get paid?" → lookup schedule → answer with payment ID |
| `0.65 ≤ confidence < 0.85` | Bot answers + appends "A human can follow up if this doesn't help" | "Why was my warmup extended?" |
| `confidence < 0.65` OR `escalate: true` | Move to staff queue, Slack alert | "I haven't been paid for 3 weeks" |
| Keyword match: dispute / dropped / legal / contract / wrong amount | Immediate escalation regardless of confidence | Any payment dispute phrasing |
| Creator explicitly asks for human | Immediate escalation | "Can I talk to someone?" |
| Answer cannot cite a source ID or KB chunk | Escalate — bot is guessing | Novel question outside KB coverage |
| Previous bot answer marked unhelpful | Flag for human review; block bot on thread | Creator thumbs-down on bot reply |

### Staff takeover — seamless handoff

```sql
UPDATE conversations
SET bot_mode         = 'paused',
    status           = 'active_human',
    assigned_staff_id = $staff_id
WHERE id = $conversation_id;
```

The creator sees **one continuous thread** — no "you are being transferred" interruption. Staff see full history including bot messages, each tagged with `sender_type = 'bot'` and `metadata.confidence`. The bot checks `bot_mode` before responding and stops immediately when it is not `'allowed'`.

### Measuring correctness without reading every conversation

- **Escalation rate by intent:** if "payment" questions escalate >20% of the time, the payment KB answer is wrong or incomplete — track weekly.
- **Re-open rate:** if a creator sends another message within 1h of a bot-resolved response, the bot likely did not answer.
- **Thumbs-down:** in-app feedback button feeds a review queue.
- **5% random sample:** a cron picks 5% of bot-resolved conversations for human spot-check.
- **Cost guardrail:** log `input_tokens + output_tokens` per call; alert if average exceeds $0.008/message (20% headroom before the $0.01 cap). Route simple factual lookups to Haiku, complex reasoning to Sonnet.

## 6. Human-to-Human Messaging

### The common pattern to avoid

A typical early implementation subscribes every authenticated client to every `messages` INSERT and filters client-side. If the current system follows this pattern:

- Every creator receives metadata (IDs, timestamps, conversation IDs) from every other creator's conversations — a **serious privacy issue** even if message bodies are not exposed.
- At 5,000 creators × 10 messages/minute = 50,000 change events/minute delivered to every client. **O(n²) fanout.** Non-starter at 50k creators; fatal at 500k.

### The fix: RLS + scoped subscriptions

```sql
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

-- Creators see only their own conversations
CREATE POLICY creator_reads_own_messages ON messages FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM conversation_participants cp
    WHERE cp.conversation_id = messages.conversation_id
      AND cp.participant_id = auth.uid()
  )
);

-- Brands see conversations where they are the brand
CREATE POLICY brand_reads_own_messages ON messages FOR SELECT
USING (
  conversation_id IN (
    SELECT id FROM conversations WHERE brand_id = (
      SELECT brand_id FROM users WHERE id = auth.uid()
    )
  )
);
```

```typescript
// Client subscribes ONLY to their own conversation — server filters before push
const channel = supabase
  .channel(`inbox:${creatorId}`)
  .on('postgres_changes', {
    event: 'INSERT',
    schema: 'public',
    table: 'messages',
    filter: `conversation_id=eq.${conversationId}`,
  }, (payload) => appendMessage(payload.new))
  .subscribe();
```

### Scalability roadmap

| Scale | Supabase Realtime behaviour | Action required |
|---|---|---|
| 50k creators (now) | ~50k persistent WebSocket connections ≈ 100MB RAM. Fine. | Fix the RLS filter. Ship it. |
| 500k creators | ~200k peak concurrent connections; may stress a single Realtime node. | Upgrade to Supabase Enterprise with dedicated Realtime replicas. Shard channels by `creator_id` hash range. |
| 2M creators | Supabase Realtime becomes a bottleneck; Phoenix channels have connection limits. | Migrate to dedicated WebSocket layer: Ably or self-hosted socket.io cluster. Supabase stays as the DB. |
| 5M creators | Full dedicated WS infra required. | Evaluate Ably (~$0.0001/message) vs self-hosted. At 5M × 10 msg/day = 50M msg/day ≈ $5k/month on Ably. |

### Read receipts, typing indicators, attachments

- **Read receipts:** `conversation_read_state (conversation_id, participant_id) → last_read_message_id`. Client writes optimistically on viewport intersection; debounced DB write every 2s. In scope — low write volume.
- **Typing indicators:** ephemeral. Use Supabase Realtime Presence: `channel.track({ typing: true })`. No DB writes. In scope.
- **Attachments:** upload to Supabase Storage; store signed URL in `messages.structured_payload`. 7-day URL expiry, refresh on access. In scope.

## 7. Unified Inbox

The inbox is the product surface creators interact with most. It must feel fast and coherent — not a notification firehose.

### Client subscription: one subscription, all surfaces

```typescript
supabase
  .channel(`creator-inbox:${creatorId}`)
  .on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'inbox_items',
    filter: `creator_id=eq.${creatorId}`,
  }, (payload) => {
    if (payload.eventType === 'INSERT') prependItem(payload.new);
    if (payload.eventType === 'UPDATE') updateItem(payload.new); // read_at change
  })
  .subscribe();

// Mark as read — optimistic UI + server confirm
async function markRead(itemId: string) {
  setReadLocal(itemId);
  await supabase
    .from('inbox_items')
    .update({ read_at: new Date().toISOString() })
    .eq('id', itemId);
}
```

### Quiet hours

- Stored in `creator_preferences (quiet_hours_start time, quiet_hours_end time, timezone text)`.
- **In-app messages:** always written to `inbox_items` immediately — creator sees them when they open the app.
- **Push / SMS / email:** suppressed at the Inngest delivery step during quiet hours; queued for delivery after.
- `payment.sent`, `job.offered`, and `creator.dropped` bypass quiet hours (financial and high-urgency events).

### Digest rollups for high-volume events

500 `post.approved` events in an hour would flood the inbox with 500 identical cards. The solution is rollup batching at insert time:

```sql
-- Rollup upsert: increment if existing digest; insert fresh if not.
-- This is one statement; CTEs are scoped to the full statement below.
WITH existing AS (
  SELECT id, (metadata->>'count')::int AS cnt
  FROM inbox_items
  WHERE creator_id = $1
    AND item_type   = 'digest'
    AND metadata->>'digest_surface' = 'post.approved'
    AND read_at IS NULL
    AND created_at > now() - interval '30 minutes'
  LIMIT 1
),
updated AS (
  UPDATE inbox_items
  SET metadata     = jsonb_set(metadata, '{count}', to_jsonb((metadata->>'count')::int + 1)),
      title        = ((metadata->>'count')::int + 1)::text || ' videos approved recently',
      last_activity_at = now()
  WHERE id = (SELECT id FROM existing)
  RETURNING id
)
INSERT INTO inbox_items
  (creator_id, item_type, title, preview, last_activity_at, metadata)
SELECT $1,
       'digest',
       '1 video approved recently',
       'Tap to see your approved content',
       now(),
       '{"count":1,"digest_surface":"post.approved"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM updated);
```

Financial events (`payment.sent`), rejections (`post.rejected`), drops (`creator.dropped`), and job offers (`job.offered`) are never digested — they always appear as individual cards.

## 8. Tradeoffs & Failure Modes

### Fast to ship over long-term correct

| Choice | Why fast | Sacrifice |
|---|---|---|
| Supabase Realtime (scoped) for V1 | Already in stack; RLS fix ships in 4 hours | Will need dedicated WS gateway at 2M+ creators |
| Postgres outbox + Inngest workers | Avoids Kafka/RabbitMQ ops overhead | May eventually need log-based eventing at very high volume |
| TypeScript template functions | Type-safe, versionable, testable | Less runtime flexibility than a template CMS |
| Heuristic bot confidence thresholds | Ships in a day; covers ~90% of cases | Needs real escalation data to tune properly |
| Materialized `inbox_items` table | Fast reads, simple realtime, one index | Write amplification; projection repair job needed for schema changes |

### Long-term correct despite added complexity

| Choice | Why worth it |
|---|---|
| Transactional outbox | Events cannot be lost during queue/provider outages. Financial data requires this. |
| DB-level idempotency | Prevents duplicate creator-visible financial messages at every layer, not just at the application layer. |
| `message_deliveries` ledger | Makes delivery failures observable and replayable. Essential for reconciliation. |
| RLS-scoped realtime | Prevents unfiltered metadata exposure and O(n²) fanout. Security issue — must ship day 1 if broad subscriptions exist. |
| Conservative bot escalation | A wrong financial answer is worse than a human escalation. Cost of false positive (creator told wrong payment date) is high. |
| Separation of `messages` / `inbox_items` | Prevents chat threads from inflating the feed; enables independent scaling of chat and notification systems. |

### Failure modes and mitigations

| Failure | Mitigation |
|---|---|
| Duplicate event emission | `communication_events.idempotency_key UNIQUE` — rejected at DB level |
| Worker crash before delivery | `message_deliveries` row in `pending` state; retried by next worker lease |
| Worker crash after provider send, before DB update | Provider idempotency key; webhook reconciliation; stuck-`sending` alerts |
| Provider rate limits | Per-provider rate limiter in Inngest; exponential backoff |
| Queue / Inngest outage | Events remain in `event_outbox`; drain when queue recovers |
| Bot hallucination | Structured context with source IDs; confidence threshold; escalation; human audit sample |
| Unfiltered Realtime subscriptions | RLS + participant-scoped subscriptions — Day 1 fix |
| Inbox projection bug | Rebuild job from `messages` and `communication_events`; projection versioning |
| Digest hides important event | Only low-risk, high-volume events are digested; financial/rejection/drop/job-offer always individual |

## 9. Scale and Cost

### Scalability roadmap

| Scale | What breaks | Action |
|---|---|---|
| 50k creators (now) | Broad Supabase Realtime subscriptions can expose metadata client-side. Missing idempotency on payment events would be high-risk. | Fix RLS on Day 1. Ship transactional outbox for `payment.sent`. |
| 500k creators | ~200k concurrent WebSocket connections stress a single Realtime node. `inbox_items` reaches ~50M rows/year without partitioning. | Supabase Enterprise + dedicated Realtime replicas. HASH partition `inbox_items` by `creator_id`. |
| 2M creators | Postgres write throughput: `inbox_items` peaks at ~2k inserts/sec. Outbox polling adds read load. | pgBouncer. Switch outbox drain to `pg_notify`-triggered relay. Read replica for inbox queries. |
| 5M creators | Realtime infrastructure must be replaced. Inngest event volume ~500M/month. Bot cost cliff if deflection rate drops. | Ably or self-hosted WebSocket cluster (Supabase stays as DB). Haiku for factual lookups; cache per-campaign common answers. |

### Cost at 5M creators

Traffic assumptions: 5M creators × 10 in-app messages/month = 50M inbox writes; 20% receive email = 10M emails; 2% receive SMS (`job.offered`) = 1M SMS; 10% message support/month × 60% bot-deflected = 300k bot answers.

| Service | Estimate | Notes |
|---|---|---|
| Supabase (Postgres + Realtime) | ~$2,500/month | Enterprise plan with dedicated DB + Realtime nodes |
| Inngest | ~$2,000/month | ~500M events/month; scales linearly as managed service |
| Resend (email) | ~$5,000/month | 10M emails/month — **main cost cliff** |
| Twilio (SMS) | ~$750/month | 1M SMS × $0.0075 |
| Vercel | ~$1,000/month | Enterprise + Fluid Compute for bot routes |
| Claude API (bot) | ~$3,000/month | 300k deflected messages × ~$0.01/msg (Haiku for simple, Sonnet for complex) |
| Observability / logging | ~$500/month | Axiom / Datadog / Grafana Cloud |
| **Total** | **~$14,750/month** | **~$0.003 per creator per month** |

**Cost cliffs:** (1) Email volume — if every creator gets every notification, 50M emails/month costs ~$25k. Use digest rollups and preference controls aggressively. (2) Bot deflection rate — if it drops below 70%, escalations drive up human support cost by 10× relative to Claude API cost. (3) SMS/WhatsApp — reserve for high-intent events only (`job.offered`, `creator.dropped`).

## 10. Migration Plan

**Phase 1 — Schema foundation (Week 1):** add `communication_events`, `event_outbox`, `messages`, `inbox_items`, `message_deliveries`. Emit events in shadow mode while old systems continue sending. Validate parity.

**Phase 2 — Payment integrity (Week 1–2):** move `payment.sent` first — highest value, easiest to reconcile. Add dashboards: payments without communication events, pending deliveries, failed emails, duplicates prevented.

**Phase 3 — Automated events (Week 2–3):** write new events (`creator.dropped`, `post.rejected`, `post.approved`, `warmup.reminder`) through the new pipeline with `inbox_items` and deep links.

**Phase 4 — Support bot beta (Week 3–4):** deploy bot for top 5 FAQ intents to 10–20% of creators. Escalate payment disputes, drop questions, and low-confidence cases. Measure deflection rate before expanding.

**Phase 5 — Human chat migration (Month 2):** replace broad Realtime subscriptions with participant-scoped subscriptions. Add read receipts, attachments, and typing indicators.

**Phase 6 — Operational consolidation (Month 2–3):** centralize remaining ad-hoc notification triggers into the event registry. Add template preview/review, quiet hours, digest rollups, and preference controls. Deprecate old four-system mess.

## 11. What to Build First — Week 1

Week-one goal: remove the two highest-risk failure modes (unfiltered Realtime metadata exposure, payment double-send), then prove the new architecture handles a real production event class end-to-end.

| Day | Work | Why first |
|---|---|---|
| **Day 1** (4h) | Enable RLS on `messages`. Replace global Realtime subscription with `creator_id`-scoped subscription. Deploy. | If broad subscriptions exist, this is the highest-priority security fix. 4 hours of work, zero architecture changes needed. |
| **Days 1–2** (1 day) | Create all five schemas. Add Inbox API (paginated, creator-scoped, RLS-enforced). | Schema is the prerequisite for everything else. Do not backfill history — write forward only. |
| **Days 2–3** (1 day) | Wire `payment.sent` through transactional outbox → Inngest → `messages` + `inbox_items` + `message_deliveries`. Idempotency keys. DLQ alert. | Financial correctness. Double-sends are unacceptable. Proves the core pipeline end-to-end. |
| **Days 3–5** (2 days) | Support bot MVP: top 5 FAQs, parallel context fetch, structured `confidence`/`escalate` output, staff takeover via `bot_mode` state transition. Ship to 10% of creators. Add `post.rejected` explanation cards from evaluation IDs if time remains. | Highest operational leverage — removes repeated support questions and turns AI evaluation decisions into clear creator-facing communication. |
| **Day 5** (2h) | Observability: outbox lag dashboard, delivery failure rate, duplicate-prevention counter, bot answer/escalation rate, p50/p99 latency, cost per answered message. | Can't tune what you can't see. Feedback loop for week 2. |

**Defer to weeks 2–3:** unified inbox UI (data model correctness matters more than UI first), digest rollups, SMS for `job.offered`, full template preview system.

**Cut entirely for now:** WhatsApp, full localization, sophisticated notification preferences, dedicated realtime gateway, Kafka/RabbitMQ, full historical data migration, template CMS.

## 12. Observability and Reconciliation

**Dashboards:**
- Event ingestion rate by type; outbox lag (p50/p99 age of pending rows)
- Delivery success/failure rate by channel; DLQ message count
- `payment.sent` duplicate-prevention count (key correctness signal)
- Inbox write latency; unread count accuracy
- Bot p50/p99 latency; cost per answered message; escalation rate by intent; thumbs-down rate
- Staff queue depth and median time-to-claim

**Reconciliation jobs (run every hour for payment events, daily for others):**
- Payments marked `status = 'sent'` in the payments table but no `payment.sent` communication event in the last 24h.
- `payment.sent` event exists but no corresponding `inbox_items` row.
- `message_deliveries` row stuck in `sending` or `pending` beyond SLA threshold.
- Provider webhook reports delivered; ledger shows pending (unknown provider message ID).
- DLQ items with `priority = 'high'` — page on-call immediately.

For financial events: prefer noisy alerts over silent failure. A false positive alert is acceptable; a missed payment communication is not.

## 13. How I Used AI

I used Claude as a **thought partner and adversarial reviewer** — not a code generator. The value came from asking it to propose designs, then stress-testing those proposals against the actual constraints: 5M creators, 10k fanout in under a minute, payment idempotency, unfiltered Supabase Realtime subscription risk, Vercel function timeouts, the $0.01/message bot cost cap, and a one-week shipping window.

**Where AI helped:**

- **Inbox data model:** I initially leaned toward a query-time UNION view to avoid a new table. AI walked through the indexing implications — a UNION can't use a single index across branches, read state becomes a multi-table join at 5M rows per surface, and Supabase Realtime can't server-filter a UNION. That analysis confirmed the materialized `inbox_items` table was the correct call.
- **Idempotency layering:** AI helped me reason through the "crash after provider send but before DB update" scenario. That specific window is why the design has three enforcement layers (unique event key, unique message per source event, unique delivery row per channel key) rather than relying on Inngest's built-in 24h dedup window alone.
- **Fanout math:** I asked AI to model throughput for different concurrency limits against Resend's published rate limits. The 20-worker × 500-creator batch sizing came from that exercise.

**Where I disagreed with AI and was right:**

1. **"Use Supabase Realtime for event delivery too."** First suggestion was to subscribe the event worker directly to the `event_outbox` table via Realtime. I rejected this: Realtime is for client-facing deltas and presence, not durable job execution. Mixing concerns means losing independent retry semantics, concurrency control, and DLQ. Inngest is the right tool — Realtime is not.

2. **"Use a separate notifications table per channel."** AI suggested `email_notifications`, `push_notifications`, `sms_notifications` as separate tables. I argued for a single `message_deliveries` table with a `channel` column. Separate tables mean idempotency keys must be checked across tables; a single table with `UNIQUE(channel, idempotency_key)` is simpler, more observable, and more reliable.

3. **"Let the bot attempt to answer payment disputes with low confidence."** AI's default was to have the bot try and append a disclaimer. I overrode this: for creator operations, a wrong financial answer is worse than a human escalation. The bot answers only when it can cite a specific source ID or KB chunk — it escalates everything else.

**Total time:** ~6–7 hours — 1h reading and scoping, 2.5–3h architecture and data model, 1h idempotency and fanout pressure testing, 1–1.5h writing and editing, 30min review.

**Session logs attached** in `ai-logs/` alongside this PDF (three markdown files, one per topic above): architecture review and gap analysis, idempotency and delivery ledger debate, bot design and confidence thresholds. Each file is a lightly edited excerpt showing where Claude proposed, where I pushed back, and why.

## 14. Reference Implementation

The core pattern — transactional outbox, idempotent inbox insert, creator-scoped reads — is implemented in the `demo/` directory alongside this submission.

```bash
cd demo && npm install && npm run dev
# http://localhost:3000
```

The demo uses SQLite (better-sqlite3) in place of Supabase Postgres, and synchronous drain in place of Inngest workers. Where the demo overlaps the production design, it keeps the same core shape: durable event write, outbox row, DB-enforced idempotency, and inbox projection. You can fire any event type, send the same event twice to see the duplicate blocked, and watch the inbox update in real time.

| Demo layer | Production equivalent |
|---|---|
| SQLite (better-sqlite3) | Supabase Postgres |
| Synchronous drain | Inngest background worker |
| 1s client polling | Supabase Realtime (RLS-scoped) |
| No auth | Supabase Auth + RLS |

The `emit()` function in `demo/src/lib/comms.ts` and the demo schema in `demo/src/lib/db.ts` are intentionally compact — the core subset of the production model in §3.

## 15. Final Position

The winning design is not "a chat app plus a bot." It is a **reliable communication substrate** — and beyond that, the orchestration primitive that makes managing 50k+ humans economically viable.

Every important creator communication — payment confirmed, post rejected, campaign drop, job offered, support question answered — becomes a durable message with an idempotency key, a delivery ledger, and an inbox representation. Automated events, bot replies, and human chat write into the same creator-facing product surface instead of four disconnected systems with separate retries, separate failure modes, and separate UX.

The lifecycle state machine in §0.6 is what turns this from a communication system into an operating system for creator performance: onboard, coach, amplify the top 2%, and release underperforming cohorts when needed — all driven by durable events, zero manual ops per creator.

And because the five orchestration states (source, brief, evaluate, pay, release) are domain-agnostic, this infrastructure does not need to be rebuilt when 8x expands beyond UGC. That is the right founding-engineer tradeoff: build infrastructure once, compound it across verticals.

---

*Karan Allagh — May 2026*
