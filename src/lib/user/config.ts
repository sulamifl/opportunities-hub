/**
 * Конфигурация серверных интеграций (без импорта Node-модулей).
 */

function looksConfigured(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.trim();
  if (!v) return false;
  return !/your[-_]|placeholder|changeme|xxx/i.test(v);
}

export function hasSupabaseUrl(): boolean {
  return looksConfigured(process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function hasSupabaseAnonKey(): boolean {
  return looksConfigured(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** Есть ли серверный доступ к Supabase (service_role). */
export function hasSupabaseServiceConfig(): boolean {
  return (
    hasSupabaseUrl() &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL!.includes('your-project') &&
    looksConfigured(process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

export function hasSupabaseAuthConfig(): boolean {
  return hasSupabaseUrl() && hasSupabaseAnonKey();
}
