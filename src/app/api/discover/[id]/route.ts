import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/discovery/auth';
import { reviewDraft } from '@/lib/discovery/store';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;

  let action: 'approve' | 'reject' | undefined;
  try {
    const body = (await request.json()) as { action?: 'approve' | 'reject' };
    action = body.action;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (action !== 'approve' && action !== 'reject') {
    return NextResponse.json({ error: 'action must be "approve" or "reject"' }, { status: 400 });
  }

  const result = await reviewDraft(id, action);
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }

  return NextResponse.json({ draft: result.draft });
}
