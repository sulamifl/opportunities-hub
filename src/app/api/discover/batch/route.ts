import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { batchReview, draftStats } from '@/lib/discovery/store';

export const dynamic = 'force-dynamic';

/**
 * Пакетная модерация.
 * POST { "action": "approve" | "reject", "threshold": 0.6, "ids": ["..."] }
 * Без ids работает по порогу уверенности среди черновиков.
 */
export async function POST(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  let body: { action?: string; threshold?: number; ids?: string[] } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const action = body.action === 'approve' || body.action === 'reject' ? body.action : null;
  if (!action) {
    return NextResponse.json({ error: 'action должен быть approve или reject' }, { status: 400 });
  }

  const threshold =
    typeof body.threshold === 'number' && Number.isFinite(body.threshold)
      ? Math.min(1, Math.max(0, body.threshold))
      : undefined;

  const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string') : undefined;

  if (!ids?.length && threshold === undefined) {
    return NextResponse.json(
      { error: 'нужен либо threshold, либо непустой список ids' },
      { status: 400 }
    );
  }

  try {
    const result = await batchReview(action, { threshold, ids });
    const stats = await draftStats();
    return NextResponse.json({ result, stats });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Batch review failed' },
      { status: 500 }
    );
  }
}
