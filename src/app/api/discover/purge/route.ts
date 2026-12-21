import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { draftStats, purgeRejected } from '@/lib/discovery/store';

export const dynamic = 'force-dynamic';

/**
 * Чистка архива отказов.
 * POST { "olderThanDays": 30 } — по умолчанию 30 дней; `0` удаляет все отклонённые.
 */
export async function POST(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  let body: { olderThanDays?: number } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const days =
    typeof body.olderThanDays === 'number' && Number.isFinite(body.olderThanDays)
      ? Math.max(0, Math.floor(body.olderThanDays))
      : undefined;

  try {
    const result = await purgeRejected({ olderThanDays: days });
    const stats = await draftStats();
    return NextResponse.json({ result, stats });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Purge failed' },
      { status: 500 }
    );
  }
}
