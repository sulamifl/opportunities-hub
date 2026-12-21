import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { listRuns } from '@/lib/discovery/registry';

export const dynamic = 'force-dynamic';

/** История запусков discovery-конвейера (мониторинг свежести). */
export async function GET(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;
  const limitParam = Number(new URL(request.url).searchParams.get('limit') ?? 20);
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(50, Math.round(limitParam))) : 20;
  try {
    const runs = await listRuns(limit);
    return NextResponse.json({ runs });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load runs' },
      { status: 500 }
    );
  }
}
