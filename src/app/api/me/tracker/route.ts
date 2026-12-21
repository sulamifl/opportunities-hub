import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/user/server';
import { deleteTrackerEntry, listTrackerEntries, upsertTrackerEntry } from '@/lib/user/store';
import { getOpportunityById } from '@/lib/catalog/server';
import type { Opportunity } from '@/types';

export const dynamic = 'force-dynamic';

async function withOpportunities(userId: string) {
  const entries = await listTrackerEntries(userId);
  const opportunities = await Promise.all(
    entries.map((entry) => getOpportunityById(entry.opportunity_id).catch(() => null))
  );
  return entries.map((entry, index) => ({
    ...entry,
    opportunity: opportunities[index],
  }));
}

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  try {
    const entries = await withOpportunities(auth.user.userId);
    return NextResponse.json({ entries, tracker: entries });
  } catch (error) {
    console.error('[api/me/tracker] GET failed:', error);
    return NextResponse.json({ error: 'Failed to load tracker' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  let body: { opportunityId?: string; status?: string; notes?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const opportunityId = typeof body.opportunityId === 'string' ? body.opportunityId.trim() : '';
  if (!opportunityId) return NextResponse.json({ error: 'opportunityId is required' }, { status: 400 });

  const opportunity = await getOpportunityById(opportunityId).catch(() => null);
  if (!opportunity) return NextResponse.json({ error: 'Opportunity not found' }, { status: 404 });

  const result = await upsertTrackerEntry(auth.user.userId, {
    opportunityId,
    status: String(body.status ?? ''),
    notes: body.notes,
  });
  if (result.error || !result.entry) {
    return NextResponse.json({ error: result.error ?? 'Failed to save tracker entry' }, { status: 400 });
  }
  const opportunityData: Opportunity = opportunity;
  return NextResponse.json({ entry: { ...result.entry, opportunity: opportunityData } });
}

export async function PATCH(request: Request) {
  return POST(request);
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
  await deleteTrackerEntry(auth.user.userId, opportunityId);
  return NextResponse.json({ ok: true, opportunityId });
}
