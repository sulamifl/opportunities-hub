import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/user/server';
import { getUserProfile, updateUserProfile } from '@/lib/user/store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  try {
    const profile = await getUserProfile(auth.user.userId, auth.user.email);
    return NextResponse.json({ profile });
  } catch (error) {
    console.error('[api/me/profile] GET failed:', error);
    return NextResponse.json({ error: 'Failed to load profile' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  let body: Record<string, unknown> = {};
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  // Защита от privilege escalation: только разрешённые поля, is_admin/id/email игнорируются
  try {
    const profile = await updateUserProfile(auth.user.userId, body, auth.user.email);
    return NextResponse.json({ profile });
  } catch (error) {
    console.error('[api/me/profile] PUT failed:', error);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
