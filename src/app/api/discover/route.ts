import { NextResponse } from 'next/server';
import { hasAI } from '@/lib/ai/qwen';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { getAllSources, getSourceHealth, listRuns } from '@/lib/discovery/registry';
import { draftStats, listDrafts } from '@/lib/discovery/store';
import { runDiscovery } from '@/lib/discovery/run';
import type { DraftStatus } from '@/lib/discovery/store';
import { publicSource } from '@/lib/discovery/public';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  const status = new URL(request.url).searchParams.get('status') as DraftStatus | null;

  const [drafts, stats, allSources, health, runs] = await Promise.all([
    listDrafts(status ?? undefined),
    draftStats(),
    getAllSources(),
    getSourceHealth(),
    listRuns(20),
  ]);

  return NextResponse.json({
    drafts,
    stats,
    aiConfigured: hasAI(),
    sources: allSources.map((source) => ({
      ...publicSource(source),
      health: health[source.id] ?? null,
    })),
    runs,
  });
}

export async function POST(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  // При отсутствии QWEN_API_KEY/OPENAI_API_KEY используется детерминированное
  // правило-based извлечение (см. src/lib/discovery/extract.ts).

  let body: { sourceIds?: string[]; limit?: number; maxDetailFetch?: number } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    const report = await runDiscovery({
      sourceIds: Array.isArray(body.sourceIds) ? body.sourceIds.filter((id) => typeof id === 'string') : undefined,
      limit: body.limit,
      maxDetailFetch: body.maxDetailFetch,
      trigger: 'manual',
    });
    const stats = await draftStats();
    return NextResponse.json({ report, stats });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Discovery run failed' },
      { status: 500 }
    );
  }
}
