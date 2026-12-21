import crypto from 'node:crypto';
import { NextResponse } from 'next/server';

/**
 * Доступ к `/api/discover*`.
 *
 * В dev-режиме пускаем без токена. В production — если не задан ADMIN_TOKEN,
 * отдаём 503 вместо дыры в безопасности.
 *
 * Токен (если задан) принимается в трёх видах:
 *   Authorization: Bearer <ADMIN_TOKEN>
 *   X-Admin-Token: <ADMIN_TOKEN>
 *   ?token=<ADMIN_TOKEN>          (для curl и launchd-скрипта)
 */
const TOKEN_ENV = 'ADMIN_TOKEN';

function tokenFrom(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const value = auth.slice(7).trim();
    if (value) return value;
  }

  const header = request.headers.get('x-admin-token');
  if (header && header.trim()) return header.trim();

  const query = new URL(request.url).searchParams.get('token');
  if (query && query.trim()) return query.trim();

  return null;
}

/** Сравнение без утечки длины/префикса. */
function sameToken(provided: string, expected: string): boolean {
  const left = Buffer.from(provided, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export type AdminCheck = { ok: true } | { ok: false; response: NextResponse };

export function checkAdmin(request: Request, env: NodeJS.ProcessEnv = process.env): AdminCheck {
  const expected = (env[TOKEN_ENV] ?? '').trim();

  // В dev без токена пускаем; в prod — требуем токен или 503
  if (!expected) {
    if (env.NODE_ENV === 'production') {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'ADMIN_TOKEN не задан: админ-API выключен. Задайте ADMIN_TOKEN в окружении.' },
          { status: 503 }
        ),
      };
    }
    return { ok: true };
  }

  const provided = tokenFrom(request);
  if (provided && sameToken(provided, expected)) return { ok: true };

  return {
    ok: false,
    response: NextResponse.json(
      { error: 'Нужен админ-токен (ADMIN_TOKEN): Authorization: Bearer <token>' },
      { status: 401 }
    ),
  };
}

/** Для роутов: `const denied = requireAdmin(request); if (denied) return denied;` */
export function requireAdmin(request: Request): NextResponse | null {
  const check = checkAdmin(request);
  return check.ok ? null : check.response;
}

/** Проверка CRON_SECRET для /api/cron/discover — в dev не требуем. */
export function requireCron(request: Request): NextResponse | null {
  const expected = (process.env.CRON_SECRET ?? '').trim();
  if (!expected) {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 503 });
    }
    return null;
  }
  const auth = request.headers.get('authorization') ?? '';
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const provided =
    bearer ||
    (request.headers.get('x-cron-secret') ?? '').trim() ||
    (new URL(request.url).searchParams.get('secret') ?? '').trim();
  if (provided && sameToken(provided, expected)) return null;
  return NextResponse.json({ error: 'Invalid cron secret' }, { status: 401 });
}
