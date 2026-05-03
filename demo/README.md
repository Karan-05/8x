# 8x Creator Communication Platform — Reference Implementation

A working demo of the transactional outbox → creator-filtered inbox pattern from the
system design submission.

## Run

```bash
npm install
npm run dev
# open http://localhost:3000
```

No env vars. No Docker. No external services. SQLite file (`comms.db`) is created on first run.

## What this shows

**Left panel — Emit Event**

- Pick an event type (`payment.sent`, `post.rejected`, `creator.dropped`, etc.)
- Click **Emit Event** → the event is written to `communication_events` + `event_outbox`
  in a single SQLite transaction. The outbox drains immediately and an `inbox_items` row appears.
- Click **Send Duplicate** → the same idempotency key is reused. The DB `UNIQUE` constraint
  on `idempotency_key` rejects it. No duplicate inbox item. **Duplicates blocked** counter increments.

**Right panel — Creator Inbox**

- Polls `/api/inbox` every second.
- Priority badges: `urgent` (red), `high` (amber), `normal` (blue).
- Click an item to mark it read. Unread count in the header updates immediately.

**Stats bar**

- `events received` — total rows in `communication_events`
- `duplicates blocked` — attempts rejected by the idempotency constraint
- `outbox pending` — rows in `event_outbox` with `status = 'pending'` (should be 0 after drain)

## Core pattern (the point of the demo)

```typescript
// comms.ts — emit() writes two tables in ONE transaction
db.transaction(() => {
  db.prepare(`INSERT INTO communication_events ... ON CONFLICT (idempotency_key) DO NOTHING`).run(...)
  db.prepare(`INSERT INTO event_outbox ...`).run(...)
})()

// drainOutbox() — idempotent inbox insert
db.prepare(`
  INSERT INTO inbox_items (...)
  SELECT ... WHERE NOT EXISTS (SELECT 1 FROM inbox_items WHERE source_event_id = ?)
`).run(...)

// db.ts — DB-level projection idempotency
CREATE UNIQUE INDEX idx_inbox_source_event
ON inbox_items(source_event_id)
WHERE source_event_id IS NOT NULL;
```

If the queue is down during a deploy, events stay in `event_outbox` and drain when the worker
recovers. Nothing is lost. This is the transactional outbox pattern.

## Stack

| Layer | Demo | Production (from design doc) |
|---|---|---|
| Framework | Next.js 15 App Router | Next.js 15 App Router |
| Database | SQLite (better-sqlite3) | Supabase Postgres |
| Async workers | Synchronous drain (demo) | Inngest workers |
| Realtime | 1s polling (demo) | Supabase Realtime (RLS-scoped) |
| Auth | None (demo) | Supabase Auth + RLS |
