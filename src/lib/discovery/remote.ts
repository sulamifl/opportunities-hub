import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { RawItem } from './collect';
import type { ExtractedOpportunity } from './extract';
import { calibrateConfidence, isExpired } from './score';
import { findDuplicateGroups } from './dedupe';
import type {
  BatchReviewOptions,
  BatchReviewResult,
  CatalogFactUpdate,
  CatalogOpportunity,
  DedupeResult,
  DraftOpportunity,
  DraftStats,
  DraftStatus,
  PurgeResult,
  RecalibrateResult,
  SaveResult,
} from './store';

/**
 * Прод-хранилище: те же таблицы, что использует каталог и админка Supabase.
 * Активируется переменными окружения:
 *   DISCOVERY_STORE=supabase
 *   NEXT_PUBLIC_SUPABASE_URL=...
 *   SUPABASE_SERVICE_ROLE_KEY=...   (service_role обходит RLS, обычный anon — нет)
 * Схема: supabase/migrations/004_discovery.sql
 */

const TEACHER_PATTERN = /(педагог|учител|мұғалім|ұстаз|преподавател|воспитател)/i;
const STUDENT_PATTERN = /(школьник|оқушы|учащ|сынып|класс|олимпиад|студент|student|school)/i;

const DOCTORAL_PATTERN = /(ph\.?\s*d|doctoral|doctorate|аспирант|докторант|ординатур|резидентур)/i;

/** То же, что `isTargetAudience()` в store: школьники и студенты (grade_min до 12), не учительские и не докторантские программы. */
function isAudienceForSchool(gradeMin: number | null, title: string | null | undefined): boolean {
  if ((gradeMin ?? 0) > 12) return false;
  const text = title ?? '';
  if (TEACHER_PATTERN.test(text) && !STUDENT_PATTERN.test(text)) return false;
  if (DOCTORAL_PATTERN.test(text) && !STUDENT_PATTERN.test(text)) return false;
  return true;
}

function hashUrl(url: string): string {
  return crypto.createHash('sha1').update(url.trim().toLowerCase()).digest('hex').slice(0, 16);
}

let cached: SupabaseClient | null = null;

export function isSupabaseStore(): boolean {
  // Защита от попадания service_role ключа в браузер
  if (typeof window !== 'undefined') return false;
  return (
    process.env.DISCOVERY_STORE === 'supabase' &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

/** Service-role клиент для серверных модулей (пользовательские данные, источники, запуски). */
export function serviceClient(): SupabaseClient {
  return db();
}

function db(): SupabaseClient {
  // Защита от создания service_role клиента в браузере
  if (typeof window !== 'undefined') {
    throw new Error('Supabase service_role client must not be created in browser');
  }
  if (!cached) {
    cached = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_ROLE_KEY as string,
      { auth: { persistSession: false } }
    );
  }
  return cached;
}

interface OpportunityRow {
  id: string;
  title: string;
  description: string;
  category: string;
  format: string;
  grade_min: number | null;
  grade_max: number | null;
  deadline: string | null;
  requirements: string[] | null;
  benefits: string[] | null;
  link: string | null;
  image_url: string | null;
  is_featured: boolean | null;
  status: DraftStatus | 'published';
  confidence: number | string | null;
  source: string | null;
  source_id?: string | null;
  source_url: string | null;
  language: string | null;
  opportunity_type?: string | null;
  organizer?: string | null;
  country?: string | null;
  cost_type?: string | null;
  age_min?: number | null;
  age_max?: number | null;
  citizenship?: string[] | null;
  international?: boolean | null;
  documents?: string[] | null;
  tags?: string[] | null;
  raw_excerpt?: string | null;
  translation_status?: string | null;
  title_en?: string | null;
  title_ru?: string | null;
  title_kz?: string | null;
  description_en?: string | null;
  description_ru?: string | null;
  description_kz?: string | null;
  last_checked_at?: string | null;
  created_at: string;
  updated_at: string | null;
}

function toDraft(row: OpportunityRow): DraftOpportunity {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    format: row.format,
    gradeMin: row.grade_min,
    gradeMax: row.grade_max,
    deadline: row.deadline,
    requirements: row.requirements ?? [],
    benefits: row.benefits ?? [],
    language: row.language ?? 'ru',
    link: row.source_url ?? row.link ?? '',
    sourceId: row.source_id ?? row.source ?? 'supabase',
    sourceName: row.source ?? 'Supabase',
    confidence: row.confidence === null ? 0.5 : Number(row.confidence),
    status: row.status === 'published' ? 'approved' : row.status,
    foundAt: row.created_at,
    reviewedAt: row.updated_at ?? undefined,
    opportunityType: (row.opportunity_type as DraftOpportunity['opportunityType']) ?? 'other',
    organizer: row.organizer ?? null,
    country: row.country ?? null,
    costType: (row.cost_type as DraftOpportunity['costType']) ?? 'unknown',
    ageMin: row.age_min ?? null,
    ageMax: row.age_max ?? null,
    citizenship: row.citizenship ?? [],
    international: Boolean(row.international),
    documents: row.documents ?? [],
    tags: row.tags ?? [],
    rawExcerpt: row.raw_excerpt ?? undefined,
    translationStatus: (row.translation_status as DraftOpportunity['translationStatus']) ?? 'none',
    titleEn: row.title_en ?? null,
    titleRu: row.title_ru ?? null,
    titleKz: row.title_kz ?? null,
    descriptionEn: row.description_en ?? null,
    descriptionRu: row.description_ru ?? null,
    descriptionKz: row.description_kz ?? null,
    lastCheckedAt: row.last_checked_at ?? undefined,
  };
}

function toCatalog(row: OpportunityRow): CatalogOpportunity {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    format: row.format,
    grade_min: row.grade_min,
    grade_max: row.grade_max,
    deadline: row.deadline,
    requirements: row.requirements ?? [],
    benefits: row.benefits ?? [],
    link: row.link ?? row.source_url ?? '',
    image_url: row.image_url,
    is_featured: Boolean(row.is_featured),
    source: row.source ?? 'manual',
    created_at: row.created_at,
    updated_at: row.updated_at ?? row.created_at,
    opportunity_type: (row.opportunity_type as CatalogOpportunity['opportunity_type']) ?? 'other',
    organizer: row.organizer ?? null,
    country: row.country ?? null,
    cost_type: (row.cost_type as CatalogOpportunity['cost_type']) ?? 'unknown',
    age_min: row.age_min ?? null,
    age_max: row.age_max ?? null,
    citizenship: row.citizenship ?? [],
    international: Boolean(row.international),
    documents: row.documents ?? [],
    tags: row.tags ?? [],
    language: row.language ?? undefined,
    source_url: row.source_url ?? null,
    confidence: row.confidence === null ? null : Number(row.confidence),
    raw_excerpt: row.raw_excerpt ?? null,
    translation_status: row.translation_status ?? 'none',
    title_en: row.title_en ?? null,
    title_ru: row.title_ru ?? null,
    title_kz: row.title_kz ?? null,
    description_en: row.description_en ?? null,
    description_ru: row.description_ru ?? null,
    description_kz: row.description_kz ?? null,
    last_checked_at: row.last_checked_at ?? null,
    status: row.status,
  };
}

/** Чистка архива отказов: `status = 'rejected'` старше порога. Опубликованное не трогаем. */
export async function remotePurgeRejected(
  options: { olderThanDays?: number; now?: Date } = {}
): Promise<PurgeResult> {
  const days = Math.max(0, options.olderThanDays ?? 30);
  const cutoff = new Date((options.now ?? new Date()).getTime() - days * 86400000).toISOString();

  const { data, error } = await db()
    .from('opportunities')
    .delete()
    .eq('status', 'rejected')
    .lt('updated_at', cutoff)
    .select('id');

  if (error) throw new Error(`Supabase purgeRejected: ${error.message}`);

  const { count } = await db()
    .from('opportunities')
    .select('id', { count: 'exact', head: true });

  return { removed: data?.length ?? 0, kept: count ?? 0 };
}

/** Снимает с публикации просроченные записи: published → rejected (каталог читает published). */
export async function remoteWithdrawPublished(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { data, error } = await db()
    .from('opportunities')
    .update({ status: 'rejected', updated_at: new Date().toISOString() })
    .in('id', ids)
    .select('id');
  if (error) throw new Error(`Supabase withdrawPublished: ${error.message}`);
  return data?.length ?? 0;
}

export async function remoteUpdateCatalogFacts(updates: CatalogFactUpdate[]): Promise<number> {
  const now = new Date().toISOString();
  let changed = 0;

  await Promise.all(
    updates.map(async (update) => {
      const patch: Record<string, unknown> = { updated_at: now };
      if (update.deadline) patch.deadline = update.deadline;
      if (update.gradeMin != null) patch.grade_min = update.gradeMin;
      if (update.gradeMax != null) patch.grade_max = update.gradeMax;
      if (Object.keys(patch).length === 1) return;

      const { error } = await db().from('opportunities').update(patch).eq('id', update.id);
      if (!error) changed += 1;
    })
  );

  return changed;
}

export async function remoteReadCatalog(): Promise<CatalogOpportunity[]> {
  const { data, error } = await db()
    .from('opportunities')
    .select('*')
    .in('status', ['published', 'approved'])
    .order('created_at', { ascending: false });

  if (error) throw new Error(`Supabase readCatalog: ${error.message}`);
  return (data as OpportunityRow[]).map(toCatalog);
}

export async function remoteListDrafts(status?: DraftStatus): Promise<DraftOpportunity[]> {
  const statuses = status === 'approved' ? ['approved', 'published'] : [status ?? 'draft'];
  const { data, error } = await db()
    .from('opportunities')
    .select('*')
    .in('status', statuses)
    .order('confidence', { ascending: false });

  if (error) throw new Error(`Supabase listDrafts: ${error.message}`);
  return (data as OpportunityRow[]).map(toDraft);
}

export async function remoteGetKnownIds(): Promise<Set<string>> {
  const { data, error } = await db().from('opportunities').select('id, source_url');
  if (error) throw new Error(`Supabase getKnownIds: ${error.message}`);

  const ids = new Set<string>();
  for (const row of data as { id: string; source_url: string | null }[]) {
    ids.add(row.id);
    if (row.source_url) ids.add(hashUrl(row.source_url));
  }
  return ids;
}

interface ExistingMiniRow {
  id: string;
  title: string | null;
  description: string | null;
  deadline: string | null;
  link: string | null;
  source_url: string | null;
  status: string;
  confidence: number | string | null;
  grade_min: number | null;
}

/**
 * Сохраняет найденное и сразу публикует подходящие записи (status = published).
 * Заодно автоматически публикует оставшиеся с прошлых запусков черновики.
 * Дубли (включая ru/kz копии) не публикуются; просроченное и нецелевое — rejected.
 */
export async function remoteSaveExtracted(
  pairs: { item: RawItem; extracted: ExtractedOpportunity }[]
): Promise<SaveResult> {
  const now = new Date();
  const nowIso = now.toISOString();

  const { data: existingData, error: existingError } = await db()
    .from('opportunities')
    .select('id, title, description, deadline, link, source_url, status, confidence, grade_min');
  if (existingError) throw new Error(`Supabase saveExtracted existing: ${existingError.message}`);
  const existing = (existingData ?? []) as ExistingMiniRow[];
  const published = existing.filter((row) => row.status !== 'draft' && row.status !== 'rejected');
  const pending = existing.filter((row) => row.status === 'draft');

  let expired = 0;
  let offTarget = 0;
  let duplicateNew = 0;

  const newRows: Record<string, unknown>[] = [];
  const validNew: { key: string; row: Record<string, unknown>; sourceUrl: string }[] = [];

  for (const { item, extracted } of pairs) {
    const past = isExpired(extracted.deadline, now);
    // Логика аудитории продублирована, чтобы не тянуть значение из store (store импортирует remote).
    const offAudience = !isAudienceForSchool(extracted.gradeMin, extracted.title);
    if (past) expired += 1;
    else if (offAudience) offTarget += 1;
    const valid = !past && !offAudience;

    const ext = extracted as ExtractedOpportunity & {
      titleEn?: string | null;
      titleRu?: string | null;
      titleKz?: string | null;
      descriptionEn?: string | null;
      descriptionRu?: string | null;
      descriptionKz?: string | null;
      translationStatus?: 'none' | 'done' | 'failed';
    };
    const row: Record<string, unknown> = {
      title: extracted.title,
      description: extracted.description,
      category: extracted.category,
      format: extracted.format,
      grade_min: extracted.gradeMin,
      grade_max: extracted.gradeMax,
      deadline: extracted.deadline,
      requirements: extracted.requirements,
      benefits: extracted.benefits,
      link: item.url,
      source_url: item.url,
      source: item.sourceName,
      source_id: item.sourceId,
      language: extracted.language,
      confidence: extracted.confidence,
      status: valid ? 'published' : 'rejected',
      is_featured: valid && extracted.confidence >= 0.65,
      opportunity_type: extracted.opportunityType,
      organizer: extracted.organizer,
      country: extracted.country,
      cost_type: extracted.costType,
      age_min: extracted.ageMin,
      age_max: extracted.ageMax,
      citizenship: extracted.citizenship,
      international: extracted.international,
      documents: extracted.documents,
      tags: extracted.tags,
      raw_excerpt: (item.summary ?? '').slice(0, 600),
      translation_status: ext.translationStatus ?? 'none',
      title_en: ext.titleEn ?? null,
      title_ru: ext.titleRu ?? null,
      title_kz: ext.titleKz ?? null,
      description_en: ext.descriptionEn ?? null,
      description_ru: ext.descriptionRu ?? null,
      description_kz: ext.descriptionKz ?? null,
      last_checked_at: nowIso,
    };
    newRows.push(row);
    if (valid) validNew.push({ key: hashUrl(item.url), row, sourceUrl: item.url });
  }

  const rejectIds = new Set<string>();
  const pendingValid: ExistingMiniRow[] = [];
  for (const row of pending) {
    if (isExpired(row.deadline, now) || !isAudienceForSchool(row.grade_min, row.title)) {
      rejectIds.add(row.id);
    } else {
      pendingValid.push(row);
    }
  }

  const publishedIds = new Set(published.map((row) => row.id));
  const candidateIds = new Set<string>([
    ...pendingValid.map((row) => row.id),
    ...validNew.map((entry) => entry.key),
  ]);
  const groups = await findDuplicateGroups(
    [
      ...published.map((row) => ({
        id: row.id,
        title: row.title ?? '',
        link: row.link ?? row.source_url,
        deadline: row.deadline,
        description: row.description,
      })),
      ...pendingValid.map((row) => ({
        id: row.id,
        title: row.title ?? '',
        link: row.link ?? row.source_url,
        deadline: row.deadline,
        description: row.description,
      })),
      ...validNew.map((entry) => ({
        id: entry.key,
        title: String(entry.row.title ?? ''),
        link: entry.sourceUrl,
        deadline: (entry.row.deadline as string | null) ?? null,
        description: String(entry.row.description ?? ''),
      })),
    ],
    { threshold: DEDUPE_THRESHOLD }
  );

  const dropIds = new Set<string>();
  for (const group of groups) {
    const members = [group.keep, ...group.drop];
    if (members.some((id) => publishedIds.has(id))) {
      for (const id of members) {
        if (candidateIds.has(id) && !publishedIds.has(id)) dropIds.add(id);
      }
    } else {
      for (const id of members) {
        if (candidateIds.has(id) && id !== group.keep) dropIds.add(id);
      }
    }
  }

  const promotedIds: string[] = [];
  for (const row of pendingValid) {
    if (dropIds.has(row.id)) rejectIds.add(row.id);
    else promotedIds.push(row.id);
  }

  if (rejectIds.size > 0) {
    const { error } = await db()
      .from('opportunities')
      .update({ status: 'rejected', updated_at: nowIso })
      .in('id', [...rejectIds]);
    if (error) throw new Error(`Supabase saveExtracted reject: ${error.message}`);
  }

  if (promotedIds.length > 0) {
    const { error } = await db()
      .from('opportunities')
      .update({ status: 'published', updated_at: nowIso })
      .in('id', promotedIds);
    if (error) throw new Error(`Supabase saveExtracted promote: ${error.message}`);

    const featured = pendingValid
      .filter((row) => promotedIds.includes(row.id) && Number(row.confidence ?? 0) >= 0.65)
      .map((row) => row.id);
    if (featured.length > 0) {
      const { error: featuredError } = await db()
        .from('opportunities')
        .update({ is_featured: true })
        .in('id', featured);
      if (featuredError) throw new Error(`Supabase saveExtracted featured: ${featuredError.message}`);
    }
  }

  const publishedNewUrls = new Set<string>();
  for (const entry of validNew) {
    if (dropIds.has(entry.key)) {
      entry.row.status = 'rejected';
      entry.row.is_featured = false;
      duplicateNew += 1;
    } else {
      publishedNewUrls.add(entry.sourceUrl);
    }
  }

  let inserted = 0;
  let added = 0;
  if (newRows.length > 0) {
    const { data, error } = await db()
      .from('opportunities')
      .upsert(newRows, { onConflict: 'source_url', ignoreDuplicates: true })
      .select('id, source_url');

    if (error) throw new Error(`Supabase saveExtracted: ${error.message}`);

    const insertedRows = (data ?? []) as { id: string; source_url: string | null }[];
    inserted = insertedRows.length;
    added = insertedRows.filter((row) => row.source_url && publishedNewUrls.has(row.source_url)).length;
  }

  return {
    added,
    skipped: Math.max(0, newRows.length - inserted) + duplicateNew,
    expired,
    offTarget,
    promoted: promotedIds.length,
  };
}

export async function remoteReviewDraft(
  id: string,
  action: 'approve' | 'reject'
): Promise<{ draft: DraftOpportunity } | { error: string }> {
  const known = await remoteGetKnownIds();
  const byUrl = known.has(id);

  let query = db().from('opportunities').select('*');
  const { data: rows, error: readError } = await query;
  if (readError) return { error: readError.message };

  const all = rows as OpportunityRow[];
  const target = all.find((row) => row.id === id || (byUrl && row.source_url && hashUrl(row.source_url) === id));
  if (!target) return { error: 'Draft not found' };

  const { error } = await db()
    .from('opportunities')
    .update({
      status: action === 'approve' ? 'published' : 'rejected',
      is_featured: action === 'approve' ? Number(target.confidence ?? 0) >= 0.65 : false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', target.id);

  if (error) return { error: error.message };

  return { draft: toDraft({ ...target, status: action === 'approve' ? 'published' : 'rejected' }) };
}

export async function remoteUpdateDraft(
  id: string,
  patch: import('./store').DraftEditPatch
): Promise<{ draft: DraftOpportunity } | { error: string }> {
  const hash = hashUrl(id);
  let { data: rows, error: readError } = await db().from('opportunities').select('*').eq('id', id).limit(1);
  if (!readError && (!rows || rows.length === 0)) {
    const fallback = await db().from('opportunities').select('*').limit(2000);
    if (fallback.error) return { error: fallback.error.message };
    rows = (fallback.data as Record<string, unknown>[]).filter(
      (row) => typeof row.source_url === 'string' && hashUrl(row.source_url) === id
    );
  }
  if (readError) return { error: readError.message };
  const target = (rows as OpportunityRow[] | null)?.[0];
  if (!target) return { error: 'Draft not found' };

  const update: Record<string, unknown> = { updated_at: new Date().toISOString(), last_checked_at: new Date().toISOString() };
  const set = (column: string, value: unknown) => {
    if (value !== undefined) update[column] = value;
  };
  set('title', patch.title?.trim().slice(0, 200));
  set('description', patch.description?.trim().slice(0, 1500));
  set('category', patch.category);
  set('opportunity_type', patch.opportunityType);
  set('format', patch.format);
  set('grade_min', patch.gradeMin);
  set('grade_max', patch.gradeMax);
  set('age_min', patch.ageMin);
  set('age_max', patch.ageMax);
  if (patch.deadline !== undefined) update.deadline = patch.deadline || null;
  set('requirements', patch.requirements);
  set('benefits', patch.benefits);
  set('documents', patch.documents);
  set('organizer', patch.organizer);
  set('country', patch.country);
  set('cost_type', patch.costType);
  set('language', patch.language);
  set('international', patch.international);
  set('tags', patch.tags);
  if (patch.link && /^https?:\/\//i.test(patch.link)) update.link = patch.link;
  set('title_en', patch.titleEn);
  set('title_ru', patch.titleRu);
  set('title_kz', patch.titleKz);
  set('description_en', patch.descriptionEn);
  set('description_ru', patch.descriptionRu);
  set('description_kz', patch.descriptionKz);

  const { data, error } = await db().from('opportunities').update(update).eq('id', target.id).select('*').single();
  if (error) return { error: error.message };
  return { draft: toDraft(data as OpportunityRow) };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Полное удаление записи из Supabase (кнопка «Удалить» в панели). */
export async function remoteDeleteDraft(
  id: string
): Promise<{ deleted: true; id: string } | { error: string }> {
  let targetId: string | null = null;

  if (UUID_PATTERN.test(id)) {
    const { data, error } = await db().from('opportunities').select('id').eq('id', id).limit(1);
    if (error) return { error: error.message };
    targetId = (data?.[0] as { id?: string } | undefined)?.id ?? null;
  }

  if (!targetId) {
    const { data, error } = await db().from('opportunities').select('id, source_url');
    if (error) return { error: error.message };
    const rows = (data ?? []) as { id: string; source_url: string | null }[];
    const match = rows.find((row) => typeof row.source_url === 'string' && hashUrl(row.source_url) === id);
    targetId = match?.id ?? null;
  }

  if (!targetId) return { error: 'Draft not found' };

  const { error } = await db().from('opportunities').delete().eq('id', targetId);
  if (error) return { error: error.message };
  return { deleted: true, id };
}

/** Тот же порог, что `DEDUPE_THRESHOLD` в store. */
const DEDUPE_THRESHOLD = 0.6;

interface BatchRow {
  id: string;
  confidence: number | string | null;
  status: string;
  source_url: string | null;
  grade_min: number | null;
  title: string | null;
  deadline: string | null;
  description: string | null;
  link: string | null;
}

export async function remoteBatchReview(
  action: 'approve' | 'reject',
  options: BatchReviewOptions = {}
): Promise<BatchReviewResult> {
  const { data, error } = await db()
    .from('opportunities')
    .select('id, confidence, status, source_url, grade_min, title, deadline, description, link');
  if (error) throw new Error(`Supabase batchReview: ${error.message}`);

  const rows = data as BatchRow[];
  const wanted = new Set(options.ids ?? []);
  const status = options.status ?? 'draft';
  const threshold = options.threshold ?? (action === 'approve' ? 0.6 : 0.45);

  let targets = rows.filter((row) => {
    if (wanted.size > 0) {
      return wanted.has(row.id) || (row.source_url ? wanted.has(hashUrl(row.source_url)) : false);
    }
    if (row.status !== status) return false;
    const confidence = row.confidence === null ? 0.5 : Number(row.confidence);
    // Не публикуем порогом записи вне целевой аудитории (только для учителей / аспирантура).
    if (action === 'approve') return confidence >= threshold && isAudienceForSchool(row.grade_min, row.title);
    return confidence < threshold;
  });

  // Одна возможность — одна запись: ru/kz дубль уже опубликованного не публикуем второй раз.
  let duplicates = 0;
  if (action === 'approve' && targets.length > 0) {
    const published = rows.filter((row) => row.status !== 'draft' && row.status !== 'rejected');
    const candidateIds = new Set(targets.map((row) => row.id));
    const publishedIds = new Set(published.map((row) => row.id));
    const groups = await findDuplicateGroups(
      [...published, ...targets].map((row) => ({
        id: row.id,
        title: row.title ?? '',
        link: row.link,
        deadline: row.deadline,
        description: row.description,
      })),
      { threshold: DEDUPE_THRESHOLD }
    );
    const dropIds = new Set<string>();
    for (const group of groups) {
      const members = [group.keep, ...group.drop];
      const drop = members.some((id) => publishedIds.has(id))
        ? members.filter((id) => candidateIds.has(id) && !publishedIds.has(id))
        : group.drop.filter((id) => candidateIds.has(id));
      drop.forEach((id) => dropIds.add(id));
    }
    if (dropIds.size > 0) {
      targets = targets.filter((row) => !dropIds.has(row.id));
      duplicates = dropIds.size;
    }
  }

  if (targets.length === 0) return { action, matched: 0, changed: 0, ids: [], duplicates };

  const ids = targets.map((row) => row.id);
  const { error: updateError } = await db()
    .from('opportunities')
    .update({
      status: action === 'approve' ? 'published' : 'rejected',
      updated_at: new Date().toISOString(),
    })
    .in('id', ids);
  if (updateError) throw new Error(`Supabase batchReview update: ${updateError.message}`);

  if (action === 'approve') {
    const featured = targets
      .filter((row) => Number(row.confidence ?? 0) >= 0.65)
      .map((row) => row.id);
    if (featured.length > 0) {
      await db().from('opportunities').update({ is_featured: true }).in('id', featured);
    }
  }

  return {
    action,
    matched: targets.length,
    changed: targets.length,
    ids: targets.map((row) => (row.source_url ? hashUrl(row.source_url) : row.id)),
    duplicates,
  };
}

/** Чистка каталога от кросс-языковых дублей в Supabase. */
export async function remoteDedupeCatalog(
  options: { apply?: boolean; threshold?: number } = {}
): Promise<DedupeResult> {
  const { data, error } = await db()
    .from('opportunities')
    .select('id, title, description, deadline, status, link')
    .neq('status', 'draft')
    .neq('status', 'rejected');
  if (error) throw new Error(`Supabase dedupeCatalog: ${error.message}`);

  const rows = (data ?? []) as Array<{
    id: string;
    title: string | null;
    description: string | null;
    deadline: string | null;
    link: string | null;
  }>;

  const groups = await findDuplicateGroups(
    rows.map((row) => ({
      id: row.id,
      title: row.title ?? '',
      link: row.link,
      deadline: row.deadline,
      description: row.description,
    })),
    { threshold: options.threshold ?? DEDUPE_THRESHOLD }
  );

  const drops = groups.flatMap((group) => group.drop);
  if (options.apply !== false && drops.length > 0) await remoteWithdrawPublished(drops);

  return { checked: rows.length, duplicates: drops.length, groups };
}

export async function remoteRecalibrateDrafts(
  options: { status?: DraftStatus } = {}
): Promise<RecalibrateResult> {
  let query = db()
    .from('opportunities')
    .select('id, title, description, deadline, grade_min, grade_max, requirements, benefits, language, source, link, source_url, confidence, status');
  if (options.status) query = query.eq('status', options.status);

  const { data, error } = await query;
  if (error) throw new Error(`Supabase recalibrate: ${error.message}`);

  const rows = data as OpportunityRow[];
  const summarize = (values: number[]) => {
    if (values.length === 0) return { min: 0, max: 0, avg: 0, high: 0 };
    const sum = values.reduce((acc, v) => acc + v, 0);
    return {
      min: Math.min(...values),
      max: Math.max(...values),
      avg: Math.round((sum / values.length) * 100) / 100,
      high: values.filter((v) => v >= 0.7).length,
    };
  };

  const before = summarize(rows.map((row) => (row.confidence === null ? 0.5 : Number(row.confidence))));

  let changed = 0;
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const isOffAudience = (row: OpportunityRow) => !isAudienceForSchool(row.grade_min, row.title);
  const expiredRows = rows.filter(
    (row) => row.status === 'draft' && isExpired(row.deadline ?? null, nowDate)
  );
  const offTargetRows = rows.filter(
    (row) => row.status === 'draft' && !isExpired(row.deadline ?? null, nowDate) && isOffAudience(row)
  );

  await Promise.all(
    rows.map(async (row) => {
      // Просроченное и внеаудиторное не пересчитываем — сразу снимаем с очереди.
      if (row.status === 'draft' && (isExpired(row.deadline ?? null, nowDate) || isOffAudience(row))) {
        const { error: expireError } = await db()
          .from('opportunities')
          .update({ status: 'rejected', updated_at: nowIso })
          .eq('id', row.id);
        if (!expireError) changed += 1;
        return;
      }

      const { score } = calibrateConfidence({
        url: row.source_url ?? row.link,
        title: row.title,
        description: row.description,
        deadline: row.deadline,
        gradeMin: row.grade_min,
        gradeMax: row.grade_max,
        requirements: row.requirements,
        benefits: row.benefits,
        language: row.language,
        sourceName: row.source,
        llmConfidence: 0.6,
      });
      if (score === Number(row.confidence)) return;
      const { error: updateError } = await db()
        .from('opportunities')
        .update({ confidence: score, updated_at: nowIso })
        .eq('id', row.id);
      if (!updateError) changed += 1;
    })
  );

  const after = summarize(
    rows.map((row) => {
      const { score } = calibrateConfidence({
        url: row.source_url ?? row.link,
        title: row.title,
        description: row.description,
        deadline: row.deadline,
        gradeMin: row.grade_min,
        gradeMax: row.grade_max,
        requirements: row.requirements,
        benefits: row.benefits,
        language: row.language,
        sourceName: row.source,
        llmConfidence: 0.6,
      });
      return score;
    })
  );

  return {
    total: rows.length,
    changed,
    expired: expiredRows.length,
    offTarget: offTargetRows.length,
    before,
    after,
  };
}

export async function remoteDraftStats(): Promise<DraftStats> {
  const { data, error } = await db().from('opportunities').select('status, source');
  if (error) throw new Error(`Supabase draftStats: ${error.message}`);

  const rows = data as { status: string; source: string | null }[];
  const count = (statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).length;

  return {
    draft: count(['draft']),
    approved: count(['approved', 'published']),
    rejected: count(['rejected']),
    total: rows.length,
    catalog: count(['approved', 'published']),
    sources: new Set(rows.map((r) => r.source).filter(Boolean)).size,
  };
}
