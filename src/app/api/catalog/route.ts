import { NextResponse } from 'next/server';
import { getPublicCatalog } from '@/lib/catalog/server';
import { filterOpportunities, parseCatalogSearchParams } from '@/lib/catalog/filter';

export const dynamic = 'force-dynamic';

/**
 * Публичный каталог (доступен без регистрации).
 * GET /api/catalog            — все актуальные возможности (discovery + Supabase)
 * GET /api/catalog?q=...      — серверная фильтрация (те же параметры, что в UI)
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const filters = parseCatalogSearchParams(url.searchParams);
    const hasServerFilters = url.searchParams.size > 0;
    const all = await getPublicCatalog();
    const items = hasServerFilters ? filterOpportunities(all, filters) : all;
    return NextResponse.json({ opportunities: items, total: items.length });
  } catch (error) {
    console.error('[api/catalog] failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load catalog', opportunities: [], total: 0 },
      { status: 500 }
    );
  }
}
