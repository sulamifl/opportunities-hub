import { collectFromSources, fetchDetailText, takeFairShare } from './collect';
import { extractOpportunities, enrichFromPage, type ExtractedOpportunity, type PageFacts } from './extract';
import { calibrateConfidence, isExpired } from './score';
import {
  expirePublishedInCatalog,
  getKnownIds,
  idFromUrl,
  markDeadlineChecked,
  readCatalog,
  readDeadlineChecks,
  saveExtracted,
  updateCatalogFacts,
  withdrawPublished,
  type CatalogFactUpdate,
} from './store';
import type { ApiConfig, SourceKind } from './sources';
import { fetchMlhCalendar, findMlhDate } from './mlh';
import { getAllSources } from './registry';
import { recordRun, recordSourceResult } from './registry';
import { validateExtracted } from './validate';
import { translateOpportunity } from './translate';
import { hasAI } from '@/lib/ai/qwen';

export interface RunOptions {
  sourceIds?: string[];
  /** Сколько сырых записей максимум отправлять в модель/детерминированный разбор (защита от расходов) */
  limit?: number;
  batchSize?: number;
  /**
   * Сколько детальных страниц максимум дочитывать ради дедлайна.
   * Каждая страница — +1 сетевой запрос и +1 вызов модели, они идут параллельно.
   */
  maxDetailFetch?: number;
  trigger?: 'manual' | 'cron' | 'script';
}

type StoredExtraction = ExtractedOpportunity & {
  validationIssues?: string[];
  translationStatus?: 'none' | 'done' | 'failed';
  titleEn?: string | null;
  titleRu?: string | null;
  titleKz?: string | null;
  descriptionEn?: string | null;
  descriptionRu?: string | null;
  descriptionKz?: string | null;
};

export interface RunReport {
  startedAt: string;
  finishedAt: string;
  sourcesUsed: string[];
  collected: number;
  classified: number;
  rejected: number;
  added: number;
  /** Ранее лежавшие в очереди черновики, автоматически опубликованные в этом запуске */
  promoted: number;
  skipped: number;
  /** Записи, не прошедшие валидацию (нет названия/описания/некорректная ссылка) */
  invalid: number;
  collectErrors: { sourceId: string; error: string }[];
  extractionErrors: string[];
  /** Примеры отклонённого моделью — чтобы видеть, не отброшены ли реальные возможности */
  rejectedSamples: { title: string; reason: string; source: string }[];
  /** Сколько детальных страниц реально прочитали вторым проходом */
  enriched: number;
  /** Сколько записей получили дедлайн, которого не было в анонсе */
  deadlinesFound: number;
  /** Сколько записей сразу ушло в «отклонённые», потому что срок подачи уже прошёл */
  expired: number;
  /** Сколько записей сразу ушло в «отклонённые», потому что они не для целевой аудитории */
  offTarget: number;
  pageErrors: string[];
}

export async function runDiscovery(options: RunOptions = {}): Promise<RunReport> {
  const startedAt = new Date().toISOString();

  const allSources = await getAllSources();
  const sources = (
    options.sourceIds?.length
      ? options.sourceIds.map((id) => allSources.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => Boolean(s))
      : allSources.filter((s) => s.enabled)
  ).slice(0, 24);

  const { items, errors: collectErrors } = await collectFromSources(sources);

  const limit = Math.min(options.limit ?? 24, 80);
  const known = await getKnownIds();
  const seen = new Set<string>();
  const freshItems = items.filter((item) => {
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    // уже в очереди или в каталоге — не тратим токены
    if (known.has(idFromUrl(item.url))) return false;
    known.add(idFromUrl(item.url));
    return true;
  });
  // Не slice: иначе источники в конце списка никогда не попадают в модель.
  const limited = takeFairShare(freshItems, limit);

  const { results, errors: extractionErrors } = await extractOpportunities(
    limited,
    options.batchSize ?? 6
  );

  const accepted = limited
    .map((item, index) => ({ item, result: results[index] }))
    .filter((entry): entry is { item: typeof entry.item; result: Extract<typeof entry.result, { isOpportunity: true }> } =>
      Boolean(entry.result?.isOpportunity)
    );

  // Второй проход: анонс в ленте почти всегда без срока подачи, а без дедлайна
  // запись бесполезна школьнику. Дочитываем страницу и просим модель вытащить дату и классы.
  const factsByUrl = new Map<string, PageFacts>();
  const pageErrors: string[] = [];
  const needFacts = accepted
    .filter((entry) => !entry.result.deadline || entry.result.gradeMin === null)
    .slice(0, Math.max(0, options.maxDetailFetch ?? 10));

  const detailResults = await Promise.allSettled(
    needFacts.map(async (entry) => {
      const text = await fetchDetailText(entry.item.url, 4000);
      return enrichFromPage({
        title: entry.result.title,
        url: entry.item.url,
        language: entry.result.language,
        pageText: text,
      });
    })
  );

  detailResults.forEach((outcome, index) => {
    const entry = needFacts[index];
    if (outcome.status === 'rejected') {
      const reason = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
      pageErrors.push(`${entry.item.url}: ${reason}`.slice(0, 200));
      return;
    }
    if (outcome.value) factsByUrl.set(entry.item.url, outcome.value);
  });

  let deadlinesFound = 0;
  let invalid = 0;

  const validated: { item: (typeof accepted)[number]['item']; extracted: StoredExtraction }[] = [];

  for (const entry of accepted) {
    const facts = factsByUrl.get(entry.item.url);
    const deadline = entry.result.deadline ?? facts?.deadline ?? null;
    const gradeMin = entry.result.gradeMin ?? facts?.gradeMin ?? null;
    const gradeMax = entry.result.gradeMax ?? facts?.gradeMax ?? null;
    if (!entry.result.deadline && deadline) deadlinesFound += 1;

    const calibrated = calibrateConfidence({
      url: entry.item.url,
      title: entry.result.title,
      description: entry.result.description,
      deadline,
      gradeMin,
      gradeMax,
      requirements: entry.result.requirements,
      benefits: entry.result.benefits,
      language: entry.result.language,
      sourceName: entry.item.sourceName,
      llmConfidence: entry.result.confidence,
    }).score;

    // Стадия Validation: нормализация + проверка обязательных полей, без выдумывания данных.
    const validation = validateExtracted(
      { ...entry.result, deadline, gradeMin, gradeMax, confidence: calibrated },
      { url: entry.item.url, now: new Date() }
    );
    if (!validation.valid) {
      invalid += 1;
      pageErrors.push(`${entry.item.url}: validation failed (${validation.issues.join(', ')})`.slice(0, 200));
      continue;
    }
    validated.push({
      item: entry.item,
      extracted: { ...validation.value, confidence: calibrated, validationIssues: validation.issues },
    });
  }

  // Стадия Translation (RU/EN): работает при настроенном AI-ключе; без ключа — язык оригинала.
  const translatedPairs = await Promise.all(
    validated.map(async (pair) => {
      const translation = await translateOpportunity({
        title: pair.extracted.title,
        description: pair.extracted.description,
        language: pair.extracted.language,
      });
      return {
        ...pair,
        extracted: {
          ...pair.extracted,
          translationStatus: translation.status === 'failed' ? ('failed' as const) : translation.status === 'done' ? ('done' as const) : ('none' as const),
          titleEn: translation.titleEn,
          titleRu: translation.titleRu,
          titleKz: translation.titleKz,
          descriptionEn: translation.descriptionEn,
          descriptionRu: translation.descriptionRu,
          descriptionKz: translation.descriptionKz,
        } satisfies StoredExtraction,
      };
    })
  );
  void hasAI;

  const { added, skipped, expired, offTarget, promoted } = await saveExtracted(translatedPairs);

  // Мониторинг источников: статус, ошибка, сколько нашли и сколько попало в очередь.
  const addedBySource = new Map<string, number>();
  for (const pair of translatedPairs) {
    addedBySource.set(pair.item.sourceId, (addedBySource.get(pair.item.sourceId) ?? 0) + 1);
  }
  const errorBySource = new Map(collectErrors.map((error) => [error.sourceId, error.error]));
  const finishedAt = new Date().toISOString();
  await Promise.all(
    sources.map((source) => {
      const found = items.filter((item) => item.sourceId === source.id).length;
      const error = errorBySource.get(source.id);
      return recordSourceResult(source.id, {
        lastRunAt: finishedAt,
        lastStatus: error ? 'error' : found === 0 ? 'empty' : 'ok',
        lastError: error,
        itemsFound: found,
        itemsPublished: addedBySource.get(source.id) ?? 0,
      });
    })
  );

  const rejectedSamples = limited
    .map((item, index) => ({ item, result: results[index] }))
    .filter((entry) => entry.result && entry.result.isOpportunity === false)
    .slice(0, 6)
    .map((entry) => ({
      title: entry.item.title.slice(0, 90),
      reason: String((entry.result as { reason?: string }).reason ?? '').slice(0, 140),
      source: entry.item.sourceName,
    }));

  const report: RunReport = {
    startedAt,
    finishedAt,
    sourcesUsed: sources.map((s) => s.id),
    collected: items.length,
    classified: limited.length,
    rejected: limited.length - accepted.length,
    added,
    promoted,
    skipped,
    invalid,
    collectErrors,
    extractionErrors,
    rejectedSamples,
    enriched: factsByUrl.size,
    deadlinesFound,
    expired,
    offTarget,
    pageErrors,
  };

  await recordRun({
    startedAt,
    finishedAt,
    trigger: options.trigger ?? 'manual',
    sourcesUsed: sources.length,
    collected: report.collected,
    classified: report.classified,
    rejected: report.rejected,
    added: report.added,
    skipped: report.skipped,
    expired: report.expired,
    offTarget: report.offTarget,
    invalid: report.invalid,
    errors: [
      ...collectErrors.map((e) => `${e.sourceId}: ${e.error}`),
      ...extractionErrors,
      ...pageErrors,
    ].slice(0, 20),
    report: report as unknown as Record<string, unknown>,
  });

  return report;
}

export interface DeadlineRefreshReport {
  /** Сколько опубликованных записей без срока взяли в работу */
  checked: number;
  /** У скольких страница дала срок */
  found: number;
  /** Сколько записей обновлено в каталоге */
  updated: number;
  /** Сколько сроков пришло из календаря MLH, без дочитывания страниц */
  fromCalendar: number;
  /** Сколько найденных сроков уже прошли — такие в каталог не пишем, а снимаем с публикации */
  expired: number;
  /** Сколько записей страница прочитана, а срока там нет — отправлены на паузу */
  parked: number;
  /** Сколько записей пропущено из-за паузы (их уже читали, даты нет) */
  skipped: number;
  /** Сколько записей реально снято с публикации (уже известные просроченные + найденные сейчас) */
  withdrawn: number;
  errors: string[];
  samples: { title: string; deadline: string }[];
  /** Какие именно опубликованные записи оказались просроченными */
  expiredSamples: { title: string; deadline: string }[];
}

/**
 * Второй проход по уже опубликованным записям: в каталоге школьных конкурсов
 * почти нет сроков, а без даты запись бесполезна. Дочитываем страницу,
 * просим модель вытащить срок и классы, пишем в каталог.
 */
/** Сколько дней не перечитываем страницу, на которой срока не оказалось. */
const DEADLINE_COOLDOWN_DAYS = 14;

export async function refreshCatalogDeadlines(
  options: { limit?: number; force?: boolean; now?: Date } = {}
): Promise<DeadlineRefreshReport> {
  // Инвариант каталога: опубликованное с прошедшим сроком не показываем школьнику.
  const cleanup = await expirePublishedInCatalog();

  const catalog = await readCatalog();
  const undated = catalog.filter((row) => !row.deadline);
  const checks = options.force ? {} : await readDeadlineChecks();
  const cutoff = (options.now ?? new Date()).getTime() - DEADLINE_COOLDOWN_DAYS * 86400000;
  // Страницу уже читали и срока там нет — не жжём запрос к модели каждые 10 минут.
  const fresh = undated.filter((row) => {
    const stamp = new Date(checks[row.id] ?? '').getTime();
    return Number.isNaN(stamp) || stamp < cutoff;
  });
  const skipped = undated.length - fresh.length;
  const missing = fresh.slice(0, Math.max(1, Math.min(options.limit ?? 24, 60)));

  const errors: string[] = [];
  const parked: string[] = [];
  const facts: CatalogFactUpdate[] = [];
  const samples: { title: string; deadline: string }[] = [];
  const expiredSamples: { title: string; deadline: string }[] = [];
  const expiredIds: string[] = [];
  let found = 0;
  let expired = 0;

  // Календарь MLH: даты лежат в статичном HTML сезона, а страницы самих событий
  // рендерятся JS (часть за Cloudflare) — по ним второй проход давал found: 0.
  const calendar = await fetchMlhCalendar();
  const calendarFacts: CatalogFactUpdate[] = [];
  const pages: typeof missing = [];

  for (const row of missing) {
    const date = findMlhDate(calendar, row);
    if (!date) {
      pages.push(row);
      continue;
    }
    if (isExpired(date)) {
      expired += 1;
      expiredIds.push(row.id);
      expiredSamples.push({ title: row.title.slice(0, 60), deadline: date });
      continue;
    }
    calendarFacts.push({ id: row.id, deadline: date });
    samples.push({ title: row.title.slice(0, 60), deadline: date });
    found += 1;
  }

  const fromCalendar = await updateCatalogFacts(calendarFacts);
  errors.push(...calendar.errors);

  await Promise.all(
    pages.map(async (row) => {
      try {
        const text = await fetchDetailText(row.link, 4000);
        const got = await enrichFromPage({
          title: row.title,
          url: row.link,
          language: 'ru',
          pageText: text,
        });
        if (!got) {
          // Страница прочитана, фактов нет: у Дарына срок живёт в PDF-регламенте,
          // а не в тексте поста. Ставим запись на паузу, чтобы не читать её снова.
          parked.push(row.id);
          return;
        }
        if (got.deadline) {
          found += 1;
          // Срок уже прошёл — публиковать в каталог нельзя, такую запись надо отзывать.
          if (isExpired(got.deadline)) {
            expired += 1;
            expiredIds.push(row.id);
            expiredSamples.push({ title: row.title.slice(0, 60), deadline: got.deadline });
            return;
          }
          samples.push({ title: row.title.slice(0, 60), deadline: got.deadline });
        }
        // Пишем только реальные изменения: иначе `updated` считает пустые патчи
        // и повторный проход бодро рапортует «записал 2», ничего не записав.
        const gradesChanged =
          (got.gradeMin ?? null) !== row.grade_min || (got.gradeMax ?? null) !== row.grade_max;
        if (!got.deadline && !gradesChanged) {
          parked.push(row.id);
          return;
        }
        facts.push({
          id: row.id,
          deadline: got.deadline,
          gradeMin: got.gradeMin,
          gradeMax: got.gradeMax,
        });
      } catch (error) {
        errors.push(`${row.title.slice(0, 60)}: ${error instanceof Error ? error.message : 'ошибка'}`);
      }
    })
  );

  const updated = await updateCatalogFacts(facts);
  // Найденные просроченные убираем сами — иначе они висят в каталоге и их цитирует RAG.
  const withdrawn = cleanup.withdrawn + (await withdrawPublished(expiredIds));
  await markDeadlineChecked(parked, options.now);

  return {
    checked: missing.length,
    found,
    updated: updated + fromCalendar,
    fromCalendar,
    expired,
    parked: parked.length,
    skipped,
    withdrawn,
    errors: errors.slice(0, 5),
    samples,
    expiredSamples,
  };
}
