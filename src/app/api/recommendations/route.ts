import { NextResponse } from 'next/server';
import { getPublicCatalog } from '@/lib/catalog/server';
import { recommendOpportunities } from '@/lib/catalog/filter';
import type { Opportunity, Profile } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Персональные рекомендации.
 * POST { profile?: Partial<Profile>, limit?: number, opportunities?: Opportunity[] }
 * Возвращает детерминированные рекомендации по каталогу (работает без AI-ключей).
 * Совместимость: в ответе есть и `recommendations` (type/id/reason/confidence),
 * и `items` (полные карточки с причинами).
 */
export async function POST(request: Request) {
  let body: { profile?: Partial<Profile>; limit?: number; opportunities?: Opportunity[] } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    const catalog = Array.isArray(body.opportunities) && body.opportunities.length > 0
      ? body.opportunities
      : await getPublicCatalog();
    const limit = typeof body.limit === 'number' && body.limit > 0 ? Math.min(20, Math.round(body.limit)) : 6;
    const recs = recommendOpportunities(body.profile ?? null, catalog, { limit });

    return NextResponse.json({
      recommendations: recs.map((r) => ({
        type: 'opportunity' as const,
        id: r.opportunity.id,
        reason: r.reasons.join(',') || 'relevant',
        confidence: Math.min(1, Math.round((r.score / 12) * 100) / 100),
      })),
      items: recs,
      total: recs.length,
    });
  } catch (error) {
    console.error('[api/recommendations] failed:', error);
    return NextResponse.json(
      { error: 'Failed to build recommendations', recommendations: [], items: [] },
      { status: 500 }
    );
  }
}
