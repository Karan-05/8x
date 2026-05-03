'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

const EVENT_TYPES = [
  { value: 'payment.sent',          label: 'payment.sent',          dot: 'bg-emerald-400' },
  { value: 'job.offered',           label: 'job.offered',           dot: 'bg-yellow-400' },
  { value: 'post.approved',         label: 'post.approved',         dot: 'bg-blue-400' },
  { value: 'post.rejected',         label: 'post.rejected',         dot: 'bg-red-400' },
  { value: 'creator.dropped',       label: 'creator.dropped',       dot: 'bg-orange-400' },
  { value: 'creator.at_risk',       label: 'creator.at_risk',       dot: 'bg-amber-300' },
  { value: 'creator.top_performer', label: 'creator.top_performer', dot: 'bg-purple-400' },
];

const PRIORITY_BADGE: Record<string, string> = {
  urgent: 'bg-red-500/20 text-red-300 border border-red-500/30',
  high:   'bg-amber-500/20 text-amber-300 border border-amber-500/30',
  normal: 'bg-blue-500/20 text-blue-300 border border-blue-500/30',
};

type InboxItem = {
  id: string;
  item_type: string;
  title: string;
  preview: string;
  priority: string;
  unread_count: number;
  last_activity_at: string;
  read_at: string | null;
};

type Stats = { total_events: number; pending_outbox: number; unread_count: number };
type EmitResult =
  | { status: 'emitted'; eventId: string; idempotencyKey: string }
  | { status: 'duplicate'; idempotencyKey: string };

function makeKey(eventType: string) {
  return `${eventType}:${Math.random().toString(36).slice(2, 10)}`;
}

function timeAgo(iso: string) {
  const ms = Date.now() - new Date(iso + 'Z').getTime();
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s ago`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  return `${Math.floor(ms / 3_600_000)}h ago`;
}

export default function Home() {
  const [eventType, setEventType] = useState('payment.sent');
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeKey('payment.sent'));
  const [result, setResult] = useState<EmitResult | null>(null);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [stats, setStats] = useState<Stats>({ total_events: 0, pending_outbox: 0, unread_count: 0 });
  const [duplicatesBlocked, setDuplicatesBlocked] = useState(0);
  const [busy, setBusy] = useState(false);
  const lastKeyRef = useRef(idempotencyKey);

  const poll = useCallback(async () => {
    const res = await fetch('/api/inbox?creatorId=creator_demo_001');
    const data = await res.json();
    setInbox(data.items);
    setStats(data.stats);
    setDuplicatesBlocked(data.duplicatesBlocked);
  }, []);

  useEffect(() => {
    poll();
    const id = setInterval(poll, 1000);
    return () => clearInterval(id);
  }, [poll]);

  const changeEventType = (et: string) => {
    setEventType(et);
    const k = makeKey(et);
    setIdempotencyKey(k);
    lastKeyRef.current = k;
    setResult(null);
  };

  const emitEvent = async (useSameKey: boolean) => {
    setBusy(true);
    const key = useSameKey ? lastKeyRef.current : makeKey(eventType);
    try {
      const res = await fetch('/api/emit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType, creatorId: 'creator_demo_001', idempotencyKey: key }),
      });
      const r: EmitResult = await res.json();
      setResult(r);
      if (!useSameKey) {
        setIdempotencyKey(key);
        lastKeyRef.current = key;
      }
      await poll();
    } finally {
      setBusy(false);
    }
  };

  const markRead = async (id: string) => {
    await fetch('/api/inbox', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    await poll();
  };

  const currentDot = EVENT_TYPES.find(e => e.value === eventType)?.dot ?? 'bg-slate-400';

  return (
    <div className="h-screen flex flex-col font-mono overflow-hidden">
      {/* ── Header ── */}
      <header className="shrink-0 border-b border-slate-800 px-5 py-3 flex items-center gap-3">
        <span className="font-bold text-[13px] bg-slate-200 text-[#1A2B5E] px-1.5 py-0.5 rounded tracking-tight">
          8x
        </span>
        <span className="text-slate-400 text-sm">Creator Communication Platform</span>
        <span className="text-slate-700 mx-1">·</span>
        <span className="text-slate-600 text-xs hidden sm:inline">
          transactional outbox → durable events → creator-scoped inbox
        </span>
      </header>

      {/* ── Body ── */}
      <div className="flex flex-1 min-h-0 divide-x divide-slate-800">

        {/* ── Left: Emit panel ── */}
        <div className="w-80 shrink-0 flex flex-col gap-5 p-5 overflow-y-auto">
          <h2 className="text-[10px] uppercase tracking-widest text-slate-500">
            Emit Event
          </h2>

          {/* event_type */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] text-slate-500">event_type</label>
            <div className="relative">
              <span className={`absolute left-2.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full ${currentDot}`} />
              <select
                value={eventType}
                onChange={e => changeEventType(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded pl-6 pr-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-slate-500 appearance-none cursor-pointer"
              >
                {EVENT_TYPES.map(et => (
                  <option key={et.value} value={et.value}>{et.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* idempotency_key */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] text-slate-500">idempotency_key</label>
            <input
              value={idempotencyKey}
              onChange={e => { setIdempotencyKey(e.target.value); lastKeyRef.current = e.target.value; }}
              className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-[11px] text-slate-300 focus:outline-none focus:border-slate-500"
            />
            <p className="text-[10px] text-slate-600">
              Edit to test your own key, or use auto-generated.
            </p>
          </div>

          {/* Buttons */}
          <div className="flex flex-col gap-2">
            <button
              onClick={() => emitEvent(false)}
              disabled={busy}
              className="bg-[#1A2B5E] hover:bg-[#1e3575] active:bg-[#152358] text-white rounded px-4 py-2 text-xs font-medium transition-colors disabled:opacity-40"
            >
              Emit Event
            </button>
            <button
              onClick={() => emitEvent(true)}
              disabled={busy}
              className="bg-slate-800 hover:bg-slate-700 active:bg-slate-600 text-slate-300 rounded px-4 py-2 text-xs transition-colors disabled:opacity-40"
            >
              Send Duplicate (same key ↺)
            </button>
          </div>

          {/* Result */}
          {result && (
            <div
              className={`rounded p-3 text-xs border transition-all ${
                result.status === 'emitted'
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-amber-500/10 border-amber-500/30'
              }`}
            >
              {result.status === 'emitted' ? (
                <>
                  <div className="text-emerald-400 font-medium mb-1">✓ emitted</div>
                  <div className="text-slate-500 truncate">{result.idempotencyKey}</div>
                </>
              ) : (
                <>
                  <div className="text-amber-400 font-medium mb-1">⚠ duplicate blocked</div>
                  <div className="text-slate-500 text-[10px]">
                    UNIQUE constraint on idempotency_key
                  </div>
                  <div className="text-slate-600 text-[10px] truncate mt-0.5">
                    {result.idempotencyKey}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Explainer */}
          <div className="mt-auto border-t border-slate-800 pt-4 text-[10px] text-slate-600 leading-relaxed space-y-2">
            <p className="text-slate-500 font-medium text-[11px]">How it works</p>
            <p>
              <span className="text-slate-400">emit()</span> writes{' '}
              <span className="text-slate-400">communication_events</span> +{' '}
              <span className="text-slate-400">event_outbox</span> in one DB transaction.
            </p>
            <p>
              The outbox drain creates an{' '}
              <span className="text-slate-400">inbox_items</span> row idempotently —
              a second drain of the same event is a no-op.
            </p>
            <p>
              Duplicate keys are rejected at the{' '}
              <span className="text-slate-400">UNIQUE</span> DB constraint, not application logic.
            </p>
          </div>
        </div>

        {/* ── Right: Inbox ── */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="shrink-0 px-5 py-3 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[10px] uppercase tracking-widest text-slate-500">Creator Inbox</h2>
              <span className="text-slate-700">·</span>
              <span className="text-[10px] text-slate-600">creator_demo_001</span>
            </div>
            {stats.unread_count > 0 && (
              <span className="bg-blue-600 text-white text-[10px] rounded-full px-2 py-0.5 font-medium">
                {stats.unread_count} unread
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">
            {inbox.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-3 text-slate-600">
                <div className="text-3xl">📭</div>
                <p className="text-sm">No messages yet.</p>
                <p className="text-xs text-slate-700">Emit an event to get started.</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-800/60">
                {inbox.map(item => (
                  <li
                    key={item.id}
                    onClick={() => !item.read_at && markRead(item.id)}
                    className={`flex items-start gap-3 px-5 py-4 cursor-pointer transition-colors ${
                      !item.read_at
                        ? 'bg-slate-900/40 hover:bg-slate-900/60'
                        : 'hover:bg-slate-900/20 opacity-60'
                    }`}
                  >
                    {/* Unread dot */}
                    <div className="mt-1.5 shrink-0">
                      <div
                        className={`w-1.5 h-1.5 rounded-full ${
                          !item.read_at ? 'bg-blue-400' : 'bg-transparent border border-slate-700'
                        }`}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-sm text-slate-200 font-medium">{item.title}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded ${
                            PRIORITY_BADGE[item.priority] ?? PRIORITY_BADGE.normal
                          }`}
                        >
                          {item.priority}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 truncate">{item.preview}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[10px] text-slate-600">
                          {timeAgo(item.last_activity_at)}
                        </span>
                        {!item.read_at && (
                          <span className="text-[10px] text-slate-700">· tap to mark read</span>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* ── Stats bar ── */}
      <footer className="shrink-0 border-t border-slate-800 px-5 py-2.5 flex items-center gap-4 text-[10px] text-slate-500">
        <span>
          events received:{' '}
          <span className="text-slate-300">{stats.total_events}</span>
        </span>
        <span className="text-slate-700">·</span>
        <span>
          duplicates blocked:{' '}
          <span className={duplicatesBlocked > 0 ? 'text-amber-400 font-medium' : 'text-slate-300'}>
            {duplicatesBlocked}
          </span>
        </span>
        <span className="text-slate-700">·</span>
        <span>
          outbox pending:{' '}
          <span className={stats.pending_outbox > 0 ? 'text-red-400 font-medium' : 'text-slate-300'}>
            {stats.pending_outbox}
          </span>
        </span>
        <span className="text-slate-700 ml-auto hidden md:inline">·</span>
        <span className="text-slate-700 hidden md:inline">
          Next.js 15 · better-sqlite3 · transactional outbox
        </span>
      </footer>
    </div>
  );
}
