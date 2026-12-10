import { collectFromSources, fetchDetailText, takeFairShare } from './collect';
import { extractOpportunities, enrichFromPage, type PageFacts } from './extract';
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
import { DISCOVERY_SOURCES, getSource } from './sources';
import { fetchMlhCalendar, findMlhDate } from './mlh';

export interface RunOptions {
  sourceIds?: string[];
  /** Сколько сырых записей максимум отправлять в LLM (защита от расходов) */
  limit?: number;
  batchSize?: number;
  /**
   * Сколько детальных страниц максимум дочитывать ради дедлайна.
   * Каждая страница — +1 сетевой запрос и +1 вызов модели, они идут параллельно.
   */
  maxDetailFetch?: number;
}

export interface RunReport {
  startedAt: string;
  finishedAt: string;
  sourcesUsed: string[];
  collected: number;
  classified: number;
  rejected: number;
  added: number;
  skipped: number;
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
  /** Сколько записей сразу ушло в «отклонённые», потому что они не для 8–11 классов */
  offTarget: number;
  pageErrors: string[];
}

export async function runDiscovery(options: RunOptions = {}): Promise<RunReport> {
  const startedAt = new Date().toISOString();

  const sources = (
    options.sourceIds?.length
      ? options.sourceIds.map(getSource).filter((s): s is NonNullable<typeof s> => Boolean(s))
      : DISCOVERY_SOURCES.filter((s) => s.enabled)
    // 9 источников: 6 KZ (Дарын ×5, Yessenov) + 3 международных
  ).slice(0, 10);

  const { items, errors: collectErrors } = await collectFromSources(sources);

  const limit = Math.min(options.limit ?? 24, 60);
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

  const pairs = accepted.map((entry) => {
    const facts = factsByUrl.get(entry.item.url);
    const deadline = entry.result.deadline ?? facts?.deadline ?? null;
    const gradeMin = entry.result.gradeMin ?? facts?.gradeMin ?? null;
    const gradeMax = entry.result.gradeMax ?? facts?.gradeMax ?? null;
    if (!entry.result.deadline && deadline) deadlinesFound += 1;

    return {
      item: entry.item,
      extracted: {
        ...entry.result,
        deadline,
        gradeMin,
        gradeMax,
        // LLM ставит 0.8+ почти всегда — заменяем на калиброванную оценку по проверяемым признакам
        confidence: calibrateConfidence({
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
        }).score,
      },
    };
  });

  const { added, skipped, expired, offTarget } = await saveExtracted(pairs);

  const rejectedSamples = limited
    .map((item, index) => ({ item, result: results[index] }))
    .filter((entry) => entry.result && entry.result.isOpportunity === false)
    .slice(0, 6)
    .map((entry) => ({
      title: entry.item.title.slice(0, 90),
      reason: String((entry.result as { reason?: string }).reason ?? '').slice(0, 140),
      source: entry.item.sourceName,
    }));

  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    sourcesUsed: sources.map((s) => s.id),
    collected: items.length,
    classified: limited.length,
    rejected: limited.length - pairs.length,
    added,
    skipped,
    collectErrors,
    extractionErrors,
    rejectedSamples,
    enriched: factsByUrl.size,
    deadlinesFound,
    expired,
    offTarget,
    pageErrors,
  };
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
