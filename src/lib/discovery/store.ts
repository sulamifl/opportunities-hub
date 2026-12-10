import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { RawItem } from './collect';
import type { ExtractedOpportunity } from './extract';
import * as remote from './remote';
import { calibrateConfidence, isExpired } from './score';
import { findDuplicateGroups, type DuplicateGroup } from './dedupe';

export type DraftStatus = 'draft' | 'approved' | 'rejected';

export interface DraftOpportunity {
  id: string;
  title: string;
  description: string;
  category: string;
  format: string;
  gradeMin: number | null;
  gradeMax: number | null;
  deadline: string | null;
  requirements: string[];
  benefits: string[];
  language: string;
  link: string;
  sourceId: string;
  sourceName: string;
  confidence: number;
  status: DraftStatus;
  foundAt: string;
  reviewedAt?: string;
}

/** Запись в формате таблицы `opportunities` — то, что читает каталог на фронте */
export interface CatalogOpportunity {
  id: string;
  title: string;
  description: string;
  category: string;
  format: string;
  grade_min: number | null;
  grade_max: number | null;
  deadline: string | null;
  requirements: string[];
  benefits: string[];
  link: string;
  image_url: string | null;
  is_featured: boolean;
  source: string;
  created_at: string;
  updated_at: string;
}

const DATA_DIR = path.resolve(process.cwd(), process.env.DISCOVERY_DATA_DIR ?? '.data');
const DRAFTS_FILE = path.join(DATA_DIR, 'drafts.json');
const CATALOG_FILE = path.join(DATA_DIR, 'catalog.json');

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

export function idFromUrl(url: string): string {
  return crypto.createHash('sha1').update(url.trim().toLowerCase()).digest('hex').slice(0, 16);
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, ' ').trim();
}

export async function readDrafts(): Promise<DraftOpportunity[]> {
  return readJson<DraftOpportunity[]>(DRAFTS_FILE, []);
}

export async function readCatalog(): Promise<CatalogOpportunity[]> {
  if (remote.isSupabaseStore()) return remote.remoteReadCatalog();
  return readJson<CatalogOpportunity[]>(CATALOG_FILE, []);
}

/** id всех уже известных записей (черновики + каталог) — чтобы не гонять их через LLM повторно */
export async function getKnownIds(): Promise<Set<string>> {
  if (remote.isSupabaseStore()) return remote.remoteGetKnownIds();
  const [drafts, catalog] = await Promise.all([readDrafts(), readCatalog()]);
  return new Set([...drafts.map((d) => d.id), ...catalog.map((c) => c.id)]);
}

export async function listDrafts(status?: DraftStatus): Promise<DraftOpportunity[]> {
  if (remote.isSupabaseStore()) return remote.remoteListDrafts(status);
  const drafts = await readDrafts();
  const filtered = status ? drafts.filter((d) => d.status === status) : drafts;
  return filtered.sort((a, b) => b.confidence - a.confidence || b.foundAt.localeCompare(a.foundAt));
}

export interface SaveResult {
  added: number;
  skipped: number;
  /** Сразу отложено в «отклонённые», потому что срок подачи уже прошёл */
  expired: number;
  /** Сразу отложено как «не для школьников»: gradeMin 12 = вуз/аспирантура */
  offTarget: number;
}

/**
 * Складывает результаты извлечения в очередь черновиков.
 * Дедуп: по id (хеш URL) и по нормализованному заголовку — в том числе против уже опубликованного каталога.
 */
export async function saveExtracted(
  pairs: { item: RawItem; extracted: ExtractedOpportunity }[]
): Promise<SaveResult> {
  if (remote.isSupabaseStore()) return remote.remoteSaveExtracted(pairs);
  const [drafts, catalog] = await Promise.all([readDrafts(), readCatalog()]);

  const knownIds = new Set(drafts.map((d) => d.id));
  const knownTitles = new Set([
    ...drafts.map((d) => normalizeTitle(d.title)),
    ...catalog.map((c) => normalizeTitle(c.title)),
  ]);

  let added = 0;
  let skipped = 0;
  let expired = 0;
  let offTarget = 0;
  const now = new Date().toISOString();
  const nowDate = new Date(now);

  for (const { item, extracted } of pairs) {
    const id = idFromUrl(item.url);
    const titleKey = normalizeTitle(extracted.title);

    if (knownIds.has(id) || knownTitles.has(titleKey)) {
      skipped += 1;
      continue;
    }

    knownIds.add(id);
    knownTitles.add(titleKey);

    // Дедлайн уже прошёл или запись не для 8–11 классов (вуз, магистратура, стажировка
    // для выпускников) — не тратим внимание админа, сразу в отклонённые.
    const past = isExpired(extracted.deadline, nowDate);
    const offAudience = !isTargetAudience(extracted);
    const autoRejected = past || offAudience;

    drafts.push({
      id,
      title: extracted.title,
      description: extracted.description,
      category: extracted.category,
      format: extracted.format,
      gradeMin: extracted.gradeMin,
      gradeMax: extracted.gradeMax,
      deadline: extracted.deadline,
      requirements: extracted.requirements,
      benefits: extracted.benefits,
      language: extracted.language,
      link: item.url,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      confidence: extracted.confidence,
      status: autoRejected ? 'rejected' : 'draft',
      foundAt: now,
      ...(autoRejected ? { reviewedAt: now } : {}),
    });

    // added — это то, что попало в рабочую очередь; отсеянные считаем отдельно.
    if (past) expired += 1;
    else if (offAudience) offTarget += 1;
    else added += 1;
  }

  await writeJson(DRAFTS_FILE, drafts);
  return { added, skipped, expired, offTarget };
}

export async function reviewDraft(
  id: string,
  action: 'approve' | 'reject'
): Promise<{ draft: DraftOpportunity } | { error: string }> {
  if (remote.isSupabaseStore()) return remote.remoteReviewDraft(id, action);
  const [drafts, catalog] = await Promise.all([readDrafts(), readCatalog()]);
  const draft = drafts.find((d) => d.id === id);

  if (!draft) return { error: 'Draft not found' };

  applyReview(draft, action, catalog);

  await Promise.all([writeJson(DRAFTS_FILE, drafts), writeJson(CATALOG_FILE, catalog)]);
  return { draft };
}

/** Помечает черновик и, при одобрении, кладёт/обновляет запись в каталоге */
function applyReview(
  draft: DraftOpportunity,
  action: 'approve' | 'reject',
  catalog: CatalogOpportunity[]
): void {
  draft.status = action === 'approve' ? 'approved' : 'rejected';
  draft.reviewedAt = new Date().toISOString();

  if (action !== 'approve') {
    // Отзыв публикации: если запись уже попала в каталог — убираем её оттуда.
    const published = catalog.findIndex((c) => c.id === draft.id);
    if (published >= 0) catalog.splice(published, 1);
    return;
  }

  const now = new Date().toISOString();
  const existing = catalog.findIndex((c) => c.id === draft.id);

  const entry: CatalogOpportunity = {
    id: draft.id,
    title: draft.title,
    description: draft.description,
    category: draft.category,
    format: draft.format,
    grade_min: draft.gradeMin,
    grade_max: draft.gradeMax,
    deadline: draft.deadline,
    requirements: draft.requirements,
    benefits: draft.benefits,
    link: draft.link,
    image_url: null,
    is_featured: draft.confidence >= 0.65,
    source: draft.sourceName,
    created_at: now,
    updated_at: now,
  };

  if (existing >= 0) catalog[existing] = { ...entry, created_at: catalog[existing].created_at };
  else catalog.unshift(entry);
}

/**
 * Снимает с публикации записи, у которых срок подачи уже прошёл: черновик уходит
 * в «отклонённые», запись исчезает из каталога. Каталог не должен показывать
 * школьнику возможность, которую уже нельзя получить.
 */
export async function withdrawPublished(ids: string[]): Promise<number> {
  const wanted = new Set(ids);
  if (wanted.size === 0) return 0;
  if (remote.isSupabaseStore()) return remote.remoteWithdrawPublished(ids);

  const [drafts, catalog] = await Promise.all([readDrafts(), readCatalog()]);
  const targets = drafts.filter((draft) => wanted.has(draft.id) && draft.status === 'approved');
  if (targets.length === 0) return 0;

  for (const draft of targets) applyReview(draft, 'reject', catalog);

  await Promise.all([writeJson(DRAFTS_FILE, drafts), writeJson(CATALOG_FILE, catalog)]);
  return targets.length;
}

/**
 * Разовая уборка: снимает с публикации всё опубликованное, у чего срок уже прошёл.
 * Смотрим и черновики, и сам каталог — срок мог появиться в каталоге после второго прохода.
 */
export async function expirePublishedInCatalog(now: Date = new Date()): Promise<{
  withdrawn: number;
  titles: string[];
}> {
  const [drafts, catalog] = await Promise.all([readDrafts(), readCatalog()]);
  const stale = drafts.filter(
    (draft) =>
      draft.status === 'approved' &&
      (isExpired(draft.deadline, now) || catalog.some((row) => row.id === draft.id && isExpired(row.deadline, now)))
  );
  if (stale.length === 0) return { withdrawn: 0, titles: [] };

  const withdrawn = await withdrawPublished(stale.map((draft) => draft.id));
  return { withdrawn, titles: stale.map((draft) => draft.title.slice(0, 60)) };
}

export interface PurgeResult {
  /** Сколько отклонённых удалено */
  removed: number;
  /** Сколько записей осталось в файле после чистки */
  kept: number;
}

/**
 * Чистка архива отказов. Отклонённая запись нужна недолго — чтобы админ мог посмотреть,
 * что и почему отсеклось. Дальше она занимает место в `drafts.json`, всплывает в фильтре
 * «Все» и заново читается каждым прогоном. Черновики и опубликованное не трогаем никогда.
 */
export async function purgeRejected(
  options: { olderThanDays?: number; now?: Date } = {}
): Promise<PurgeResult> {
  if (remote.isSupabaseStore()) return remote.remotePurgeRejected(options);

  const days = Math.max(0, options.olderThanDays ?? 30);
  const cutoff = (options.now ?? new Date()).getTime() - days * 86400000;

  const drafts = await readDrafts();
  const kept = drafts.filter((draft) => {
    if (draft.status !== 'rejected') return true;
    const stamp = draft.reviewedAt ?? draft.foundAt;
    const time = new Date(stamp).getTime();
    // Без даты не удаляем: лучше мусор в архиве, чем потерянная запись.
    if (Number.isNaN(time)) return true;
    return time > cutoff;
  });

  if (kept.length === drafts.length) return { removed: 0, kept: kept.length };

  await writeJson(DRAFTS_FILE, kept);
  return { removed: drafts.length - kept.length, kept: kept.length };
}

const CHECKS_FILE = path.join(DATA_DIR, 'deadline-checks.json');

/** Когда по записи последний раз дочитывали страницу ради срока: id → ISO-дата. */
export async function readDeadlineChecks(): Promise<Record<string, string>> {
  return readJson<Record<string, string>>(CHECKS_FILE, {});
}

/**
 * Отмечает записи, у которых срока на странице нет. У Дарына дедлайна в тексте поста
 * не бывает вообще (даты живут в регламенте), а второй проход каждый прогон заново
 * качал те же страницы и спрашивал модель. Отметка даёт паузу перед повторной попыткой.
 */
export async function markDeadlineChecked(ids: string[], now: Date = new Date()): Promise<void> {
  if (ids.length === 0) return;
  try {
    const checks = await readDeadlineChecks();
    const stamp = now.toISOString();
    for (const id of ids) checks[id] = stamp;
    await writeJson(CHECKS_FILE, checks);
  } catch {
    // Файловая система только для чтения (Vercel без Supabase) — отметка не критична.
  }
}

export interface CatalogFactUpdate {
  id: string;
  deadline?: string | null;
  gradeMin?: number | null;
  gradeMax?: number | null;
}

/**
 * Дописывает в каталог факты, добытые вторым проходом по страницам.
 * Публикация уже одобрена — здесь только уточняем срок подачи и классы,
 * пустыми значениями существующие не затираем.
 */
export async function updateCatalogFacts(updates: CatalogFactUpdate[]): Promise<number> {
  if (updates.length === 0) return 0;
  if (remote.isSupabaseStore()) return remote.remoteUpdateCatalogFacts(updates);

  const catalog = await readCatalog();
  const byId = new Map(catalog.map((row) => [row.id, row]));
  const now = new Date().toISOString();
  let changed = 0;

  for (const update of updates) {
    const row = byId.get(update.id);
    if (!row) continue;
    if (update.deadline) row.deadline = update.deadline;
    if (update.gradeMin != null) row.grade_min = update.gradeMin;
    if (update.gradeMax != null) row.grade_max = update.gradeMax;
    row.updated_at = now;
    changed += 1;
  }

  if (changed > 0) await writeJson(CATALOG_FILE, catalog);
  return changed;
}

export interface DraftStats {
  draft: number;
  approved: number;
  rejected: number;
  total: number;
  catalog: number;
  sources: number;
}

export async function draftStats(): Promise<DraftStats> {
  if (remote.isSupabaseStore()) return remote.remoteDraftStats();
  const [drafts, catalog] = await Promise.all([readDrafts(), readCatalog()]);
  return {
    draft: drafts.filter((d) => d.status === 'draft').length,
    approved: drafts.filter((d) => d.status === 'approved').length,
    rejected: drafts.filter((d) => d.status === 'rejected').length,
    total: drafts.length,
    catalog: catalog.length,
    sources: new Set(drafts.map((d) => d.sourceId)).size,
  };
}

export interface BatchReviewOptions {
  /** Порог уверенности: approve берёт >= threshold, reject — < threshold */
  threshold?: number;
  /** Явный список id вместо выборки по порогу */
  ids?: string[];
  /** Статус записей под выборку (по умолчанию только черновики) */
  status?: DraftStatus;
}

export interface BatchReviewResult {
  action: 'approve' | 'reject';
  matched: number;
  changed: number;
  ids: string[];
  /** Не опубликовано, потому что это кросс-языковой дубль уже одобренной записи */
  duplicates: number;
}

/** Порог похожести заголовков для пар без совпавшей ссылки (см. `findDuplicateGroups`). */
const DEDUPE_THRESHOLD = 0.6;

/**
 * Отсеивает кросс-языковые дубли (ru/kz) внутри пачки и против уже опубликованного каталога.
 * Опубликованная запись всегда побеждает: новую копию того же конкурса не публикуем.
 */
async function filterDuplicates(
  candidates: DraftOpportunity[],
  catalog: CatalogOpportunity[],
  threshold: number
): Promise<{ kept: DraftOpportunity[]; duplicates: number }> {
  if (candidates.length === 0) return { kept: candidates, duplicates: 0 };

  const pool = [
    ...catalog.map((row) => ({
      id: row.id,
      title: row.title,
      link: row.link,
      deadline: row.deadline,
      description: row.description,
    })),
    ...candidates.map((draft) => ({
      id: draft.id,
      title: draft.title,
      link: draft.link,
      deadline: draft.deadline,
      description: draft.description,
      language: draft.language,
    })),
  ];

  const groups = await findDuplicateGroups(pool, { threshold });
  if (groups.length === 0) return { kept: candidates, duplicates: 0 };

  const published = new Set(catalog.map((row) => row.id));
  const candidateIds = new Set(candidates.map((draft) => draft.id));
  const dropIds = new Set<string>();

  for (const group of groups) {
    const members = [group.keep, ...group.drop];
    if (members.some((id) => published.has(id))) {
      // Тот же конкурс уже в каталоге — очередь не публикуем.
      members.filter((id) => candidateIds.has(id) && !published.has(id)).forEach((id) => dropIds.add(id));
    } else {
      group.drop.filter((id) => candidateIds.has(id)).forEach((id) => dropIds.add(id));
    }
  }

  const kept = candidates.filter((draft) => !dropIds.has(draft.id));
  return { kept, duplicates: candidates.length - kept.length };
}

/**
 * Пакетная модерация по порогу. Approve берёт записи с уверенностью не ниже порога,
 * reject — ниже порога. Записи, уже имеющие другой статус, не трогаются.
 */
const TEACHER_PATTERN = /(педагог|учител|мұғалім|ұстаз|преподавател|воспитател)/i;
const STUDENT_PATTERN = /(школьник|оқушы|учащ|сынып|класс|олимпиад)/i;

/**
 * Целевая аудитория платформы — школьники 8–11 классов.
 * Отсекаем вузовское (`gradeMin 12`) и профессиональное: «Дарын» регулярно публикует
 * конкурсы и семинары для учителей, и модель принимает их за возможность для школьника.
 */
export function isTargetAudience(draft: { gradeMin: number | null; title?: string }): boolean {
  if ((draft.gradeMin ?? 0) >= 12) return false;
  const title = draft.title ?? '';
  if (TEACHER_PATTERN.test(title) && !STUDENT_PATTERN.test(title)) return false;
  return true;
}

export async function batchReview(
  action: 'approve' | 'reject',
  options: BatchReviewOptions = {}
): Promise<BatchReviewResult> {
  if (remote.isSupabaseStore()) return remote.remoteBatchReview(action, options);

  const [drafts, catalog] = await Promise.all([readDrafts(), readCatalog()]);
  const wanted = new Set(options.ids ?? []);
  const status = options.status ?? 'draft';
  const threshold = options.threshold ?? (action === 'approve' ? 0.6 : 0.45);

  const candidates = drafts.filter((draft) => {
    if (wanted.size > 0) return wanted.has(draft.id);
    if (draft.status !== status) return false;
    // Порог одобряет только целевую аудиторию: вузовские стипендии и магистратуры
    // проходят по уверенности, но школьникам 8–11 классов бесполезны.
    if (action === 'approve') return draft.confidence >= threshold && isTargetAudience(draft);
    return draft.confidence < threshold;
  });

  // Одна возможность — одна запись: ru/kz пары не публикуем дважды.
  const { kept: targets, duplicates } =
    action === 'approve'
      ? await filterDuplicates(candidates, catalog, DEDUPE_THRESHOLD)
      : { kept: candidates, duplicates: 0 };

  for (const draft of targets) applyReview(draft, action, catalog);

  if (targets.length > 0) {
    await Promise.all([writeJson(DRAFTS_FILE, drafts), writeJson(CATALOG_FILE, catalog)]);
  }

  return {
    action,
    matched: targets.length,
    changed: targets.length,
    ids: targets.map((d) => d.id),
    duplicates,
  };
}

export interface DedupeResult {
  checked: number;
  /** Сколько записей снято (или сняли бы при apply: false) */
  duplicates: number;
  groups: DuplicateGroup[];
}

/**
 * Чистка каталога от кросс-языковых дублей. `apply: false` — только показать пары,
 * ничего не снимая с публикации (удобно, чтобы подобрать порог).
 */
export async function dedupeCatalog(
  options: { apply?: boolean; threshold?: number } = {}
): Promise<DedupeResult> {
  if (remote.isSupabaseStore()) return remote.remoteDedupeCatalog(options);

  const catalog = await readCatalog();
  const groups = await findDuplicateGroups(
    catalog.map((row) => ({
      id: row.id,
      title: row.title,
      link: row.link,
      deadline: row.deadline,
      description: row.description,
    })),
    { threshold: options.threshold ?? DEDUPE_THRESHOLD }
  );

  const drops = groups.flatMap((group) => group.drop);
  if (options.apply !== false && drops.length > 0) await withdrawPublished(drops);

  return { checked: catalog.length, duplicates: drops.length, groups };
}

interface ScoreSummary {
  min: number;
  max: number;
  avg: number;
  high: number;
}

export interface RecalibrateResult {
  total: number;
  changed: number;
  /** Сколько записей отсеяно как просроченные */
  expired: number;
  /** Сколько записей отсеяно как не относящиеся к 8–11 классам */
  offTarget: number;
  before: ScoreSummary;
  after: ScoreSummary;
}

function summarizeScores(values: number[]): ScoreSummary {
  if (values.length === 0) return { min: 0, max: 0, avg: 0, high: 0 };
  const sum = values.reduce((acc, v) => acc + v, 0);
  return {
    min: Math.min(...values),
    max: Math.max(...values),
    avg: Math.round((sum / values.length) * 100) / 100,
    high: values.filter((v) => v >= 0.7).length,
  };
}

/**
 * Пересчитывает уверенность у уже сохранённых записей по детерминированным признакам.
 * Оценка модели при этом берётся нейтральной — операция идемпотентна и не зависит от истории.
 */
export async function recalibrateDrafts(
  options: { status?: DraftStatus } = {}
): Promise<RecalibrateResult> {
  if (remote.isSupabaseStore()) return remote.remoteRecalibrateDrafts(options);

  const drafts = await readDrafts();
  const scope = options.status ? drafts.filter((d) => d.status === options.status) : drafts;
  const before = summarizeScores(scope.map((d) => d.confidence));

  let changed = 0;
  const nowIso = new Date().toISOString();
  const nowDate = new Date(nowIso);

  for (const draft of scope) {
    // Уже лежащие в очереди просроченные и внеаудиторные записи тоже убираем —
    // иначе фича работает только для новых, а старый мусор остаётся админу.
    if (draft.status === 'draft' && (isExpired(draft.deadline, nowDate) || !isTargetAudience(draft))) {
      draft.status = 'rejected';
      draft.reviewedAt = nowIso;
      changed += 1;
      continue;
    }

    const { score } = calibrateConfidence({
      url: draft.link,
      title: draft.title,
      description: draft.description,
      deadline: draft.deadline,
      gradeMin: draft.gradeMin,
      gradeMax: draft.gradeMax,
      requirements: draft.requirements,
      benefits: draft.benefits,
      language: draft.language,
      sourceName: draft.sourceName,
      llmConfidence: 0.6,
    });
    if (score !== draft.confidence) {
      draft.confidence = score;
      changed += 1;
    }
  }

  if (changed > 0) await writeJson(DRAFTS_FILE, drafts);

  return {
    total: scope.length,
    changed,
    expired: scope.filter((d) => d.status === 'rejected' && isExpired(d.deadline, nowDate)).length,
    offTarget: scope.filter(
      (d) => d.status === 'rejected' && !isExpired(d.deadline, nowDate) && !isTargetAudience(d)
    ).length,
    before,
    after: summarizeScores(scope.map((d) => d.confidence)),
  };
}
