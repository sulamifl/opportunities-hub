import { readCatalog, type CatalogOpportunity } from '@/lib/discovery/store';
import { isSupabaseStore, serviceClient } from '@/lib/discovery/remote';
import { hasSupabaseServiceConfig } from '@/lib/user/config';
import { isExpiredDeadline } from './filter';
import type { Opportunity } from '@/types';

/**
 * Серверный слой публичного каталога.
 * Объединяет:
 *  1) опубликованные записи discovery-конвейера (файл `.data/catalog.json` или Supabase
 *     при DISCOVERY_STORE=supabase);
 *  2) прошедшие модерацию записи таблицы `opportunities` в Supabase (status published/approved).
 * Плейсхолдеры (example.com) и просроченные дедлайны в публичный каталог не попадают.
 */

const PLACEHOLDER_LINK = /(^https?:\/\/)?(www\.)?example\.(com|org|net)\b|your-?link|placeholder/i;

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v ?? '').trim()).filter(Boolean);
  return [];
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Приводит запись discovery-каталога к единому типу Opportunity. */
export function fromDiscoveryCatalog(row: CatalogOpportunity): Opportunity {
  const extended = row as CatalogOpportunity & {
    allowed_countries?: string[] | null;
    status?: string;
    source_id?: string | null;
  };
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    format: (row.format === 'online' || row.format === 'offline' || row.format === 'hybrid'
      ? row.format
      : 'offline') as Opportunity['format'],
    grade_min: row.grade_min ?? null,
    grade_max: row.grade_max ?? null,
    deadline: row.deadline ?? null,
    requirements: asStringArray(row.requirements),
    benefits: asStringArray(row.benefits),
    link: row.link,
    source_url: row.source_url ?? row.link ?? null,
    image_url: row.image_url ?? null,
    is_featured: Boolean(row.is_featured),
    created_at: row.created_at,
    updated_at: row.updated_at,
    opportunity_type: row.opportunity_type ?? 'other',
    organizer: row.organizer ?? null,
    country: row.country ?? null,
    age_min: row.age_min ?? null,
    age_max: row.age_max ?? null,
    cost_type: (row.cost_type ?? 'unknown') as Opportunity['cost_type'],
    citizenship: asStringArray(row.citizenship),
    allowed_countries: asStringArray(extended.allowed_countries),
    international: Boolean(row.international),
    documents: asStringArray(row.documents),
    tags: asStringArray(row.tags),
    language: row.language ?? undefined,
    confidence: typeof row.confidence === 'number' ? row.confidence : null,
    raw_excerpt: row.raw_excerpt ?? null,
    title_en: row.title_en ?? null,
    title_ru: row.title_ru ?? null,
    title_kz: row.title_kz ?? null,
    description_en: row.description_en ?? null,
    description_ru: row.description_ru ?? null,
    description_kz: row.description_kz ?? null,
    translation_status: row.translation_status ?? 'none',
    last_checked_at: row.last_checked_at ?? null,
    status: extended.status ?? 'published',
    source: row.source,
  };
}

/** Приводит строку таблицы `opportunities` Supabase к Opportunity. */
export function fromSupabaseRow(row: Record<string, unknown>): Opportunity {
  const format = row.format === 'online' || row.format === 'offline' || row.format === 'hybrid' ? row.format : 'offline';
  const link = asString(row.link) ?? asString(row.source_url) ?? '';
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    category_id: asString(row.category_id) ?? undefined,
    category: String(row.category ?? 'Other'),
    format: format as Opportunity['format'],
    grade_min: asNumber(row.grade_min),
    grade_max: asNumber(row.grade_max),
    deadline: asString(row.deadline),
    requirements: asStringArray(row.requirements),
    benefits: asStringArray(row.benefits),
    link,
    source_url: asString(row.source_url) ?? (link || null),
    image_url: asString(row.image_url),
    is_featured: Boolean(row.is_featured),
    created_at: String(row.created_at ?? new Date(0).toISOString()),
    updated_at: asString(row.updated_at) ?? undefined,
    opportunity_type: (asString(row.opportunity_type) ?? 'other') as Opportunity['opportunity_type'],
    organizer: asString(row.organizer),
    country: asString(row.country),
    age_min: asNumber(row.age_min),
    age_max: asNumber(row.age_max),
    cost_type: (asString(row.cost_type) ?? 'unknown') as Opportunity['cost_type'],
    citizenship: asStringArray(row.citizenship),
    allowed_countries: asStringArray(row.allowed_countries),
    international: Boolean(row.international),
    documents: asStringArray(row.documents),
    tags: asStringArray(row.tags),
    language: asString(row.language) ?? undefined,
    confidence: asNumber(row.confidence),
    raw_excerpt: asString(row.raw_excerpt),
    title_en: asString(row.title_en),
    title_ru: asString(row.title_ru),
    title_kz: asString(row.title_kz),
    description_en: asString(row.description_en),
    description_ru: asString(row.description_ru),
    description_kz: asString(row.description_kz),
    translation_status: asString(row.translation_status) ?? 'none',
    last_checked_at: asString(row.last_checked_at),
    status: asString(row.status) ?? 'published',
    source: asString(row.source) ?? undefined,
  };
}

async function readSupabasePublished(): Promise<Opportunity[]> {
  if (!hasSupabaseServiceConfig()) return [];
  try {
    const { data, error } = await serviceClient()
      .from('opportunities')
      .select('*')
      .in('status', ['published', 'approved'])
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) {
      // До применения миграции 006 колонки status ещё нет — тихо пропускаем Supabase-часть.
      if (!/status|column|schema cache|does not exist/i.test(error.message)) {
        console.warn('[catalog] Supabase read failed:', error.message);
      }
      return [];
    }
    return (data ?? []).map((row) => fromSupabaseRow(row as Record<string, unknown>));
  } catch (error) {
    console.warn('[catalog] Supabase read error:', error instanceof Error ? error.message : error);
    return [];
  }
}

function isPubliclyValid(o: Opportunity): boolean {
  if (!o.id || !o.title || o.title.trim().length < 3) return false;
  if (!o.link || !/^https?:\/\//i.test(o.link)) return false;
  if (PLACEHOLDER_LINK.test(o.link)) return false;
  if (PLACEHOLDER_LINK.test(o.description)) return false;
  return true;
}

function dedupeKey(o: Opportunity): string {
  const url = (o.source_url || o.link || '').trim().toLowerCase().replace(/\/+$/, '');
  if (url) return `url:${url}`;
  return `title:${o.title.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, ' ').trim()}`;
}

async function readMerged(includeExpired: boolean): Promise<Opportunity[]> {
  let discovery: Opportunity[] = [];
  try {
    const rows = await readCatalog();
    discovery = rows.map(fromDiscoveryCatalog);
  } catch (error) {
    // Если Supabase-хранилище discovery настроено, но миграция ещё не применена — не роняем каталог
    console.warn('[catalog] discovery catalog unavailable:', error instanceof Error ? error.message : error);
  }

  const legacy = await readSupabasePublished();
  const merged: Opportunity[] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  for (const o of [...discovery, ...legacy]) {
    if (!isPubliclyValid(o)) continue;
    if (!includeExpired && isExpiredDeadline(o.deadline)) continue;
    const key = dedupeKey(o);
    if (seenIds.has(o.id) || seenKeys.has(key)) continue;
    seenIds.add(o.id);
    seenKeys.add(key);
    merged.push(o);
  }
  return merged;
}

/** Публичный каталог (без просроченных по умолчанию). */
export async function getPublicCatalog(options: { includeExpired?: boolean } = {}): Promise<Opportunity[]> {
  return readMerged(Boolean(options.includeExpired));
}

/** Поиск карточки по id (включая просроченные — для страницы детали и списков пользователя). */
export async function getOpportunityById(id: string): Promise<Opportunity | null> {
  if (!id) return null;
  const all = await readMerged(true);
  return all.find((o) => o.id === id) ?? null;
}

export function catalogBackendInfo(): { discoveryStore: string; supabaseService: boolean } {
  return {
    discoveryStore: isSupabaseStore() ? 'supabase' : 'file',
    supabaseService: hasSupabaseServiceConfig(),
  };
}
