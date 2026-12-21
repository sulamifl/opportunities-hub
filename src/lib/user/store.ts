import crypto from 'node:crypto';
import { dataDir, readDataJson, writeDataJson } from '@/lib/discovery/store';
import { serviceClient } from '@/lib/discovery/remote';
import { hasSupabaseServiceConfig } from './config';
import type { AppNotification, ApplicationTrackerEntry, Profile } from '@/types';
import path from 'node:path';

/**
 * Пользовательские данные: профиль, избранное, трекер заявок, уведомления.
 *
 * Хранилище двойное:
 *  - файл `.data/user-data.json` (локальная разработка и работа до применения миграции 006);
 *  - Supabase-таблицы (profiles/saved_opportunities/application_tracker/notifications)
 *    при наличии service_role ключа и применённой схемы.
 * Если расширенные таблицы/колонки ещё не созданы, запись автоматически идёт в файл,
 * а чтение объединяет оба источника — ничего не ломается до миграции.
 */

export const TRACKER_STATUSES = ['interested', 'planning', 'applied', 'accepted', 'rejected'] as const;
export type TrackerStatus = (typeof TRACKER_STATUSES)[number];

interface StoredNotification extends AppNotification {
  dedupe_key?: string;
}

interface UserDataFile {
  profiles: Record<string, Partial<Profile>>;
  favorites: Record<string, string[]>;
  tracker: Record<string, ApplicationTrackerEntry[]>;
  notifications: Record<string, StoredNotification[]>;
}

const EMPTY_FILE: UserDataFile = { profiles: {}, favorites: {}, tracker: {}, notifications: {} };

function userFile(): string {
  return path.join(dataDir(), 'user-data.json');
}

async function readUserFile(): Promise<UserDataFile> {
  const raw = await readDataJson<Partial<UserDataFile>>(userFile(), {});
  return {
    profiles: raw.profiles ?? {},
    favorites: raw.favorites ?? {},
    tracker: raw.tracker ?? {},
    notifications: raw.notifications ?? {},
  };
}

async function writeUserFile(data: UserDataFile): Promise<void> {
  await writeDataJson(userFile(), data);
}

// Очередь записи, чтобы параллельные запросы не перетирали файл
let fileQueue: Promise<unknown> = Promise.resolve();

function mutateFile<T>(mutator: (data: UserDataFile) => T | Promise<T>): Promise<T> {
  const run = fileQueue.then(async () => {
    const data = await readUserFile();
    const result = await mutator(data);
    await writeUserFile(data);
    return result;
  });
  fileQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

// ---------------------------------------------------------------------------
// Определение доступности расширенной схемы Supabase
// ---------------------------------------------------------------------------

export interface SchemaState {
  tables: boolean;
  profilesExtended: boolean;
}

let schemaCache: { value: SchemaState; expires: number } | null = null;

export function resetUserSchemaCache(): void {
  schemaCache = null;
}

export async function userSchemaState(): Promise<SchemaState> {
  if (!hasSupabaseServiceConfig()) return { tables: false, profilesExtended: false };
  if (schemaCache && schemaCache.expires > Date.now()) return schemaCache.value;
  const client = serviceClient();
  try {
    const probes = await Promise.all([
      client.from('saved_opportunities').select('user_id, opportunity_id').limit(1),
      client.from('application_tracker').select('id, user_id, opportunity_id, status').limit(1),
      client.from('notifications').select('id, dedupe_key').limit(1),
    ]);
    const tables = probes.every((probe) => !probe.error);
    let profilesExtended = false;
    if (tables) {
      const probe = await client
        .from('profiles')
        .select('id, age, education_level, course_year, citizenship, languages, country_of_residence')
        .limit(1);
      profilesExtended = !probe.error;
    }
    const value: SchemaState = { tables, profilesExtended };
    schemaCache = { value, expires: Date.now() + 30_000 };
    return value;
  } catch {
    return { tables: false, profilesExtended: false };
  }
}

// ---------------------------------------------------------------------------
// Профиль
// ---------------------------------------------------------------------------

function toStringList(value: unknown, max = 24): string[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => String(v ?? '').trim())
      .filter(Boolean)
      .slice(0, max);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
      .slice(0, max);
  }
  return [];
}

function clampInt(value: unknown, min: number, max: number): number | null {
  if (value === null || value === '' || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  if (r < min || r > max) return null;
  return r;
}

function cleanString(value: unknown, max = 120): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') return null;
  const v = value.replace(/\s+/g, ' ').trim().slice(0, max);
  return v || null;
}

/** Разрешённые к изменению пользователем поля профиля (is_admin/email/id — нельзя). */
export function sanitizeProfilePatch(input: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if ('full_name' in input) patch.full_name = cleanString(input.full_name, 120) ?? '';
  if ('grade' in input) patch.grade = clampInt(input.grade, 1, 12);
  if ('age' in input) patch.age = clampInt(input.age, 10, 99);
  if ('education_level' in input) patch.education_level = cleanString(input.education_level, 80);
  if ('course_year' in input) patch.course_year = clampInt(input.course_year, 1, 8);
  if ('interests' in input) patch.interests = toStringList(input.interests, 20);
  if ('goals' in input) patch.goals = toStringList(input.goals, 12);
  if ('country' in input) patch.country = cleanString(input.country, 80);
  if ('country_of_residence' in input) {
    const residence = cleanString(input.country_of_residence, 80);
    patch.country_of_residence = residence;
    if (!('country' in input)) patch.country = residence;
  }
  if ('citizenship' in input) patch.citizenship = cleanString(input.citizenship, 80);
  if ('languages' in input) {
    const langs = toStringList(input.languages, 8)
      .map((l) => l.toLowerCase())
      .filter((l) => ['ru', 'en', 'kz'].includes(l));
    patch.languages = [...new Set(langs)];
  }
  if ('language' in input) {
    const lang = String(input.language ?? '').toLowerCase();
    if (['ru', 'en', 'kz'].includes(lang)) patch.language = lang;
  }
  return patch;
}

export async function getUserProfile(userId: string, fallbackEmail?: string): Promise<Profile> {
  const state = await userSchemaState();
  let base: Record<string, unknown> | null = null;
  if (state.tables && hasSupabaseServiceConfig()) {
    try {
      const { data } = await serviceClient().from('profiles').select('*').eq('id', userId).maybeSingle();
      base = (data as Record<string, unknown> | null) ?? null;
    } catch {
      base = null;
    }
  }
  const file = await readUserFile();
  const overlay: Record<string, unknown> = file.profiles[userId] ?? {};
  // null в overlay означает «очищено пользователем» и перекрывает значение из БД
  const pick = <T>(key: keyof Profile, fallback: T): T => {
    const value = key in overlay ? overlay[key] : base?.[key as string];
    return (value === undefined || value === null ? fallback : value) as T;
  };
  const rawLanguages = 'languages' in overlay ? overlay.languages : base?.languages;
  const languages = toStringList(rawLanguages).map((l) => l.toLowerCase());
  const language = String(('language' in overlay ? overlay.language : base?.language) ?? 'ru').toLowerCase();
  return {
    id: userId,
    email: String(overlay.email ?? base?.email ?? fallbackEmail ?? ''),
    full_name: pick('full_name', ''),
    grade: pick<number | undefined>('grade', undefined),
    age: pick<number | undefined>('age', undefined),
    education_level: pick<string | undefined>('education_level', undefined),
    course_year: pick<number | undefined>('course_year', undefined),
    interests: toStringList(overlay.interests ?? base?.interests),
    goals: toStringList(overlay.goals ?? base?.goals),
    country: pick<string | undefined>('country', undefined),
    country_of_residence: pick<string | undefined>('country_of_residence', pick<string | undefined>('country', undefined)),
    citizenship: pick<string | undefined>('citizenship', undefined),
    languages: languages.length ? languages : [language],
    language,
    is_admin: Boolean(base?.is_admin),
    created_at: typeof base?.created_at === 'string' ? base.created_at : undefined,
    updated_at: typeof overlay.updated_at === 'string' ? overlay.updated_at : typeof base?.updated_at === 'string' ? base.updated_at : undefined,
  };
}

export async function updateUserProfile(
  userId: string,
  input: Record<string, unknown>,
  fallbackEmail?: string
): Promise<Profile> {
  const patch = sanitizeProfilePatch(input);
  const now = new Date().toISOString();

  await mutateFile((data) => {
    data.profiles[userId] = { ...(data.profiles[userId] ?? {}), ...patch, updated_at: now };
  });

  const state = await userSchemaState();
  if (state.tables && hasSupabaseServiceConfig()) {
    const dbPatch: Record<string, unknown> = { updated_at: now };
    if (patch.full_name !== undefined) dbPatch.full_name = patch.full_name;
    if ('grade' in patch) dbPatch.grade = patch.grade;
    if ('interests' in patch) dbPatch.interests = patch.interests;
    if ('goals' in patch) dbPatch.goals = patch.goals;
    if ('language' in patch) dbPatch.language = patch.language;
    if ('country' in patch) dbPatch.country = patch.country;
    if (state.profilesExtended) {
      if ('country_of_residence' in patch) dbPatch.country_of_residence = patch.country_of_residence;
      if ('age' in patch) dbPatch.age = patch.age;
      if ('education_level' in patch) dbPatch.education_level = patch.education_level;
      if ('course_year' in patch) dbPatch.course_year = patch.course_year;
      if ('citizenship' in patch) dbPatch.citizenship = patch.citizenship;
      if ('languages' in patch) dbPatch.languages = patch.languages;
    }
    try {
      const { error } = await serviceClient().from('profiles').update(dbPatch).eq('id', userId);
      if (error) {
        // Строки профиля может ещё не быть (создаётся триггером) — данные уже сохранены в файле.
        console.warn('[user-store] profile db update skipped:', error.message);
      }
    } catch (error) {
      console.warn('[user-store] profile db update error:', error instanceof Error ? error.message : error);
    }
  }

  return getUserProfile(userId, fallbackEmail);
}

// ---------------------------------------------------------------------------
// Избранное
// ---------------------------------------------------------------------------

export async function listFavoriteIds(userId: string): Promise<string[]> {
  const state = await userSchemaState();
  const ids: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };

  const file = await readUserFile();
  for (const id of file.favorites[userId] ?? []) push(id);

  if (state.tables) {
    try {
      const { data, error } = await serviceClient()
        .from('saved_opportunities')
        .select('opportunity_id')
        .eq('user_id', userId)
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data)) {
        // Сначала свежие из БД, затем локальные
        const dbIds = data.map((row) => String((row as { opportunity_id: unknown }).opportunity_id ?? '')).filter(Boolean);
        ids.length = 0;
        seen.clear();
        for (const id of [...dbIds, ...(file.favorites[userId] ?? [])]) push(id);
      }
    } catch {
      // оставляем файл
    }
  }
  return ids;
}

export async function addFavorite(userId: string, opportunityId: string): Promise<boolean> {
  const id = opportunityId.trim().slice(0, 200);
  if (!id) return false;
  await mutateFile((data) => {
    const list = data.favorites[userId] ?? [];
    if (!list.includes(id)) data.favorites[userId] = [id, ...list];
  });
  const state = await userSchemaState();
  if (state.tables) {
    try {
      const { error } = await serviceClient()
        .from('saved_opportunities')
        .insert({ user_id: userId, opportunity_id: id });
      // 23505 — уже есть, не ошибка
      if (error && error.code !== '23505') {
        console.warn('[user-store] favorite db insert skipped:', error.message);
      }
    } catch {
      // файл уже сохранён
    }
  }
  return true;
}

export async function removeFavorite(userId: string, opportunityId: string): Promise<void> {
  const id = opportunityId.trim().slice(0, 200);
  await mutateFile((data) => {
    data.favorites[userId] = (data.favorites[userId] ?? []).filter((entry) => entry !== id);
  });
  const state = await userSchemaState();
  if (state.tables) {
    try {
      await serviceClient().from('saved_opportunities').delete().eq('user_id', userId).eq('opportunity_id', id);
    } catch {
      // файл уже обновлён
    }
  }
}

// ---------------------------------------------------------------------------
// Трекер заявок
// ---------------------------------------------------------------------------

function normalizeTrackerRow(row: Record<string, unknown>, userId: string): ApplicationTrackerEntry | null {
  const status = String(row.status ?? '');
  if (!(TRACKER_STATUSES as readonly string[]).includes(status)) return null;
  const oppId = String(row.opportunity_id ?? '');
  if (!oppId) return null;
  return {
    id: String(row.id ?? crypto.randomUUID()),
    user_id: userId,
    opportunity_id: oppId,
    status: status as TrackerStatus,
    notes: typeof row.notes === 'string' ? row.notes : '',
    created_at: String(row.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
  };
}

export async function listTrackerEntries(userId: string): Promise<ApplicationTrackerEntry[]> {
  const state = await userSchemaState();
  const byOpp = new Map<string, ApplicationTrackerEntry>();

  const file = await readUserFile();
  for (const entry of file.tracker[userId] ?? []) {
    if (entry && entry.opportunity_id) byOpp.set(entry.opportunity_id, { ...entry, user_id: userId });
  }

  if (state.tables) {
    try {
      const { data, error } = await serviceClient()
        .from('application_tracker')
        .select('id, user_id, opportunity_id, status, notes, created_at, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const entry = normalizeTrackerRow(row as Record<string, unknown>, userId);
          if (!entry) continue;
          const local = byOpp.get(entry.opportunity_id);
          // Побеждает более свежая версия
          if (!local || Date.parse(entry.updated_at) >= Date.parse(local.updated_at)) {
            byOpp.set(entry.opportunity_id, entry);
          }
        }
      }
    } catch {
      // остаёмся на файле
    }
  }

  return [...byOpp.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function upsertTrackerEntry(
  userId: string,
  input: { opportunityId: string; status: string; notes?: string }
): Promise<{ entry?: ApplicationTrackerEntry; error?: string }> {
  const opportunityId = String(input.opportunityId ?? '').trim().slice(0, 200);
  if (!opportunityId) return { error: 'opportunityId is required' };
  const status = String(input.status ?? '');
  if (!(TRACKER_STATUSES as readonly string[]).includes(status)) return { error: 'Invalid tracker status' };
  const notes = typeof input.notes === 'string' ? input.notes.replace(/\s+/g, ' ').trim().slice(0, 1000) : undefined;
  const now = new Date().toISOString();

  let saved: ApplicationTrackerEntry | undefined;
  await mutateFile((data) => {
    const list = data.tracker[userId] ?? [];
    const existing = list.find((entry) => entry.opportunity_id === opportunityId);
    saved = {
      id: existing?.id ?? crypto.randomUUID(),
      user_id: userId,
      opportunity_id: opportunityId,
      status: status as TrackerStatus,
      notes: notes !== undefined ? notes : existing?.notes ?? '',
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    data.tracker[userId] = [saved, ...list.filter((entry) => entry.opportunity_id !== opportunityId)];
  });

  const state = await userSchemaState();
  if (state.tables) {
    try {
      const { data, error } = await serviceClient()
        .from('application_tracker')
        .upsert(
          {
            user_id: userId,
            opportunity_id: opportunityId,
            status,
            ...(notes !== undefined ? { notes } : {}),
            updated_at: now,
          },
          { onConflict: 'user_id,opportunity_id' }
        )
        .select('id, user_id, opportunity_id, status, notes, created_at, updated_at')
        .maybeSingle();
      if (!error && data) {
        const dbEntry = normalizeTrackerRow(data as Record<string, unknown>, userId);
        if (dbEntry) saved = dbEntry;
      } else if (error) {
        console.warn('[user-store] tracker db upsert skipped:', error.message);
      }
    } catch {
      // файл уже сохранён
    }
  }

  return { entry: saved };
}

export async function deleteTrackerEntry(userId: string, opportunityId: string): Promise<void> {
  const id = opportunityId.trim().slice(0, 200);
  await mutateFile((data) => {
    data.tracker[userId] = (data.tracker[userId] ?? []).filter((entry) => entry.opportunity_id !== id);
  });
  const state = await userSchemaState();
  if (state.tables) {
    try {
      await serviceClient().from('application_tracker').delete().eq('user_id', userId).eq('opportunity_id', id);
    } catch {
      // файл уже обновлён
    }
  }
}

// ---------------------------------------------------------------------------
// Уведомления
// ---------------------------------------------------------------------------

export async function addNotificationIfAbsent(
  userId: string,
  input: Omit<AppNotification, 'id' | 'user_id' | 'is_read' | 'created_at'> & {
    dedupe_key: string;
  }
): Promise<StoredNotification | null> {
  const state = await userSchemaState();
  const now = new Date().toISOString();
  const notification: StoredNotification = {
    id: crypto.randomUUID(),
    user_id: userId,
    opportunity_id: input.opportunity_id,
    type: input.type,
    title: input.title.slice(0, 200),
    body: (input.body ?? '').slice(0, 500),
    link: input.link,
    is_read: false,
    created_at: now,
    opportunity_title: input.opportunity_title?.slice(0, 200),
    deadline: input.deadline,
    dedupe_key: input.dedupe_key.slice(0, 200),
  };

  // Проверяем дубликат по dedupe_key в файле и (если есть) в БД
  const file = await readUserFile();
  const existsLocally = (file.notifications[userId] ?? []).some((n) => n.dedupe_key === notification.dedupe_key);
  if (existsLocally) return null;

  if (state.tables) {
    try {
      const { data: existing } = await serviceClient()
        .from('notifications')
        .select('id')
        .eq('user_id', userId)
        .eq('dedupe_key', notification.dedupe_key)
        .limit(1);
      if (existing && existing.length > 0) return null;
      const { error } = await serviceClient().from('notifications').insert({
        user_id: userId,
        opportunity_id: notification.opportunity_id ?? null,
        type: notification.type,
        title: notification.title,
        body: notification.body ?? '',
        link: notification.link ?? null,
        is_read: false,
        dedupe_key: notification.dedupe_key,
        created_at: now,
      });
      if (error) console.warn('[user-store] notification db insert skipped:', error.message);
    } catch {
      // файл всё равно сохраним
    }
  }

  await mutateFile((data) => {
    const list = data.notifications[userId] ?? [];
    if (list.some((n) => n.dedupe_key === notification.dedupe_key)) return;
    data.notifications[userId] = [notification, ...list].slice(0, 100);
  });
  return notification;
}

function normalizeNotificationRow(row: Record<string, unknown>, userId: string): StoredNotification | null {
  const type = String(row.type ?? 'deadline_reminder');
  if (!['deadline_reminder', 'status_change', 'new_match'].includes(type)) return null;
  const oppId = row.opportunity_id ? String(row.opportunity_id) : undefined;
  const body = typeof row.body === 'string' ? row.body : '';
  // В БД deadline/opportunity_title не хранятся отдельными колонками:
  // для deadline_reminder body = дата, title = название возможности (см. addNotificationIfAbsent).
  return {
    id: String(row.id ?? crypto.randomUUID()),
    user_id: userId,
    opportunity_id: oppId,
    type: type as AppNotification['type'],
    title: String(row.title ?? ''),
    body,
    link: row.link ? String(row.link) : oppId ? `/opportunities/${oppId}` : undefined,
    is_read: Boolean(row.is_read),
    created_at: String(row.created_at ?? new Date().toISOString()),
    opportunity_title: type === 'status_change' ? undefined : String(row.title ?? ''),
    deadline: type === 'deadline_reminder' && /^\d{4}-\d{2}-\d{2}$/.test(body) ? body : undefined,
    dedupe_key: row.dedupe_key ? String(row.dedupe_key) : undefined,
  };
}

export async function listNotifications(userId: string): Promise<AppNotification[]> {
  const state = await userSchemaState();
  const map = new Map<string, StoredNotification>();
  const keyOf = (n: StoredNotification) => n.dedupe_key || n.id;

  const file = await readUserFile();
  for (const n of file.notifications[userId] ?? []) {
    map.set(keyOf(n), { ...n, user_id: userId });
  }

  if (state.tables) {
    try {
      const { data, error } = await serviceClient()
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100);
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const n = normalizeNotificationRow(row as Record<string, unknown>, userId);
          if (!n) continue;
          const key = keyOf(n);
          const local = map.get(key);
          // БД-версия приоритетнее (там актуальный is_read)
          map.set(key, { ...local, ...n });
        }
      }
    } catch {
      // файл
    }
  }

  return [...map.values()]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 100)
    .map(({ dedupe_key: _dedupe, ...rest }) => rest);
}

export async function markNotificationRead(userId: string, id: string, isRead: boolean): Promise<boolean> {
  let found = false;
  await mutateFile((data) => {
    const list = data.notifications[userId] ?? [];
    data.notifications[userId] = list.map((n) => {
      if (String(n.id) !== String(id)) return n;
      found = true;
      return { ...n, is_read: isRead };
    });
  });
  const state = await userSchemaState();
  if (state.tables && found) {
    try {
      await serviceClient().from('notifications').update({ is_read: isRead }).eq('user_id', userId).eq('id', id);
    } catch {
      // файл уже обновлён
    }
  }
  return found;
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await mutateFile((data) => {
    data.notifications[userId] = (data.notifications[userId] ?? []).map((n) => ({ ...n, is_read: true }));
  });
  const state = await userSchemaState();
  if (state.tables) {
    try {
      await serviceClient().from('notifications').update({ is_read: true }).eq('user_id', userId).eq('is_read', false);
    } catch {
      // файл уже обновлён
    }
  }
}
