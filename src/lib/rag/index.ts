import { readCatalog } from '@/lib/discovery/store';
import { MOCK_COURSES, MOCK_OPPORTUNITIES } from '@/lib/mock-data';
import { cosineSimilarity, embedTexts } from './embed';

export interface RagDoc {
  id: string;
  type: 'opportunity' | 'course';
  title: string;
  category: string;
  format?: string;
  gradeMin?: number | null;
  gradeMax?: number | null;
  deadline?: string | null;
  link?: string | null;
  language?: string;
  text: string;
}

const STOPWORDS = new Set([
  'the','and','for','with','from','that','this','are','you','how','what','want','find','give','tell','есть','какие','какой','какая','что','как','для','или','мне','меня','покажи','расскажи','хочу','найди',
]);

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-zа-яё0-9]+/i)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

function keywordScore(queryTokens: string[], doc: RagDoc): number {
  if (!queryTokens.length) return 0;
  const haystack = `${doc.title} ${doc.category} ${doc.text}`.toLowerCase();
  let hits = 0;
  for (const token of queryTokens) {
    if (haystack.includes(token)) hits += 1;
  }
  return hits / queryTokens.length;
}

/** Каталог, наполненный AI-конвейером + демо-данные платформы */
export async function buildDocs(): Promise<RagDoc[]> {
  const catalog = await readCatalog();

  const opportunityDocs: RagDoc[] = catalog.map((o) => ({
    id: o.id,
    type: 'opportunity',
    title: o.title,
    category: o.category,
    format: o.format,
    gradeMin: o.grade_min,
    gradeMax: o.grade_max,
    deadline: o.deadline,
    link: o.link,
    text: [
      o.description,
      o.requirements?.length ? `Требования: ${o.requirements.join(', ')}` : '',
      o.benefits?.length ? `Что даёт: ${o.benefits.join(', ')}` : '',
      `Источник: ${o.source}`,
    ]
      .filter(Boolean)
      .join(' '),
  }));

  const mockDocs: RagDoc[] = MOCK_OPPORTUNITIES.map((o) => ({
    id: o.id,
    type: 'opportunity',
    title: o.title,
    category: o.category,
    format: o.format,
    gradeMin: o.grade_min,
    gradeMax: o.grade_max,
    deadline: o.deadline,
    link: o.link,
    text: [o.description, o.requirements?.join(', '), o.benefits?.join(', ')]
      .filter(Boolean)
      .join(' '),
  }));

  const courseDocs: RagDoc[] = MOCK_COURSES.map((c) => ({
    id: c.id,
    type: 'course',
    title: c.title,
    category: c.category,
    text: [c.description, `Уровень: ${c.level}`, c.duration_hours ? `${c.duration_hours} ч.` : '']
      .filter(Boolean)
      .join(' '),
  }));

  const seen = new Set<string>();
  return [...opportunityDocs, ...mockDocs, ...courseDocs].filter((doc) => {
    if (seen.has(doc.id)) return false;
    seen.add(doc.id);
    return true;
  });
}

export interface SearchOptions {
  topK?: number;
  grade?: number | null;
  type?: 'opportunity' | 'course';
}

export interface ScoredDoc {
  doc: RagDoc;
  score: number;
  matchedBy: 'embedding' | 'keyword';
}

export async function searchCatalog(query: string, options: SearchOptions = {}): Promise<ScoredDoc[]> {
  const docs = await buildDocs();
  if (docs.length === 0) return [];

  const queryTokens = tokenize(query);

  let pool = docs;
  if (options.type) pool = pool.filter((d) => d.type === options.type);
  if (typeof options.grade === 'number') {
    pool = pool.filter((d) => {
      if (d.type !== 'opportunity') return true;
      const min = d.gradeMin ?? 0;
      const max = d.gradeMax ?? 11;
      return options.grade! >= min - 1 && options.grade! <= max + 1;
    });
  }
  if (pool.length === 0) pool = docs;

  const vectors = await embedTexts([query, ...pool.map((d) => `${d.title} ${d.text}`)]);
  const keywordScores = pool.map((doc) => keywordScore(queryTokens, doc));

  const scored: ScoredDoc[] = pool.map((doc, index) => {
    const keyword = keywordScores[index];
    if (!vectors) {
      return { doc, score: keyword, matchedBy: 'keyword' as const };
    }
    const cosine = cosineSimilarity(vectors[0], vectors[index + 1] ?? []);
    const score = cosine > 0 ? 0.75 * cosine + 0.25 * keyword : keyword;
    return { doc, score, matchedBy: cosine > 0 ? ('embedding' as const) : ('keyword' as const) };
  });

  return scored
    .filter((entry) => entry.score > 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, options.topK ?? 5);
}

/** Компактный контекст для системного промпта */
export function formatContext(scored: ScoredDoc[], maxChars = 6000): string {
  if (scored.length === 0) return 'Каталог пуст: подходящих записей не найдено.';

  const blocks = scored.map(({ doc }, index) => {
    const meta = [
      doc.category,
      doc.format,
      doc.type === 'opportunity' && (doc.gradeMin || doc.gradeMax)
        ? `классы ${doc.gradeMin ?? '—'}–${doc.gradeMax ?? '—'}`
        : '',
      doc.deadline ? `дедлайн ${doc.deadline}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    return `[${index + 1}] id=${doc.id} | ${doc.type === 'course' ? 'КУРС' : 'ВОЗМОЖНОСТЬ'} | ${doc.title}
${meta}
${doc.text.slice(0, 400)}
${doc.link ? `Ссылка: ${doc.link}` : ''}`.trim();
  });

  return blocks.join('\n\n').slice(0, maxChars);
}
