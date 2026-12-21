import { NextResponse } from 'next/server';
import { getOpportunityById } from '@/lib/catalog/server';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const opportunity = await getOpportunityById(decodeURIComponent(id));
    if (!opportunity) {
      return NextResponse.json({ error: 'Opportunity not found' }, { status: 404 });
    }
    return NextResponse.json({ opportunity });
  } catch (error) {
    console.error('[api/catalog/:id] failed:', error);
    return NextResponse.json({ error: 'Failed to load opportunity' }, { status: 500 });
  }
}
