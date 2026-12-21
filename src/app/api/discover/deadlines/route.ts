import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { refreshCatalogDeadlines } from '@/lib/discovery/run';

export const dynamic = 'force-dynamic';

/**
 * Второй проход по опубликованным записям каталога: дочитывает страницу и вытаскивает
 * срок подачи и классы. POST { "limit": 24 } — необязательно.
 */
export async function POST(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  let body: { limit?: number; force?: boolean } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    // Ручной запуск игнорирует паузу: админ нажал кнопку — значит, хочет перепроверить.
    const report = await refreshCatalogDeadlines({ limit: body.limit, force: body.force ?? true });
    return NextResponse.json(report);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Deadline refresh failed' },
      { status: 500 }
    );
  }
}
