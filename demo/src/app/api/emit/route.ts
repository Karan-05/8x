import { NextRequest, NextResponse } from 'next/server';
import { emit } from '@/lib/comms';

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    eventType: string;
    creatorId?: string;
    payload?: Record<string, unknown>;
    idempotencyKey: string;
  };

  const result = emit({
    eventType: body.eventType,
    creatorId: body.creatorId ?? 'creator_demo_001',
    payload: body.payload ?? {},
    idempotencyKey: body.idempotencyKey,
  });

  return NextResponse.json(result);
}
