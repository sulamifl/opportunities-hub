import { NextResponse } from 'next/server';
import { hasAI } from '@/lib/ai/qwen';
import { requireAdmin } from '@/lib/discovery/auth';
import { DISCOVERY_SOURCES } from '@/lib/discovery/sources';
import { draftStats, listDrafts } from '@/lib/discovery/store';
import { runDiscovery } from '@/lib/discovery/run';
import type { DraftStatus } from '@/lib/discovery/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const status = new URL(request.url).searchParams.get('status') as DraftStatus | null;

  const [drafts, stats] = await Promise.all([listDrafts(status ?? undefined), draftStats()]);

  return NextResponse.json({
    drafts,
    stats,
    aiConfigured: hasAI(),
    sources: DISCOVERY_SOURCES.map(({ id, name, url, kind, language, enabled, note }) => ({
      id,
      name,
      url,
      kind,
      language,
      enabled,
      note,
    })),
  });
}

export async function POST(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  if (!hasAI()) {
    return NextResponse.json(
      { error: 'AI is not configured: set QWEN_API_KEY or OPENAI_API_KEY' },
      { status: 500 }
    );
  }

  let body: { sourceIds?: string[]; limit?: number; maxDetailFetch?: number } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    const report = await runDiscovery({
      sourceIds: body.sourceIds,
      limit: body.limit,
      maxDetailFetch: body.maxDetailFetch,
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
