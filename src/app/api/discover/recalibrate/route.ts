import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { recalibrateDrafts } from '@/lib/discovery/store';

export const dynamic = 'force-dynamic';

/**
 * Пересчёт уверенности у уже сохранённых записей по детерминированным признакам
 * (дедлайн, классы, полнота описания, первоисточник). Идемпотентно.
 * POST { "status": "draft" } — необязательно, иначе пересчитываются все.
 */
export async function POST(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  let body: { status?: string } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const status =
    body.status === 'draft' || body.status === 'approved' || body.status === 'rejected'
      ? body.status
      : undefined;

  try {
    const result = await recalibrateDrafts({ status });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Recalibrate failed' },
      { status: 500 }
    );
  }
}
