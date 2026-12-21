import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * Хранилище читает `.data` при импорте модуля, поэтому работаем на временной папке:
 * env выставляется до `await import('./store')`, иначе тест писал бы в настоящий каталог.
 */
const dir = path.join(os.tmpdir(), `opp-hub-store-${process.pid}-${Date.now()}`);
process.env.DISCOVERY_DATA_DIR = dir;
delete process.env.DISCOVERY_STORE;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const draft = (overrides: Record<string, unknown>) => ({
  id: 'x',
  title: '',
  description: 'Описание возможности для школьников 8–11 классов, достаточной длины.',
  category: 'STEM',
  format: 'online',
  gradeMin: 8,
  gradeMax: 11,
  deadline: null as string | null,
  requirements: [],
  benefits: [],
  language: 'ru',
  link: 'https://example.org/x',
  sourceId: 'test',
  sourceName: 'test',
  confidence: 0.8,
  status: 'draft' as const,
  foundAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const catalogRow = {
  id: 'cat-abish',
  title: '«Әбіш оқулары» республикалық ғылыми-шығармашылық конкурсы',
  description: 'Конкурс для школьников.',
  category: 'STEM',
  format: 'offline',
  grade_min: 8,
  grade_max: 11,
  deadline: null,
  requirements: [],
  benefits: [],
  link: 'https://daryn.kz/blog/2026/05/20/abish-okulary/',
  image_url: null,
  is_featured: false,
  source: 'Дарын',
  created_at: '2026-05-20T00:00:00.000Z',
  updated_at: '2026-05-20T00:00:00.000Z',
};

let store: typeof import('./store');

const baseDrafts = () => [
  draft({ id: 'fresh', title: 'Олимпиада по информатике для школьников', confidence: 0.9 }),
  draft({
    id: 'phd',
    title: 'PhD Fellowship',
    gradeMin: 12,
    gradeMax: null,
    confidence: 0.9,
    link: 'https://example.org/phd',
  }),
  draft({
    id: 'abish-ru',
    title: 'Әбіш оқулары',
    link: 'https://daryn.kz/ru/blog/2026/05/20/abish-okulary-ru/',
    confidence: 0.9,
  }),
  draft({
    id: 'teachers',
    title: 'Фестиваль педагогических идей',
    confidence: 0.9,
    link: 'https://example.org/teachers',
  }),
];

/** Каждый тест начинает с одного и того же состояния: иначе `checked` зависит от соседей. */
async function seed(
  catalog: unknown[] = [catalogRow],
  drafts: unknown[] = baseDrafts()
): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'catalog.json'), JSON.stringify(catalog), 'utf8');
  await fs.writeFile(path.join(dir, 'drafts.json'), JSON.stringify(drafts), 'utf8');
}

beforeAll(async () => {
  await seed();
  store = await import('./store');
});

beforeEach(async () => {
  await seed();
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('isTargetAudience', () => {
  it('отсекает аспирантуру, но оставляет студентов вузов', () => {
    expect(store.isTargetAudience({ gradeMin: 12, title: 'PhD Fellowship' })).toBe(false);
    expect(store.isTargetAudience({ gradeMin: 12, title: 'Стипендия для студентов вузов' })).toBe(true);
    expect(store.isTargetAudience({ gradeMin: 10, title: 'Любой конкурс' })).toBe(true);
  });

  it('отсекает учительские события', () => {
    expect(store.isTargetAudience({ gradeMin: 8, title: 'Фестиваль педагогических идей' })).toBe(
      false
    );
    expect(store.isTargetAudience({ gradeMin: 8, title: 'Семинар для учителей математики' })).toBe(
      false
    );
  });

  it('не отсекает школьное событие, где учитель лишь упомянут', () => {
    expect(
      store.isTargetAudience({ gradeMin: 8, title: 'Олимпиада для школьников: конкурс учителей' })
    ).toBe(true);
  });

  it('запись без классов остаётся, если заголовок не учительский', () => {
    expect(store.isTargetAudience({ gradeMin: null, title: 'Хакатон для подростков' })).toBe(true);
  });
});

describe('batchReview', () => {
  it('публикует только целевую аудиторию и не публикует дубль уже одобренного', async () => {
    const result = await store.batchReview('approve', { threshold: 0.8 });

    expect(result.ids).toEqual(['fresh']);
    expect(result.matched).toBe(1);
    // 'abish-ru' — та же возможность, что уже в каталоге: счётчик, а не публикация
    expect(result.duplicates).toBe(1);

    const catalog = await store.readCatalog();
    expect(catalog.map((row) => row.id)).toContain('fresh');
    expect(catalog.map((row) => row.id)).not.toContain('abish-ru');

    const drafts = await store.listDrafts();
    const byId = new Map(drafts.map((item) => [item.id, item.status]));
    expect(byId.get('fresh')).toBe('approved');
    expect(byId.get('phd')).toBe('draft');
    expect(byId.get('teachers')).toBe('draft');
    expect(byId.get('abish-ru')).toBe('draft');
  });

  it('явный список id сильнее фильтра аудитории, но не сильнее дедупа', async () => {
    // phd — вне аудитории, но админ решил руками: публикуем
    const manual = await store.batchReview('approve', { ids: ['phd'] });
    expect(manual.ids).toEqual(['phd']);
    expect(manual.duplicates).toBe(0);

    // abish-ru — дубль опубликованного: даже по id не публикуем
    const duplicate = await store.batchReview('approve', { ids: ['abish-ru'] });
    expect(duplicate.matched).toBe(0);
    expect(duplicate.duplicates).toBe(1);
  });

  it('reject по порогу не трогает каталог', async () => {
    const result = await store.batchReview('reject', { threshold: 0.95 });
    expect(result.action).toBe('reject');
    expect(result.matched).toBe(4);
    expect(result.duplicates).toBe(0);
    const catalog = await store.readCatalog();
    expect(catalog.map((row) => row.id)).toEqual(['cat-abish']);
    const rejected = await store.listDrafts('rejected');
    expect(rejected).toHaveLength(4);
  });
});

describe('purgeRejected', () => {
  const NOW = new Date('2026-12-09T00:00:00Z');

  const rejected = (id: string, reviewedAt?: string, foundAt?: string) =>
    draft({
      id,
      title: `Отклонённый ${id}`,
      link: `https://example.org/${id}`,
      status: 'rejected',
      ...(reviewedAt ? { reviewedAt } : {}),
      ...(foundAt ? { foundAt } : {}),
    });

  it('удаляет старые отказы, свежие и опубликованное не трогает', async () => {
    await seed(
      [catalogRow],
      [
        draft({ id: 'live', title: 'Опубликовано', status: 'approved', link: 'https://example.org/live' }),
        draft({ id: 'queue', title: 'В очереди', link: 'https://example.org/queue' }),
        rejected('old', '2026-10-01T00:00:00.000Z'),
        rejected('fresh', '2026-12-05T00:00:00.000Z'),
        // без reviewedAt считаем по foundAt — так ведут себя записи из старых прогонов
        rejected('by-found', undefined, '2026-10-15T00:00:00.000Z'),
        // мусорная дата: лучше оставить, чем удалить по ошибке
        rejected('broken', undefined, 'не-дата'),
      ]
    );

    const result = await store.purgeRejected({ olderThanDays: 30, now: NOW });
    expect(result.removed).toBe(2);
    expect(result.kept).toBe(4);

    const ids = (await store.listDrafts()).map((item) => item.id).sort();
    expect(ids).toEqual(['broken', 'fresh', 'live', 'queue']);
  });

  it('olderThanDays: 0 чистит весь архив отказов', async () => {
    await seed(
      [catalogRow],
      [rejected('a', '2026-12-08T00:00:00.000Z'), rejected('b', '2026-12-09T00:00:01.000Z')]
    );

    const result = await store.purgeRejected({ olderThanDays: 0, now: NOW });
    expect(result.removed).toBe(1);
    expect((await store.listDrafts()).map((item) => item.id)).toEqual(['b']);
  });

  it('запоминает страницы, где срока нет', async () => {
    await store.markDeadlineChecked(['abish', 'olympiad'], NOW);
    const checks = await store.readDeadlineChecks();
    expect(checks.abish).toBe('2026-12-09T00:00:00.000Z');
    expect(checks.olympiad).toBe('2026-12-09T00:00:00.000Z');
    await store.markDeadlineChecked([]);
    expect(Object.keys(await store.readDeadlineChecks())).toHaveLength(2);
  });

  it('когда чистить нечего — ничего не перезаписывает', async () => {
    await seed([catalogRow], [rejected('fresh', '2026-12-08T00:00:00.000Z')]);
    const result = await store.purgeRejected({ olderThanDays: 30, now: NOW });
    expect(result).toEqual({ removed: 0, kept: 1 });
  });
});

describe('dedupeCatalog', () => {
  it('без дублей ничего не снимает и ничего не выдумывает', async () => {
    const result = await store.dedupeCatalog({ apply: false });
    expect(result.groups).toEqual([]);
    expect(result.duplicates).toBe(0);
    expect(result.checked).toBe(1);
  });

  it('находит ru/kz пару и снимает копию с публикации', async () => {
    const ruCopy = {
      ...catalogRow,
      id: 'cat-abish-ru',
      title: 'Әбіш оқулары',
      description: null,
      link: 'https://daryn.kz/ru/blog/2026/05/20/abish-okulary-ru/',
    };
    await seed(
      [catalogRow, ruCopy],
      [
        draft({
          id: 'cat-abish',
          title: catalogRow.title,
          link: catalogRow.link,
          status: 'approved',
          deadline: '2027-03-01',
        }),
        draft({ id: 'cat-abish-ru', title: 'Әбіш оқулары', link: ruCopy.link, status: 'approved' }),
      ]
    );

    const result = await store.dedupeCatalog();
    expect(result.checked).toBe(2);
    expect(result.duplicates).toBe(1);
    expect(result.groups[0].keep).toBe('cat-abish');
    expect(result.groups[0].by).toBe('link');
    expect((await store.readCatalog()).map((row) => row.id)).toEqual(['cat-abish']);
  });
});
