import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { checkAdmin } from '@/lib/discovery/auth';
import { serviceClient } from '@/lib/discovery/remote';
import { hasSupabaseAuthConfig, hasSupabaseServiceConfig } from './config';

/**
 * Серверная аутентификация пользовательских API.
 * JWT берётся из `Authorization: Bearer <access_token>` (Supabase Auth) и проверяется
 * через Supabase Auth `getUser(token)` — подделанный/просроченный токен не пройдёт.
 */

export interface AuthUser {
  userId: string;
  email?: string;
}

let authClient: SupabaseClient | null = null;

function anonClient(): SupabaseClient | null {
  if (!hasSupabaseAuthConfig()) return null;
  if (!authClient) {
    authClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL as string,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
  }
  return authClient;
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token || null;
}

export async function authenticateRequest(request: Request): Promise<AuthUser | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const client = anonClient();
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user) return null;
    return { userId: data.user.id, email: data.user.email ?? undefined };
  } catch {
    return null;
  }
}

/** Возвращает 401-ответ, если пользователь не аутентифицирован. */
export async function requireUser(
  request: Request
): Promise<{ user: AuthUser } | { response: NextResponse }> {
  if (!hasSupabaseAuthConfig()) {
    return {
      response: NextResponse.json(
        { error: 'Auth is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY' },
        { status: 503 }
      ),
    };
  }
  const user = await authenticateRequest(request);
  if (!user) {
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return { user };
}

/** Проверяет, является ли пользователь админом по profiles.is_admin (service_role чтение). */
export async function isSupabaseAdmin(userId: string): Promise<boolean> {
  if (!hasSupabaseServiceConfig()) return false;
  try {
    const { data, error } = await serviceClient()
      .from('profiles')
      .select('is_admin')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return false;
    return Boolean((data as { is_admin?: boolean }).is_admin);
  } catch {
    return false;
  }
}

/**
 * Доступ к админ-API discovery: ADMIN_TOKEN (как раньше) ИЛИ пользователь Supabase
 * с profiles.is_admin = true. В production без единого способа доступа — 503.
 */
export async function requireDiscoveryAdmin(request: Request): Promise<NextResponse | null> {
  const tokenCheck = checkAdmin(request);
  if (tokenCheck.ok) return null;

  const token = bearerToken(request);
  if (token) {
    const user = await authenticateRequest(request);
    if (user && (await isSupabaseAdmin(user.userId))) return null;
  }
  return tokenCheck.response;
}
