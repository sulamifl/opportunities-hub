import { NextResponse } from 'next/server';
import { hasAI } from '@/lib/ai/qwen';
import { refreshCatalogDeadlines, runDiscovery } from '@/lib/discovery/run';
import { draftStats, expirePublishedInCatalog } from '@/lib/discovery/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // локальный режим без секрета

  const header = request.headers.get('authorization');
  if (header === `Bearer ${secret}`) return true;

  const url = new URL(request.url);
  return url.searchParams.get('secret') === secret;
}

async function handle(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!hasAI()) {
    return NextResponse.json(
      { error: 'AI is not configured: set QWEN_API_KEY or OPENAI_API_KEY' },
      { status: 500 }
    );
  }

  try {
    // Ежедневно снимаем с публикации то, у чего срок уже прошёл: каталог не должен
    // показывать школьнику возможность, которую нельзя получить.
    const cleanup = await expirePublishedInCatalog();
    const report = await runDiscovery({ limit: 24 });
    // Второй проход по опубликованному: у записей без срока дочитываем страницу и
    // записываем дедлайн в каталог. Раньше это делалось только кнопкой в панели,
    // поэтому 14 из 22 записей так и оставались без даты.
    const deadlines = await refreshCatalogDeadlines({ limit: 24 });
    const stats = await draftStats();
    const withdrawnFromCatalog = cleanup.withdrawn + deadlines.withdrawn;
    console.log('[cron/discover]', JSON.stringify({ ...report, withdrawnFromCatalog }));
    return NextResponse.json({
      report,
      stats,
      deadlines,
      // Сколько записей реально получили дату (найденные просроченные не пишем — их снимаем).
      deadlinesUpdated: Math.max(0, deadlines.found - deadlines.expired),
      withdrawnFromCatalog,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Discovery run failed' },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
