import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/user/server';
import { getUserNotifications } from '@/lib/user/notifications';
import { markAllNotificationsRead, markNotificationRead } from '@/lib/user/store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  try {
    const notifications = await getUserNotifications(auth.user.userId);
    const unread = notifications.filter((n) => !n.is_read).length;
    return NextResponse.json({ notifications, unread });
  } catch (error) {
    console.error('[api/me/notifications] GET failed:', error);
    return NextResponse.json({ error: 'Failed to load notifications' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireUser(request);
  if ('response' in auth) return auth.response;
  let body: { id?: string; is_read?: boolean; markAllRead?: boolean } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (body.markAllRead) {
    await markAllNotificationsRead(auth.user.userId);
    return NextResponse.json({ ok: true });
  }
  if (!body.id) return NextResponse.json({ error: 'id or markAllRead is required' }, { status: 400 });
  const found = await markNotificationRead(auth.user.userId, String(body.id), body.is_read !== false);
  if (!found) return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
