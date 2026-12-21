import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/user/server';
import { addFavorite, listFavoriteIds, removeFavorite } from '@/lib/user/store';
import { getOpportunityById } from '@/lib/catalog/server';
import type { Opportunity } from '@/types';

export const dynamic = 'force-dynamic';

async function buildFavorites(userId: string) {
  const ids = await listFavoriteIds(userId);
  const opportunities = await Promise.all(ids.map((id) => getOpportunityById(id).catch(() => null)));
  return ids.map((id, index) => ({
    id: `fav-${id}`,
    user_id: userId,
    opportunity_id: id,
    created_at: new Date().toISOString(),
    opportunity: opportunities[index],
  }));
}

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  try {
    const favorites = await buildFavorites(auth.user.userId);
    const opportunities = favorites
      .map((f) => f.opportunity)
      .filter((o): o is Opportunity => Boolean(o));
    return NextResponse.json({
      favorites,
      opportunities,
      ids: favorites.map((f) => f.opportunity_id),
    });
  } catch (error) {
    console.error('[api/me/favorites] GET failed:', error);
    return NextResponse.json({ error: 'Failed to load favorites' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  let body: { opportunityId?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const opportunityId = typeof body.opportunityId === 'string' ? body.opportunityId.trim() : '';
  if (!opportunityId) return NextResponse.json({ error: 'opportunityId is required' }, { status: 400 });

  const opportunity = await getOpportunityById(opportunityId).catch(() => null);
  if (!opportunity) return NextResponse.json({ error: 'Opportunity not found' }, { status: 404 });

  await addFavorite(auth.user.userId, opportunityId);
  return NextResponse.json({ ok: true, opportunityId });
}

export async function DELETE(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  let opportunityId = new URL(request.url).searchParams.get('opportunityId')?.trim() ?? '';
  if (!opportunityId) {
    try {
      const body = (await request.json()) as { opportunityId?: string };
      opportunityId = typeof body.opportunityId === 'string' ? body.opportunityId.trim() : '';
    } catch {
      // no body
    }
  }
  if (!opportunityId) return NextResponse.json({ error: 'opportunityId is required' }, { status: 400 });
  await removeFavorite(auth.user.userId, opportunityId);
  return NextResponse.json({ ok: true, opportunityId });
}
