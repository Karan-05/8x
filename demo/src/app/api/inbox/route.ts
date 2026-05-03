import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';

type InboxItem = {
  id: string;
  creator_id: string;
  source_event_id: string;
  item_type: string;
  title: string;
  preview: string;
  priority: string;
  unread_count: number;
  last_activity_at: string;
  read_at: string | null;
};

export async function GET(request: NextRequest) {
  const creatorId =
    request.nextUrl.searchParams.get('creatorId') ?? 'creator_demo_001';
  const db = getDb();

  const items = db
    .prepare(
      `SELECT * FROM inbox_items
       WHERE creator_id = ?
       ORDER BY last_activity_at DESC
       LIMIT 20`
    )
    .all(creatorId) as InboxItem[];

  const stats = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM communication_events)              AS total_events,
         (SELECT COUNT(*) FROM event_outbox WHERE status='pending') AS pending_outbox,
         (SELECT COUNT(*) FROM inbox_items
          WHERE creator_id = ? AND read_at IS NULL)               AS unread_count`
    )
    .get(creatorId) as {
    total_events: number;
    pending_outbox: number;
    unread_count: number;
  };

  const dupCount = db
    .prepare(`SELECT count FROM duplicate_counter WHERE id = 1`)
    .get() as { count: number };

  return NextResponse.json({
    items,
    stats,
    duplicatesBlocked: dupCount.count,
  });
}

export async function PATCH(request: NextRequest) {
  const { id } = (await request.json()) as { id: string };
  const db = getDb();
  db.prepare(
    `UPDATE inbox_items SET read_at = datetime('now'), unread_count = 0 WHERE id = ?`
  ).run(id);
  return NextResponse.json({ ok: true });
}
