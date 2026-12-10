import { cosineSimilarity, embedTexts } from '@/lib/rag/embed';

export interface DuplicateItem {
  id: string;
  title: string;
  /** Ссылка: главный признак дубля — у ru/kz копий одного поста Дарын совпадает слаг */
  link?: string | null;
  /** Чем больше полей заполнено, тем ценнее запись — её и оставляем в паре */
  deadline?: string | null;
  description?: string | null;
  language?: string | null;
}

export interface DuplicateGroup {
  keep: string;
  drop: string[];
  /** По какому признаку склеили: ссылка или эмбеддинги */
  by: 'link' | 'semantics';
  /** Похожесть заголовков; 1 — совпала ссылка */
  similarity: number;
  titles: string[];
}

/** Общие слова событий: «конкурс» и «hacks» есть у сотни разных записей, по ним не склеиваем. */
const GENERIC = new Set([
  'конкурс', 'конкурсы', 'олимпиада', 'олимпиады', 'олимпиад', 'республикалық', 'республиканский',
  'республиканская', 'международный', 'международная', 'халықаралық', 'школьник', 'школьников',
  'школьникам', 'учащихся', 'учащимся', 'учеников', 'классов', 'класса', 'сыныптар', 'сынып',
  'арасындағы', 'ғылыми', 'научно', 'научный', 'шығармашылық', 'творческий', 'творческих',
  'проект', 'проектов', 'открытый', 'открытая', 'фестиваль', 'форум', 'школа', 'школы',
  'летняя', 'летний', 'зимняя', 'оқулары', 'чтения', 'hacks', 'hack', 'hackathon', 'hackathons',
  'challenge', 'competition', 'contest', 'awards', 'open', 'online', 'international', 'national',
  'student', 'students', 'school', 'summer', 'winter', 'event', 'events',
]);

function tokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 4 && !GENERIC.has(token) && !/^\d{4}$/.test(token))
  );
}

/**
 * Ключ страницы без языковой обвязки: у Дарына ru/kz копии одного поста живут на
 * `…/blog/2026/05/23/ro7-8-korytyndi-2/` и `…/ru/blog/2026/05/23/ro7-8-korytyndi-ru/`.
 * Хост + дата + слаг без суффикса языка (`-ru`, `-kz`) и номера копии (`-2`) — это и есть дубль.
 */
export function linkKey(link?: string | null): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const parts = url.pathname
      .split('/')
      .filter((part) => part && !['ru', 'kz', 'kk', 'en'].includes(part.toLowerCase()))
      .map((part) => decodeURIComponent(part).toLowerCase());
    if (parts.length === 0) return null;
    const date = parts.filter((part) => /^\d{4}$|^\d{2}$/.test(part)).slice(0, 3).join('-');
    const slug = parts[parts.length - 1]
      .replace(/\.(html?|php|aspx?)$/, '')
      .replace(/-(ru|kz|kk|en)$/g, '')
      .replace(/-\d$/g, '');
    if (slug.length < 4) return null;
    return `${host}/${date}/${slug}`;
  } catch {
    return null;
  }
}

/** Насколько запись «полнее»: дедлайн и описание важнее языка. */
function richness(item: DuplicateItem): number {
  let score = 0;
  if (item.deadline) score += 2;
  if ((item.description ?? '').trim().length > 120) score += 1;
  if ((item.language ?? '') === 'ru') score += 0.5;
  return score;
}

/**
 * Одна возможность — одна запись. Два признака дубля:
 *  1) совпал `linkKey` — так ловятся ru/kz копии одного поста (язык в слаге, а не в тексте);
 *  2) заголовки совпали по «редкому» слову (Әбіш, Мұқағали) и близки по смыслу — так ловятся
 *     перепечатки на других сайтах. Без общего редкого слова не склеиваем: «QHacks» и
 *     «QWER Hacks» по эмбеддингам близки (0.76), но это разные хакатоны.
 */
export async function findDuplicateGroups(
  items: DuplicateItem[],
  options: { threshold?: number } = {}
): Promise<DuplicateGroup[]> {
  const threshold = options.threshold ?? 0.6;
  if (items.length < 2) return [];

  const keys = items.map((item) => linkKey(item.link));
  const tokenSets = items.map((item) => tokens(item.title));

  const parent = items.map((_, index) => index);
  const find = (index: number): number => {
    let node = index;
    while (parent[node] !== node) node = parent[node];
    return node;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  const pairKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
  const pairs: Array<{ a: number; b: number; by: 'link' | 'semantics' }> = [];
  /** Как склеена каждая пара: по ссылке или по смыслу (нужно для отчёта группы). */
  const kinds = new Map<string, 'link' | 'semantics'>();
  const semanticPairs: Array<[number, number]> = [];

  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      if (keys[i] && keys[i] === keys[j]) {
        pairs.push({ a: i, b: j, by: 'link' });
        kinds.set(pairKey(i, j), 'link');
        union(i, j);
        continue;
      }
      const shared = [...tokenSets[j]].some((token) => tokenSets[i].has(token));
      if (shared) semanticPairs.push([i, j]);
    }
  }

  let vectors: number[][] | null = null;
  if (semanticPairs.length > 0) {
    // Эмбеддинги нужны только для пар без совпавшей ссылки.
    vectors = await embedTexts(items.map((item) => item.title));
  }

  const similarities = new Map<string, number>();

  for (const { a, b } of pairs) similarities.set(pairKey(a, b), 1);

  for (const [a, b] of semanticPairs) {
    if (!vectors) break;
    const similarity = cosineSimilarity(vectors[a], vectors[b]);
    similarities.set(pairKey(a, b), similarity);
    if (similarity >= threshold) {
      pairs.push({ a, b, by: 'semantics' });
      kinds.set(pairKey(a, b), 'semantics');
      union(a, b);
    }
  }

  const buckets = new Map<number, number[]>();
  items.forEach((_, index) => {
    const root = find(index);
    const bucket = buckets.get(root) ?? [];
    bucket.push(index);
    buckets.set(root, bucket);
  });

  const groups: DuplicateGroup[] = [];

  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;

    // Оставляем самую полную запись; при равенстве — первую по порядку (свежая лента выше).
    const ordered = [...bucket].sort((a, b) => richness(items[b]) - richness(items[a]) || a - b);
    const keep = ordered[0];

    let minSimilarity = 1;
    let by: 'link' | 'semantics' = 'link';
    for (let i = 0; i < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        const key = pairKey(bucket[i], bucket[j]);
        minSimilarity = Math.min(minSimilarity, similarities.get(key) ?? 0);
        // Признак берём у самой пары, а не у её оценки: у перепечатки косинус тоже может быть 1.
        if (kinds.get(key) === 'semantics') by = 'semantics';
      }
    }

    groups.push({
      keep: items[keep].id,
      drop: ordered.slice(1).map((index) => items[index].id),
      by,
      similarity: Math.round(minSimilarity * 1000) / 1000,
      titles: bucket.map((index) => items[index].title.slice(0, 60)),
    });
  }

  return groups;
}
