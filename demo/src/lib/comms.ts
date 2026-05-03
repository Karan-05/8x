import { randomUUID } from 'crypto';
import { getDb } from './db';

export type CommEvent = {
  eventType: string;
  creatorId: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
};

export type EmitResult =
  | { status: 'emitted'; eventId: string; idempotencyKey: string }
  | { status: 'duplicate'; idempotencyKey: string };

type InboxPolicy = {
  itemType: string;
  title: string;
  preview: string;
  priority: 'normal' | 'high' | 'urgent';
};

const INBOX_POLICIES: Record<string, InboxPolicy> = {
  'payment.sent': {
    itemType: 'payment',
    title: 'Payment Received',
    preview: 'Your payment has been processed and sent to your account.',
    priority: 'high',
  },
  'post.approved': {
    itemType: 'approval',
    title: 'Post Approved ✓',
    preview: 'Your content was approved and is live.',
    priority: 'normal',
  },
  'post.rejected': {
    itemType: 'rejection',
    title: 'Post Needs Changes',
    preview: 'Your content needs revisions. Tap to see reviewer notes.',
    priority: 'high',
  },
  'creator.dropped': {
    itemType: 'campaign',
    title: 'Campaign Update',
    preview: 'You have been removed from this campaign.',
    priority: 'urgent',
  },
  'job.offered': {
    itemType: 'opportunity',
    title: 'New Opportunity Available',
    preview: 'A brand wants to work with you. Expires in 60 minutes.',
    priority: 'urgent',
  },
  'creator.at_risk': {
    itemType: 'coaching',
    title: 'Coaching Check-in',
    preview: "We noticed your posting frequency has dropped. Let's chat.",
    priority: 'high',
  },
  'creator.top_performer': {
    itemType: 'celebration',
    title: "You're in the Top 2% 🎯",
    preview: 'Your content is outperforming 98% of creators this week.',
    priority: 'normal',
  },
};

export function emit(event: CommEvent): EmitResult {
  const db = getDb();

  const eventId = randomUUID();
  const outboxId = randomUUID();
  let emitted = false;

  // Write event + outbox row in ONE transaction — the core guarantee.
  // If the queue is down during a deploy, the event stays in event_outbox
  // and drains when the worker recovers.
  db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO communication_events (id, event_type, creator_id, payload, idempotency_key)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (idempotency_key) DO NOTHING`
      )
      .run(
        eventId,
        event.eventType,
        event.creatorId,
        JSON.stringify(event.payload),
        event.idempotencyKey
      );

    if (result.changes === 0) return; // duplicate at DB level

    db.prepare(
      `INSERT INTO event_outbox (id, communication_event_id) VALUES (?, ?)`
    ).run(outboxId, eventId);

    emitted = true;
  })();

  if (!emitted) {
    db.prepare(`UPDATE duplicate_counter SET count = count + 1 WHERE id = 1`).run();
    return { status: 'duplicate', idempotencyKey: event.idempotencyKey };
  }

  // In production this drain is a background Inngest worker.
  // For the demo we drain synchronously so the inbox updates immediately.
  drainOutbox();

  return { status: 'emitted', eventId, idempotencyKey: event.idempotencyKey };
}

export function drainOutbox(): void {
  const db = getDb();

  db.transaction(() => {
    type OutboxRow = {
      outbox_id: string;
      event_id: string;
      event_type: string;
      creator_id: string;
      payload: string;
    };

    const rows = db
      .prepare(
        `SELECT o.id AS outbox_id, e.id AS event_id,
                e.event_type, e.creator_id, e.payload
         FROM event_outbox o
         JOIN communication_events e ON e.id = o.communication_event_id
         WHERE o.status = 'pending'
         ORDER BY o.available_at ASC
         LIMIT 20`
      )
      .all() as OutboxRow[];

    for (const row of rows) {
      const policy = INBOX_POLICIES[row.event_type];
      if (!policy) {
        db.prepare(`UPDATE event_outbox SET status = 'skipped' WHERE id = ?`).run(
          row.outbox_id
        );
        continue;
      }

      const payload = JSON.parse(row.payload) as Record<string, string>;

      // Idempotent inbox insert — a second drain of the same event is a no-op.
      db.prepare(
        `INSERT INTO inbox_items
           (id, creator_id, source_event_id, item_type, title, preview, priority)
         SELECT ?, ?, ?, ?, ?, ?, ?
         WHERE NOT EXISTS (
           SELECT 1 FROM inbox_items WHERE source_event_id = ?
         )`
      ).run(
        randomUUID(),
        row.creator_id,
        row.event_id,
        policy.itemType,
        payload.title ?? policy.title,
        payload.preview ?? policy.preview,
        policy.priority,
        row.event_id
      );

      db.prepare(
        `UPDATE event_outbox SET status = 'processed', attempts = attempts + 1 WHERE id = ?`
      ).run(row.outbox_id);
    }
  })();
}
