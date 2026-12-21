import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { dedupeCatalog } from '@/lib/discovery/store';

export const dynamic = 'force-dynamic';

/**
 * Чистка каталога от кросс-языковых дублей (ru/kz — один конкурс двумя записями).
 * POST { "apply": false } — только показать пары, ничего не снимая с публикации.
 */
export async function POST(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  let body: { apply?: boolean; threshold?: number } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    const result = await dedupeCatalog({ apply: body.apply, threshold: body.threshold });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Dedupe failed' },
      { status: 500 }
    );
  }
}
